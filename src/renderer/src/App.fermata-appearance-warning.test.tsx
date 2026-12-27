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
const source = () => fixture(['<fermata type="inverted"/>'])

it('explains lost fermata appearance in Korean, retains source details and preserves Native/music', async () => {
  const xml = source(), score = parseMusicXml(xml)
  const report = await importWarningReport('inverted.musicxml', xml)
  expect(report.getByText(/원본 페르마타의 모양·방향·개수는 보존하지 못했습니다/)).toBeVisible()
  expect(report.getByText(/현재는 기본형 하나로 표시합니다/)).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('페르마타 모양·방향·개수 손실')
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/part\[|Unrepresented/)
  const path = 'part[1].measure[1].note[1].notations.fermata'
  expect(report.getByText(path)).not.toBeVisible()
  fireEvent.click(report.getByRole('button', { name: '기술 정보' }))
  expect(report.getByText(path)).toBeVisible()
  expect(report.getByText(/Unrepresented fermata appearance /)).toHaveTextContent('"type":"inverted"')
  expect(playbackMockState.lastScore).toEqual(score)
  expect(serializeMidi(playbackMockState.lastScore!)).toEqual(serializeMidi(score))
  await expectSaveFromFileTools(score)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음')
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})

it.each(['same-family', 'mixed-technical'] as const)('groups only the repeated fermata appearance family: %s', async kind => {
  const raw = source(), measure = raw.match(/<measure number="1">[\s\S]*?<\/measure>/)![0]
  const repeated = raw.replace(measure, Array.from({ length: 30 }, (_, i) => measure.replace('number="1"', `number="${i + 1}"`)).join(''))
  const xml = kind === 'mixed-technical' ? repeated.replace('</notations>', '<technical><fingering>2</fingering></technical></notations>') : repeated
  const report = await importWarningReport('many-fermatas.musicxml', xml)
  expectMeasureWarnings(report, kind, {
    summary: /원본의 페르마타 모양·방향·개수는 보존하지 못했습니다/,
    mixed: /연주 기법 표기를 가져오지 못했습니다/
  })
  expect(playbackMockState.lastScore).toEqual(parseMusicXml(xml))
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})
