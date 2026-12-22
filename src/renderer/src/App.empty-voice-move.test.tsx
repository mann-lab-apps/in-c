// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { createVoiceMoveFixture } from '../../testing/voice-move-fixture'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../../project/schema'
import { pitchToMidi, resolveNotePitch } from '../../score-core'
import { serializeMidi } from './midi/serialize-midi'
import { serializeMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks, openStudioWorkspace, openNotationSettings } from './App.test-harness'
registerAppTestHooks()
async function setup(score = createVoiceMoveFixture(true)) {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const project = createNativeProject(score)
  vi.mocked(window.inC.project.open).mockResolvedValueOnce({ fileName: 'voices.chromatics', filePath: '/fixture/voices.chromatics', contents: encodeNativeProject(project) })
  const { App } = await import('./App'); render(<App />); openStudioWorkspace('파일')
  fireEvent.click(screen.getByRole('button', { name: '프로젝트 열기' })); await waitFor(() => expect(playbackMockState.lastScore).toEqual(project.score))
  fireEvent.click(screen.getByRole('button', { name: 'moving 선택' }))
  return project
}

it('preserves the following grace when moving the only explicit accidental to another voice', async () => {
  const score = createVoiceMoveFixture(true)
  const measure = score.parts[0].staves[0].measures[0]
  const [leading, moving, following] = measure.voices[0].events
  if (leading.type !== 'note' || moving.type !== 'note' || following.type !== 'note') throw new Error('Expected three notes')
  leading.pitch = { step: 'G', octave: 4 }
  moving.pitch = { step: 'F', octave: 4, alter: 1 }
  following.pitch = { step: 'A', octave: 4 }
  following.graceNotes = [{ pitch: { step: 'F', octave: 4 }, slash: true }]
  const project = await setup(score)

  fireEvent.click(within(screen.getByRole('navigation', { name: '앱 메뉴' })).getByRole('button', { name: '도구' }))
  fireEvent.click(screen.getByRole('menuitem', { name: '선택 음표 성부 이동' }))
  fireEvent.click(screen.getByRole('button', { name: '선택 음표를 성부로 옮기기' }))

  const changed = playbackMockState.lastScore!
  const bar = changed.parts[0].staves[0].measures[0]
  const voice = bar.voices.find(voice => voice.id === 'voice-1')!
  const tail = voice.events.find(event => event.id === 'following')
  if (tail?.type !== 'note' || !tail.graceNotes?.[0]) throw new Error('Missing following grace')
  expect(pitchToMidi(resolveNotePitch(bar, voice, { ...tail, pitch: tail.graceNotes[0].pitch }))).toBe(66)
  expect(tail.pitch).toEqual(following.pitch)
  expect(serializeMidi(changed)).toEqual(serializeMidi(project.score))
  expect(screen.getByTestId('notation-preview').getAttribute('data-selected-event-address')).toContain('voice-2')
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(project.score)
})
it('offers a separate move through Tools, keeps the note ID/address and one exact undo/redo plus native save', async () => {
  const project = await setup()
  fireEvent.click(within(screen.getByRole('navigation', { name: '앱 메뉴' })).getByRole('button', { name: '도구' }))
  fireEvent.click(screen.getByRole('menuitem', { name: '선택 음표 성부 이동' }))
  const region = within(screen.getByRole('region', { name: '선택 음표 성부 이동' }))
  expect(region.getByRole('combobox', { name: '옮길 성부' })).toHaveTextContent('2성부')
  fireEvent.click(region.getByRole('button', { name: '선택 음표를 성부로 옮기기' }))
  const changed = structuredClone(playbackMockState.lastScore!), source = changed.parts[0].staves[0].measures[0]
  expect(source.voices[0].events[1].type).toBe('rest'); expect(source.voices[1].events.some(e => e.id === 'moving')).toBe(true)
  expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-id', 'moving')
  expect(screen.getByTestId('notation-preview').getAttribute('data-selected-event-address')).toContain('voice-2')
  expect(document.querySelector('.editor-status')).toHaveTextContent('1회 수정'); expect(serializeMidi(changed)).toEqual(serializeMidi(project.score))
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true }); expect(playbackMockState.lastScore).toEqual(project.score)
  expect(screen.getByTestId('notation-preview').getAttribute('data-selected-event-address')).toContain('voice-1')
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true }); expect(playbackMockState.lastScore).toEqual(changed)
  expect(screen.getByTestId('notation-preview').getAttribute('data-selected-event-address')).toContain('voice-2')
  openStudioWorkspace('파일'); fireEvent.click(screen.getByRole('button', { name: '프로젝트 저장' }))
  await waitFor(() => expect(window.inC.project.save).toHaveBeenCalledOnce())
  const saved = vi.mocked(window.inC.project.save).mock.calls[0][0]; expect(saved.filePath).toBe('/fixture/voices.chromatics'); expect(decodeNativeProject(saved.contents).score).toEqual(changed)
  if (process.env.STUDIO_EMPTY_VOICE_QA_DIR) {
    const { mkdirSync, writeFileSync } = await import('node:fs'), { join } = await import('node:path')
    const dir = process.env.STUDIO_EMPTY_VOICE_QA_DIR; mkdirSync(dir, { recursive: true })
    for (const [name, value] of Object.entries({ 'source.chromatics': encodeNativeProject(project), 'moved.chromatics': saved.contents, 'source.musicxml': serializeMusicXml(project.score), 'moved.musicxml': serializeMusicXml(changed), 'expected.mid': Buffer.from(serializeMidi(changed)) })) writeFileSync(join(dir, name), value, { flag: 'wx' })
  }
})
it('keeps the existing voice buttons as navigation without moving or editing a selected note', async () => {
  const project = await setup(); const voices = within(screen.getByRole('group', { name: '입력 성부' }))
  fireEvent.click(voices.getByRole('button', { name: '2성부' }))
  expect(playbackMockState.lastScore).toEqual(project.score)
  expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-id', 'empty-target')
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})
it('blocks a still-unconfirmed text draft before moving and permits explicit cancellation then one move', async () => {
  const project = await setup(); openStudioWorkspace('음표')
  const field = screen.getByRole('textbox', { name: '선택 요약 코드' })
  field.focus(); fireEvent.change(field, { target: { value: 'C7' } })
  fireEvent.click(screen.getByRole('button', { name: '선택 음표를 성부로 옮기기' }))
  expect(playbackMockState.lastScore).toEqual(project.score)
  expect(document.querySelector('.editor-status')).toHaveTextContent('미확정 입력을 확정하거나 취소')
  fireEvent.keyDown(field, { key: 'Escape' }); fireEvent.blur(field)
  fireEvent.click(screen.getByRole('button', { name: '선택 음표를 성부로 옮기기' }))
  expect(document.querySelector('.editor-status')).toHaveTextContent('1회 수정')
})
it('does not turn a note-input target change into a selected-note move', async () => {
  const project = await setup(); fireEvent.keyDown(window, { key: 'n', code: 'KeyN' }); openStudioWorkspace('음표')
  expect(screen.getByRole('button', { name: '선택 음표를 성부로 옮기기' })).toBeDisabled()
  expect(playbackMockState.lastScore).toEqual(project.score)
})

