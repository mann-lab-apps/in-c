import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { validateMusicXml, validateMusicXmlCases, xmllintAvailable } from './musicxml-schema'

const valid = readFileSync(new URL('../musicxml/fixtures/single-part-treble.musicxml', import.meta.url), 'utf8')
const invalid = '<score-partwise/>'

it('does not silently validate an empty set', () => {
  expect(() => validateMusicXml({})).toThrow('at least one MusicXML document')
})

it('does not let a duplicate case replace an earlier input', () => {
  expect(() => validateMusicXmlCases(['same', 'same'], () => ({ source: valid }))).toThrow('same-source')
})

it.skipIf(!xmllintAvailable)('validates every input, including files after the first', () => {
  validateMusicXml({ first: valid, last: valid })
  expect(() => validateMusicXml({ bad: invalid, last: valid })).toThrow('bad.musicxml')
  expect(() => validateMusicXml({ first: valid, bad: invalid })).toThrow('bad.musicxml')
})
