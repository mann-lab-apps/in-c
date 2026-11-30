const assert = require('node:assert/strict')
const { execFileSync, spawn } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { runPackagedSmoke } = require('../../scripts/verify-packaged-app.cjs')

const windows = process.platform === 'win32'
const [commandArg, evidenceArg, workerName, mode] = process.argv.slice(2)
const command = path.resolve(commandArg)
const evidence = path.resolve(evidenceArg)
const scratch = path.resolve(process.env.QA_SCRATCH_DIR)
const runs = path.join(evidence, 'runs')
const args = ['--smoke-test', '--piano-audit', ...(windows ? [] : ['--no-sandbox'])]
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const runtimes = () => fs.readdirSync(scratch).filter(name => name.startsWith('studio-package-smoke-'))
const mounts = () => windows ? [] : fs.readFileSync('/proc/self/mountinfo', 'utf8').split('\n')
  .filter(line => line.includes(' - fuse.') && line.includes('/.mount_'))
const log = (name, value) => fs.writeFileSync(path.join(evidence, name + '.json'), JSON.stringify(value, null, 2) + '\n')

function parentOf(pid) {
  const status = fs.readFileSync('/proc/' + pid + '/status', 'utf8')
  return Number(status.match(/^PPid:\s+(\d+)$/m)[1])
}

function linuxLaunch(mountRoot, diagnostics) {
  const appDir = fs.readdirSync(mountRoot)
    .filter(name => name.startsWith('.mount_'))
    .map(name => path.join(mountRoot, name))
    .find(directory => fs.existsSync(path.join(directory, 'resources/app.asar')))
  diagnostics.mountRoot = mountRoot
  diagnostics.appDir = appDir
  assert.ok(appDir, 'The AppImage did not expose a FUSE payload under the worker mount root')
  const application = path.join(appDir, 'in-c')
  const asar = path.join(appDir, 'resources/app.asar')
  const [mount, target] = execFileSync('findmnt', ['-n', '-o', 'FSTYPE,TARGET', '--target', asar],
    { encoding: 'utf8' }).trim().split(/\s+/, 2)
  assert.equal(mount, 'fuse.' + path.basename(command))
  assert.equal(target, appDir)
  diagnostics.runtimes = []
  for (const runtime of runtimes()) {
    const artifactFolder = path.join(scratch, runtime, 'artifacts')
    if (!fs.existsSync(artifactFolder)) continue
    const filenames = fs.readdirSync(artifactFolder)
    const observed = { runtime, filenames, processes: [] }
    diagnostics.runtimes.push(observed)
    for (const name of filenames) {
      const match = name.match(/^in-c-packaged-smoke-(\d+)\.mxl$/)
      if (!match) continue
      const pid = Number(match[1])
      const processRecord = { pid }
      observed.processes.push(processRecord)
      try {
        const kernelExecutable = fs.readlinkSync('/proc/' + pid + '/exe')
        processRecord.kernelExecutable = kernelExecutable
        if (kernelExecutable !== application) continue
        // The worker owns this FUSE mount, and main writes its PID into the MXL filename.
        processRecord.matchesWorkerMount = true
        return { pid, parentPid: parentOf(pid), application, kernelExecutable, mount, target,
          appAsarSha256: hash(asar) }
      } catch (error) {
        processRecord.error = String(error)
        if (error.code !== 'ENOENT' && error.code !== 'ESRCH') throw error
      }
    }
  }
  throw new Error('The written MXL did not identify a running app on the worker FUSE mount')
}

function windowsLaunch() {
  const launch = JSON.parse(execFileSync('pwsh', ['-NoProfile', '-NonInteractive', '-File',
    path.join(__dirname, 'inspect-windows.ps1'), '-Worker', String(process.pid), '-Executable', command],
  { encoding: 'utf8', timeout: 10_000 }))
  assert.equal(launch.parentPid, process.pid)
  assert.equal(path.normalize(launch.application).toLowerCase(), command.toLowerCase())
  launch.appAsarSha256 = hash(path.join(path.dirname(launch.application), 'resources/app.asar'))
  return launch
}

