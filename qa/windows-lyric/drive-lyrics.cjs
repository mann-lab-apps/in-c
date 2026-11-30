const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const net = require('node:net')
const { spawn, execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { setTimeout: delay } = require('node:timers/promises')

const [app, work, proof, expectedAsar] = process.argv.slice(2)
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
  const profile = path.join(work, 'profile-' + label)
  const files = path.join(proof, label)
  fs.mkdirSync(files)
  const source = path.join(files, 'source.chromatics')
  fs.copyFileSync(fixture, source)
  const portServer = net.createServer()
  await new Promise(resolve => portServer.listen(0, '127.0.0.1', resolve))
  const port = portServer.address().port
  await new Promise(resolve => portServer.close(resolve))
  const log = fs.openSync(path.join(files, 'app.log'), 'w')
  const env = { ...process.env, DDIRORI_PIANO_QA_DATA: profile }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.ELECTRON_RENDERER_URL
  const child = spawn(app, ['--piano-audit', '--disable-gpu', '--remote-debugging-address=127.0.0.1',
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
  const choose = (title, name) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA',
    '-File', path.join(__dirname, 'choose-file.ps1'), '-Title', title, '-File', path.join(files, name),
    '-FixtureDirectory', files, '-AppPid', String(child.pid)], { timeout: 18000, stdio: 'inherit' })
  async function open(name, startup = false) {
    if (!startup) await menu('파일 작업 열기')
    await click('프로젝트 열기')
    choose('띠로리 Studio 프로젝트 열기', name)
    await waitFor(async () => (await status()).includes(name + '을 열었습니다'), 'open ' + name)
  }
  async function save(name) {
    await menu('프로젝트 다른 이름으로 저장')
    choose('띠로리 Studio 프로젝트 저장', name)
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
    await run(id => {
      const note = document.querySelector(`.notation-lyric[data-event-id="${id}"][data-lyric-number="1"]`)
      note.scrollIntoView({ block: 'center', inline: 'nearest' })
      note.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    }, pos)
    await waitFor(async () => (await state()).focused, 'inline lyric focus')
    await run(selector => {
      window.__qaInput = document.querySelector(selector)
      window.__qaEvents = []
      for (const type of ['compositionstart', 'compositionupdate', 'compositionend', 'input', 'keydown', 'keyup']) {
        window.addEventListener(type, event => {
          if (!event.target?.matches(selector)) return
          window.__qaEvents.push({ type, data: event.data, key: event.key, inputType: event.inputType,
            trusted: event.isTrusted, composing: event.isComposing, time: event.timeStamp,
            eventId: event.target.dataset.eventId, code: event.code, keyCode: event.keyCode, repeat: event.repeat })
        }, true)
      }
      window.__qaInput.select()
    }, selector)
    await paint()
  }
  const events = () => run(() => window.__qaEvents ?? [])
  const step = name => { stage = name }
  const nativeWindowCommand = (key, parameters = []) => JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive',
    '-File', path.join(__dirname, 'send-key.ps1'), '-AppPid', String(child.pid), '-Executable', app, '-Key', key, ...parameters],
  { timeout: 10000, encoding: 'utf8' }))
  try {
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
    socket = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true })
      socket.addEventListener('error', reject, { once: true })
    })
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
      const bounds = nativeWindowCommand('Resize', ['-Width', String(width)])
      await paint()
      return { requestedWidth: width, bounds }
    }
    const result = await action({
      step, call, run, state, history, lyric, events, capture, resize, open, save, menu, click, choose, lyricEditor, nativeKey: nativeWindowCommand, files,
    })
    assert.equal(digest(source), sourceSha)
    write(path.join(files, 'result.json'), { ...result, sourceSha, appAsarSha256: expectedAsar })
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
      socket.close()
    }
    if (!await Promise.race([exit, delay(3000).then(() => false)])) {
      child.kill()
      await exit
    }
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 })
  }
}

function requireVisible(snapshot) {
  assert.ok(snapshot.focused && snapshot.event === pos)
  assert.deepEqual(snapshot.other.map(n => [n.value, n.visible]), [['저', true], ['서', true]])
  assert.deepEqual(snapshot.overlaps, [])
}

