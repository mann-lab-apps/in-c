// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { createNativeProject, encodeNativeProject } from '../../project/schema'
import { createTempoRoundtripFixture } from '../../testing/tempo-roundtrip-fixture'
import { openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'
import { serializeMidi } from './midi/serialize-midi'

registerAppTestHooks()

it.each(['pending', 'cancelled', 'confirmed'] as const)(
  'describes a delayed MIDI export with a %s position tempo',
  async mode => {
    window.history.replaceState({}, '', '/?fixture=release-test')
    const { score } = createTempoRoundtripFixture('position', 72)
    const note = score.parts[0].staves[0].measures[1].voices[0].events.find(event => event.type === 'note')!
    vi.mocked(window.inC.project.open).mockResolvedValueOnce({
      fileName: 'tempo.chromatics',
      filePath: '/fixture/tempo.chromatics',
      contents: encodeNativeProject(createNativeProject(score))
    })
    const { App } = await import('./App')
    render(<App />)
    openStudioWorkspace('파일')
    fireEvent.click(screen.getByRole('button', { name: '프로젝트 열기' }))
    await waitFor(() => expect(playbackMockState.lastScore).toEqual(score))
    fireEvent.click(screen.getByRole('button', { name: note.id + ' 선택' }))
    const selection = screen.getByTestId('notation-preview').getAttribute('data-selected-event-address')

    let release!: (result: {fileName: string}) => void
    vi.mocked(window.inC.midi.save).mockReturnValueOnce(new Promise(resolve => { release = resolve }))
    openStudioWorkspace('내보내기')
    fireEvent.click(screen.getByRole('button', { name: 'MIDI 내보내기' }))
    expect(vi.mocked(window.inC.midi.save).mock.calls[0][0].contents).toEqual(Array.from(serializeMidi(score)))

    openStudioWorkspace('악보')
    const input = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
    expect(input).toHaveValue(72)
    input.focus()
    fireEvent.change(input, { target: { value: '96' } })
    if (mode === 'cancelled') fireEvent.keyDown(input, { key: 'Escape' })
    if (mode === 'confirmed') fireEvent.keyDown(input, { key: 'Enter' })

    await act(async () => release({ fileName: 'old.mid' }))
    const status = document.querySelector('.editor-status')
    expect(status).toHaveTextContent('old.mid로 MIDI를 내보냈습니다.')
    const notice = '입력 중인 미확정 값은 포함되지 않았습니다.'
    const changed = '내보내기 시작 이후의 수정 내용은 포함되지 않았습니다.'
    expect(status?.textContent?.includes(notice)).toBe(mode === 'pending')
    expect(status?.textContent?.includes(changed)).toBe(mode === 'confirmed')
    expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-address', selection!)
    expect(playbackMockState.lastScore?.tempoEvents?.[0].bpm).toBe(mode === 'confirmed' ? 96 : 72)
    if (mode === 'pending') {
      expect(input).toHaveFocus()
      expect(input).toHaveValue(96)
      expect(status).toHaveTextContent('다시 내보내세요.')
      fireEvent.keyDown(input, { key: 'Enter' })
    }

    vi.mocked(window.inC.midi.save).mockResolvedValueOnce({ fileName: 'retry.mid' })
    openStudioWorkspace('내보내기')
    fireEvent.click(screen.getByRole('button', { name: 'MIDI 내보내기' }))
    await waitFor(() => expect(status).toHaveTextContent('retry.mid로 MIDI를 내보냈습니다.'))
    expect(status).not.toHaveTextContent(notice)
    const expected = structuredClone(score)
    if (mode !== 'cancelled') expected.tempoEvents![0].bpm = 96
    expect(vi.mocked(window.inC.midi.save).mock.calls[1][0].contents).toEqual(Array.from(serializeMidi(expected)))
  }
)