it.each([
  { endpoint: 'moving', existing: true },
  { endpoint: 'following', existing: false }
])('protects each alternating tremolo endpoint during voice move ($endpoint)', async ({ endpoint, existing }) => {
  const score = createVoiceMoveFixture(existing)
  const source = score.parts[0].staves[0].measures[0].voices[0]
  source.tremoloPairs = [{ startEventId: 'moving', endEventId: 'following', marks: 2 }]
  const project = await setup(score)
  const preview = screen.getByTestId('notation-preview')
  const select = (id: string, shiftKey = false) =>
    fireEvent.click(within(preview).getByRole('button', { name: id + ' 선택' }), { shiftKey })
  const openMove = () => {
    fireEvent.click(within(screen.getByRole('navigation', { name: '앱 메뉴' })).getByRole('button', { name: '도구' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '선택 음표 성부 이동' }))
    return within(screen.getByRole('region', { name: '선택 음표 성부 이동' }))
  }
  const moveName = '선택 음표를 성부로 옮기기'
  select(endpoint)
  const panel = openMove()
  const move = panel.getByRole('button', { name: moveName })
  fireEvent.click(move)
  expect(playbackMockState.lastScore).toEqual(project.score)
  expect(move).toBeDisabled()
  expect(panel.getByText(/교대 트레몰로를 먼저 해제/)).toBeVisible()
  expect(preview).toHaveAttribute('data-selected-event-id', endpoint)
  expect(preview.getAttribute('data-selected-event-address')).toContain('voice-1')
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')

  select('moving')
  select('following', true)
  openNotationSettings('range')
  fireEvent.click(screen.getByRole('button', { name: '교대 트레몰로' }))
  const detached = playbackMockState.lastScore!
  expect(detached.parts[0].staves[0].measures[0].voices[0].tremoloPairs).toBeUndefined()
  select(endpoint)
  const retry = openMove().getByRole('button', { name: moveName })
  expect(retry).toBeEnabled()
  fireEvent.click(retry)
  const moved = playbackMockState.lastScore!
  const bar = moved.parts[0].staves[0].measures[0]
  const movedNote = bar.voices.find(voice => voice.id === 'voice-2')?.events.find(event => event.id === endpoint)
  expect(movedNote).toMatchObject({ id: endpoint, type: 'note', position: source.events[endpoint === 'moving' ? 1 : 2].position })
  expect(bar.voices[0].events[endpoint === 'moving' ? 1 : 2].type).toBe('rest')
  expect(moved.parts[1]).toEqual(detached.parts[1])
  expect(preview).toHaveAttribute('data-selected-event-id', endpoint)
  expect(preview.getAttribute('data-selected-event-address')).toContain('voice-2')
  expect(serializeMidi(moved)).toEqual(serializeMidi(detached))
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(detached)
  expect(preview.getAttribute('data-selected-event-address')).toContain('voice-1')
  fireEvent.keyDown(window, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
  expect(playbackMockState.lastScore).toEqual(moved)
  expect(preview.getAttribute('data-selected-event-address')).toContain('voice-2')
})
