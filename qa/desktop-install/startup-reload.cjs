const fs = require('node:fs')
const { execFile, spawn } = require('node:child_process')
const path = require('node:path')
const { createInterface } = require('node:readline')
const { promisify } = require('node:util')

const run = promisify(execFile)
const resourceTypes = new Set(['Document', 'Script', 'Stylesheet', 'Image', 'Font'])
const pageEvents = new Set(['Page.frameStartedLoading', 'Page.frameStoppedLoading', 'Page.domContentEventFired',
  'Page.loadEventFired', 'Page.lifecycleEvent', 'Inspector.detached', 'Inspector.targetCrashed',
  'Inspector.targetReloadedAfterCrash', 'Runtime.executionContextsCleared', 'Runtime.executionContextDestroyed'])

function parseAppProcesses(table, root) {
  const candidates = []
  for (const row of table.split('\n')) {
    const match = row.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(.*)$/)
    if (!match) continue
    const [, pid, ppid, state, cpu, percent, command] = match
    const role = Number(pid) === root ? 'browser' : /(?:^|\s)--type=([\w-]+)/.exec(command)?.[1] ?? 'child'
    const cpuSeconds = cpu.split(':').reduce((total, part) => total * 60 + Number(part), 0)
    const startupWait = role === 'renderer' && /(?:^|\s)--wait-for-debugger(?:\s|$)/.test(command)
    candidates.push({ pid: Number(pid), ppid: Number(ppid), role, state, cpuSeconds, cpuPercent: Number(percent),
      ...(startupWait ? { startupWait } : {}) })
  }
  const app = new Set([root])
  for (let size; size !== app.size;) {
    size = app.size
    for (const row of candidates) if (app.has(row.ppid)) app.add(row.pid)
  }
  return candidates.filter(row => app.has(row.pid))
}

// Also runs inside the isolated renderer through Runtime.evaluate.
function observeStartScreen(binding) {
  const unixNow = () => performance.timeOrigin + performance.now()
  const screen = () => document.querySelector('.start-actions')
  const observation = { installedAtUnixMs: unixNow(), visibleOnInstall: screen()?.checkVisibility() === true }
  globalThis.__studioQaStartScreenVisibility = observation
  const notify = kind => {
    if (!binding) return
    const firstPaint = performance.getEntriesByName('first-contentful-paint')[0]
    globalThis[binding](JSON.stringify({
      kind, observation, rendererSentAtUnixMs: unixNow(),
      firstContentfulPaintUnixMs: firstPaint ? performance.timeOrigin + firstPaint.startTime : null,
    }))
  }
  if (binding) {
    const paint = new PerformanceObserver(entries => {
      if (entries.getEntries().some(entry => entry.name === 'first-contentful-paint')) {
        notify('first-contentful-paint')
        paint.disconnect()
      }
    })
    paint.observe({ type: 'paint', buffered: true })
  }
  if (observation.visibleOnInstall) {
    notify('visible')
    return observation
  }

  let pending = false
  const schedule = () => {
    if (pending || !screen()) return
    pending = true
    requestAnimationFrame(() => {
      pending = false
      if (screen()?.checkVisibility()) {
        observation.visibleInFrameAtUnixMs = unixNow()
        observer.disconnect()
        notify('visible')
      } else {
        schedule()
      }
    })
  }
  const observer = new MutationObserver(schedule)
  observer.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] })
  schedule()
  return observation
}

function readVisibilityNotification(payload) {
  try {
    const { kind, observation, rendererSentAtUnixMs, firstContentfulPaintUnixMs } = JSON.parse(payload)
    if (!['visible', 'first-contentful-paint'].includes(kind) || !Number.isFinite(rendererSentAtUnixMs) ||
        !Number.isFinite(observation?.installedAtUnixMs) || typeof observation.visibleOnInstall !== 'boolean' ||
        (firstContentfulPaintUnixMs !== null && !Number.isFinite(firstContentfulPaintUnixMs))) return
    const { installedAtUnixMs, visibleOnInstall, visibleInFrameAtUnixMs } = observation
    if (visibleInFrameAtUnixMs !== undefined && (!Number.isFinite(visibleInFrameAtUnixMs) ||
        visibleInFrameAtUnixMs < installedAtUnixMs || visibleInFrameAtUnixMs > rendererSentAtUnixMs)) return
    if ((kind === 'visible' && !visibleOnInstall && visibleInFrameAtUnixMs === undefined) ||
        (kind === 'first-contentful-paint' && firstContentfulPaintUnixMs === null)) return
    return { kind, observation: { installedAtUnixMs, visibleOnInstall, visibleInFrameAtUnixMs },
      rendererSentAtUnixMs, firstContentfulPaintUnixMs }
  } catch {
    return undefined
  }
}

