const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const net = require('node:net')
const http = require('node:http')
const { spawn, execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { fileURLToPath } = require('node:url')
const { prepareRecentFileGate } = require('./recent-file-gate.cjs')
const { createReloadTrace, observeStartScreen, readVisibilityNotification, startScreenReloadAnchor,
  paintReloadAnchor, checkOfflineStartImage, previouslyVisibleStartImage } = require('./startup-reload.cjs')

const [mode, executableArg, workArg, expectedAsar] = process.argv.slice(2)
assert(['fresh', 'prepare', 'recover', 'distribution', 'portable-default', 'previous-read', 'startup'].includes(mode))
const executable = path.resolve(executableArg)
const work = path.resolve(workArg)
const results = path.join(work, 'results')
const files = path.join(work, 'files')
const version = process.env.STUDIO_QA_APP_VERSION
assert.match(version, /^0\.1\.0-alpha\.\d+$/)
const fixture = {
  v2: path.join(__dirname, 'alpha43-common-v2.chromatics'),
  v3: path.join(__dirname, '../windows-save-boundaries/fixtures/repeat-independent-v3.chromatics')
}
const offlineFixtureName = 'offline-volta.chromatics'
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'))
const pitch = score => score.parts[0].staves[0].measures[0].voices[0].events[0].pitch
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
fs.mkdirSync(results, { recursive: true })
fs.mkdirSync(files, { recursive: true })

async function wait(test, label, timeout = 18000) {
  const deadline = Date.now() + timeout
  let remaining
  while ((remaining = deadline - Date.now()) > 0) {
    const value = await test(remaining)
    if (value) return value
    await pause(100)
  }
  throw Error('Timed out: ' + label)
}

async function dialog(title, file) {
  assert.equal(path.dirname(file), files)
  if (process.platform === 'win32') {
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-File', path.join(__dirname, 'choose-file.ps1'),
      '-Title', title, '-File', file, '-FixtureDirectory', files], { timeout: 18000, stdio: 'inherit' })
  } else {
    const quotedTitle = '^' + title.replace(/[.*+?^$(){}|\[\]\\]/g, '\\$&') + '$'
    const windowId = execFileSync('timeout', ['12s', 'xdotool', 'search', '--sync', '--onlyvisible',
      '--limit', '1', '--name', quotedTitle], { encoding: 'utf8' }).trim()
    const keys = (...args) => execFileSync('xdotool', args, { timeout: 3000 })
    keys('windowfocus', '--sync', windowId)
    await pause(250)
    keys('key', '--clearmodifiers', 'ctrl+l')
    await pause(400)
    keys('key', '--clearmodifiers', 'ctrl+a')
    keys('type', '--clearmodifiers', '--delay', '12', '--', file)
    await pause(550)
    const isStillOpen = () => {
      try {
        keys('search', '--onlyvisible', '--name', quotedTitle)
        return true
      } catch (error) {
        if (error.status !== 1) throw error
        return false
      }
    }
    const geometry = execFileSync('xdotool', ['getwindowgeometry', '--shell', windowId], { encoding: 'utf8' })
    const width = Number(/^WIDTH=(\d+)$/m.exec(geometry)?.[1])
    const height = Number(/^HEIGHT=(\d+)$/m.exec(geometry)?.[1])
    assert(width > 200 && height > 150)
    keys('mousemove', '--window', windowId, String(width - 38), String(height - 24))
    keys('click', '1')
    await wait(() => !isStillOpen(), 'native GTK dialog accepted ' + title, 7000)
  }
}

