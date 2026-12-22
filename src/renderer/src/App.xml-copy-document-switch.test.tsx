// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { encodeNativeProject } from '../../project/schema'
import { selectedTextSaveDraftFixture } from '../../testing/selected-text-save-draft-fixture'
import { openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'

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
  type CopyResult = Awaited<ReturnType<typeof window.inC.musicXml.exportCopy>>
  let settleOld!: (result: CopyResult) => void
  let rejectOld!: (error: Error) => void
  let settleNew!: (result: CopyResult) => void
  const copy = vi.mocked(window.inC.musicXml.exportCopy)
  copy
    .mockImplementationOnce(() => new Promise((resolve, reject) => { settleOld = resolve; rejectOld = reject }))
    .mockImplementationOnce(() => new Promise(resolve => { settleNew = resolve }))

  const { App } = await import('./App')
  render(<App />)
  const load = async (project: typeof previous) => {
    openStudioWorkspace('파일')
    fireEvent.click(screen.getByRole('button', { name: '프로젝트 열기' }))
    await waitFor(() => expect(playbackMockState.lastScore).toEqual(project.score))
  }
  const start = () => {
    openStudioWorkspace('내보내기')
    const button = screen.getByRole('button', { name: 'MusicXML 내보내기' })
    expect(button).toBeEnabled()
    fireEvent.click(button)
    return button
  }
  const status = () => screen.getByRole('status', { name: '편집 및 파일 상태' })
  const finishOld = () => outcome === 'failure'
    ? rejectOld(new Error('previous copy failed'))
    : settleOld({ filePath: '/export/a.mxl', fileName: 'a.mxl' })
  const finishNew = () => settleNew({ filePath: '/export/b.mxl', fileName: 'b.mxl' })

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
    expect(status()).toHaveTextContent('MusicXML 사본을 내보내는 중입니다.')
    await act(async () => finishNew())
  } else {
    await act(async () => finishNew())
    expect(button).toBeEnabled()
    expect(status()).toHaveTextContent('b.mxl')
    await act(async () => finishOld())
  }
  expect(button).toBeEnabled()
  expect(status()).toHaveTextContent('b.mxl')
  expect(status()).not.toHaveTextContent(/a\.mxl|previous copy failed/)
  expect(playbackMockState.lastScore).toEqual(current.score)
})
