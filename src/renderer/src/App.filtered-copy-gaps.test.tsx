// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { createNativeProject, encodeNativeProject } from '../../project/schema'
import { createRest } from '../../score-core'
import { createPracticeLoopFixture } from '../../testing/practice-loop-fixture'
import { chooseSelectionFilter, openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'

registerAppTestHooks()

it.each([
  ['notes', '음표만', [1], '복사', 'c', '선택 필터에서 쉼표가 제외되어 음표 사이가 끊겼습니다. 이어진 음표만 선택해 주세요.'],
  ['rests', '쉼표만', [0, 2], '복사', 'c', '선택 필터에서 음표가 제외되어 쉼표 사이가 끊겼습니다. 이어진 쉼표만 선택해 주세요.'],
  ['notes', '음표만', [1], '잘라내기', 'x', '선택 필터에서 쉼표가 제외되어 음표 사이가 끊겼습니다. 이어진 음표만 선택해 주세요.'],
  ['notes', '음표만', [1], '붙여넣기', 'v', '선택 필터에서 쉼표가 제외되어 음표 사이가 끊겼습니다. 이어진 음표만 선택해 주세요.']
] as const)('explains the gap for %s (%s, rests at %j) before %s', async (filter, filterLabel, rests, action, key, reason) => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const score = createPracticeLoopFixture()
  const events = score.parts[0].staves[0].measures[0].voices[0].events
  for (const index of rests) {
    const { id, position, duration } = events[index]
    events[index] = createRest({ id, position, duration })
  }
  vi.mocked(window.inC.project.open).mockResolvedValueOnce({
    filePath: '/fixture/filtered-gap.chromatics',
    fileName: 'filtered-gap.chromatics',
    contents: encodeNativeProject(createNativeProject(score))
  })
  const { App } = await import('./App')
  render(<App />)
  openStudioWorkspace('파일')
  fireEvent.click(within(screen.getByRole('group', { name: '파일 작업' })).getByRole('button', { name: '프로젝트 열기' }))
  await screen.findByText('filtered-gap.chromatics을 열었습니다.')
  const before = structuredClone(playbackMockState.lastScore)
  const preview = within(screen.getByTestId('notation-preview'))
  const select = (id: string, shiftKey = false) =>
    fireEvent.click(preview.getByRole('button', { name: `${id} 선택` }), { shiftKey })

  select('lower-note-0')
  if (action === '붙여넣기') select('lower-note-2', true)
  fireEvent.keyDown(window, { key: 'c', code: 'KeyC', ctrlKey: true })
  select('upper-note-0')
  select('upper-note-2', true)
  openStudioWorkspace('파일')
  chooseSelectionFilter('선택 필터', filter)
  const label = action === '복사' ? `선택 범위에서 ${filterLabel} 복사`
    : action === '잘라내기' ? '선택 음표·쉼표 잘라내기' : '선택 범위에 붙여넣기'
  const edit = within(screen.getByRole('group', { name: '선택 편집' }))
  const button = edit.getByRole('button', { name: label })
  expect(button).toHaveAttribute('aria-disabled', 'true')
  expect(button).toHaveAccessibleDescription(reason)
  fireEvent.click(button)
  fireEvent.keyDown(window, { key, code: `Key${key.toUpperCase()}`, ctrlKey: true })
  expect(document.querySelector('.editor-status')).toHaveTextContent(reason)
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
  expect(playbackMockState.lastScore).toEqual(before)

  chooseSelectionFilter('선택 필터', 'notes-and-rests')
  select('upper-note-4')
  if (action === '붙여넣기') select('upper-note-6', true)
  fireEvent.keyDown(window, { key: 'v', code: 'KeyV', ctrlKey: true })
  expect(playbackMockState.lastScore!.parts[0].staves[0].measures[1].voices[0].events[0])
    .toMatchObject({ type: 'note', pitch: { step: 'E', octave: 4 } })
  expect(document.querySelector('.editor-status')).toHaveTextContent('1회 수정')
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(before)
})

it.each([
  ['copy', '선택 필터가 여러 마디의 일부 음표·쉼표를 제외합니다. 선택 필터를 ‘전체’로 바꿔 다시 복사해 주세요.'],
  ['paste-range', '선택 필터가 대상 마디의 일부 음표·쉼표를 제외합니다. 선택 필터를 ‘전체’로 바꿔 다시 붙여넣어 주세요.'],
  ['paste-start', '첫 마디나 첫 음표·쉼표를 시작점으로 쓰려면 선택 필터를 ‘전체’로 바꿔 주세요.']
] as const)('explains how to retry a filtered multi-measure %s', async (action, reason) => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const score = createPracticeLoopFixture()
  for (const part of score.parts) {
    const events = part.staves[0].measures[0].voices[0].events
    const { id, position, duration } = events[1]
    events[1] = createRest({ id, position, duration })
  }
  vi.mocked(window.inC.project.open).mockResolvedValueOnce({
    filePath: '/fixture/filtered-bars.chromatics',
    fileName: 'filtered-bars.chromatics',
    contents: encodeNativeProject(createNativeProject(score))
  })
  const { App } = await import('./App')
  render(<App />)
  openStudioWorkspace('파일')
  fireEvent.click(within(screen.getByRole('group', { name: '파일 작업' })).getByRole('button', { name: '프로젝트 열기' }))
  await screen.findByText('filtered-bars.chromatics을 열었습니다.')
  const before = structuredClone(playbackMockState.lastScore)
  const preview = within(screen.getByTestId('notation-preview'))
  const select = (id: string, shiftKey = false) =>
    fireEvent.click(preview.getByRole('button', { name: `${id} 선택` }), { shiftKey })
  const shortcut = (key: string) => fireEvent.keyDown(window, { key, code: `Key${key.toUpperCase()}`, ctrlKey: true })
  const copying = action === 'copy'
  select(copying ? 'lower-note-0' : 'upper-note-0')
  if (!copying) select('upper-note-7', true)
  shortcut('c')
  select(copying ? 'upper-note-0' : 'lower-note-0')
  if (action !== 'paste-start') select(copying ? 'upper-note-7' : 'lower-note-7', true)
  openStudioWorkspace('파일')
  chooseSelectionFilter('선택 필터', 'notes')
  const name = copying ? '선택 범위에서 음표만 복사' : '선택 범위에 붙여넣기'
  const button = within(screen.getByRole('group', { name: '선택 편집' })).getByRole('button', { name })
  expect(button).toHaveAttribute('aria-disabled', 'true')
  expect(button).toHaveAccessibleDescription(reason)
  shortcut(copying ? 'c' : 'v')
  expect(document.querySelector('.editor-status')).toHaveTextContent(reason)
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
  expect(playbackMockState.lastScore).toEqual(before)

  chooseSelectionFilter('선택 필터', 'notes-and-rests')
  if (copying) select('upper-note-0')
  shortcut('v')
  const part = playbackMockState.lastScore!.parts[copying ? 0 : 1]
  expect(part.staves[0].measures[0].voices[0].events[0])
    .toMatchObject({ type: 'note', pitch: { step: copying ? 'E' : 'C' } })
  expect(document.querySelector('.editor-status')).toHaveTextContent('1회 수정')
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(before)
})
