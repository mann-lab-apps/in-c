// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createHarmonyDegreeFixture } from '../../testing/harmony-degree-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSavedProject, importWarningReport } from './App.warning-harness'
registerAppTestHooks()

it.each(['add', 'hidden'] as const)('explains %s chord-degree loss before technical detail without changing score or starting playback', async kind => {
  const source = createHarmonyDegreeFixture(kind), score = parseMusicXml(source)
  const report = await importWarningReport('chord-degree.musicxml', source)
  expect(report.getAllByText(/코드 심벌의 추가·변경·생략 구성음 정보는 보존하지 못했습니다/)).toHaveLength(1)
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('코드 구성음 정보 손실')
  const path = 'part[2].measure[2].harmony[1].degree[1]'
  expect(report.getByText(path)).not.toBeVisible(); expect(playbackMockState.lastScore).toEqual(score)
  const technical = report.getByRole('button', { name: '기술 정보' })
  fireEvent.keyDown(technical, { key: ' ', code: 'Space' }); expect(playbackMockState.play).not.toHaveBeenCalled()
  fireEvent.click(technical); expect(report.getByText(path)).toBeVisible()
  expect(report.getByText(/Unrepresented chord degree /)).toBeVisible()
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
  await expectSavedProject(score)
})
