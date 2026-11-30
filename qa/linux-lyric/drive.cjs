const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const net = require('node:net')
const { spawn, execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { setTimeout: delay } = require('node:timers/promises')

const [app, work, proof, expectedAsar, mode] = process.argv.slice(2)
const fixture = path.join(__dirname, 'three-syllables.chromatics')
const pos = 'm1-d4'
const selector = 'input[aria-label="선택 음표 가사"]'
const digest = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n')
const sourceSha = digest(fixture)
assert.equal(sourceSha, '3e2cdc3c47b31e9d736b3581f6a75825a146205aaef9f470702d84c3706646cb')

async function waitFor(probe, description, timeout = 15000) {
  const deadline = performance.now() + timeout
  do {
    const value = await probe()
    if (value) return value
    await delay(70)
  } while (performance.now() < deadline)
  throw Error('Timed out at ' + description)
}

async function ownedApp(label, action) {
  const scratch = fs.mkdtempSync(path.join(work, 'session-'))
  const profile = path.join(scratch, 'profile')
  const files = path.join(proof, label)
  fs.mkdirSync(files)
  const source = path.join(files, 'source.chromatics')
  fs.copyFileSync(fixture, source)
  const portServer = net.createServer()
  await new Promise(resolve => portServer.listen(0, '127.0.0.1', resolve))
  const port = portServer.address().port
  await new Promise(resolve => portServer.close(resolve))
  const log = fs.openSync(path.join(files, 'app.log'), 'w')
  const env = { ...process.env, DDIRORI_PIANO_QA_DATA: profile, TMPDIR: scratch, GTK_USE_PORTAL: '0' }
  delete env.APPIMAGE_EXTRACT_AND_RUN
  delete env.ELECTRON_RUN_AS_NODE
  delete env.ELECTRON_RENDERER_URL
  const child = spawn(app, ['--piano-audit', '--no-sandbox', '--disable-gpu', '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=' + port], { env, stdio: ['ignore', log, log] })
  fs.closeSync(log)
  const exit = new Promise(resolve => {
    child.once('error', error => resolve({ error: String(error) }))
    child.once('exit', (code, signal) => resolve({ code, signal }))
  })
  const pending = new Map()
  let sequence = 0
  let socket
  let stage = 'connect'
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(Error('Timed out: ' + method))
    }, 12000)
    pending.set(id, message => {
      clearTimeout(timer)
      if (message.error) reject(Error(JSON.stringify(message.error)))
      else resolve(message.result)
    })
    socket.send(JSON.stringify({ id, method, params }))
  })
  const run = async (fn, arg) => {
    const evalResult = await call('Runtime.evaluate', {
      expression: '(' + fn.toString() + ')(' + (JSON.stringify(arg) ?? '') + ')',
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    })
    if (evalResult.exceptionDetails) throw Error(JSON.stringify(evalResult.exceptionDetails))
    return evalResult.result.value
  }
  const paint = () => run(() => document.fonts.ready.then(() =>
    new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))))
  const capture = async name => {
    const screenshot = await call('Page.captureScreenshot')
    fs.writeFileSync(path.join(files, name + '.png'), Buffer.from(screenshot.data, 'base64'))
  }
  const status = () => run(() => document.querySelector('.editor-status')?.textContent ?? '')
  const history = () => run(() => document.querySelector('.editor-status')?.textContent.match(/\d+회 수정/)?.[0])
  const click = label => waitFor(() => run(label => {
    const button = [...document.querySelectorAll('button, [role=menuitem]')].find(node =>
      node.checkVisibility() && !node.disabled && !node.closest('[inert]') &&
      (node.getAttribute('aria-label') === label || node.textContent.trim() === label))
    if (!button) return false
    button.click()
    return true
  }, label), label)
  const menu = async label => { await click('파일'); await click(label) }
  let appPid
  const xdotool = (...args) => execFileSync('xdotool', args, { encoding: 'utf8', timeout: 4000 })
  function windowByName(title = '') {
    try {
      const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const filtered = title ? ['--name', '^' + escaped + '$'] : []
      return xdotool('search', '--onlyvisible', '--all', '--pid', String(appPid), ...filtered).trim().split('\n')[0]
    } catch (error) {
      if (error.status !== 1) throw error
      return undefined
    }
  }
  async function focus(window) {
    xdotool('windowfocus', '--sync', window)
    await waitFor(() => xdotool('getwindowfocus').trim() === window, 'owned X11 window focus')
  }
  function nativeWindowSize(window) {
    const frame = Object.fromEntries(xdotool('getwindowgeometry', '--shell', window).trim().split('\n')
      .map(line => line.split('=')))
    return { width: Number(frame.WIDTH), height: Number(frame.HEIGHT) }
  }
  async function choose(title, name) {
    const file = path.join(files, name)
    assert.equal(path.dirname(file), files)
    const window = await waitFor(() => windowByName(title), 'owned GTK dialog ' + title)
    await focus(window)
    xdotool('key', '--clearmodifiers', 'ctrl+l')
    await delay(400)
    xdotool('key', '--clearmodifiers', 'ctrl+a')
    xdotool('type', '--clearmodifiers', '--delay', '12', '--', file)
    await delay(550)
    const { width, height } = nativeWindowSize(window)
    assert.ok(width > 200 && height > 150)
    xdotool('mousemove', '--window', window, String(width - 38), String(height - 24))
    xdotool('click', '1')
    await waitFor(() => !windowByName(title), 'GTK dialog accepted ' + title)
  }
  async function open(name, startup = false) {
    if (!startup) await menu('파일 작업 열기')
    await click('프로젝트 열기')
    await choose('띠로리 Studio 프로젝트 열기', name)
    await waitFor(async () => (await status()).includes(name + '을 열었습니다'), 'open ' + name)
  }
  async function save(name) {
    await menu('프로젝트 다른 이름으로 저장')
    await choose('띠로리 Studio 프로젝트 저장', name)
    await waitFor(async () => (await status()).includes(name + '에 저장했습니다'), 'save ' + name)
  }
  const lyric = id => run(id => document.querySelector(
    `.notation-lyric[data-event-id="${id}"][data-lyric-number="1"]`)?.textContent, id)
  const state = () => run(selector => {
    const input = document.querySelector(selector)
    const other = ['m1-c4', 'm1-e4'].map(id => {
      const text = document.querySelector(`.notation-lyric[data-event-id="${id}"][data-lyric-number="1"]`)
      return { id, value: text?.textContent, visible: text?.checkVisibility(), rect: text?.getBoundingClientRect().toJSON() }
    })
    const bounds = input?.getBoundingClientRect().toJSON()
    const overlaps = bounds && other.filter(l => l.rect && l.rect.left < bounds.right && l.rect.right > bounds.left &&
      l.rect.top < bounds.bottom && l.rect.bottom > bounds.top).map(l => l.id)
    return { value: input?.value, event: input?.dataset.eventId, composing: input?.dataset.editorComposing === 'true',
      selection: input && [input.selectionStart, input.selectionEnd],
      focused: !!input && document.activeElement === input, retained: window.__qaInput === input,
      bounds, other, overlaps, content: { width: innerWidth, height: innerHeight, devicePixelRatio } }
  }, selector)
  async function lyricEditor() {
    const window = await waitFor(() => windowByName(), 'owned Studio window after the GTK chooser')
    // Bare Xvfb leaves native focus on the root after the chooser closes.
    // Restore the app's focus before creating a draft that can commit on blur.
    await focus(window)
    await waitFor(() => run(() => document.hasFocus()), 'active Studio document')
    await run(id => {
      const note = document.querySelector(`.notation-lyric[data-event-id="${id}"][data-lyric-number="1"]`)
      note.scrollIntoView({ block: 'center', inline: 'nearest' })
      note.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    }, pos)
    await waitFor(async () => (await state()).focused, 'inline lyric focus')
    await run(selector => {
      window.__qaInput = document.querySelector(selector)
      window.__qaEvents = []
      for (const type of ['compositionstart', 'compositionupdate', 'compositionend', 'input', 'keydown', 'keyup', 'focus', 'blur']) {
        window.addEventListener(type, event => {
          if (!event.target?.matches(selector)) return
          window.__qaEvents.push({ type, data: event.data, key: event.key, inputType: event.inputType,
            trusted: event.isTrusted, composing: event.isComposing, time: event.timeStamp,
            eventId: event.target.dataset.eventId, sourceValue: event.target.dataset.sourceValue,
            value: event.target.value, focused: document.activeElement === event.target,
            code: event.code, keyCode: event.keyCode, repeat: event.repeat })
        }, true)
      }
      window.__qaInput.select()
    }, selector)
    await paint()
  }
  const events = () => run(() => window.__qaEvents ?? [])
  const step = name => {
    stage = name
    console.log(label + ': ' + stage)
    write(path.join(files, 'stage.json'), { stage })
  }
  let mount
  let launch
  let finished
  try {
    step('connect to the mounted application')
    const target = await waitFor(async () => {
      try {
        const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list',
          { signal: AbortSignal.timeout(1200) })).json()
        return targets.find(t => t.type === 'page' && t.url.includes('/app.asar/'))
      } catch {
        return false
      }
    }, 'owned packaged renderer', 45000)
    const renderer = require('node:url').fileURLToPath(target.url)
    const asar = renderer.slice(0, renderer.lastIndexOf('app.asar') + 'app.asar'.length)
    assert.equal(digest(asar), expectedAsar)
    const appDir = path.dirname(path.dirname(asar))
    const application = path.join(appDir, 'in-c')
    const window = await waitFor(() => {
      let visible
      try {
        visible = xdotool('search', '--onlyvisible', '--name', '.').trim().split('\n')
      } catch (error) {
        if (error.status !== 1) throw error
        return undefined
      }
      for (const id of visible) {
        try {
          const pid = Number(xdotool('getwindowpid', id).trim())
          const kernelExecutable = fs.readlinkSync('/proc/' + pid + '/exe')
          if (kernelExecutable === fs.realpathSync(application)) return { id, pid, kernelExecutable }
        } catch (error) {
          if (error.status !== 1 && error.code !== 'ENOENT' && error.code !== 'ESRCH') throw error
        }
      }
      return undefined
    }, 'X11 window of the app in the verified package mount')
    appPid = window.pid
    if (mode === 'fuse') {
      assert.equal(path.dirname(appDir), scratch)
      mount = fs.readFileSync('/proc/self/mountinfo', 'utf8').split('\n').find(line => line.includes(' ' + appDir + ' '))
      assert.ok(mount?.includes(' - fuse.'), 'Expected a FUSE mount for the active app')
    } else {
      assert.equal(appDir, path.dirname(app))
    }
    launch = { mode, application, appPid, windowId: window.id, kernelExecutable: window.kernelExecutable,
      mount, appAsarSha256: digest(asar), executableSha256: digest(application) }
    write(path.join(files, 'launch.json'), launch)
    socket = new WebSocket(target.webSocketDebuggerUrl)
    socket.addEventListener('error', event => console.error(label, event.message))
    await waitFor(() => socket.readyState === WebSocket.OPEN, 'owned renderer WebSocket', 8000)
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data)
      const handler = pending.get(message.id)
      if (handler) {
        pending.delete(message.id)
        handler(message)
      }
    })
    await call('Page.enable')
    await call('Page.bringToFront')
    async function resize(width) {
      const window = await waitFor(() => windowByName(), 'owned Studio window')
      xdotool('windowsize', '--sync', window, String(width), '820')
      await waitFor(() => nativeWindowSize(window).width === width, 'Studio X11 window resize')
      await paint()
      return { requestedWidth: width, bounds: nativeWindowSize(window) }
    }
    async function press(key) {
      const window = await waitFor(() => windowByName(), 'owned Studio window for keyboard')
      const focusedWindow = xdotool('getwindowfocus').trim()
      const before = { window, focusedWindow, editor: await state(), history: await history(),
        documentFocused: await run(() => document.hasFocus()) }
      write(path.join(files, 'before-command.json'), before)
      assert.equal(focusedWindow, window, 'The app already owns X11 keyboard focus')
      assert.ok(before.documentFocused, 'The Studio document still owns keyboard focus')
      assert.ok(before.editor.focused, 'The lyric editor already owns DOM focus')
      assert.equal(before.history, '0회 수정')
      xdotool('key', '--clearmodifiers', key === 'Enter' ? 'Return' : 'Escape')
    }
    const result = await action({
      step, call, run, state, status, history, lyric, events, capture, resize, open, save, menu, click, choose, lyricEditor, press, files,
    })
    assert.equal(digest(source), sourceSha)
    write(path.join(files, 'result.json'), { ...result, sourceSha, launch })
    finished = true
  } catch (error) {
    let editState
    if (socket?.readyState === WebSocket.OPEN) {
      editState = await state().catch(() => undefined)
      await capture('failure').catch(() => undefined)
      write(path.join(files, 'events.json'), await events().catch(() => []))
    }
    write(path.join(files, 'failure.json'), { stage, error: String(error), editState })
    throw error
  } finally {
    if (socket?.readyState === WebSocket.OPEN) {
      await Promise.race([call('Browser.close').catch(() => undefined), delay(1500)])
    }
    socket?.close()
    let outcome = await Promise.race([exit, delay(3000).then(() => undefined)])
    let forced = false
    if (!outcome) {
      forced = true
      step('terminate owned app after close deadline')
      if (appPid && appPid !== child.pid) {
        const kernelExecutable = '/proc/' + appPid + '/exe'
        if (fs.existsSync(kernelExecutable) && fs.readlinkSync(kernelExecutable) === launch.kernelExecutable) {
          process.kill(appPid, 'SIGKILL')
        }
      } else {
        child.kill('SIGKILL')
      }
      outcome = await Promise.race([exit, delay(6000).then(() => undefined)])
      if (!outcome) {
        child.kill('SIGKILL')
        outcome = await Promise.race([exit, delay(3000).then(() => undefined)])
      }
    }
    assert.ok(outcome, 'AppImage process exited before the cleanup deadline')
    if (mode === 'fuse') {
      await waitFor(() => !fs.readFileSync('/proc/self/mountinfo', 'utf8').includes(scratch + '/.mount_'),
        'AppImage FUSE mount released', 6000)
    }
    fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 })
    write(path.join(files, 'cleanup.json'), { outcome, forced, scratchRemoved: !fs.existsSync(scratch), mountReleased: mode === 'fuse' })
    if (finished) {
      assert.equal(forced, false, 'The packaged app exits without force')
      assert.equal(outcome.code, 0, 'The packaged app exits normally')
    }
  }
}