async function connect(label, profile, action, sharedDefault = false, releaseRecentList) {
  const server = net.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  await new Promise(resolve => server.close(resolve))
  const environment = { ...process.env }
  delete environment.ELECTRON_RUN_AS_NODE
  delete environment.ELECTRON_RENDERER_URL
  const flags = sharedDefault ? [] : ['--piano-audit']
  if (!sharedDefault) environment.DDIRORI_PIANO_QA_DATA = profile
  if (process.platform === 'linux') {
    environment.GTK_USE_PORTAL = '0'
    flags.push('--no-sandbox')
  }
  const startupOnly = mode === 'startup'
  const offlineTrial = startupOnly ? environment.STUDIO_QA_OFFLINE_TRIAL : undefined
  const imageCaptureMode = offlineTrial === 'reload' || releaseRecentList ? environment.STUDIO_QA_IMAGE_CAPTURE_MODE : undefined
  assert(!imageCaptureMode || ['parallel', 'hold-decode-confirmation'].includes(imageCaptureMode))
  const imageLifecycle = Boolean(imageCaptureMode && environment.STUDIO_QA_IMAGE_LIFECYCLE === '1')
  assert(!releaseRecentList || (offlineTrial === 'cold' && imageLifecycle && imageCaptureMode === 'hold-decode-confirmation'))
  const cdpOfflineMode = offlineTrial === 'reload' ? environment.STUDIO_QA_CDP_OFFLINE_MODE : undefined
  assert(!cdpOfflineMode || ['enabled', 'disabled'].includes(cdpOfflineMode))
  const reloadCacheMode = offlineTrial === 'reload' ? environment.STUDIO_QA_RELOAD_CACHE_MODE : undefined
  assert(!reloadCacheMode || ['bypass', 'normal'].includes(reloadCacheMode))
  const saveObservation = offlineTrial === 'cold' ? environment.STUDIO_QA_NATIVE_SAVE_OBSERVATION : undefined
  assert(!saveObservation || ['normal', 'hold-first-reply'].includes(saveObservation))
  const forceRosetta = startupOnly && process.env.STUDIO_QA_FORCE_ROSETTA === '1'
  const architectureCrossover = startupOnly && environment.STUDIO_QA_ARCHITECTURE_CROSSOVER === '1'
  const signingComparison = startupOnly ? environment.STUDIO_QA_SIGNING_COMPARISON : undefined
  const expectedArchitecture = forceRosetta ? 'x86_64' : 'arm64'
  const holdCaptureReply = startupOnly && process.env.STUDIO_QA_HOLD_CAPTURE_REPLY === '1'
  const crashRenderer = forceRosetta && process.env.STUDIO_QA_CRASH_RENDERER === '1'
  const startupGate = forceRosetta && environment.STUDIO_QA_LLDB_STARTUP_GATE === '1'
  const firstSampleDebugger = forceRosetta && environment.STUDIO_QA_LLDB_FIRST_SAMPLE === '1'
  const cdpPairMode = forceRosetta || architectureCrossover ? environment.STUDIO_QA_LLDB_CDP_PAIR : undefined
  const measureVisibility = Boolean(cdpPairMode) && environment.STUDIO_QA_MEASURE_VISIBILITY === '1'
  const visibilityReceiver = measureVisibility ? environment.STUDIO_QA_VISIBILITY_RECEIVER : undefined
  assert(!visibilityReceiver || (cdpPairMode === 'control' && ['poll', 'notify'].includes(visibilityReceiver)))
  const pagePaintObservation = visibilityReceiver === 'notify' ? environment.STUDIO_QA_PAGE_PAINT_OBSERVATION : undefined
  assert(!pagePaintObservation || ['renderer', 'lifecycle'].includes(pagePaintObservation))
  assert(!imageCaptureMode || pagePaintObservation === 'lifecycle')
  const reloadTrigger = visibilityReceiver === 'notify'
    ? environment.STUDIO_QA_RELOAD_TRIGGER ?? 'visible'
    : undefined
  assert(!reloadTrigger || ['visible', 'after-paint'].includes(reloadTrigger))
  const visibilityBinding = '__studioQaReportStartScreenVisibility'
  const observeDuringStartup = startupGate || firstSampleDebugger || Boolean(cdpPairMode)
  const chromiumFile = forceRosetta && process.env.STUDIO_QA_CHROMIUM_FILE === '1'
  const chromiumLogging = chromiumFile || (forceRosetta && process.env.STUDIO_QA_CHROMIUM_STDERR === '1')
  const reloadDelayMs = forceRosetta || architectureCrossover ? Number(environment.STUDIO_QA_OFFLINE_RELOAD_DELAY_MS ?? 0) : 0
  const maxReloadDelayMs = visibilityReceiver === 'notify' ? 6000 : 5000
  assert(Number.isInteger(reloadDelayMs) && reloadDelayMs >= 0 && reloadDelayMs <= maxReloadDelayMs)
  if (chromiumFile) {
    flags.push('--enable-logging=file', '--log-file=' + path.join(results, label + '-chromium.log'), '--v=1')
  } else if (chromiumLogging) {
    flags.push('--enable-logging=stderr')
  }
  if (startupGate) flags.push('--wait-for-debugger-children=renderer')
  let targetCrashed = false
  const traceEarly = process.env.STUDIO_QA_TRACE_EARLY === '1'
  const tracePassive = process.env.STUDIO_QA_TRACE_PASSIVE === '1'
  if (forceRosetta || architectureCrossover) assert.equal(process.platform, 'darwin')
  if (!startupOnly) flags.push('--disable-gpu')
  const proxyProbeHost = 'studio-offline-probe.invalid'
  const proxyChecks = { http: 0, https: 0 }
  let offlineProxy
  if (offlineTrial) {
    assert(forceRosetta && ['cold', 'reload'].includes(offlineTrial))
    offlineProxy = http.createServer((request, response) => {
      if (request.url === 'http://' + proxyProbeHost + '/') proxyChecks.http++
      response.writeHead(502, { Connection: 'close' }).end()
    })
    offlineProxy.on('connect', (request, connection) => {
      if (request.url === proxyProbeHost + ':443') proxyChecks.https++
      connection.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n')
    })
    await new Promise(resolve => offlineProxy.listen(0, '127.0.0.1', resolve))
    offlineProxy.unref()
    flags.push('--proxy-server=http://127.0.0.1:' + offlineProxy.address().port, '--proxy-bypass-list=<-loopback>')
  }
  flags.push('--remote-debugging-address=127.0.0.1', '--remote-debugging-port=' + port)
  const startedAt = performance.now()
  const elapsed = () => performance.now() - startedAt
  let timingWritable = startupOnly
  const mark = (phase, info = {}) => {
    if (!timingWritable) return
    try {
      fs.appendFileSync(path.join(results, label + '-timing.jsonl'),
        JSON.stringify({ phase, ms: elapsed(), ...info }) + '\n')
    } catch (error) {
      timingWritable = false
      console.error('Could not write startup timing:', error.message)
    }
  }
  const selectArchitecture = forceRosetta || architectureCrossover
  const launch = selectArchitecture ? '/usr/bin/arch' : executable
  const diagnosticApp = forceRosetta && environment.STUDIO_QA_DIAGNOSTIC_APP
  const args = selectArchitecture
    ? ['-' + expectedArchitecture, executable, ...(diagnosticApp ? [diagnosticApp] : []), ...flags]
    : flags
  const child = spawn(launch, args, { env: environment, stdio: ['ignore', 'pipe', 'pipe'] })
  const reloadTrace = startupOnly && process.platform === 'darwin' && process.env.STUDIO_QA_TRACE_RELOAD === '1'
    ? createReloadTrace(path.join(results, label + '-reload.jsonl'), child.pid, elapsed,
      architectureCrossover || signingComparison ? environment.STUDIO_QA_ARCH_PROBE : undefined)
    : undefined
  const log = fs.createWriteStream(path.join(results, label + '-process.log'))
  child.stdout.pipe(log, { end: false })
  child.stderr.pipe(log, { end: false })
  const exited = new Promise(resolve => {
    child.once('error', error => resolve({ error: String(error) }))
    child.once('exit', (code, signal) => resolve({ code, signal }))
  })
  let socket, id = 0
  const pending = new Map()
  const startup = { stage: 'renderer target' }
  const location = 'http://127.0.0.1:' + port
  const cdpTimeoutMs = 15000
  let captureId
  let targetId
  let initialDocument
  let reloadSent = false
  let newDocumentPaint
  let resolveVisibility
  let resolvePaint
  const visibilityReady = visibilityReceiver === 'notify'
    ? new Promise(resolve => { resolveVisibility = resolve })
    : undefined
  const paintReady = reloadTrigger === 'after-paint' ? new Promise(resolve => { resolvePaint = resolve }) : undefined
  const call = (method, params = {}, timeoutMs = cdpTimeoutMs, holdSaveUiReply = false) => new Promise((resolve, reject) => {
    const token = ++id
    const trackCapture = startupOnly && method === 'Page.captureScreenshot'
    if (trackCapture) {
      captureId = token
      mark('capture-request', { requestId: token, timeoutMs })
    }
    const timeout = setTimeout(() => {
      pending.delete(token)
      reloadTrace?.wire('timeout', token, method)
      if (trackCapture) mark('capture-timeout', { requestId: token, timeoutMs })
      reject(Error('CDP timed out: ' + method))
    }, timeoutMs)
    pending.set(token, message => {
      reloadTrace?.wire('reply', token, method, !message.error)
      if (holdSaveUiReply && !message.error) {
        mark('native-save-ui-reply-held', { requestId: token })
        return
      }
      clearTimeout(timeout)
      if (message.error) reject(Error(JSON.stringify(message.error)))
      else resolve(message.result)
    })
    const traceParams = method === 'Page.reload' ? { ignoreCache: params.ignoreCache }
      : method === 'Network.emulateNetworkConditionsByRule' ? { offline: params.offline } : undefined
    reloadTrace?.wire('send', token, method, undefined, traceParams)
    socket.send(JSON.stringify({ id: token, method, params }))
  })
  const evaluate = async (fn, value, timeoutMs, holdSaveUiReply) => {
    const response = await call('Runtime.evaluate', {
      expression: '(' + fn.toString() + ')(' + (JSON.stringify(value) ?? '') + ')',
      awaitPromise: true, returnByValue: true, userGesture: true
    }, timeoutMs, holdSaveUiReply)
    if (response.exceptionDetails) throw Error(JSON.stringify(response.exceptionDetails))
    return response.result.value
  }
  const installVisibilityProbe = async () => {
    const observation = await evaluate(observeStartScreen, visibilityReceiver ? visibilityBinding : undefined)
    mark('start-screen-observer-installed', { unixMs: Date.now(), observation })
  }
  const prepareOfflineMarker = () => call('Page.addScriptToEvaluateOnNewDocument',
    { source: 'globalThis.__studioQaOfflineReload = true' })
  const waitForDebugger = async timeout => {
    startup.stage = 'renderer LLDB attach'
    const ready = environment.STUDIO_QA_DEBUG_READY
    await wait(() => {
      if (fs.existsSync(ready + '.failed')) throw Error('Rosetta LLDB exited before it was ready')
      return fs.existsSync(ready)
    }, 'Rosetta LLDB ready', timeout)
    mark('renderer-debugger-ready', { unixMs: Date.now() })
  }
  const requestDebugger = () => {
    assert(environment.STUDIO_QA_DEBUG_READY)
    mark('renderer-debugger-requested', { unixMs: Date.now() })
    fs.writeFileSync(environment.STUDIO_QA_DEBUG_READY + '.request', '')
  }
  const beginReloadTrace = async () => {
    if (!observeDuringStartup) reloadTrace.start(targetId)
    if (!tracePassive) {
      await Promise.allSettled([
        call('Page.setLifecycleEventsEnabled', { enabled: true }),
        call('Runtime.enable'),
        call('Inspector.enable'),
      ])
    }
    if (!observeDuringStartup) await reloadTrace.watch()
  }
  const state = (timeoutMs, holdSaveUiReply) => evaluate(() => ({
    startup: Boolean(document.querySelector('.start-screen')),
    title: document.querySelector('.studio-document h1')?.textContent ?? '',
    unsaved: document.querySelector('.studio-document__state')?.textContent ?? '',
    status: document.querySelector('.editor-status')?.textContent ?? '',
    startupFeedback: document.querySelector('.studio-start__feedback')?.textContent ?? '',
    recent: document.querySelector('.recent-files__list')?.textContent ?? '',
    selected: [...document.querySelectorAll('.notation-event.is-selected')].map(event => event.dataset.eventId)
  }), undefined, timeoutMs, holdSaveUiReply)
  const probe = async (phase, timeoutMs, request) => {
    const started = performance.now()
    let result
    try {
      result = { ok: true, value: await request(timeoutMs) }
    } catch (error) {
      result = { ok: false, error: String(error) }
    }
    result.timeoutMs = timeoutMs
    result.durationMs = performance.now() - started
    mark(phase, result)
    return result
  }
  const screenshot = async name => {
    const frame = await call('Page.captureScreenshot')
    const png = Buffer.from(frame.data, 'base64')
    fs.writeFileSync(path.join(results, label + '-' + name + '.png'), png)
    mark('capture-saved', { requestId: captureId, bytes: png.length, name })
  }
  let report
  let failure
  try {
    mark('launch', { pid: child.pid, forceRosetta, holdCaptureReply, chromiumLogging, chromiumFile,
      traceEarly, tracePassive, startupGate, firstSampleDebugger, cdpPairMode, measureVisibility, visibilityReceiver,
      reloadDelayMs, reloadTrigger, pagePaintObservation, architectureCrossover, signingComparison,
      offlineTrial, offlineProxyAtLaunch: Boolean(offlineProxy), saveObservation, imageCaptureMode, imageLifecycle,
      recentListHeld: Boolean(releaseRecentList) })
    if (observeDuringStartup) {
      assert(reloadTrace && traceEarly)
      reloadTrace.start(null)
      await reloadTrace.watch()
      if (startupGate || firstSampleDebugger) {
        requestDebugger()
        if (startupGate) await waitForDebugger(170000)
      }
    }
    const target = await wait(async () => {
      try {
        const targets = await (await fetch(location + '/json/list', { signal: AbortSignal.timeout(1500) })).json()
        return targets.find(item => item.type === 'page' && item.url.includes('app.asar'))
      } catch {
        return undefined
      }
    }, 'packaged renderer', startupOnly ? 120000 : 30000)
    targetId = target.id
    const rendererTargetMs = Math.round(elapsed())
    mark('renderer-target')
    Object.assign(startup, { stage: 'DevTools setup', rendererTargetMs })
    const mainPath = fileURLToPath(target.url)
    const asar = mainPath.slice(0, mainPath.indexOf('app.asar') + 'app.asar'.length)
    const appAsarSha256 = hash(asar)
    if (expectedAsar) assert.equal(appAsarSha256, expectedAsar)
    if (startupOnly && process.env.STUDIO_QA_ARCH_PROBE) {
      const architecture = execFileSync(process.env.STUDIO_QA_ARCH_PROBE, [String(child.pid)], {
        encoding: 'utf8', timeout: 5000
      }).trim()
      mark('app-process-architecture', { pid: child.pid, architecture })
      assert.equal(architecture, expectedArchitecture)
    }
    const mountType = process.env.STUDIO_QA_DELIVERY_MODE === 'appimage-fuse'
      ? execFileSync('findmnt', ['-n', '-o', 'FSTYPE', '--target', asar], { encoding: 'utf8' }).trim()
      : null
    if (mountType !== null) assert.match(mountType, /^fuse(?:\.|$)/)
    socket = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true })
      socket.addEventListener('error', reject, { once: true })
    })
    socket.addEventListener('close', ({ code }) => reloadTrace?.closed(code))
    mark('devtools-connected')
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data)
      reloadTrace?.event(message.method, message.params)
      if (imageCaptureMode && reloadSent && !newDocumentPaint && message.method === 'Page.lifecycleEvent') {
        const { name, frameId, loaderId, timestamp } = message.params
        if (name === 'firstContentfulPaint' && frameId === initialDocument.id &&
            loaderId && loaderId !== initialDocument.loaderId) {
          newDocumentPaint = { frameId, loaderId, timestamp, receivedAtMs: elapsed() }
          mark('new-document-first-contentful-paint', newDocumentPaint)
        }
      }
      if (visibilityReceiver && message.method === 'Runtime.bindingCalled' && message.params.name === visibilityBinding) {
        const notification = readVisibilityNotification(message.params.payload)
        if (notification) {
          const unixMs = Date.now()
          const receivedAtMs = elapsed()
          mark('renderer-visibility-notification', { unixMs, receivedAtMs, ...notification })
          const receipt = { ...notification, receivedAtMs }
          if (notification.kind === 'visible') resolveVisibility?.(receipt)
          if (notification.kind === 'first-contentful-paint') resolvePaint?.(receipt)
        }
      }
      if (message.method === 'Inspector.targetCrashed') targetCrashed = true
      if (message.method === 'Page.javascriptDialogOpening') {
        call('Page.handleJavaScriptDialog', { accept: true }).catch(error => log.write(String(error) + '\n'))
      }
      const handle = pending.get(message.id)
      if (!handle && startupOnly && captureId !== undefined && message.id === captureId) {
        mark('capture-late-reply', { requestId: captureId, ok: !message.error })
      }
      if (handle) {
        if (startupOnly && message.id === captureId) {
          mark('capture-reply', { requestId: captureId, ok: !message.error })
          if (holdCaptureReply && !message.error) {
            mark('capture-reply-held', { requestId: captureId })
            return
          }
        }
        pending.delete(message.id)
        handle(message)
      }
    })
    await call('Page.enable')
    if (pagePaintObservation) {
      startup.stage = 'initial document identity'
      if (pagePaintObservation === 'lifecycle') {
        await call('Page.setLifecycleEventsEnabled', { enabled: true })
      }
      const frame = await wait(async remaining => {
        const { frameTree } = await call('Page.getFrameTree', {}, remaining)
        return frameTree.frame.url.includes('app.asar') && frameTree.frame
      }, 'committed Studio document', 15000)
      assert(frame.id && frame.loaderId)
      initialDocument = frame
      mark('initial-document', { frameId: frame.id, loaderId: frame.loaderId })
      startup.stage = 'DevTools setup'
    }
    if (cdpPairMode) {
      mark('first-page-enabled', { unixMs: Date.now() })
      if (cdpPairMode === 'after-page-enable') requestDebugger()
    }
    if (measureVisibility && !visibilityReceiver) {
      startup.stage = 'install initial screen observer'
      await installVisibilityProbe()
      startup.stage = 'DevTools setup'
    }
    await call('Network.enable')
    if (offlineProxy) {
      startup.stage = 'offline proxy verification'
      const checkProxy = async scheme => {
        const { resource } = await call('Network.loadNetworkResource', {
          frameId: initialDocument.id, url: scheme + '://' + proxyProbeHost + '/',
          options: { disableCache: true, includeCredentials: false }
        })
        if (resource.stream) await call('IO.close', { handle: resource.stream })
        return { success: resource.success, status: resource.httpStatusCode, error: resource.netErrorName }
      }
      const httpProof = await checkProxy('http')
      const httpsProof = await checkProxy('https')
      mark('offline-proxy-verified', { ...proxyChecks, httpProof, httpsProof })
      assert(proxyChecks.http >= 1 && proxyChecks.https >= 1)
      assert.equal(httpProof.status, 502)
      assert.equal(httpsProof.success, false)
    }
    const emulateOffline = cdpOfflineMode !== 'disabled'
    if (emulateOffline) {
      await call('Network.emulateNetworkConditionsByRule', {
        offline: true,
        matchedNetworkConditions: [{ urlPattern: '', latency: 0, downloadThroughput: -1, uploadThroughput: -1 }]
      })
    }
    if (cdpOfflineMode) mark('cdp-offline-mode', { enabled: emulateOffline })
    if (reloadTrace && traceEarly) await beginReloadTrace()
    if (visibilityReceiver) {
      startup.stage = 'prepare visibility notification and offline reload'
      await prepareOfflineMarker()
      await call('Runtime.enable')
      await call('Runtime.addBinding', { name: visibilityBinding })
      mark('visibility-notification-ready')
    }
    startup.stage = 'initial start screen'
    const pollStartScreen = () => wait(remaining => evaluate(({ requireVisible, collectPaint, measureVisibility }) => {
      const actions = document.querySelector('.start-actions')
      const visible = requireVisible ? actions?.checkVisibility() : Boolean(actions)
      if (!visible || !collectPaint) return visible
      const fcp = performance.getEntriesByName('first-contentful-paint')[0]
      const observation = globalThis.__studioQaStartScreenVisibility
      if (measureVisibility && !observation?.visibleOnInstall && !observation?.visibleInFrameAtUnixMs) return false
      return fcp && { firstContentfulPaintUnixMs: performance.timeOrigin + fcp.startTime,
        ...(measureVisibility ? { observation } : {}) }
    }, { requireVisible: startupOnly, collectPaint: observeDuringStartup, measureVisibility }, startupOnly ? remaining : undefined),
    'Studio start screen', startupOnly ? 45000 : undefined)
    let startScreen, initialPaint
    if (visibilityReceiver === 'notify') {
      let timer
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('Timed out: Studio start screen notification')), 45000)
      })
      try {
        const observations = paintReady ? Promise.all([visibilityReady, paintReady]) : visibilityReady.then(visible => [visible])
        const [visible, paint] = await Promise.race([
          observations, installVisibilityProbe().then(() => observations), timeout,
        ])
        startScreen = visible
        initialPaint = paint
      } finally {
        clearTimeout(timer)
      }
    } else {
      if (visibilityReceiver) await installVisibilityProbe()
      startScreen = await pollStartScreen()
    }
    const visibleAt = elapsed()
    const startScreenMs = Math.round(visibleAt)
    const visibleAtUnixMs = Date.now()
    const anchor = initialPaint
      ? paintReloadAnchor(startScreen.receivedAtMs, initialPaint.receivedAtMs, visibleAt)
      : startScreenReloadAnchor(measureVisibility ? startScreen.observation : undefined, visibleAtUnixMs)
    mark('start-screen-visible', { unixMs: visibleAtUnixMs,
      ...(observeDuringStartup ? {
        firstContentfulPaintUnixMs: initialPaint?.firstContentfulPaintUnixMs ?? startScreen.firstContentfulPaintUnixMs,
      } : {}),
      ...(measureVisibility ? { observation: startScreen.observation } : {}) })
    if (forceRosetta && environment.STUDIO_QA_DEBUG_READY && !observeDuringStartup) {
      requestDebugger()
      await waitForDebugger(environment.STUDIO_QA_LLDB_DIRECT === '1' ? 110000 : 75000)
    }
    Object.assign(startup, { stage: 'offline reload', startScreenMs })
    let offlineStartScreen
    if (startupOnly) {
      if (reloadTrace && !traceEarly) await beginReloadTrace()
      if (offlineTrial !== 'cold') {
        // Reload after enabling offline mode so the screenshot covers a full offline document load.
        if (!visibilityReceiver) await prepareOfflineMarker()
        if (reloadDelayMs) {
          const deadline = visibleAt - anchor.observationLagMs + reloadDelayMs
          const preparationMs = elapsed() - visibleAt
          // Both trace timings use the same request deadline on the driver's monotonic clock.
          while (elapsed() < deadline) await pause(Math.ceil(deadline - elapsed()))
          mark('offline-reload-scheduled', { targetDelayMs: reloadDelayMs, preparationMs,
            ...(measureVisibility ? { anchor: anchor.source, observationLagMs: anchor.observationLagMs } : {}) })
        }
        mark('offline-reload-request', { unixMs: Date.now() })
        reloadSent = true
        await call('Page.reload', { ignoreCache: reloadCacheMode !== 'normal' })
        mark('offline-reload-acknowledged')
      }
      startup.stage = 'offline image decode and visibility'
      const recordedStates = new Set()
      let captureSettled = false
      let captureOk = false
      let readyBeforeCapture
      let lastImageSample
      let lastImageKey
      let firstPostCaptureSample = true
      const holdDecodeConfirmation = imageCaptureMode === 'hold-decode-confirmation'
      if (holdDecodeConfirmation) mark('image-decode-confirmation-gated')
      const independentCapture = imageCaptureMode && probe('new-document-capture', 45000, async timeoutMs => {
        if (releaseRecentList) {
          const image = await wait(() => readyBeforeCapture, 'initial document decoded image', timeoutMs)
          const { frameTree } = await call('Page.getFrameTree')
          assert.equal(frameTree.frame.id, initialDocument.id)
          assert.equal(frameTree.frame.loaderId, initialDocument.loaderId)
          const document = { frameId: initialDocument.id, loaderId: initialDocument.loaderId,
            lifecycle: image.lifecycle }
          mark('before-recent-list-capture-request', document)
          await screenshot('before-recents')
          return document
        }
        const paint = await wait(() => newDocumentPaint, 'new document first contentful paint', timeoutMs)
        mark('new-document-capture-request', paint)
        await screenshot('new-document')
        return paint
      }).then(async outcome => {
        const release = releaseRecentList && await probe('recent-list-released', 15000, releaseRecentList)
        captureSettled = true
        captureOk = outcome.ok && (!releaseRecentList || (release.ok && release.value.regularFile))
        if (imageLifecycle) mark('image-capture-settled', { ok: outcome.ok })
        if (imageLifecycle && holdDecodeConfirmation) {
          mark('image-decode-confirmation-released', { lastImageSample })
        }
        return outcome
      })
      try {
        offlineStartScreen = await wait(async remaining => {
          try {
            const requestedAtMs = elapsed()
            const captureSettledAtRequest = captureSettled
            const observed = await evaluate(checkOfflineStartImage,
              { requireReload: offlineTrial !== 'cold', observeElement: Boolean(imageCaptureMode),
                observeLifecycle: imageLifecycle, recentFileName: imageLifecycle ? offlineFixtureName : undefined }, remaining)
            if (imageLifecycle) {
              lastImageSample = { requestedAtMs, captureSettledAtRequest, observed }
              const key = JSON.stringify(observed)
              if (key !== lastImageKey) {
                mark('image-lifecycle-sample', lastImageSample)
                lastImageKey = key
              }
              if (captureSettledAtRequest && firstPostCaptureSample) {
                mark('image-post-capture-observation', lastImageSample)
                firstPostCaptureSample = false
              }
            }
            // Keep actual renderer replies independently of a still-pending image decode.
            const imageState = imageCaptureMode ? JSON.stringify(observed) : observed.state
            if (!recordedStates.has(imageState)) {
              recordedStates.add(imageState)
              mark('offline-image-' + observed.state, { element: observed.element })
            }
            if (observed.error) throw Error('Offline start-screen image decode failed: ' + observed.error)
            if (holdDecodeConfirmation && !(imageLifecycle ? captureSettledAtRequest : captureSettled)) {
              if (imageLifecycle && !captureSettled && observed.image) readyBeforeCapture = observed
              return null
            }
            if (imageLifecycle && holdDecodeConfirmation && !observed.image) {
              const earlierImage = previouslyVisibleStartImage(readyBeforeCapture, observed, captureOk)
              if (earlierImage) {
                mark('offline-image-confirmed-before-recent-file', {
                  before: readyBeforeCapture.lifecycle, current: observed.lifecycle,
                })
                return earlierImage
              }
            }
            if (releaseRecentList) return null
            return observed.image
          } catch (error) {
            if (/Execution context was destroyed|Cannot find context/.test(error.message)) return null
            throw error
          }
        }, 'decoded Bach illustration on the offline Studio start screen', 45000)
        mark('offline-image-decoded', offlineStartScreen)
      } finally {
        if (independentCapture) await independentCapture
        if (imageLifecycle && lastImageSample) mark('image-lifecycle-last-sample', lastImageSample)
      }
      if (crashRenderer) {
        startup.stage = 'controlled renderer crash'
        mark('controlled-renderer-crash')
        void call('Page.crash', {}, 12000).catch(error => mark('controlled-crash-command', { error: String(error) }))
        await wait(() => targetCrashed, 'controlled renderer crash notification', 15000)
        throw Error('Controlled renderer crash observed')
      }
    }
    const click = value => wait(() => evaluate(label => {
      const element = [...document.querySelectorAll('button, [role=button], [role=menuitem]')].find(node =>
        node.checkVisibility() && !node.disabled && !node.closest('[inert]') &&
        (node.getAttribute('aria-label') === label || node.textContent.trim() === label))
      if (!element) return false
      element.click()
      return true
    }, value), value)
    const status = text => wait(async () => {
      const current = await state()
      return current.status.includes(text) && current
    }, text)
    const menu = async label => { await click('파일'); await click(label) }
    const observeNativeSave = async (file, originalSha256) => {
      await click('파일')
      const requestedAtMs = elapsed()
      mark('native-save-request', { requestedAtMs })
      const disk = wait(() => {
        const bytes = fs.readFileSync(file)
        const sha256 = createHash('sha256').update(bytes).digest('hex')
        if (sha256 === originalSha256) return false
        const observedAtMs = elapsed()
        fs.writeFileSync(path.join(results, 'offline-saved.chromatics'), bytes)
        mark('native-save-disk-observed', { sha256, observedAtMs })
        return { sha256, observedAtMs, modifiedAtUnixMs: fs.statSync(file).mtimeMs }
      }, 'Native bytes to change after save request', 45000)
      const dispatch = click('프로젝트 저장')
      const uiTimeouts = []
      const ui = Promise.allSettled([dispatch]).then(() => {
        let attempt = 0
        return wait(async remaining => {
          attempt++
          let current
          try {
            current = await state(Math.min(cdpTimeoutMs, remaining),
              saveObservation === 'hold-first-reply' && attempt === 1)
          } catch (error) {
            if (error.message !== 'CDP timed out: Runtime.evaluate') throw error
            const timeout = { attempt, observedAtMs: elapsed(), error: error.message }
            uiTimeouts.push(timeout)
            mark('native-save-ui-timeout', timeout)
            return false
          }
          if (current.unsaved !== '변경 없음' || !current.status.includes(path.basename(file) + '에 저장했습니다')) return false
          const observedAtMs = elapsed()
          mark('native-save-ui-observed', { attempt, observedAtMs })
          return { attempt, observedAtMs, status: current.status, unsaved: current.unsaved }
        }, 'Native save completion UI', 45000)
      })
      const settled = await Promise.allSettled([dispatch, disk, ui])
      const [dispatchResult, diskResult, uiResult] = settled.map(result => result.status === 'fulfilled'
        ? { ok: true, ...result.value } : { ok: false, error: String(result.reason) })
      fs.writeFileSync(path.join(results, 'native-save-observation.json'), JSON.stringify({
        mode: saveObservation, requestedAtMs, originalSha256, uiTimeouts,
        dispatch: dispatchResult, disk: diskResult, ui: uiResult,
      }, null, 2))
      if (!diskResult.ok || !uiResult.ok) throw Error('Native save evidence incomplete')
      return diskResult.sha256
    }
    const chooser = async (clickAction, title, file) => {
      await clickAction()
      await dialog(title, file)
    }
    const open = async file => {
      if (!(await state()).startup) await menu('파일 작업 열기')
      await chooser(() => click('프로젝트 열기'), '띠로리 Studio 프로젝트 열기', file)
      return status(path.basename(file) + '을 열었습니다')
    }
    const importMxl = async file => {
      await menu('파일 작업 열기')
      await chooser(() => click('MusicXML 가져오기'), 'MusicXML 가져오기', file)
      return status(path.basename(file) + '을 가져왔습니다')
    }
    const save = async file => {
      await chooser(() => menu('프로젝트 다른 이름으로 저장'), '띠로리 Studio 프로젝트 저장', file)
      return status(path.basename(file) + '에 저장했습니다')
    }
    const edit = async originalPitch => {
      await evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'ArrowUp', code: 'ArrowUp', bubbles: true
      })))
      const current = await status('1회 수정')
      assert(current.unsaved.includes('저장하지 않은 변경') && current.selected.length)
      const recovery = path.join(profile, 'autosave', 'recovery.json')
      const snapshot = await wait(() => {
        if (!fs.existsSync(recovery)) return false
        const entry = read(recovery)
        return JSON.stringify(pitch(entry.score)) !== JSON.stringify(originalPitch) && entry
      }, 'edited score in the on-disk recovery file')
      assert.equal(snapshot.metadata.version, version)
      return { recovery, snapshot }
    }
    const exportMxl = async file => {
      await menu('내보내기 설정')
      await chooser(() => click('MusicXML 내보내기'), 'MusicXML 내보내기', file)
      return status(path.basename(file) + '로 MusicXML을 내보냈습니다')
    }
    startup.stage = 'start-screen screenshot'
    const stage = phase => { startup.stage = phase; mark(phase) }
    const details = await action({ state, click, menu, open, save, status, screenshot, edit, exportMxl, importMxl,
      stage, observeNativeSave })
    if (offlineTrial) {
      const { frameTree } = await call('Page.getFrameTree')
      mark('offline-completed-document', { frameId: frameTree.frame.id, loaderId: frameTree.frame.loaderId })
    }
    report = { executable, packagePath: asar, appAsarSha256, expectedAppVersion: version, profile, sharedDefault, platform: process.platform,
      arch: process.arch, mountType, deliveryMode: process.env.STUDIO_QA_DELIVERY_MODE ?? null, details }
    if (startupOnly) Object.assign(report, { forceRosetta, rendererTargetMs, startScreenMs, offlineStartScreen })
  } catch (error) {
    failure = error
    const failedAtMs = elapsed()
    mark('failure', { error: String(error), stage: startup.stage })
    let health
    let latest
    if (startupOnly) {
      const socketStateAtFailure = socket?.readyState ?? null
      const [browser, target, renderer] = await Promise.all([
        probe('browser-health', 2000, async timeoutMs => {
          const response = await fetch(location + '/json/version', { signal: AbortSignal.timeout(timeoutMs) })
          if (!response.ok) throw Error('DevTools HTTP ' + response.status)
          const payload = await response.json()
          return { status: response.status, product: payload.Browser }
        }),
        probe('target-health', 2000, async timeoutMs => {
          const response = await fetch(location + '/json/list', { signal: AbortSignal.timeout(timeoutMs) })
          if (!response.ok) throw Error('DevTools target HTTP ' + response.status)
          const pages = (await response.json()).filter(item => item.type === 'page')
          return { pageCount: pages.length, sameTargetPresent: pages.some(page => page.id === targetId) }
        }),
        probe('renderer-health', cdpTimeoutMs, timeoutMs => {
          if (socket?.readyState !== WebSocket.OPEN) throw Error('DevTools socket is not open')
          return state(timeoutMs)
        })
      ])
      health = { browser, target, renderer, socketStateAtFailure }
      latest = renderer.ok ? renderer.value : null
    } else {
      latest = socket?.readyState === WebSocket.OPEN ? await state().catch(() => null) : null
    }
    fs.writeFileSync(path.join(results, label + '-failure.json'), JSON.stringify({
      error: String(error), latest, ...(startupOnly && { startup, failedAtMs, health, elapsedMs: elapsed() })
    }, null, 2))
    if (process.platform === 'linux') {
      try {
        execFileSync('xwd', ['-root', '-silent', '-out', path.join(results, label + '-desktop.xwd')], { timeout: 2500 })
      } catch (captureError) { log.write(String(captureError) + '\n') }
    }
  } finally {
    await reloadTrace?.finish(failure ? 'failure' : 'success')
    const simulateInterruptedSession = mode === 'prepare' && process.platform === 'win32' && !failure
    if (simulateInterruptedSession) {
      // The auto-saved bytes have already been read and copied. Stop our old
      // process to simulate a session interrupted before the installer runs.
      assert.equal(child.exitCode, null)
      execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { timeout: 5000, windowsHide: true })
    } else if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ id: ++id, method: 'Browser.close' }))
    }
    const closed = await Promise.race([exited, pause(10000).then(() => undefined)])
    socket?.close()
    offlineProxy?.close()
    if (!closed) {
      if (process.platform === 'win32') {
        spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }).unref()
      } else child.kill()
    }
    log.end()
    if (!failure) {
      if (simulateInterruptedSession) assert(closed && 'code' in closed, 'interrupted app process must exit')
      else assert.deepEqual(closed, { code: 0, signal: null }, 'packaged executable should exit normally')
      fs.writeFileSync(path.join(results, label + '.json'), JSON.stringify({ ...report, exit: closed,
        exitKind: simulateInterruptedSession ? 'interrupted-after-autosave' : 'normal' }, null, 2))
    }
  }
  if (failure) throw failure
  return report.details
}

