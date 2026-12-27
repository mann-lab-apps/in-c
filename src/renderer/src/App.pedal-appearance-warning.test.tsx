// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createPedalAppearanceFixture as fixture } from '../../testing/pedal-appearance-fixture'
import { parseMusicXml } from '../../musicxml'
import { serializeMidi } from './midi/serialize-midi'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSaveFromFileTools, importWarningReport } from './App.warning-harness'
registerAppTestHooks()

it.each(['sign', 'default'] as const)('explains missing pedal signs without calling supported damper playback unsupported: %s', async kind => {
  const xml = fixture(kind), score = parseMusicXml(xml)
  const report = await importWarningReport('pedal.musicxml', xml)
  expect(report.getAllByText(/페달 기호는 화면·PDF에 표시되지 않습니다/)).toHaveLength(2)
  expect(report.getAllByText(/지원하는 댐퍼 페달 재생 정보만 가져옵니다/)[0]).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('페달 기호 손실')
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/part\[|Unrepresented/)
  const path = 'part[1].measure[1].direction[1].pedal[1]'
  expect(report.getByText(path)).not.toBeVisible()
  fireEvent.click(report.getAllByRole('button', { name: '기술 정보' })[0])
  expect(report.getByText(path)).toBeVisible()
  expect(report.getAllByText(/Unrepresented pedal sign /)[0]).toBeVisible()
  expect(playbackMockState.lastScore).toEqual(score)
  expect(serializeMidi(playbackMockState.lastScore!)).toEqual(serializeMidi(score))
  await expectSaveFromFileTools(score)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음')
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})
