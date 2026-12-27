// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createNotationContainerFixture as fixture } from '../../testing/notation-container-fixture'
import { parseMusicXml } from '../../musicxml'
import { serializeMidi } from './midi/serialize-midi'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectMeasureWarnings, expectSaveFromFileTools, importWarningReport } from './App.warning-harness'
registerAppTestHooks()
const source = () => fixture(['<articulations><staccato/></articulations>']).replace('<notations>', '<notations print-object="no">')
function repeated(count: number): string {
  const xml = source(), measure = xml.match(/<measure number="1">[\s\S]*?<\/measure>/)![0]
  return xml.replace(measure, Array.from({ length: count }, (_, index) => measure.replace('number="1"', `number="${index + 1}"`)).join(''))
}

it('explains notation visibility loss in Korean and preserves the score/native output', async () => {
  const xml = source(), score = parseMusicXml(xml)
  const report = await importWarningReport('hidden-notation.musicxml', xml)
  expect(report.getByText(/표기 기호의 숨김 설정은 보존하지 못했습니다/)).toBeVisible()
  expect(report.getByText(/원본 MusicXML을 보관하고/)).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('표기 기호 숨김 설정 손실')
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/part\[|Unrepresented/)
  const path = 'part[1].measure[1].note[1].notations.@print-object'
  expect(report.getByText(path)).not.toBeVisible()
  fireEvent.click(report.getByRole('button', { name: '기술 정보' }))
  expect(report.getByText(path)).toBeVisible()
  expect(report.getByText(/Unrepresented notation visibility /)).toHaveTextContent('"printObject":"no"')
  expect(playbackMockState.lastScore).toEqual(score)
  expect(serializeMidi(playbackMockState.lastScore!)).toEqual(serializeMidi(score))
  await expectSaveFromFileTools(score)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음')
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})

it.each(['same-family', 'mixed-technical'] as const)('keeps report grouping limited to repeated notation visibility: %s', async kind => {
  const raw = repeated(30), xml = kind === 'mixed-technical' ? raw.replace('</notations>', '<technical><fingering>2</fingering></technical></notations>') : raw
  const report = await importWarningReport('many-hidden-notation.musicxml', xml)
  expectMeasureWarnings(report, kind, {
    summary: /원본의 표기 기호 숨김 설정은 보존하지 못했습니다/,
    mixed: /연주 기법 표기를 가져오지 못했습니다/
  })
  expect(playbackMockState.lastScore).toEqual(parseMusicXml(xml))
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})