function startScreenReloadAnchor(observation, receivedAtUnixMs) {
  const frame = observation?.visibleInFrameAtUnixMs
  if (!observation || observation.visibleOnInstall || !Number.isFinite(frame) || frame > receivedAtUnixMs ||
      frame < observation.installedAtUnixMs) {
    return { source: 'driver', observationLagMs: 0 }
  }
  return { source: 'renderer-frame', observationLagMs: receivedAtUnixMs - frame }
}

function paintReloadAnchor(visibilityReceiptMs, paintReceiptMs, driverNowMs) {
  return { source: 'paint-and-visibility-received',
    observationLagMs: driverNowMs - Math.max(visibilityReceiptMs, paintReceiptMs) }
}

function checkOfflineStartImage({ requireReload, observeElement, observeLifecycle, recentFileName }) {
  const lifecycle = observeLifecycle ? { documentTimeOrigin: performance.timeOrigin } : undefined
  if (requireReload && !globalThis.__studioQaOfflineReload) return { state: 'reload-pending', lifecycle }
  const image = document.querySelector('.start-screen img.dd-bach')
  if (lifecycle && recentFileName) {
    lifecycle.recentFileVisible = [...document.querySelectorAll('.start-screen .recent-files__list button')]
      .some(button => button.textContent.trim() === recentFileName && button.checkVisibility())
  }
  const history = observeLifecycle ? (globalThis.__studioQaImageLifecycle ??= {
    elements: new WeakMap(), elementCount: 0, attemptCount: 0
  }) : undefined
  if (history && image) {
    let identity = history.elements.get(image)
    const source = image.currentSrc
    if (!identity) {
      identity = { id: ++history.elementCount, source, revision: 1 }
      history.elements.set(image, identity)
    } else if (source !== identity.source) {
      identity.source = source
      identity.revision++
    }
    Object.assign(lifecycle, { elementId: identity.id, sourceRevision: identity.revision })
  }
  const element = observeElement ? {
    present: Boolean(image), complete: Boolean(image?.complete), visible: Boolean(image?.checkVisibility()),
    width: image?.naturalWidth ?? 0, height: image?.naturalHeight ?? 0,
  } : undefined
  if (!image?.complete) return { state: 'image-loading', element, lifecycle }
  if (globalThis.__studioQaImageDecode?.image !== image) {
    const decode = { image, state: 'decoding' }
    if (history) {
      decode.attemptId = ++history.attemptCount
      decode.startedAtMs = performance.now()
    }
    globalThis.__studioQaImageDecode = decode
    image.decode().then(() => {
      decode.state = 'decoded'
      if (history) decode.settledAtMs = performance.now()
    }, error => {
      decode.state = 'decode-error'
      decode.error = String(error)
      if (history) decode.settledAtMs = performance.now()
    })
  }
  const { state, error, attemptId, startedAtMs, settledAtMs } = globalThis.__studioQaImageDecode
  if (lifecycle) Object.assign(lifecycle, { attemptId, startedAtMs, settledAtMs })
  if (state !== 'decoded') return { state, error, element, lifecycle }
  if (!image.checkVisibility() || !image.naturalWidth || !image.naturalHeight) {
    return { state: 'decoded-hidden', element, lifecycle }
  }
  return { state: 'ready', element, lifecycle, image: { alt: image.alt, width: image.naturalWidth, height: image.naturalHeight } }
}

function previouslyVisibleStartImage(ready, current, captureOk) {
  if (captureOk && ready?.state === 'ready' && current.element?.present === false &&
      current.lifecycle?.recentFileVisible &&
      current.lifecycle.documentTimeOrigin === ready.lifecycle?.documentTimeOrigin) return ready.image
}

