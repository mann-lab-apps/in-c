import { expect, it } from 'vitest'
import { validateMusicXmlCases, xmllintAvailable } from '../testing/musicxml-schema'
import { parseMusicXml, parseMusicXmlWithReport, serializeMusicXml } from './index'
import { expandScoreRepeatsForMusicXml } from './expand-repeats'
import { createExpressionOwnerFixture } from '../testing/expression-owner-fixture'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../project/schema'
import { serializeMidi } from '../renderer/src/midi/serialize-midi'

it.each(['grand-staff','ensemble'] as const)('keeps filtered direction identity, concrete ownership and source cursor for %s',kind=>{
  const {xml,expected}=createExpressionOwnerFixture(kind),parsed=parseMusicXmlWithReport(xml),score=parsed.score
  expect(parsed.report.warnings).toEqual([])
  for(const candidate of [score,parseMusicXml(serializeMusicXml(score)),parseMusicXml(serializeMusicXml(expandScoreRepeatsForMusicXml(score)))]){
    expect(candidate.expressionTexts).toHaveLength(expected.length)
    expect(new Set(candidate.expressionTexts!.map(t=>t.id)).size).toBe(expected.length)
    for(const owner of expected){
      const measure=candidate.parts.find(p=>p.id===owner.partId)!.staves[owner.staff-1].measures[0]
      expect(candidate.expressionTexts!.filter(t=>t.measureId===measure.id)).toEqual([expect.objectContaining({tick:owner.tick,text:'dolce'})])
    }
    expect(serializeMidi(candidate)).toEqual(serializeMidi(score))
  }
  const withoutText=parseMusicXml(xml.replace(/<direction\b[\s\S]*?<\/direction>/g,''))
  expect({...score,expressionTexts:undefined}).toEqual(withoutText)
  expect(serializeMidi(score)).toEqual(serializeMidi(withoutText))
  expect(decodeNativeProject(encodeNativeProject(createNativeProject(score))).score).toEqual(score)
})

it.skipIf(!xmllintAvailable)('validates all ownership source and both output modes with pinned MusicXML XSD', () => {
  validateMusicXmlCases(['grand-staff', 'ensemble'] as const, kind => {
    const { xml } = createExpressionOwnerFixture(kind)
    const score = parseMusicXml(xml)
    return { source: xml, copy: serializeMusicXml(score), expanded: serializeMusicXml(expandScoreRepeatsForMusicXml(score)) }
  })
})
