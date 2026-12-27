import { expect, it } from 'vitest'
import { validateMusicXml, xmllintAvailable } from '../testing/musicxml-schema'
import { workMovementCases, createWorkMovementFixture, type WorkMovementKind } from '../testing/work-movement-fixture'
import { parseMusicXmlWithReport, serializeMusicXml } from './index'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../project/schema'
import { serializeMidi } from '../renderer/src/midi/serialize-midi'

const kinds = Object.keys(workMovementCases) as WorkMovementKind[]
const losses: Partial<Record<WorkMovementKind, string[]>> = {
  workNumber:['work.work-number'], movementNumber:['movement-number'], differentTitle:['movement-title'],
  all:['work.work-number','movement-number','movement-title'], blankWorkTitle:['movement-title'],
  zeroNumber:['work.work-number','movement-number'], sameNumberText:['work.work-number'],
  escaped:['work.work-number','movement-number','movement-title'], mixed:['work.work-number','movement-number','movement-title']
}
it.each(kinds)('reports the actual root-level %s loss without changing title precedence, score, native, XML or MIDI', kind => {
  const xml = createWorkMovementFixture(kind), actual = parseMusicXmlWithReport(xml)
  const control = parseMusicXmlWithReport(createWorkMovementFixture(kind, true))
  const warnings = actual.report.warnings.filter(warning => warning.message.startsWith('Unrepresented work or movement metadata '))
  expect(warnings.map(warning => warning.path)).toEqual(losses[kind] ?? [])
  expect(warnings.every(warning => warning.code === 'unsupported-notation' && warning.partNumber === undefined && warning.measureNumber === undefined)).toBe(true)
  if (kind === 'escaped') expect(warnings[2].message).toContain('홍 & 김 <검증>')
  if (kind === 'mixed') {
    expect(actual.report.warnings.filter(warning => warning.message.startsWith('Unrepresented creator metadata '))).toHaveLength(1)
    expect(actual.report.warnings.filter(warning => warning.message.startsWith('Unrepresented rights notice '))).toHaveLength(1)
    expect(actual.report.warnings.filter(warning => warning.message.startsWith('Unrepresented credit content '))).toHaveLength(1)
  }
  expect(actual.score).toEqual(control.score)
  expect(serializeMusicXml(actual.score)).toBe(serializeMusicXml(control.score))
  expect(serializeMidi(actual.score)).toEqual(serializeMidi(control.score))
  expect(decodeNativeProject(encodeNativeProject(createNativeProject(actual.score))).score).toEqual(actual.score)
  const copy = parseMusicXmlWithReport(serializeMusicXml(actual.score))
  expect(copy.score).toEqual(actual.score); expect(copy.report.warnings).toEqual([])
  expect(xml).toBe(createWorkMovementFixture(kind))
})
it.skipIf(!xmllintAvailable).each(kinds)('validates %s source and normalized copy with the pinned full offline XSD', kind => {
  const source = createWorkMovementFixture(kind)
  validateMusicXml({ source, copy: serializeMusicXml(parseMusicXmlWithReport(source).score) })
})
