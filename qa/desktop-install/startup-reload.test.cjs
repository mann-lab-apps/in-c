const assert = require('node:assert/strict')
const { test } = require('node:test')
const { runInNewContext } = require('node:vm')
const { cdpDetail, parseAppProcesses, observeStartScreen, readVisibilityNotification,
  startScreenReloadAnchor, paintReloadAnchor, checkOfflineStartImage, previouslyVisibleStartImage } =
  require('./startup-reload.cjs')

test('keeps only the launched app and its nested helpers', () => {
  const table = [
    '30 29 S 0:01.20 2.0 /App Helper --type=renderer --wait-for-debugger',
    '29 25 R 1:02:03.50 91.0 /App Helper --type=gpu-process --wait-for-debugger',
    '25 19 S 0:04.55 0.1 /App',
    '31 19 S 0:00.14 0.0 /Unrelated --type=renderer',
  ].join('\n')
  const result = parseAppProcesses(table, 25)
  assert.deepEqual(result.map(row => [row.pid, row.role, row.cpuSeconds]), [
    [30, 'renderer', 1.2], [29, 'gpu-process', 3723.5], [25, 'browser', 4.55]
  ])
  assert.equal(result[0].startupWait, true)
  assert.equal(result[1].startupWait, undefined)
  assert.equal(Object.hasOwn(result[0], 'command'), false)
})

test('correlates a tracked resource without retaining query strings or full paths', () => {
  const requests = new Set()
  const row = cdpDetail('Network.requestWillBeSent', {
    type: 'Image', requestId: '1', frameId: 'frame', loaderId: 'reload',
    request: { url: 'file:///example/profile/start.png?token=local' }
  }, requests)
  assert.equal(row.asset, 'start.png')
  assert.equal(row.loaderId, 'reload')
  assert.equal(JSON.stringify(row).includes('/example/'), false)
  assert.equal(JSON.stringify(row).includes('token'), false)
  assert.equal(cdpDetail('Network.requestServedFromCache', { requestId: 'other' }, requests), undefined)
  assert.deepEqual(cdpDetail('Network.requestServedFromCache', { requestId: '1' }, requests), { requestId: '1' })
  const response = cdpDetail('Network.responseReceived', {
    requestId: '1', response: { url: '/example/start.png', status: 200, fromDiskCache: true,
      fromPrefetchCache: false, fromServiceWorker: false }
  }, requests)
  assert.deepEqual([response.fromDiskCache, response.fromPrefetchCache, response.fromServiceWorker], [true, false, false])
  assert.equal(Object.hasOwn(response, 'url'), false)
  assert.deepEqual(cdpDetail('Network.loadingFailed', { requestId: '1', errorText: 'net::ERR_FAILED' }, requests),
    { requestId: '1', timestamp: undefined, bytes: undefined, error: 'net::ERR_FAILED' })
  assert.equal(cdpDetail('Network.loadingFinished', { requestId: '1' }, requests), undefined)
})

test('uses the first visible renderer frame once and preserves time already spent receiving it', () => {
  let element, notify, now = 10
  let visible = false
  let disconnected = false
  const frames = []
  const observation = runInNewContext('(' + observeStartScreen.toString() + ')()', {
    document: { querySelector: () => element },
    performance: { timeOrigin: 1000, now: () => now },
    MutationObserver: class {
      constructor(callback) { notify = callback }
      observe() {}
      disconnect() { disconnected = true }
    },
    requestAnimationFrame: callback => frames.push(callback),
  })
  assert.equal(frames.length, 0)
  element = { checkVisibility: () => visible }
  notify()
  notify()
  assert.equal(frames.length, 1)
  frames.shift()()
  assert.equal(observation.visibleInFrameAtUnixMs, undefined)
  visible = true
  now = 50
  frames.shift()()
  assert.equal(disconnected, true)
  assert.equal(frames.length, 0)
  assert.deepEqual(startScreenReloadAnchor(observation, 1100),
    { source: 'renderer-frame', observationLagMs: 50 })
})

