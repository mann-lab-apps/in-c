import { expect, it } from 'vitest'
import { validateMusicXmlCases, xmllintAvailable } from '../testing/musicxml-schema'
import { parseMusicXml, parseMusicXmlWithReport, serializeMusicXml } from './index'
import { expandScoreRepeatsForMusicXml } from './expand-repeats'
import { createExpressionPositionFixture, expressionPositionCases } from '../testing/expression-position-fixture'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../project/schema'
import { serializeMidi } from '../renderer/src/midi/serialize-midi'
import { createPlaybackTimeline } from '../renderer/src/playback/timeline'

it.each(expressionPositionCases)('preserves the source musical cursor and divisions for expression text: %s', kind => {
  const f = createExpressionPositionFixture(kind), original = f.xml
  const result = parseMusicXmlWithReport(f.xml), expression = result.score.expressionTexts!
  expect(expression).toHaveLength(1)
  expect(expression[0]).toMatchObject({ tick: f.tick, text: f.text, measureId: 'measure-7' })
  expect(result.report.warnings).toEqual([])
  const withoutText = parseMusicXml(f.xml.replace(/<direction\b[\s\S]*?<\/direction>/g, ''))
  expect({ ...result.score, expressionTexts: undefined }).toEqual(withoutText)
  expect(serializeMidi(result.score)).toEqual(serializeMidi(withoutText))
  expect(createPlaybackTimeline(result.score)).toEqual(createPlaybackTimeline(withoutText))
  expect(decodeNativeProject(encodeNativeProject(createNativeProject(result.score))).score).toEqual(result.score)
  const copy = parseMusicXml(serializeMusicXml(result.score))
  expect(copy.expressionTexts?.map(t => ({ tick: t.tick, text: t.text }))).toEqual([{tick:f.tick,text:f.text}])
  expect(serializeMidi(copy)).toEqual(serializeMidi(result.score))
  const expanded = parseMusicXml(serializeMusicXml(expandScoreRepeatsForMusicXml(result.score)))
  expect(expanded.expressionTexts?.map(t => ({ tick: t.tick, text: t.text }))).toEqual(Array.from({length:kind==='repeat-mid'?2:1},()=>({tick:f.tick,text:f.text})))
  expect(f.xml).toBe(original)
})

it.skipIf(!xmllintAvailable)('validates expression timing source and both XML modes against pinned MusicXML XSD', () => {
  validateMusicXmlCases(expressionPositionCases, kind => {
    const { xml } = createExpressionPositionFixture(kind)
    const score = parseMusicXml(xml)
    return { source: xml, copy: serializeMusicXml(score), expanded: serializeMusicXml(expandScoreRepeatsForMusicXml(score)) }
  })
})
