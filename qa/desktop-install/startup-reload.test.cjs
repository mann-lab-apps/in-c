const assert = require('node:assert/strict')
const { test } = require('node:test')
const { cdpDetail, parseAppProcesses } = require('./startup-reload.cjs')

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
  assert.deepEqual(cdpDetail('Network.loadingFailed', { requestId: '1', errorText: 'net::ERR_FAILED' }, requests),
    { requestId: '1', timestamp: undefined, bytes: undefined, error: 'net::ERR_FAILED' })
  assert.equal(cdpDetail('Network.loadingFinished', { requestId: '1' }, requests), undefined)
})
