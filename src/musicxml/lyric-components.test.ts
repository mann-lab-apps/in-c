import { expect, it } from 'vitest'
import { validateMusicXml, xmllintAvailable } from '../testing/musicxml-schema'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createLyricComponentsFixture, lyricComponentCases } from '../testing/lyric-components-fixture'
import { parseMusicXmlWithReport, serializeMusicXml } from './index'
import { createNativeProject, encodeNativeProject, decodeNativeProject } from '../project/schema'
import { serializeMidi } from '../renderer/src/midi/serialize-midi'

it.each(lyricComponentCases)('preserves $id text without invented or removed word boundaries',example=>{
  const xml=createLyricComponentsFixture(example),scalar=createLyricComponentsFixture(example,true)
  const {score}=parseMusicXmlWithReport(xml),control=parseMusicXmlWithReport(scalar).score
  const event=score.parts[1].staves[0].measures[1].voices[0].events[0]
  expect(event).toMatchObject({type:'note',lyrics:[{number:1,syllabic:'single',text:example.expected},{number:2,syllabic:'single',text:'둘째 절'}]})
  expect(score).toEqual(control)
  expect(serializeMidi(score)).toEqual(serializeMidi(control))
  const native=encodeNativeProject(createNativeProject(score)),copy=serializeMusicXml(score)
  expect(decodeNativeProject(native).score).toEqual(score)
  expect(parseMusicXmlWithReport(copy).score).toEqual(score)
  expect(serializeMidi(parseMusicXmlWithReport(copy).score)).toEqual(serializeMidi(control))
  const dir=process.env.DDIRORI_LYRIC_COMPONENTS_QA_DIR
  if(dir){mkdirSync(dir,{recursive:true});for(const[name,text]of[['source.musicxml',xml],['scalar.musicxml',scalar],['copy.musicxml',copy],['native.chromatics',native]])writeFileSync(join(dir,example.id+'-'+name),text,{flag:'wx'})}
})
it.skipIf(!xmllintAvailable).each(lyricComponentCases)('validates $id source/copy with complete offline pinned XSD', example => {
  const source = createLyricComponentsFixture(example)
  validateMusicXml({ source, copy: serializeMusicXml(parseMusicXmlWithReport(source).score) })
})