async function verifyCase(qa, input, outcome, repeatComposition = false) {
  qa.step('open the dense lyric fixture')
  const narrowWindow = await qa.resize(960)
  await qa.open('source.chromatics', true)
  await qa.lyricEditor()
  const plain = await qa.state()
  requireVisible(plain)
  await qa.capture('initial')
  const messages = []
  function send(key) {
    messages.push(qa.nativeKey(key))
  }
  const compose = text => qa.call('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
  const cdpKey = async key => {
    const code = key === 'Enter' ? 13 : 27
    for (const type of ['keyDown', 'keyUp']) {
      await qa.call('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code })
    }
  }

  qa.step('start composition')
  if (input === 'windows-ime') {
    try {
      send('Check')
      if (messages.at(-1).layout !== '0412') {
        send('Switch')
        await delay(500)
      }
      send('G')
      const started = async () => (await qa.state()).value === 'ㅎ' &&
        (await qa.events()).some(event => event.type === 'compositionstart' && event.trusted)
      try {
        await waitFor(started, 'native composition start', 1800)
      } catch {
        await qa.run(selector => document.querySelector(selector).select(), selector)
        send('Hangul')
        send('G')
        await waitFor(started, 'native Hangul mode', 2200)
      }
    } catch (error) {
      await qa.capture('native-unavailable')
      return { input, outcome, status: 'input-not-acquired', error: String(error),
        nativeKeys: messages, latest: await qa.state(), events: await qa.events() }
    }
  } else {
    await compose('ㅎ')
  }
  await waitFor(async () => (await qa.state()).composing, 'composition state')
  const composing = await qa.state()
  assert.equal(composing.value, 'ㅎ')
  requireVisible(composing)
  await qa.capture('composing')
  const widerWindow = await qa.resize(1400)
  await waitFor(async () => (await qa.state()).content.width > composing.content.width, 'wider viewport')
  if (input === 'windows-ime') send('K')
  else await compose(outcome === 'escape' ? '가나'.repeat(21) : '하')
  const draftText = input === 'cdp' && outcome === 'escape' ? '가나'.repeat(21) : '하'
  await waitFor(async () => (await qa.state()).value === draftText, 'resized draft')
  const resized = await qa.state()
  requireVisible(resized)
  assert.ok(resized.composing && resized.retained)
  assert.equal(await qa.history(), '0회 수정')
  await qa.capture('resized-while-composing')

  qa.step('handle the composition boundary')
  const key = outcome === 'enter' ? 'Enter' : 'Escape'
  let firstKey
  let firstHistory
  let recomposition
  let expectedLyric = outcome === 'enter' ? '하' : '에'
  if (input === 'windows-ime') {
    async function finishComposition(label, expectedDraft) {
      send(key)
      await delay(250)
      const receipt = { state: await qa.state(), history: await qa.history(), events: await qa.events() }
      write(path.join(qa.files, label + '.json'), receipt)
      await qa.capture(label)
      requireVisible(receipt.state)
      assert.equal(receipt.history, '0회 수정')
      assert.equal(receipt.state.composing, false, 'The first physical key finishes the Microsoft composition')
      if (outcome === 'enter') assert.equal(receipt.state.value, expectedDraft)
      return receipt
    }
    const first = await finishComposition('first-key', '하')
    firstKey = first.state
    firstHistory = first.history
    if (repeatComposition) {
      qa.step('compose a second syllable in the focused editor')
      assert.deepEqual(firstKey.selection, [1, 1], 'The caret is restored after the first syllable')
      send('G')
      await waitFor(async () => (await qa.state()).value === '하ㅎ', 'second Hangul initial')
      send('K')
      await waitFor(async () => (await qa.state()).value === '하하', 'second Hangul syllable')
      const secondDraft = await qa.state()
      requireVisible(secondDraft)
      assert.ok(secondDraft.composing)
      assert.equal(await qa.history(), '0회 수정')
      await qa.capture('recomposing')
      recomposition = { composing: secondDraft, boundary: await finishComposition('recomposed-key', '하하') }
      expectedLyric = '하하'
    }
    send(key)
  } else {
    if (outcome === 'enter') await qa.call('Input.insertText', { text: '하' })
    else await compose('')
    await waitFor(async () => !(await qa.state()).composing, 'CDP composition finishes')
    firstKey = await qa.state()
    assert.equal(await qa.history(), '0회 수정')
    await cdpKey(key)
  }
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
  const committed = expectedLyric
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
    qa.choose('MusicXML 내보내기', name)
    await waitFor(async () => (await qa.run(() => document.querySelector('.editor-status')?.textContent ?? ''))
      .includes(name + '로 MusicXML을 내보냈습니다'), name + ' export')
    assert.ok(fs.statSync(path.join(qa.files, name)).size > 0)
  }
  qa.step('reopen MusicXML and MXL')
  const imported = {}
  for (const format of formats) {
    const name = 'lyrics.' + format
    await qa.menu('MusicXML 가져오기')
    qa.choose('MusicXML 가져오기', name)
    await waitFor(async () => (await qa.run(() => document.querySelector('.editor-status')?.textContent ?? ''))
      .includes(name + '을 가져왔습니다'), name + ' import')
    imported[format] = await qa.run(() => [...document.querySelectorAll('.notation-lyric[data-lyric-number="1"]')]
      .map(node => node.textContent))
    assert.deepEqual(imported[format], ['저', committed, '서'])
    assert.equal(await qa.history(), '0회 수정')
  }
  return { input, outcome, status: 'passed', narrowWindow, widerWindow, plain, composing, resized, firstKey, firstHistory,
    final, imported, expectedLyric, recomposition,
    events: await qa.events(), nativeKeys: messages }
}

async function main() {
  const readiness = read(path.join(proof, 'ime-preflight.json'))
  const nativeOnly = process.env.STUDIO_QA_NATIVE_ONLY === 'true'
  const inputs = readiness.canAttemptNativeInput ? ['windows-ime', ...(nativeOnly ? [] : ['cdp'])] : ['cdp']
  const failures = readiness.canAttemptNativeInput ? [] : ['Native Microsoft Korean input is unavailable']
  for (const input of inputs) {
    for (const outcome of ['enter', 'escape']) {
      const label = input + '-' + outcome
      try {
        await ownedApp(label, qa => verifyCase(qa, input, outcome))
        if (read(path.join(proof, label, 'result.json')).status !== 'passed') {
          failures.push(label + ': Microsoft Korean composition was not acquired')
          break
        }
      } catch (error) {
        failures.push(label + ': ' + String(error))
      }
    }
  }
  if (readiness.canAttemptNativeInput) {
    const label = 'windows-ime-recompose'
    try {
      await ownedApp(label, qa => verifyCase(qa, 'windows-ime', 'enter', true))
      if (read(path.join(proof, label, 'result.json')).status !== 'passed') {
        failures.push(label + ': Microsoft Korean composition was not acquired')
      }
    } catch (error) {
      failures.push(label + ': ' + String(error))
    }
  }
  assert.deepEqual(failures, [])
}
main().catch(error => { console.error(error); process.exitCode = 1 })
