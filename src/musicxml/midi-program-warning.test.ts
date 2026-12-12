import { it, expect } from 'vitest'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createMidiProgramFixture, type MidiProgramCase } from '../testing/midi-program-fixture'
import { parseMusicXml, parseMusicXmlWithReport } from './parse'
import { serializeMusicXml } from './serialize'
import { createNativeProject, encodeNativeProject } from '../project/schema'
import { serializeMidi } from '../renderer/src/midi/serialize-midi'

const definitions = [
 { kind: 'initial', part: 1, paths: ['part-list.score-part[1].midi-instrument[1].midi-program'], values: ['71'] },
 { kind: 'matching', part: 1, paths: ['part-list.score-part[1].midi-instrument[1].midi-program'], values: ['1'] },
 { kind: 'secondary', part: 2, paths: ['part-list.score-part[2].midi-instrument[1].midi-program'], values: ['128'] },
 { kind: 'reordered', part: 1, paths: ['part-list.score-part[2].midi-instrument[1].midi-program'], values: ['71'] },
 { kind: 'direct', part: 1, paths: ['part[1].measure[2].sound[1].midi-instrument[1].midi-program'], values: ['73'] },
 { kind: 'direction', part: 2, paths: ['part[2].measure[2].direction[1].sound.midi-instrument[1].midi-program'], values: ['73'] },
 { kind: 'both', part: 1, paths: ['part-list.score-part[1].midi-instrument[1].midi-program', 'part[1].measure[2].sound[1].midi-instrument[1].midi-program'], values: ['71', '73'] },
 { kind: 'definition-only', part: 1, paths: [], values: [] },
 { kind: 'control', part: 1, paths: [], values: [] }
] satisfies { kind: MidiProgramCase; part: number; paths: string[]; values: string[] }[]

it.each(definitions)('reports unpreserved explicit MIDI program metadata for $kind', entry => {
 const { xml, baselineXml } = createMidiProgramFixture(entry.kind)
 const { score, report } = parseMusicXmlWithReport(xml), baseline = parseMusicXml(baselineXml)
 const midi = serializeMidi(score), output = process.env.DDIRORI_PROGRAM_IMPORT_QA_DIR
 if (output) {
  const dir = join(output, entry.kind)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'source.musicxml'), xml)
  writeFileSync(join(dir, 'baseline.musicxml'), baselineXml)
  writeFileSync(join(dir, 'expected.chromatics'), encodeNativeProject(createNativeProject(baseline)))
  writeFileSync(join(dir, 'expected.mid'), serializeMidi(baseline))
  writeFileSync(join(dir, 'expected.musicxml'), serializeMusicXml(baseline))
  writeFileSync(join(dir, 'warnings.json'), JSON.stringify(report, null, 2))
  writeFileSync(join(dir, 'case.json'), JSON.stringify(entry, null, 2))
 }
 expect(score).toEqual(baseline)
 expect(midi).toEqual(serializeMidi(baseline))
 expect(serializeMusicXml(score)).toBe(serializeMusicXml(baseline))
 expect(report.warnings.map(warning => warning.path)).toEqual(entry.paths)
 for (const [index, warning] of report.warnings.entries()) {
  expect(warning.code).toBe('unsupported-direction')
  expect(warning.partNumber).toBe(entry.part)
  expect(warning.message).toContain(`Explicit MIDI instrument program (${entry.values[index]})`)
  if (warning.path.startsWith('part-list.')) expect(warning.measureNumber).toBeUndefined()
  else expect(warning.measureNumber).toBe(2)
 }
})

it('keeps each inline MIDI value with the original repeat visits and instrument reference', () => {
  const { xml } = createMidiProgramFixture('direct')
  const source = xml.replace('<sound>', '<sound time-only="1, 3">')
    .replace('<midi-program>73</midi-program>', [
      '<midi-channel>9</midi-channel>', '<midi-name>Switch Strings</midi-name>',
      '<midi-bank>129</midi-bank>', '<midi-program>73</midi-program>', '<midi-unpitched>36</midi-unpitched>',
      '<volume>0</volume>', '<pan>-30</pan>', '<elevation>10</elevation>'
    ].join(''))
  const ordinary = parseMusicXmlWithReport(source.replace(' time-only="1, 3"', ''))
  const { score, report } = parseMusicXmlWithReport(source)
  const expected = {
    'midi-program': 'program (73)', 'midi-bank': 'value="129"', 'midi-channel': 'value="9"',
    'midi-unpitched': 'value="36"', 'midi-name': 'value="Switch Strings"',
    volume: 'value="0"', pan: 'value="-30"', elevation: 'value="10"'
  }

  expect(report.warnings).toHaveLength(Object.keys(expected).length)
  Object.entries(expected).forEach(([field, value]) => {
    const warning = report.warnings.find(item => item.path.endsWith(`.${field}`))
    expect(warning).toMatchObject({
      partNumber: 1, measureNumber: 2, path: `part[1].measure[2].sound[1].midi-instrument[1].${field}`,
      repeatCondition: 'sound-midi'
    })
    expect(warning?.message).toContain(value)
    expect(warning?.message).toContain('instrument="P1-I1"')
    expect(warning?.message).toContain('time-only="1, 3"')
  })
  expect(ordinary.report.warnings.every(warning => warning.repeatCondition === undefined)).toBe(true)
  expect(serializeMidi(score)).toEqual(serializeMidi(ordinary.score))
  expect(score).toEqual(ordinary.score)
})

it('protects a repeat-specific direction device without a MIDI program', () => {
  const { xml } = createMidiProgramFixture('direction')
  const source = xml.replace('<sound>', '<sound time-only="2">')
    .replace(/<midi-instrument[^>]*>.*?<\/midi-instrument>/,
      '<midi-device id="P2-I1" port="3">Studio Out</midi-device>')
  const { report } = parseMusicXmlWithReport(source)

  expect(report.warnings).toEqual([expect.objectContaining({
    partNumber: 2, measureNumber: 2, repeatCondition: 'sound-midi',
    path: 'part[2].measure[2].direction[1].sound.midi-device[1]',
    message: expect.stringContaining('name="Studio Out", port="3", instrument="P2-I1"')
  })])
  expect(report.warnings[0].message).toContain('time-only="2"')
})

it('does not produce a repeat warning for an empty instrument reference', () => {
  const { xml } = createMidiProgramFixture('direct')
  const source = xml.replace('<sound>', '<sound time-only="2">')
    .replace('<midi-program>73</midi-program>', '')
  const { report } = parseMusicXmlWithReport(source)

  expect(report.warnings).toEqual([])
})