function cdpDetail(method, params, requests) {
  if (method === 'Page.frameNavigated') {
    const { id, parentId, loaderId } = params.frame
    return { frameId: id, parentId, loaderId }
  }
  if (method === 'Runtime.executionContextCreated') {
    const { id, auxData } = params.context
    return { contextId: id, frameId: auxData?.frameId, isDefault: auxData?.isDefault }
  }
  if (pageEvents.has(method)) {
    const { frameId, loaderId, name, timestamp, reason, executionContextId } = params
    return { frameId, loaderId, name, timestamp, reason, contextId: executionContextId }
  }
  const { requestId, frameId, loaderId, type, timestamp } = params
  if (method === 'Network.requestWillBeSent' && resourceTypes.has(type)) {
    if (requests.size >= 64) return
    requests.add(requestId)
    const url = new URL(params.request.url)
    return { requestId, frameId, loaderId, type, timestamp, scheme: url.protocol,
      ...(type === 'Document' && url.protocol === 'file:' ? { wallTime: params.wallTime } : {}),
      asset: url.protocol === 'file:' ? url.pathname.split('/').at(-1) : undefined }
  }
  if (!requests.has(requestId)) return
  if (method === 'Network.requestServedFromCache') return { requestId }
  if (method === 'Network.responseReceived') {
    const { status, mimeType, fromDiskCache, fromPrefetchCache, fromServiceWorker } = params.response
    return { requestId, timestamp, status, mimeType, fromDiskCache, fromPrefetchCache, fromServiceWorker }
  }
  if (method === 'Network.loadingFailed' || method === 'Network.loadingFinished') {
    requests.delete(requestId)
    return { requestId, timestamp, error: params.errorText, bytes: params.encodedDataLength }
  }
}

function createReloadTrace(file, rootPid, elapsed, architectureProbe) {
  const resources = new Set()
  const exitWatches = new Map()
  const architectureSamples = []
  let active = false
  let writable = true
  let timer, sampling
  let recordedEvents = 0
  const note = (kind, data) => {
    if (!writable) return
    try {
      fs.appendFileSync(file, JSON.stringify({ kind, ms: elapsed(), ...data }) + '\n')
    } catch (error) {
      writable = false
      console.error('Could not write startup reload trace:', error.message)
    }
  }
  const armExitWatches = processes => {
    if (process.env.STUDIO_QA_COLLECT_EXIT !== '1') return
    for (const { pid, role, state } of processes) {
      if (role !== 'renderer' || state.startsWith('Z') || exitWatches.has(pid)) continue
      const probe = spawn('python3', [path.join(__dirname, 'mac_renderer_exit.py'), String(pid)],
        { stdio: ['ignore', 'pipe', 'ignore'] })
      exitWatches.set(pid, probe)
      if (architectureProbe) {
        architectureSamples.push(run(architectureProbe, [String(pid)], { timeout: 5000 }).then(
          ({ stdout }) => note('renderer-architecture', { pid, architecture: stdout.trim() }),
          error => note('renderer-architecture-error', { pid, code: error.code, signal: error.signal })))
      }
      probe.on('error', error => note('renderer-exit-watch', { pid, status: 'spawn-failed', code: error.code }))
      createInterface({ input: probe.stdout }).on('line', line => {
        try {
          const status = JSON.parse(line)
          note(status.status === 'exited' ? 'renderer-exit-status' : 'renderer-exit-watch', { pid, ...status })
        } catch {
          note('renderer-exit-watch', { pid, status: 'invalid-output' })
        }
      })
    }
  }
  const sample = reason => {
    if (sampling) return sampling
    const startedAtMs = elapsed()
    sampling = run('/bin/ps', ['-axww', '-o', 'pid=,ppid=,state=,time=,pcpu=,command='],
      { timeout: 1500, maxBuffer: 4 * 1024 * 1024 }).then(
      ({ stdout }) => {
        const app = parseAppProcesses(stdout, rootPid)
        note('processes', { reason, startedAtMs, app })
        if (reason !== 'success' && reason !== 'failure') armExitWatches(app)
      },
      error => note('process-error', { reason, startedAtMs, code: error.code, signal: error.signal })
    ).finally(() => { sampling = undefined })
    return sampling
  }
  return {
    start(targetId) {
      active = true
      note('trace-start', { targetId, rootPid })
    },
    async watch() {
      await sample('before-reload')
      timer = setInterval(() => { void sample('interval') }, 3000)
      timer.unref()
    },
    wire(direction, id, method, ok, details) {
      if (active) note('wire', { direction, id, method, ok, ...details })
    },
    closed(code) {
      if (active) note('socket-closed', { code })
    },
    event(method, params = {}) {
      if (!active || !method) return
      let detail
      try {
        detail = cdpDetail(method, params, resources)
      } catch {
        return
      }
      if (detail && recordedEvents++ < 300) note('cdp-event', { method, ...detail })
    },
    async finish(outcome) {
      if (!active) return
      active = false
      clearInterval(timer)
      await sampling
      await sample(outcome)
      await Promise.all(architectureSamples)
      for (const watcher of exitWatches.values()) watcher.kill()
      note('trace-finish', { outcome, droppedEvents: Math.max(0, recordedEvents - 300) })
    }
  }
}

module.exports = { cdpDetail, parseAppProcesses, createReloadTrace, observeStartScreen, readVisibilityNotification,
  startScreenReloadAnchor, paintReloadAnchor, checkOfflineStartImage, previouslyVisibleStartImage }
