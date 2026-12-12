// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { serializeMusicXml } from '../../musicxml'
import { encodeNativeProject } from '../../project/schema'
import { createPartSpanResetFixture } from '../../testing/part-span-reset-fixture'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'

registerAppTestHooks()

it.each([
  { format: 'Native', editDuringCleanup: false },
  { format: 'Native', editDuringCleanup: true },
  { format: 'MusicXML', editDuringCleanup: false }
])('keeps recovery aligned with a $format save while cleanup is delayed (new edit: $editDuringCleanup)', async ({
  format, editDuringCleanup
}) => {
  const project = createPartSpanResetFixture()
  project.score.title = 'Score being saved'
  const native = format === 'Native'
  const fileName = native ? 'current.chromatics' : 'current.musicxml'
  const file = { fileName, filePath: '/scores/' + fileName }
  if (native) {
    vi.mocked(window.inC.project.open).mockResolvedValueOnce({ ...file, contents: encodeNativeProject(project) })
    vi.mocked(window.inC.project.save).mockResolvedValueOnce(file)
  } else {
    vi.mocked(window.inC.musicXml.open).mockResolvedValueOnce({ ...file, contents: serializeMusicXml(project.score) })
    vi.mocked(window.inC.musicXml.save).mockResolvedValueOnce(file)
  }
  let finishClear!: () => void
  vi.mocked(window.inC.autosave.clear).mockImplementationOnce(() => new Promise(resolve => { finishClear = resolve }))

  const { App } = await import('./App')
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: native ? '프로젝트 열기' : 'MusicXML 가져오기' }))
  await waitFor(() => expect(playbackMockState.lastScore?.title).toBe(project.score.title))
  const original = playbackMockState.lastScore!
  const press = (key: string) => fireEvent.keyDown(window, { key, code: key })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    press('ArrowUp')
    const savedScore = playbackMockState.lastScore
    expect(savedScore).not.toEqual(original)
    await act(async () => {
      fireEvent.keyDown(window, { key: 's', code: 'KeyS', ctrlKey: true })
    })
    expect(window.inC.autosave.clear).toHaveBeenCalledOnce()
    await act(async () => { await vi.advanceTimersByTimeAsync(1300) })
    expect(window.inC.autosave.write).not.toHaveBeenCalled()

    if (editDuringCleanup) {
      press('ArrowDown')
      const latest = playbackMockState.lastScore
      expect(latest).not.toEqual(savedScore)
      await act(async () => { await vi.advanceTimersByTimeAsync(1300) })
      expect(vi.mocked(window.inC.autosave.write).mock.calls.at(-1)?.[0].score).toEqual(latest)
      await act(async () => finishClear())
      expect(vi.mocked(window.inC.autosave.write).mock.calls.at(-1)?.[0].score).toEqual(latest)
      expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
    } else {
      await act(async () => finishClear())
      expect(window.inC.autosave.write).not.toHaveBeenCalled()
      expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음')
    }
  } finally {
    vi.useRealTimers()
  }
})
