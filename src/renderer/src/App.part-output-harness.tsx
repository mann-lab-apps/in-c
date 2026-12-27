import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, vi } from 'vitest'
import { decodeNativeProject } from '../../project/schema'
import type { Score } from '../../score-core'
import { openStudioWorkspace, playbackMockState } from './App.test-harness'
import { fileAction } from './App.warning-harness'

// Keep the encoded input separate from the score used as the playback oracle.
export async function openPartFixture(fileName: string, contents: string, expected: Score, directory = '/fixture') {
  vi.mocked(window.inC.project.open).mockResolvedValueOnce({
    filePath: directory + '/' + fileName, fileName, contents
  })
  const { App } = await import('./App')
  const view = render(<App />)
  openStudioWorkspace('파일')
  fireEvent.click(fileAction('프로젝트 열기'))
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(expected))
  return { App, view }
}

export async function savePartRevision(revision: number) {
  const save = vi.mocked(window.inC.project.save)
  openStudioWorkspace('파일')
  fireEvent.click(fileAction('프로젝트 저장'))
  await waitFor(() => expect(save).toHaveBeenCalledTimes(revision))
  return decodeNativeProject(save.mock.calls[revision - 1]![0].contents)
}
