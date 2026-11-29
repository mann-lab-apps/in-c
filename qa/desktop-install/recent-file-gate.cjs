const fs = require('node:fs')
const { execFileSync } = require('node:child_process')
const { setTimeout: pause } = require('node:timers/promises')

function prepareRecentFileGate(file, contents) {
  const staged = file + '.qa-ready'
  fs.writeFileSync(staged, contents, { flag: 'wx', mode: 0o600 })
  execFileSync('/usr/bin/mkfifo', ['-m', '600', file])

  return async timeoutMs => {
    if (!fs.lstatSync(file).isFIFO()) throw Error('Expected an isolated recent-list FIFO')
    const deadline = performance.now() + timeoutMs
    let writer
    while (writer === undefined && performance.now() < deadline) {
      try {
        writer = fs.openSync(file, fs.constants.O_WRONLY | fs.constants.O_NONBLOCK)
      } catch (error) {
        if (error.code !== 'ENXIO') throw error
        await pause(50)
      }
    }
    if (writer === undefined) throw Error('Timed out waiting for the first recent-list reader')
    try {
      // The blocked reader already holds the pipe. Future reads use the normal file.
      fs.renameSync(staged, file)
      fs.writeFileSync(writer, contents)
    } finally {
      fs.closeSync(writer)
    }
    return { writtenBytes: Buffer.byteLength(contents), regularFile: fs.statSync(file).isFile() }
  }
}

module.exports = { prepareRecentFileGate }
