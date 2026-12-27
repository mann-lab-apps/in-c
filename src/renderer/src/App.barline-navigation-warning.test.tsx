// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createBarlineFermataFixture as fixture } from '../../testing/barline-fermata-fixture'
import { parseMusicXml } from '../../musicxml'
import { serializeMidi } from './midi/serialize-midi'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectMeasureWarnings, expectSaveFromFileTools, importWarningReport } from './App.warning-harness'
registerAppTestHooks()

it('explains omitted barline navigation marks in Korean with their independent source address', async () => {
  const xml = fixture('<segno/>'), score = parseMusicXml(xml)
  const report = await importWarningReport('barline.musicxml', xml)
  expect(report.getByText(/마디선의 세뇨·코다 정보를 가져오지 못했습니다/)).toBeVisible()
  expect(report.getByText(/원본 MusicXML을 보관하고/)).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('마디선 세뇨·코다 손실')
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/part\[|Unrepresented/)
  const path = 'part[1].measure[1].barline[1].segno'
  expect(report.getByText(path)).not.toBeVisible()
  fireEvent.click(report.getByRole('button', { name: '기술 정보' }))
  expect(report.getByText(path)).toBeVisible()
  expect(report.getByText(/Unrepresented barline navigation marker /)).toHaveTextContent('"location":"right"')
  expect(playbackMockState.lastScore).toEqual(score)
  expect(serializeMidi(playbackMockState.lastScore!)).toEqual(serializeMidi(score))
  await expectSaveFromFileTools(score)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음')
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})

it.each(['same-family', 'mixed-technical'] as const)('groups only repeated barline navigation diagnostics: %s', async kind => {
  const raw = fixture('<segno/>'), measure = raw.match(/<measure number="1">[\s\S]*?<\/measure>/)![0]
  const repeated = raw.replace(measure, Array.from({ length: 30 }, (_, i) => measure.replace('number="1"', `number="${i + 1}"`)).join(''))
  const xml = kind === 'mixed-technical' ? repeated.replace('<notations></notations>', '<notations><technical><fingering>2</fingering></technical></notations>') : repeated
  const report = await importWarningReport('many-barline-fermatas.musicxml', xml)
  expectMeasureWarnings(report, kind, {
    mixed: /연주 기법 표기를 가져오지 못했습니다/
  })
  expect(playbackMockState.lastScore).toEqual(parseMusicXml(xml))
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})
