// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { createStackedHarmonyFixture } from '../../testing/stacked-harmony-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks, openStudioWorkspace } from './App.test-harness'
import { expectSavedProject, importWarningReport } from './App.warning-harness'
registerAppTestHooks()
it.each(['vertical', 'triple'] as const)('explains %s stacked harmony loss and keeps dirty copy/native/undo contracts', async kind => {
  const source = createStackedHarmonyFixture(kind), score = parseMusicXml(source)
  const report = await importWarningReport('stacked.musicxml', source)
  expect(report.getByText(/한 코드 심벌 안에 쌓은 여러 화음의 구조는 보존하지 못했습니다/)).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('겹친 화음 정보 손실')
  const path = 'part[2].measure[2].harmony[1]'; expect(report.getByText(path)).not.toBeVisible()
  fireEvent.click(report.getByRole('button', { name: '기술 정보' })); expect(report.getByText(path)).toBeVisible()
  expect(report.getByText(/Unrepresented stacked harmony/)).toHaveTextContent(`chords="${kind === 'triple' ? 3 : 2}"`)
  fireEvent.keyDown(report.getByRole('button', { name: '기술 정보' }), { key: 'ArrowDown', code: 'ArrowDown' })
  expect(playbackMockState.lastScore).toEqual(score); expect(playbackMockState.play).not.toHaveBeenCalled()
  fireEvent.keyDown(screen.getByTestId('notation-preview'), { key: 'ArrowUp', code: 'ArrowUp' })
  const edited = structuredClone(playbackMockState.lastScore), selected = screen.getByTestId('notation-preview').getAttribute('data-selected-event-id')
  expect(edited).not.toEqual(score); expect(selected).toBeTruthy()
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true }); expect(playbackMockState.lastScore).toEqual(score)
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true }); expect(playbackMockState.lastScore).toEqual(edited)
  openStudioWorkspace('내보내기'); fireEvent.click(screen.getByRole('button', { name: 'MusicXML 내보내기' }))
  await waitFor(() => expect(window.inC.musicXml.exportCopy).toHaveBeenCalledOnce())
  const copy = vi.mocked(window.inC.musicXml.exportCopy).mock.calls[0][0].contents
  expect(parseMusicXml(copy).harmonies).toBeUndefined()
  expect(playbackMockState.lastScore).toEqual(edited)
  expect(screen.getByTestId('notation-preview').getAttribute('data-selected-event-id')).toBe(selected)
  expect(document.querySelector('.editor-status')).toHaveTextContent('1회 수정')
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
  await expectSavedProject(JSON.parse(JSON.stringify(edited)))
})