function requireVisible(snapshot) {
  assert.ok(snapshot.focused && snapshot.event === pos)
  assert.deepEqual(snapshot.other.map(n => [n.value, n.visible]), [['저', true], ['서', true]])
  assert.deepEqual(snapshot.overlaps, [])
}


async function verifyCase(qa, input, outcome) {
  qa.step('open the dense lyric fixture')
  const narrowWindow = await qa.resize(960)
  await qa.open('source.chromatics', true)
  await qa.lyricEditor()
  const plain = await qa.state()
  requireVisible(plain)
  await qa.capture('initial')

  qa.step('type and resize the lyric editor')
  const compose = text => qa.call('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
  const insert = text => qa.call('Input.insertText', { text })
  const composing = input === 'composition'
  const text = outcome === 'enter' ? '하' : '가나'.repeat(21)
  if (composing) await compose('ㅎ')
  else await insert(text)
  const draft = await qa.state()
  requireVisible(draft)
  assert.equal(draft.value, composing ? 'ㅎ' : text)
  assert.equal(draft.composing, composing)
  await qa.capture('draft')
  const widerWindow = await qa.resize(1400)
  await waitFor(async () => (await qa.state()).content.width > draft.content.width, 'wider viewport')
  if (composing) await compose(text)
  const resized = await qa.state()
  requireVisible(resized)
  assert.equal(resized.value, text)
  assert.equal(resized.composing, composing)
  if (composing) assert.ok(resized.retained)
  assert.equal(await qa.history(), '0회 수정')
  await qa.capture('resized')

  qa.step('resolve composition and use a fresh command')
  if (composing) {
    if (outcome === 'enter') await insert(text)
    else await compose('')
    // The deferred resize redraw starts on the frame after compositionend.
    // Require the replacement, since the old input can still look focused.
    await waitFor(async () => {
      const editor = await qa.state()
      return editor.event === pos && editor.focused && !editor.composing && !editor.retained
    }, 'focused lyric after composition and score redraw')
    assert.ok((await qa.events()).some(event => event.type === 'compositionend'))
  }
  const firstKey = await qa.state()
  assert.equal(await qa.history(), '0회 수정')
  await qa.press(outcome === 'enter' ? 'Enter' : 'Escape')
  if (outcome === 'enter') {
    await waitFor(async () => {
      const info = await qa.state()
      return info.focused && info.event === 'm1-e4'
    }, 'focus moves by one note')
    assert.equal(await qa.history(), '1회 수정')
  } else {
    await waitFor(async () => !(await qa.state()).focused, 'cancel returns focus')
    assert.equal(await qa.history(), '0회 수정')
  }
  const committed = outcome === 'enter' ? '하' : '에'
  assert.equal(await qa.lyric(pos), committed)
  const final = await qa.state()
  await qa.capture('after-command')

  qa.step('save and reopen Native')
  const score = read(fixture).score
  const notes = score.parts[0].staves[0].measures[0].voices[0].events
  assert.deepEqual(notes.slice(0, 3).map(n => n.lyrics[0].text), ['저', '에', '서'])
  notes[1].lyrics[0].text = committed
  await qa.save('saved.chromatics')
  assert.deepEqual(read(path.join(qa.files, 'saved.chromatics')).score, score)
  await qa.open('saved.chromatics')
  assert.equal(await qa.lyric(pos), committed)
  assert.equal(await qa.history(), '0회 수정')
  await qa.save('reopened.chromatics')
  assert.deepEqual(read(path.join(qa.files, 'reopened.chromatics')).score, score)
  const formats = ['musicxml', 'mxl']
  qa.step('export MusicXML and MXL')
  await qa.menu('내보내기 설정')
  for (const format of formats) {
    const name = 'lyrics.' + format
    await qa.click('MusicXML 내보내기')
    await qa.choose('MusicXML 내보내기', name)
    await waitFor(async () => (await qa.status())
      .includes(name + '로 MusicXML을 내보냈습니다'), name + ' export')
    assert.ok(fs.statSync(path.join(qa.files, name)).size > 0)
  }
  qa.step('reopen MusicXML and MXL')
  const imported = {}
  for (const format of formats) {
    const name = 'lyrics.' + format
    await qa.menu('MusicXML 가져오기')
    await qa.choose('MusicXML 가져오기', name)
    await waitFor(async () => (await qa.status())
      .includes(name + '을 가져왔습니다'), name + ' import')
    imported[format] = await qa.run(() => [...document.querySelectorAll('.notation-lyric[data-lyric-number="1"]')]
      .map(node => node.textContent))
    assert.deepEqual(imported[format], ['저', committed, '서'])
    assert.equal(await qa.history(), '0회 수정')
  }
  return { input, outcome, status: 'passed', narrowWindow, widerWindow, plain, draft, resized, firstKey, final,
    imported, events: await qa.events() }
}

async function main() {
  assert.ok(['fuse', 'extracted'].includes(mode))
  const failures = []
  for (const input of ['keyboard', 'composition']) {
    for (const outcome of ['enter', 'escape']) {
      const label = input + '-' + outcome
      try {
        await ownedApp(label, qa => verifyCase(qa, input, outcome))
      } catch (error) {
        failures.push(label + ': ' + String(error))
      }
    }
  }
  assert.deepEqual(failures, [])
}
main().catch(error => { console.error(error); process.exitCode = 1 })
