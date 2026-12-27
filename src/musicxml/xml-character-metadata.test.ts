import { expect,it } from 'vitest'
import { validateMusicXml, xmllintAvailable } from '../testing/musicxml-schema'
import { createXmlCharacterMetadataFixture,xmlCharacterMetadataCases } from '../testing/xml-character-metadata-fixture'
import { parseMusicXmlWithReport,serializeMusicXml } from './index'
import { createNativeProject,encodeNativeProject,decodeNativeProject } from '../project/schema'
import { serializeMidi } from '../renderer/src/midi/serialize-midi'
it.each(xmlCharacterMetadataCases)('preserves $id scalar meaning through the shared XML reference policy',kind=>{
 const source=createXmlCharacterMetadataFixture(kind),{score,report}=parseMusicXmlWithReport(source),control=parseMusicXmlWithReport(createXmlCharacterMetadataFixture(kind,true))
 expect(score).toEqual(control.score);expect(report).toEqual(control.report);expect(serializeMidi(score)).toEqual(serializeMidi(control.score))
 expect(decodeNativeProject(encodeNativeProject(createNativeProject(score))).score).toEqual(control.score)
 const copy=serializeMusicXml(score);expect(copy).toBe(serializeMusicXml(control.score));expect(parseMusicXmlWithReport(copy).score).toEqual(control.score)
})
it.skipIf(!xmllintAvailable).each(xmlCharacterMetadataCases)('validates $id source/scalar/copy with complete offline XSD', kind => {
  const source = createXmlCharacterMetadataFixture(kind)
  validateMusicXml({ source, scalar: createXmlCharacterMetadataFixture(kind, true), copy: serializeMusicXml(parseMusicXmlWithReport(source).score) })
})
