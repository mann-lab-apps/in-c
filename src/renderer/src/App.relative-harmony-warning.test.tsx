// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createRelativeHarmonyFixture } from '../../testing/relative-harmony-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks, openStudioWorkspace } from './App.test-harness'
import { expectSavedProject, importWarningReport } from './App.warning-harness'
registerAppTestHooks()

it.each(['function', 'numeral-key'] as const)('explains %s relative harmony before the existing copy refusal and keeps the native document', async kind => {
  const source = createRelativeHarmonyFixture(kind), score = parseMusicXml(source)
  const report = await importWarningReport('relative.musicxml', source)
  expect(report.getByText(/로마 숫자·숫자 코드의 상대 화성 정보는 보존하지 못했습니다/)).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('상대 화성 정보 손실')
  const path = `part[2].measure[2].harmony[1].${kind === 'function' ? 'function' : 'numeral'}[1]`
  expect(report.getByText(path)).not.toBeVisible()
  fireEvent.click(report.getByRole('button', { name: '기술 정보' })); expect(report.getByText(path)).toBeVisible()
  fireEvent.keyDown(report.getByRole('button', { name: '기술 정보' }), { key: 'ArrowDown', code: 'ArrowDown' })
  expect(playbackMockState.lastScore).toEqual(score); expect(playbackMockState.play).not.toHaveBeenCalled()
  fireEvent.keyDown(screen.getByTestId('notation-preview'), { key: 'ArrowUp', code: 'ArrowUp' })
  const edited = structuredClone(playbackMockState.lastScore)
  expect(edited).not.toEqual(score)
  const selected = screen.getByTestId('notation-preview').getAttribute('data-selected-event-id')
  expect(selected).toBeTruthy()
  openStudioWorkspace('내보내기'); fireEvent.click(screen.getByRole('button', { name: 'MusicXML 내보내기' }))
  await waitFor(() => expect(document.querySelector('.studio-status__result')).toHaveTextContent('화음 구조를 MusicXML로 보존할 수 없습니다'))
  expect(window.inC.musicXml.exportCopy).not.toHaveBeenCalled()
  expect(playbackMockState.lastScore).toEqual(edited)
  expect(screen.getByTestId('notation-preview').getAttribute('data-selected-event-id')).toBe(selected)
  expect(document.querySelector('.editor-status')).toHaveTextContent('1회 수정')
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true }); expect(playbackMockState.lastScore).toEqual(score)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: true }); expect(playbackMockState.lastScore).toEqual(edited)
  await expectSavedProject(JSON.parse(JSON.stringify(edited)))
})