const sourceFor = key => path.join(files, 'source-' + key + '.chromatics')
const copyFor = label => path.join(files, label + '.chromatics')
const profileFor = key => key === 'v3' && process.platform === 'win32'
  ? path.join(process.env.APPDATA, 'in-C') : path.join(work, 'profile-' + key)

function checkCopy(copy, snapshot, key) {
  const project = read(copy)
  assert.equal(project.version, key === 'v3' ? 3 : 2)
  assert.deepEqual(pitch(project.score), pitch(snapshot.score))
  if (key === 'v3') assert.equal(project.score.hairpins[0].endTime.tick, 20160)
  return { savedSha256: hash(copy), savedVersion: project.version, savedPitch: pitch(project.score),
    endTick: project.score.hairpins?.[0]?.endTime?.tick ?? null }
}

async function main() {
  if (mode === 'startup') {
    const profile = path.join(work, 'profile-startup')
    const offlineTrial = process.env.STUDIO_QA_OFFLINE_TRIAL
    const recentTransition = process.env.STUDIO_QA_RECENT_IMAGE_TRANSITION === '1'
    const fileName = offlineFixtureName
    const source = path.join(files, fileName)
    let releaseRecentList
    if (offlineTrial) {
      fs.mkdirSync(profile)
      fs.copyFileSync(fixture.v2, source, fs.constants.COPYFILE_EXCL)
      const recentPath = path.join(profile, 'recent-musicxml.json')
      const recents = JSON.stringify([
        { fileName, filePath: source, openedAt: '2026-11-28T00:00:00.000Z', format: 'native' }
      ])
      if (recentTransition) releaseRecentList = prepareRecentFileGate(recentPath, recents)
      else fs.writeFileSync(recentPath, recents)
      fs.copyFileSync(source, path.join(results, fileName))
    }
    await connect('startup', profile, async qa => {
      const current = offlineTrial ? await wait(async remaining => {
        const first = await qa.state(remaining)
        return first.recent.includes(fileName) && first
      }, 'offline recent project on the start screen', 30000) : await qa.state()
      assert(current.startup)
      await qa.screenshot('start-screen')
      const details = { startScreen: current.startup, emptyRecents: !current.recent.trim(), userDataIsolated: true }
      if (offlineTrial) {
        const original = hash(source)
        const { score } = read(source)
        qa.stage('offline recent Native open')
        await qa.click(fileName)
        const opened = await qa.status(fileName + '을 열었습니다')
        assert(!opened.startup && opened.title.includes(score.title))
        if (recentTransition) {
          assert.equal(hash(source), original)
          await qa.screenshot('opened')
          return { ...details, offlineTrial, nativeOpened: true, title: opened.title, sourceSha256: original }
        }
        qa.stage('offline Native pitch edit')
        const { recovery, snapshot } = await qa.edit(pitch(score))
        assert.equal(hash(source), original)
        fs.copyFileSync(recovery, path.join(results, 'offline-recovery.json'))
        const recoverySha256 = hash(recovery)
        await qa.screenshot('edited')
        qa.stage('offline Native save')
        let savedSha256
        if (process.env.STUDIO_QA_NATIVE_SAVE_OBSERVATION) {
          savedSha256 = await qa.observeNativeSave(source, original)
        } else {
          await qa.menu('프로젝트 저장')
          await qa.status(fileName + '에 저장했습니다')
          fs.copyFileSync(source, path.join(results, 'offline-saved.chromatics'))
          savedSha256 = hash(source)
        }
        assert.deepEqual(pitch(read(source).score), pitch(snapshot.score))
        Object.assign(details, { offlineTrial, nativeOpened: true, title: opened.title,
          sourceSha256: original, recoverySha256, savedSha256,
          originalPitch: pitch(score), editedPitch: pitch(snapshot.score) })
      } else assert(details.emptyRecents)
      return details
    }, false, releaseRecentList)
    return
  }
  if (mode === 'previous-read') {
    for (const key of ['v2', 'v3']) {
      const source = copyFor('recovered-' + key)
      const original = hash(source)
      const expected = read(source)
      const profile = path.join(work, 'profile-previous-' + key)
      await connect('previous-read-' + key, profile, async qa => {
        await qa.open(source)
        const copy = copyFor('alpha46-roundtrip-' + key)
        await qa.save(copy)
        const saved = checkCopy(copy, expected, key)
        const actual = read(copy)
        assert.deepEqual(actual.score.hairpins, expected.score.hairpins)
        assert.equal(hash(source), original)
        await qa.open(copy)
        await qa.screenshot('roundtrip')
        return { original, reopened: true, ...saved }
      })
    }
    return
  }
  if (mode === 'portable-default') {
    assert.equal(process.platform, 'win32')
    const profile = profileFor('v3')
    const recovered = copyFor('recovered-v3')
    const saved = hash(recovered)
    await connect('portable-default', profile, async qa => {
      await wait(async () => (await qa.state()).recent.includes(path.basename(recovered)),
        'installed recent file in portable default profile')
      assert(!fs.existsSync(path.join(profile, 'autosave', 'recovery.json')))
      await qa.screenshot('recent')
      await qa.open(recovered)
      assert.equal(hash(recovered), saved)
      return { recentFromInstalled: true, reopened: true, installedFile: path.basename(recovered), sha256: saved }
    }, true)
    return
  }
  if (mode === 'prepare' || mode === 'recover') {
    for (const key of ['v2', 'v3']) {
      const profile = profileFor(key)
      const sharedDefault = process.platform === 'win32' && key === 'v3'
      const source = sourceFor(key)
      if (mode === 'prepare') {
        fs.copyFileSync(fixture[key], source, fs.constants.COPYFILE_EXCL)
        await connect('published-' + key, profile, async qa => {
          assert(!(await qa.state()).recent.trim(), 'published run must start with an empty recent list')
          await qa.open(source)
          const original = hash(source)
          const { recovery, snapshot } = await qa.edit(pitch(read(source).score))
          const recent = path.join(profile, 'recent-musicxml.json')
          assert(read(recent).some(item => item.filePath === source && item.format === 'native'))
          assert.equal(hash(source), original)
          await qa.screenshot('unsaved')
          fs.copyFileSync(recovery, path.join(files, 'before-' + key + '.json'))
          return { original, recovery: hash(recovery), recent: hash(recent),
            autosaveVersion: snapshot.metadata.version, editedPitch: pitch(snapshot.score) }
        }, sharedDefault)
      } else {
        const old = read(path.join(results, 'published-' + key + '.json')).details
        const recovery = path.join(profile, 'autosave', 'recovery.json')
        assert.equal(hash(recovery), old.recovery)
        assert.equal(hash(path.join(profile, 'recent-musicxml.json')), old.recent)
        await connect('installed-recovered-' + key, profile, async qa => {
          await wait(async () => (await qa.state()).recent.includes(path.basename(source)), 'previous recent file')
          assert.equal(hash(recovery), old.recovery)
          await qa.screenshot('startup-recovery')
          await qa.click('복구본 열기')
          await qa.status('프로젝트 복구본을 열었습니다')
          const rewritten = await wait(() => {
            if (!fs.existsSync(recovery)) return false
            const entry = read(recovery)
            return entry.metadata.version === version && entry
          }, 'rewritten recovery has the candidate application version')
          assert.deepEqual(pitch(rewritten.score), old.editedPitch)
          fs.copyFileSync(recovery, path.join(files, 'after-' + key + '.json'))
          const afterRecoveryHash = hash(recovery)
          assert.notEqual(afterRecoveryHash, old.recovery)
          const copy = copyFor('recovered-' + key)
          await qa.save(copy)
          const snapshot = read(path.join(files, 'before-' + key + '.json'))
          assert.equal(hash(source), old.original)
          assert(!fs.existsSync(recovery))
          const saved = checkCopy(copy, snapshot, key)
          await qa.open(copy)
          await qa.screenshot('reopened')
          return { original: hash(source), beforeRecovery: old.recovery, afterRecovery: afterRecoveryHash,
            autosaveVersion: rewritten.metadata.version, recentRecovered: true, reopened: true, ...saved }
        }, sharedDefault)
      }
    }
    return
  }

  const profile = process.platform === 'linux' && process.env.XDG_CONFIG_HOME
    ? path.join(process.env.XDG_CONFIG_HOME, 'in-C') : path.join(work, 'profile-' + mode)
  const source = sourceFor('v3')
  fs.copyFileSync(fixture.v3, source, fs.constants.COPYFILE_EXCL)
  await connect(mode, profile, async qa => {
    assert(!(await qa.state()).recent.trim())
    assert(!fs.existsSync(path.join(profile, 'autosave', 'recovery.json')))
    await qa.open(source)
    const original = hash(source)
    const { snapshot } = await qa.edit(pitch(read(source).score))
    const copy = copyFor(mode)
    await qa.save(copy)
    const saved = checkCopy(copy, snapshot, 'v3')
    await qa.open(copy)
    await qa.screenshot('reopened')
    let mxl, importedMxl
    if (mode === 'distribution') {
      const output = path.join(files, 'distribution.mxl')
      await qa.exportMxl(output)
      mxl = hash(output)
      if (process.platform === 'linux') {
        await qa.importMxl(output)
        const restored = copyFor('mxl-imported')
        await qa.save(restored)
        importedMxl = checkCopy(restored, snapshot, 'v3')
        assert.equal(hash(output), mxl)
        await qa.screenshot('mxl-imported')
      }
    }
    assert.equal(hash(source), original)
    return { original, reopened: true, mxl, importedMxl, autosaveVersion: snapshot.metadata.version, ...saved }
  }, process.platform === 'linux' && Boolean(process.env.XDG_CONFIG_HOME))
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
