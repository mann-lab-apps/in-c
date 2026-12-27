import { expect, it } from 'vitest'
import { validateMusicXmlCases, xmllintAvailable } from '../testing/musicxml-schema'
import { createNotePassFixture, notePassCases } from '../testing/note-pass-fixture'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../project/schema'
import { readTestMidiEvents } from '../testing/midi-events'
import { parseMusicXml, parseMusicXmlWithReport } from './parse'
import { serializeMusicXml } from './serialize'
import { serializeMidi } from '../renderer/src/midi/serialize-midi'

it.each(notePassCases)('diagnoses discarded general note pass conditions in %s without changing current music', kind => {
  const { xml, plain, condition, owner, eventIndex } = createNotePassFixture(kind), original = xml
  const baseline = parseMusicXml(plain), { score, report } = parseMusicXmlWithReport(xml)
  const warnings = report.warnings.filter(w => w.message.startsWith('Pass-specific note '))
  expect(warnings).toHaveLength(condition === undefined ? 0 : 1)
  if (condition !== undefined) expect(warnings[0]).toMatchObject({ code: 'unsupported-notation', partNumber: owner, measureNumber: 7, eventIndex,
    path: `part[${owner}].measure[7].note[${eventIndex}].@time-only`, message: expect.stringContaining(`time-only="${condition}"`) })
  expect(score).toEqual(baseline)
  expect(encodeNativeProject(createNativeProject(score))).toBe(encodeNativeProject(createNativeProject(baseline)))
  expect(decodeNativeProject(encodeNativeProject(createNativeProject(score))).score).toEqual(score)
  expect(serializeMidi(score)).toEqual(serializeMidi(baseline))
  expect(serializeMusicXml(score)).toBe(serializeMusicXml(baseline))
  expect(serializeMusicXml(score)).not.toContain('time-only=')
  expect(xml).toBe(original)
  const ties = report.warnings.filter(w => w.message.startsWith('Pass-specific tie '))
  expect(ties).toEqual(parseMusicXmlWithReport(plain).report.warnings.filter(w => w.message.startsWith('Pass-specific tie ')))
  expect(ties).toHaveLength(kind === 'tie-and-note' ? 2 : 0)
  if (kind === 'control') expect(report.warnings).toEqual([])
})

it('keeps the existing unconditional MIDI explicit instead of pretending that the second-pass note was implemented', () => {
  const { xml } = createNotePassFixture('second-pass'), { score, report } = parseMusicXmlWithReport(xml)
  expect(report.warnings.some(w => w.message.startsWith('Pass-specific note '))).toBe(true)
  const bytes = serializeMidi(score), events = readTestMidiEvents(bytes)
  expect(events.filter(e => e.track === 1 && e.status >> 4 === 9 && e.data[1] > 0).map(e => [e.tick, e.data[0]])).toEqual([[0, 60], [960, 62], [1920, 60], [2880, 62]])
})

it.skipIf(!xmllintAvailable)('validates every source and current copy against pinned complete MusicXML XSD', () => {
  validateMusicXmlCases(notePassCases, kind => {
    const { xml } = createNotePassFixture(kind)
    return { source: xml, copy: serializeMusicXml(parseMusicXml(xml)) }
  })
})
