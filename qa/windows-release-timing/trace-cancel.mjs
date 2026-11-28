import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const relativeTest = 'src/renderer/src/App.test.tsx'
const startMarker = "  it.each(['success', 'cancel', 'failure'] as const)('part XML export preserves edits while pending (%s)'"
const endMarker = "\n  it('layout.live-part-view restores"
const hash = contents => createHash('sha256').update(contents).digest('hex')
let originalBlock
const changes = []

for (const root of process.argv.slice(2)) {
  const file = join(root, relativeTest)
  const original = readFileSync(file, 'utf8')
  const source = original.replaceAll('\r\n', '\n')
  const start = source.indexOf(startMarker)
  const end = source.indexOf(endMarker, start)
  assert(start >= 0 && end > start)
  let block = source.slice(start, end)
  if (originalBlock) assert.equal(block, originalBlock)
  originalBlock = block

  const insertAfter = (anchor, addition) => {
    assert.equal(block.split(anchor).length, 2, anchor)
    block = block.replace(anchor, anchor + addition)
  }
  insertAfter('async outcome => {', `
    const { appendFileSync } = await import('node:fs')
    const phaseStart = performance.now()
    const phases: Array<{ name: string, ms: number }> = []
    const mark = (name: string) => phases.push({ name, ms: performance.now() - phaseStart })
`)
  insertAfter("    const { App } = await import('./App')", "\n    mark('app import')")
  insertAfter('    render(<App />)', "\n    mark('render')")
  insertAfter('    await waitFor(() => expect(window.inC.musicXml.exportCopy).toHaveBeenCalledTimes(1))', "\n    mark('export pending')")
  insertAfter("    expect(snapshot).not.toContain('Edited during export')", "\n    mark('title edited')")
  insertAfter('    await waitFor(() => expect(button).toBeEnabled())', "\n    mark('cancel settled')")
  insertAfter("    expect(primary.contents).toContain('Edited during export')", `
    mark('save verified')
    if (outcome === 'cancel' && process.env.STUDIO_QA_CANCEL_PHASES) {
      appendFileSync(process.env.STUDIO_QA_CANCEL_PHASES, JSON.stringify(phases) + '\\n')
    }`)
  const updated = source.slice(0, start) + block + source.slice(end)
  const nativeEndings = original.includes('\r\n') ? updated.replaceAll('\n', '\r\n') : updated
  writeFileSync(file, nativeEndings)
  changes.push({ root, file: relativeTest, beforeSha256: hash(original), instrumentedSha256: hash(nativeEndings) })
}

assert.equal(changes.length, 2)
console.log(JSON.stringify(changes, null, 2))
