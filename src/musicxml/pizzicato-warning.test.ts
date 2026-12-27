import { expect, it } from 'vitest'
import { validateMusicXmlCases, xmllintAvailable } from '../testing/musicxml-schema'
import { parseMusicXml, parseMusicXmlWithReport, serializeMusicXml } from './index'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../project/schema'
import { serializeMidi } from '../renderer/src/midi/serialize-midi'
import { createPizzicatoFixture, pizzicatoCases } from '../testing/pizzicato-fixture'
const isPizzicato = (w: { message: string }) => /^Unrepresented (note|sound) pizzicato=/.test(w.message)
it.each(pizzicatoCases)('reports source plucking instructions separately from current music in %s', kind => {
  const { xml, plain, expected } = createPizzicatoFixture(kind), original = xml, baseline = parseMusicXmlWithReport(plain)
  const { score, report } = parseMusicXmlWithReport(xml), warnings = report.warnings.filter(isPizzicato)
  expect(warnings).toHaveLength(expected.length)
  for (const item of expected) expect(warnings).toContainEqual(expect.objectContaining({ code: item.scope === 'note' ? 'unsupported-notation' : 'unsupported-direction', partNumber: item.partNumber,
    measureNumber: 7, ...(item.eventIndex === undefined ? {} : { eventIndex: item.eventIndex }), path: item.path, message: expect.stringContaining(`Unrepresented ${item.scope} pizzicato="${item.value}"`) }))
  expect(report.warnings.filter(w => !isPizzicato(w))).toEqual(baseline.report.warnings)
  expect(score).toEqual(baseline.score);expect(parseMusicXml(xml)).toEqual(score)
  expect(serializeMidi(score)).toEqual(serializeMidi(baseline.score))
  const native = encodeNativeProject(createNativeProject(score))
  expect(native).toBe(encodeNativeProject(createNativeProject(baseline.score)))
  expect(decodeNativeProject(native).score).toEqual(score)
  expect(serializeMusicXml(score)).toBe(serializeMusicXml(baseline.score));expect(serializeMusicXml(score)).not.toContain('pizzicato=')
  expect(xml).toBe(original)
  if (kind === 'control') expect(report.warnings).toEqual([])
  if (kind === 'technical-control') expect(report.warnings.some(w => w.message === 'technical playing instructions are not imported yet.')).toBe(true)
})
it.skipIf(!xmllintAvailable)('validates all pizzicato source/copy fixtures against complete pinned MusicXML XSD', () => {
  validateMusicXmlCases(pizzicatoCases, kind => {
    const { xml } = createPizzicatoFixture(kind)
    return { source: xml, copy: serializeMusicXml(parseMusicXml(xml)) }
  })
})

it.each([
  ['measure-yes', 'yes', 1, 'sound[1]'],
  ['direction-no', 'no', 1, 'direction[1].sound'],
  ['direction-secondary', 'yes', 2, 'direction[1].sound']
] as const)('records the original %s plucking instruction and repeat visits', (kind, value, partNumber, location) => {
  const { xml } = createPizzicatoFixture(kind)
  const conditional = xml.replace(`pizzicato="${value}"`, `pizzicato="${value}" time-only="1, 3"`)
  const baseline = parseMusicXmlWithReport(xml)
  const { score, report } = parseMusicXmlWithReport(conditional)

  expect(baseline.report.warnings[0].repeatCondition).toBeUndefined()
  expect(report.warnings).toEqual([expect.objectContaining({
    code: 'unsupported-direction',
    partNumber,
    measureNumber: 7,
    path: `part[${partNumber}].measure[7].${location}.@pizzicato`,
    repeatCondition: 'sound-pizzicato',
    message: expect.stringContaining(`pizzicato="${value}" time-only="1, 3"`)
  })])
  expect(score).toEqual(baseline.score)
  expect(serializeMidi(score)).toEqual(serializeMidi(baseline.score))
  expect(serializeMusicXml(score)).toBe(serializeMusicXml(baseline.score))
})

it('reports note-local plucking and a note repeat condition separately', () => {
  const { xml } = createPizzicatoFixture('note-yes')
  const conditional = xml.replace('<note pizzicato="yes">', '<note pizzicato="yes" time-only="2">')
  const { report } = parseMusicXmlWithReport(conditional)

  expect(report.warnings.filter(warning => warning.repeatCondition).map(warning => warning.repeatCondition)).toEqual(['note'])
  expect(report.warnings.find(isPizzicato)).toMatchObject({
    partNumber: 1,
    eventIndex: 1,
    path: 'part[1].measure[7].note[1].@pizzicato'
  })
})
