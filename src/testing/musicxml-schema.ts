import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect } from 'vitest'

const schema = fileURLToPath(new URL('../musicxml/schema/musicxml-4.0/', import.meta.url))
export const xmllintAvailable = spawnSync('xmllint', ['--version']).status === 0

// The checked-in schema is immutable during a suite.
let verified = false
export function verifySchemaFiles() {
  if (verified) return
  const manifest = JSON.parse(readFileSync(join(schema, 'SOURCE.json'), 'utf8'))
  expect(manifest.version).toBe('4.0')
  expect(manifest.files).toHaveLength(3)
  for (const entry of manifest.files) {
    const bytes = readFileSync(join(schema, entry.file))
    expect(createHash('sha256').update(bytes).digest('hex'), entry.file).toBe(entry.sha256)
  }
  verified = true
}

type Documents = Record<string, string>

// One schema load per batch. Short relative names keep the command line bounded
// and identify the failing fixture even after the temporary directory is gone.
export function validateMusicXml(documents: Documents) {
  const entries = Object.entries(documents)
  if (!entries.length) throw new Error('Expected at least one MusicXML document')
  verifySchemaFiles()
  const directory = mkdtempSync(join(tmpdir(), 'studio-xsd-'))
  try {
    const files = entries.map(([label, xml], index) => {
      const file = `${index}-${label.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)}.musicxml`
      writeFileSync(join(directory, file), xml)
      return file
    })
    const result = spawnSync('xmllint', ['--nonet', '--noout', '--schema', join(schema, 'musicxml.xsd'), ...files], {
      cwd: directory, encoding: 'utf8', timeout: 10000,
      env: { ...process.env, XML_CATALOG_FILES: join(schema, 'catalog.xml') }
    })
    if (result.error) throw result.error
    expect(result.status, result.stderr).toBe(0)
    files.forEach((file, index) => {
      expect(readFileSync(join(directory, file), 'utf8'), file).toBe(entries[index][1])
    })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

export function validateMusicXmlCases<T extends string>(cases: readonly T[], create: (kind: T) => Documents) {
  const documents: Documents = {}
  for (const kind of cases) {
    for (const [name, xml] of Object.entries(create(kind))) {
      const label = `${kind}-${name}`
      if (Object.hasOwn(documents, label)) throw new Error(`Duplicate MusicXML fixture: ${label}`)
      documents[label] = xml
    }
  }
  validateMusicXml(documents)
}