async function worker() {
  const forced = mode === 'force'
  let launch
  let runtime
  let rendererLoadedAt
  let interruption
  let failure
  const startedAt = Date.now()
  const diagnostics = {}
  const mountRoot = windows ? undefined : fs.mkdtempSync(path.join(scratch, 'appimage-mount-'))
  if (mountRoot) process.env.TMPDIR = mountRoot
  const result = await runPackagedSmoke(command, args, 90_000, line => {
    if (failure) return
    try {
      if (line.startsWith('PACKAGED_APP_SMOKE_STAGE renderer-loaded')) {
        rendererLoadedAt = Date.now()
        if (windows) {
          launch = windowsLaunch()
          launch.observedAt = Date.now()
        }
      }
      if (!line.startsWith('PACKAGED_APP_SMOKE_STAGE format-roundtrip ')) return
      if (!windows) launch = linuxLaunch(mountRoot, diagnostics)
      assert.ok(launch, 'The launch must identify the actual packaged process')
      assert.equal(launch.appAsarSha256, process.env.QA_ASAR_SHA256)
      runtime = runtimes().find(name => fs.existsSync(path.join(
        scratch, name, 'artifacts', 'in-c-packaged-smoke-' + launch.pid + '.mxl')))
      assert.ok(runtime, 'A written MXL must belong to the identified process')
      const folder = path.join(scratch, runtime, 'artifacts')
      assert.ok(fs.statSync(path.join(scratch, runtime, 'profile')).isDirectory())
      if (forced) {
        const partial = fs.readdirSync(folder)
        assert.ok(process.kill(launch.pid, 'SIGKILL'))
        interruption = { at: Date.now(), stage: line, partial }
      }
    } catch (error) {
      failure = String(error)
    }
  })
  const finishedAt = Date.now()
  if (mountRoot) {
    // The AppImage runtime can finish releasing its FUSE directory after Electron exits.
    const deadline = performance.now() + 5_000
    let entries = fs.readdirSync(mountRoot)
    while (entries.length && performance.now() < deadline) {
      await delay(50)
      entries = fs.readdirSync(mountRoot)
    }
    diagnostics.mountCleanup = { elapsedMs: Date.now() - finishedAt, remainingEntries: entries }
    if (!entries.length) fs.rmdirSync(mountRoot)
  }
  log(workerName, { ...result, startedAt, finishedAt, launch, runtime, rendererLoadedAt, interruption, failure, diagnostics })
  if (mountRoot) assert.deepEqual(diagnostics.mountCleanup.remainingEntries, [])
  assert.ok(!failure, failure)
  assert.ok(launch && runtime)
  assert.ok(!result.timedOut && !result.launchError)
  assert.ok(!fs.existsSync(path.join(scratch, runtime)))
  if (forced) {
    assert.ok(interruption && !result.smokeCompleted)
    assert.ok(windows ? result.code !== null && result.code !== 0 : result.signal === 'SIGKILL' || result.code === 137)
    for (const name of interruption.partial) {
      assert.ok(fs.existsSync(path.join(result.evidenceDirectory, 'artifacts', name)))
    }
  } else {
    assert.equal(result.code, 0)
    assert.equal(result.smokeCompleted, true)
  }
}

function start(label, outcome) {
  return new Promise((resolve, reject) => {
    const file = fs.openSync(path.join(evidence, label + '.log'), 'w')
    const child = spawn(process.execPath, [__filename, command, evidence, label, outcome], {
      stdio: ['ignore', file, file],
    })
    fs.closeSync(file)
    child.once('error', reject)
    child.once('close', (code, signal) => resolve({ label, code, signal, pid: child.pid }))
  })
}

async function group(label, checks) {
  assert.deepEqual(runtimes(), [])
  assert.deepEqual(mounts(), [])
  const children = await Promise.all(checks.map(([name, outcome]) => start(name, outcome)))
  const cleanup = { children, runtimes: runtimes(), mounts: mounts() }
  log(label, cleanup)
  assert.ok(children.every(child => child.code === 0), JSON.stringify(children))
  assert.deepEqual(cleanup.runtimes, [])
  assert.deepEqual(cleanup.mounts, [])
  console.log('PASS ' + label)
}

async function main() {
  if (workerName) {
    await worker()
    return
  }
  assert.ok(windows || process.platform === 'linux')
  fs.mkdirSync(runs, { recursive: true })
  assert.equal(path.resolve(process.env.STUDIO_PACKAGE_QA_EVIDENCE), runs)
  await group('concurrent', [['first', 'success'], ['second', 'success']])
  await group('interrupted', [['forced', 'force']])
  await group('mixed', [['mixed-healthy', 'success'], ['mixed-forced', 'force']])
  const read = name => JSON.parse(fs.readFileSync(path.join(evidence, name + '.json'), 'utf8'))
  const first = read('first')
  const second = read('second')
  const healthy = read('mixed-healthy')
  const interrupted = read('mixed-forced')
  assert.ok(first.startedAt < second.finishedAt && second.startedAt < first.finishedAt)
  assert.ok(healthy.rendererLoadedAt < interrupted.interruption.at && interrupted.interruption.at < healthy.finishedAt,
    'The healthy app must already be running when the other app is killed')
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
