// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { encodeNativeProject } from '../../project/schema'
import { selectedTextSaveDraftFixture } from '../../testing/selected-text-save-draft-fixture'
import { openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'
import { fileAction } from './App.warning-harness'
import { exportAction } from './App.workspace-harness'
import { fileStatus } from './App.report-harness'
import { holdNext } from './App.document-intent-harness'

registerAppTestHooks()

it.each([
  { first: 'old', outcome: 'success' },
  { first: 'old', outcome: 'failure' },
  { first: 'new', outcome: 'success' },
])('owns MusicXML progress per document when $first responds first and the old copy ends in $outcome', async ({ first, outcome }) => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const previous = selectedTextSaveDraftFixture('staffTexts', 'change').project
  const current = structuredClone(previous)
  current.score.staffTexts![1]!.text = '두 번째 문서의 보표 글자'
  vi.mocked(window.inC.project.open)
    .mockResolvedValueOnce({ filePath: '/fixture/A/same.chromatics', fileName: 'same.chromatics', contents: encodeNativeProject(previous) })
    .mockResolvedValueOnce({ filePath: '/fixture/B/same.chromatics', fileName: 'same.chromatics', contents: encodeNativeProject(current) })
  const copy = vi.mocked(window.inC.musicXml.exportCopy)
  const oldReply = holdNext(copy)
  const newReply = holdNext(copy)

  const { App } = await import('./App')
  render(<App />)
  const load = async (project: typeof previous) => {
    openStudioWorkspace('파일')
    fireEvent.click(fileAction('프로젝트 열기'))
    await waitFor(() => expect(playbackMockState.lastScore).toEqual(project.score))
  }
  const start = () => {
    openStudioWorkspace('내보내기')
    const button = exportAction('MusicXML 내보내기')
    expect(button).toBeEnabled()
    fireEvent.click(button)
    return button
  }
  const finishOld = () => outcome === 'failure'
    ? oldReply.reject(new Error('previous copy failed'))
    : oldReply.resolve({ filePath: '/export/a.mxl', fileName: 'a.mxl' })
  const finishNew = () => newReply.resolve({ filePath: '/export/b.mxl', fileName: 'b.mxl' })

  await load(previous)
  start()
  await waitFor(() => expect(copy).toHaveBeenCalledOnce())
  await load(current)
  const button = start()
  await waitFor(() => expect(copy).toHaveBeenCalledTimes(2))
  expect(copy.mock.calls[0]![0].contents).not.toContain('두 번째 문서의 보표 글자')
  expect(copy.mock.calls[1]![0].contents).toContain('두 번째 문서의 보표 글자')
  fireEvent.click(button)
  expect(copy).toHaveBeenCalledTimes(2)

  if (first === 'old') {
    await act(async () => finishOld())
    expect(button).toBeDisabled()
    expect(fileStatus()).toHaveTextContent('MusicXML 사본을 내보내는 중입니다.')
    await act(async () => finishNew())
  } else {
    await act(async () => finishNew())
    expect(button).toBeEnabled()
    expect(fileStatus()).toHaveTextContent('b.mxl')
    await act(async () => finishOld())
  }
  expect(button).toBeEnabled()
  expect(fileStatus()).toHaveTextContent('b.mxl')
  expect(fileStatus()).not.toHaveTextContent(/a\.mxl|previous copy failed/)
  expect(playbackMockState.lastScore).toEqual(current.score)
})
