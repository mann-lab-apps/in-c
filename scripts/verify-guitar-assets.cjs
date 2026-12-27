const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync, readdirSync } = require('node:fs')
const { join, resolve } = require('node:path')
const roots = require('../src/renderer/src/playback/guitar-roots.json')
const directory = resolve(__dirname, '../src/renderer/public/guitar')

function verifyGuitar(archive) {
  const entries = ['manifest.json', ...roots.map(key => key + '.ogg')]
  assert.deepEqual(readdirSync(directory).sort(), [...entries].sort(), 'Incomplete guitar bank')
  const read = name => {
    const file = readFileSync(join(directory, name))
    if (archive) {
      const { extractFile } = require('@electron/asar')
      assert(file.equals(extractFile(archive, join('out', 'renderer', 'guitar', name))), name)
    }
    return file
  }
  const bank = JSON.parse(read('manifest.json').toString('utf8'))
  assert.equal(bank.sourceSha256, '903916921a21662d2237ade7f0e98e55de93cb7b86da219e4e10f4ad385b8f5e')
  assert.equal(bank.license, 'CC0-1.0')
  assert.equal(new Set(roots).size, 20)
  assert.deepEqual(bank.notes.map(n => n.midi), roots)
  let total = 0
  for (const note of bank.notes) {
    assert.equal(note.file, note.midi + '.ogg')
    const bytes = read(note.file)
    assert.equal(bytes.subarray(0, 4).toString('ascii'), 'OggS')
    assert.equal(bytes.length, note.bytes)
    assert.equal(createHash('sha256').update(bytes).digest('hex'), note.sha256, note.file)
    total += bytes.length
  }
  assert(total < 1024 * 1024)
  console.log('Verified 20 CC0 guitar notes,', total, 'bytes', archive ? 'in ASAR' : 'in source')
}

if (process.argv.includes('--packaged')) {
  const { verifyPackagedContent } = require('./verify-packaged-content.cjs')
  const { resources } = verifyPackagedContent(process.env.PACKAGE_DIRECTORY || resolve(__dirname, '../release'), process.platform)
  verifyGuitar(join(resources, 'app.asar'))
} else verifyGuitar()