test('falls back to driver timing for a preexisting or invalid visibility sample', () => {
  const preexisting = runInNewContext('(' + observeStartScreen.toString() + ')()', {
    document: { querySelector: () => ({ checkVisibility: () => true }) },
    performance: { timeOrigin: 1000, now: () => 10 },
  })
  assert.equal(preexisting.visibleOnInstall, true)
  for (const observation of [
    preexisting,
    { installedAtUnixMs: 1010, visibleInFrameAtUnixMs: 1009 },
    { installedAtUnixMs: 1010, visibleInFrameAtUnixMs: 1101 },
  ]) {
    assert.deepEqual(startScreenReloadAnchor(observation, 1100), { source: 'driver', observationLagMs: 0 })
  }
})

test('sends the renderer frame as soon as the element is visible and reports later paint separately', () => {
  let visible = false
  let now = 10
  let frame, recordPaint
  const sent = []
  const paints = []
  runInNewContext('(' + observeStartScreen.toString() + ')("report")', {
    document: { querySelector: () => ({ checkVisibility: () => visible }) },
    performance: { timeOrigin: 1000, now: () => now, getEntriesByName: () => paints },
    MutationObserver: class { observe() {} disconnect() {} },
    PerformanceObserver: class {
      constructor(callback) { recordPaint = callback }
      observe() {}
      disconnect() {}
    },
    requestAnimationFrame: callback => { frame = callback },
    report: payload => sent.push(readVisibilityNotification(payload)),
  })
  visible = true
  now = 50
  frame()
  assert.deepEqual(sent[0], {
    kind: 'visible', rendererSentAtUnixMs: 1050, firstContentfulPaintUnixMs: null,
    observation: { installedAtUnixMs: 1010, visibleOnInstall: false, visibleInFrameAtUnixMs: 1050 },
  })
  now = 70
  paints.push({ name: 'first-contentful-paint', startTime: 68 })
  recordPaint({ getEntries: () => paints })
  assert.equal(sent[1].kind, 'first-contentful-paint')
  assert.equal(sent[1].firstContentfulPaintUnixMs, 1068)
  assert.equal(readVisibilityNotification(JSON.stringify({ ...sent[0], rendererSentAtUnixMs: 1049 })), undefined)
})

test('schedules after both visibility and paint receipts in either delivery order', () => {
  for (const [visibleReceipt, paintReceipt] of [[100, 400], [400, 100]]) {
    assert.deepEqual(paintReloadAnchor(visibleReceipt, paintReceipt, 427), {
      source: 'paint-and-visibility-received', observationLagMs: 27,
    })
  }
})

test('keeps the loader and clock anchors needed to attribute a paint to its document', () => {
  const frameId = 'main-frame'
  const request = cdpDetail('Network.requestWillBeSent', {
    requestId: 'navigation', type: 'Document', frameId, loaderId: 'reloaded',
    timestamp: 20, wallTime: 1800000020, request: { url: 'file:///example/profile/index.html' },
  }, new Set())
  assert.equal(request.wallTime - request.timestamp, 1800000000)
  assert.equal(request.asset, 'index.html')
  const paint = cdpDetail('Page.lifecycleEvent', {
    frameId, loaderId: 'initial', name: 'firstContentfulPaint', timestamp: 19,
  }, new Set())
  assert.equal(paint.frameId, request.frameId)
  assert.notEqual(paint.loaderId, request.loaderId)
  assert.equal(paint.timestamp, 19)
})

