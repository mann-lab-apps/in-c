const fs = require('node:fs')
const { execFile } = require('node:child_process')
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
    candidates.push({ pid: Number(pid), ppid: Number(ppid), role, state, cpuSeconds, cpuPercent: Number(percent) })
  }
  const app = new Set([root])
  for (let size; size !== app.size;) {
    size = app.size
    for (const row of candidates) if (app.has(row.ppid)) app.add(row.pid)
  }
  return candidates.filter(row => app.has(row.pid))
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
      asset: url.protocol === 'file:' ? url.pathname.split('/').at(-1) : undefined }
  }
  if (!requests.has(requestId)) return
  if (method === 'Network.responseReceived') {
    return { requestId, timestamp, status: params.response.status, mimeType: params.response.mimeType }
  }
  if (method === 'Network.loadingFailed' || method === 'Network.loadingFinished') {
    requests.delete(requestId)
    return { requestId, timestamp, error: params.errorText, bytes: params.encodedDataLength }
  }
}

function createReloadTrace(file, rootPid, elapsed) {
  const resources = new Set()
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
  const sample = reason => {
    if (sampling) return sampling
    const startedAtMs = elapsed()
    sampling = run('/bin/ps', ['-axww', '-o', 'pid=,ppid=,state=,time=,pcpu=,command='],
      { timeout: 1500, maxBuffer: 4 * 1024 * 1024 }).then(
      ({ stdout }) => note('processes', { reason, startedAtMs, app: parseAppProcesses(stdout, rootPid) }),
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
    wire(direction, id, method, ok) {
      if (active) note('wire', { direction, id, method, ok })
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
      note('trace-finish', { outcome, droppedEvents: Math.max(0, recordedEvents - 300) })
    }
  }
}

module.exports = { cdpDetail, parseAppProcesses, createReloadTrace }
