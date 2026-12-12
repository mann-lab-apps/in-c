// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { openStudioWorkspace, registerAppTestHooks } from './App.test-harness'

registerAppTestHooks()

const failureMessage = '자동저장에 실패했습니다.'
const snapshotMetadata = { title: 'Recovered draft', updatedAt: '2026-12-04T12:00:00Z', version: 'test' }

it.each(['previous warning', 'newer MIDI failure', 'newer autosave failure'] as const)(
  'studio recovery feedback handles %s after a background write succeeds',
  async feedback => {
    const write = vi.mocked(window.inC.autosave.write)
    let finishRetry!: () => void
    write.mockRejectedValueOnce(new Error('First recovery write failed'))
    write.mockImplementationOnce(() => new Promise(resolve => {
      finishRetry = () => resolve(snapshotMetadata)
    }))
    if (feedback === 'newer autosave failure') write.mockRejectedValueOnce(new Error('Latest recovery write failed'))

    const { App } = await import('./App')
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: '새 악보 만들기' }))
    const dialog = screen.getByRole('dialog', { name: '새 악보 만들기' })
    fireEvent.click(within(dialog).getByRole('button', { name: '만들기' }))
    fireEvent.click(await screen.findByRole('button', { name: '음표 입력 전환, 단축키 N' }))
    fireEvent.keyDown(window, { key: 'c', code: 'KeyC' })
    const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
    await waitFor(() => expect(status).toHaveTextContent(failureMessage), { timeout: 3000 })

    fireEvent.keyDown(window, { key: 'd', code: 'KeyD' })
    await waitFor(() => expect(write).toHaveBeenCalledTimes(2), { timeout: 3000 })
    expect(status).toHaveTextContent(failureMessage)

    if (feedback === 'newer MIDI failure') {
      vi.mocked(window.inC.midi.save).mockRejectedValueOnce(new Error('MIDI output denied'))
      openStudioWorkspace('내보내기')
      fireEvent.click(screen.getByRole('button', { name: 'MIDI 내보내기' }))
      await waitFor(() => expect(status).toHaveTextContent('MIDI 내보내기를 완료하지 못했습니다.'))
    }
    if (feedback === 'newer autosave failure') {
      fireEvent.keyDown(window, { key: 'e', code: 'KeyE' })
      await waitFor(() => expect(write).toHaveBeenCalledTimes(3), { timeout: 3000 })
      const diagnostic = screen.getByRole('group', { name: '자동저장 기술 정보' })
      fireEvent.click(within(diagnostic).getByRole('button', { name: '기술 정보' }))
      expect(within(diagnostic).getByText('Latest recovery write failed')).toBeVisible()
    }

    const preview = screen.getByTestId('notation-preview')
    const pitches = preview.getAttribute('data-event-pitches')
    const selection = preview.getAttribute('data-selected-event-id')
    await act(async () => finishRetry())

    if (feedback === 'previous warning') {
      expect(status).not.toHaveTextContent(failureMessage)
      expect(screen.queryByRole('group', { name: '자동저장 기술 정보' })).not.toBeInTheDocument()
    }
    if (feedback === 'newer MIDI failure') expect(status).toHaveTextContent('MIDI 내보내기를 완료하지 못했습니다.')
    if (feedback === 'newer autosave failure') {
      const diagnostic = screen.getByRole('group', { name: '자동저장 기술 정보' })
      expect(within(diagnostic).getByText('Latest recovery write failed')).toBeVisible()
    }
    expect(document.querySelector('.studio-document')).toHaveTextContent('저장하지 않은 변경')
    expect(preview.getAttribute('data-event-pitches')).toBe(pitches)
    expect(preview.getAttribute('data-selected-event-id')).toBe(selection)
    expect(window.inC.project.save).not.toHaveBeenCalled()
  }
)