test('reports a visible loaded image while its decode promise is pending', async () => {
  let finish
  let decodeCalls = 0
  const image = {
    alt: '놀란 바흐', complete: true, naturalWidth: 150, naturalHeight: 150, checkVisibility: () => true,
    decode() {
      decodeCalls++
      return new Promise(resolve => { finish = resolve })
    },
  }
  const page = { document: { querySelector: () => image } }
  const observe = runInNewContext('(' + checkOfflineStartImage.toString() + ')', page)
  const settings = { requireReload: true, observeElement: true }
  assert.equal(observe(settings).state, 'reload-pending')
  page.__studioQaOfflineReload = true
  const pending = observe(settings)
  assert.equal(pending.state, 'decoding')
  assert.equal(pending.element.visible, true)
  assert.equal(pending.element.complete, true)
  assert.equal(pending.element.width, 150)
  assert.equal(observe(settings).state, 'decoding')
  assert.equal(decodeCalls, 1)
  finish()
  await Promise.resolve()
  const decoded = observe(settings)
  assert.equal(decoded.state, 'ready')
  assert.equal(decoded.image.alt, image.alt)
})

test('distinguishes replaced image elements, source revisions and stale decode replies', async () => {
  const completions = []
  const makeImage = source => ({
    currentSrc: source, complete: true, naturalWidth: 150, naturalHeight: 150, checkVisibility: () => true,
    decode: () => new Promise(resolve => { completions.push(resolve) }),
  })
  const original = makeImage('data:image/png;base64,AAA')
  let image = original
  let time = 1
  const observe = runInNewContext('(' + checkOfflineStartImage.toString() + ')', {
    document: { querySelector: () => image },
    performance: { timeOrigin: 1000, now: () => time },
  })
  const settings = { observeElement: true, observeLifecycle: true }
  const { lifecycle: first } = observe(settings)
  assert.equal(first.elementId, 1)
  assert.equal(first.attemptId, 1)
  assert.equal(first.startedAtMs, 1)
  original.currentSrc = 'data:image/png;base64,BBB'
  const { lifecycle: changed } = observe(settings)
  assert.equal(changed.elementId, first.elementId)
  assert.equal(changed.sourceRevision, 2)
  assert.equal(changed.attemptId, first.attemptId)

  time = 2
  image = makeImage(original.currentSrc)
  const { lifecycle: replacement } = observe(settings)
  assert.equal(replacement.documentTimeOrigin, first.documentTimeOrigin)
  assert.equal(replacement.elementId, 2)
  assert.equal(replacement.attemptId, 2)
  completions[0]()
  await Promise.resolve()
  assert.equal(observe(settings).state, 'decoding')
  time = 3
  completions[1]()
  await Promise.resolve()
  const ready = observe(settings)
  assert.equal(ready.state, 'ready')
  assert.equal(ready.lifecycle.settledAtMs, 3)
  assert.equal(ready.lifecycle.attemptId, 2)
  assert.equal(JSON.stringify(ready).includes('BBB'), false)
})

test('accepts captured image evidence when the same document shows the expected recent file', async () => {
  const recentFileName = 'offline-volta.chromatics'
  let image = {
    complete: true, naturalWidth: 150, naturalHeight: 150, checkVisibility: () => true, decode: async () => {},
  }
  let buttons = []
  const clock = { timeOrigin: 1000, now: () => 1 }
  const observe = runInNewContext('(' + checkOfflineStartImage.toString() + ')', {
    document: { querySelector: () => image, querySelectorAll: () => buttons },
    performance: clock,
  })
  const settings = { observeElement: true, observeLifecycle: true, recentFileName }
  assert.equal(observe(settings).state, 'decoding')
  await Promise.resolve()
  const ready = observe(settings)
  assert.equal(ready.state, 'ready')
  image = null
  buttons = [{ textContent: 'other.chromatics', checkVisibility: () => true }]
  assert.equal(previouslyVisibleStartImage(ready, observe(settings), true), undefined)
  buttons[0].textContent = recentFileName
  const hydrated = observe(settings)
  assert.equal(hydrated.element.present, false)
  assert.equal(previouslyVisibleStartImage(ready, hydrated, false), undefined)
  assert.equal(previouslyVisibleStartImage(ready, hydrated, true), ready.image)
  clock.timeOrigin = 2000
  assert.equal(previouslyVisibleStartImage(ready, observe(settings), true), undefined)
})
