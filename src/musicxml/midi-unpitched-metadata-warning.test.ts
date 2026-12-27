import { it, expect } from 'vitest'
import { validateMusicXmlCases, xmllintAvailable } from '../testing/musicxml-schema'
import { createMidiUnpitchedMetadataFixture, midiUnpitchedMetadataCases } from '../testing/midi-unpitched-metadata-fixture'
import { parseMusicXmlWithReport } from './parse'
import { serializeMusicXml } from './serialize'
import { createNativeProject, encodeNativeProject } from '../project/schema'
import { serializeMidi } from '../renderer/src/midi/serialize-midi'

it.each(midiUnpitchedMetadataCases)('reports %s source unpitched assignment without changing musical data or existing warnings', kind => {
  const f = createMidiUnpitchedMetadataFixture(kind), a = parseMusicXmlWithReport(f.xml), b = parseMusicXmlWithReport(f.baselineXml)
  const target = (path: string) => path.endsWith('.midi-unpitched')
  const actual = a.report.warnings.filter(w => target(w.path))
  const control = kind === 'definition-only' || kind === 'control'
  const prefix = kind === 'direct' ? 'part[1].measure[2].sound[1]' : kind === 'direction'
    ? 'part[2].measure[2].direction[1].sound' : `part-list.score-part[${kind === 'secondary' || kind === 'reordered' ? 2 : 1}]`
  const paths = control ? [] : [`${prefix}.midi-instrument[1].midi-unpitched`, ...(kind === 'multiple' ? [`${prefix}.midi-instrument[2].midi-unpitched`] : [])]
  expect(actual.map(w => w.path)).toEqual(paths)
  for (const [index, warning] of actual.entries()) {
    const part = kind === 'secondary' || kind === 'direction' ? 2 : 1
    expect(warning).toMatchObject({ code: 'unsupported-direction', partNumber: part, path: paths[index] })
    if (kind === 'direct' || kind === 'direction') expect(warning.measureNumber).toBe(2)
    else expect(warning).not.toHaveProperty('measureNumber')
    expect(warning.message).toContain('Unrepresented MIDI instrument unpitched ')
    expect(warning.message).toContain(`value="${index === 1 ? 128 : f.value}"`)
    expect(warning.message).toContain(`instrument="P${part}-I${index + 1}"`)
  }
  expect(a.report.warnings.filter(w => !target(w.path))).toEqual(b.report.warnings)
  expect(a.score).toEqual(b.score)
  expect(encodeNativeProject(createNativeProject(a.score))).toBe(encodeNativeProject(createNativeProject(b.score)))
  expect(serializeMidi(a.score)).toEqual(serializeMidi(b.score))
  expect(serializeMusicXml(a.score)).toBe(serializeMusicXml(b.score))
})

it.skipIf(!xmllintAvailable)('validates all source/control/copy fixtures against the pinned full XSD', () => {
  validateMusicXmlCases(midiUnpitchedMetadataCases, kind => {
    const { xml, baselineXml } = createMidiUnpitchedMetadataFixture(kind)
    return { source: xml, control: baselineXml, copy: serializeMusicXml(parseMusicXmlWithReport(xml).score) }
  })
})
