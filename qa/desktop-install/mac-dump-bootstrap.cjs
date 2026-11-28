const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const { app, crashReporter } = require('electron')

assert.equal(process.arch, 'x64')
assert.equal(process.versions.electron, '42.11.18')
assert(process.argv.includes('--piano-audit'))

const archive = process.env.STUDIO_QA_DUMP_ASAR
const dumps = process.env.STUDIO_QA_DUMP_PATH
assert(path.isAbsolute(archive) && path.isAbsolute(dumps))
const profile = process.env.DDIRORI_PIANO_QA_DATA
assert(path.isAbsolute(profile))
fs.mkdirSync(profile, { recursive: true })
app.setPath('userData', profile)
app.setPath('crashDumps', dumps)
app.setAppPath(archive)
crashReporter.start({ uploadToServer: false, rateLimit: false })
assert.equal(crashReporter.getUploadToServer(), false)
console.log('Studio QA local Crashpad ready', process.pid, process.versions.electron, process.arch)
require(path.join(archive, 'out/main/index.js'))
