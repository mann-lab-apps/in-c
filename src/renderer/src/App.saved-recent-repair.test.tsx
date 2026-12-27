// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import {
  invalidRecentIndexMessage, invalidRecentRegistrationTargetMessage, recentRegistrationRevisionMismatchMessage
} from '../../desktop-recent-index'
import { parseMusicXml, serializeMusicXml } from '../../musicxml'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../../project/schema'
import { createPartSpanResetFixture } from '../../testing/part-span-reset-fixture'
import { createPracticeLoopFixture } from '../../testing/practice-loop-fixture'
import { concertPartFixture } from '../../testing/concert-part-fixture'
import { createVoiceMoveFixture } from '../../testing/voice-move-fixture'
import { measureDynamicsFixture } from '../../testing/measure-dynamics-fixture'
import { singleHarmonyFixture } from '../../testing/single-harmony-fixture'
import { applyScoreCommand, createFullMeasureRest, createNote, createRest, TICKS_PER_QUARTER } from '../../score-core'
import { buildTupletGroupCommandResult } from './editor/editor-state'
import {
  chooseScoreView, chooseSpanEndpoint, chooseSpanReference, expectSpanEndpoint, openNotationSettings, openStudioWorkspace,
  playbackMockState, registerAppTestHooks
} from './App.test-harness'
import {
  editorLabel, menuButton, menuItem, noteToolButton, previewButton, rangeButton, spanPropertyButton, workspaceButton
} from './App.edit-controls-harness'
import { fileAction } from './App.warning-harness'
import { fileStatus } from './App.report-harness'
import { exportAction, getScoreCanvas } from './App.workspace-harness'

vi.mock('./image-export/raster', () => ({
  rasterizePngPages: async () => ({ pages: [{ pageNumber: 1, bytes: new Uint8Array([137, 80, 78, 71]) }], totalPages: 1 })
}))

registerAppTestHooks()

const action = '최근 목록 복구 및 저장 파일 등록'
const archivePath = '/fixture/profile/recent-index-backup.json'

function moveVoiceButton() {
  const tools = screen.getByRole('region', { name: '선택 음표 성부 이동' })
  return within(tools).getByRole('button', { name: '선택 음표를 성부로 옮기기' })
}

function registrationButton(name: string | RegExp = action) {
  const status = screen.getByRole('region', { name: '악보 상태 및 보기' })
  return within(status).getByRole('button', { name })
}

async function openRecoveredAndSave(format: 'native' | 'xml', score = createPartSpanResetFixture().score) {
  const name = format === 'native' ? 'saved.chromatics' : 'saved.mxl'
  const file = { filePath: '/fixture/' + name, fileName: name, ...(format === 'native' ? { format } : {}) }
  const revision = 'fixture-saved-score-revision'
  vi.mocked(window.inC.autosave.read).mockResolvedValueOnce({
    score,
    musicXmlOrigin: { path: '/fixture/original.mxl' },
    metadata: { title: score.title, updatedAt: '2026-12-16T00:00:00Z', version: 'test' }
  })
  const save = vi.mocked(format === 'native' ? window.inC.project.save : window.inC.musicXml.save)
  save.mockResolvedValueOnce({
    filePath: file.filePath, fileName: file.fileName, revision, recent: { error: invalidRecentIndexMessage }
  })
  const { App } = await import('./App')
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: '복구본 열기' }))
  // Moving a note returns focus on the next frame. jsdom does not implement scrollIntoView.
  const scoreCanvas = getScoreCanvas()
  scoreCanvas.scrollIntoView = vi.fn()
  openStudioWorkspace('파일')
  const files = within(screen.getByRole('group', { name: '파일 작업' }))
  fireEvent.click(files.getByRole('button', { name: format === 'native' ? '프로젝트 저장' : 'MusicXML로 저장' }))
  const statusBar = within(screen.getByRole('region', { name: '악보 상태 및 보기' }))
  await statusBar.findByRole('button', { name: action })
  return { file, registration: { ...file, requireExistingFile: true, expectedRevision: revision }, save, score }
}

type RecoveredSave = Awaited<ReturnType<typeof openRecoveredAndSave>>

async function startPendingRegistration(
  file: RecoveredSave['file'],
  registration: RecoveredSave['registration'],
  openedAt: string
) {
  const add = vi.mocked(window.inC.recentMusicXml.add)
  let finishRegistration!: () => void
  add.mockImplementationOnce(() => new Promise(resolve => {
    finishRegistration = () => resolve([{ ...file, openedAt }])
  }))
  fireEvent.click(registrationButton())
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))
  return finishRegistration
}

it.each([
  ['native', 'delete'],
  ['xml', 'rest']
] as const)('preserves %s registration and the moved note when a draft blocks %s', async (format, operation) => {
  const { file, registration, save } = await openRecoveredAndSave(format, createVoiceMoveFixture(true))
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-17T00:00:00Z')
  fireEvent.click(previewButton('moving 선택'))
  fireEvent.click(menuButton('도구'))
  fireEvent.click(menuItem('선택 음표 성부 이동'))
  fireEvent.click(moveVoiceButton())
  const moved = playbackMockState.lastScore
  const preview = screen.getByTestId('notation-preview')
  expect(preview.getAttribute('data-selected-event-address')).toContain('voice-2')
  openStudioWorkspace('악보')
  const tempo = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  tempo.focus()
  fireEvent.change(tempo, { target: { value: '39' } })
  const invoke = () => {
    if (operation === 'delete') {
      fireEvent.click(menuButton('편집'))
      fireEvent.click(menuItem('음표 지우기'))
    } else {
      const canvas = getScoreCanvas()
      canvas.focus()
      fireEvent.keyDown(canvas, { key: '0', code: 'Digit0' })
    }
  }

  invoke()
  const status = fileStatus()
  const guidance = '미확정 입력을 확정하거나 취소한 뒤 다시 시도해 주세요.'
  const registered = '저장한 파일을 최근 악보에 등록했습니다.'
  expect(status).toHaveTextContent(guidance)
  expect(playbackMockState.lastScore).toEqual(moved)
  expect(preview).toHaveAttribute('data-selected-event-id', 'moving')
  expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
  await waitFor(() => expect(tempo).toHaveFocus())
  await act(async () => finishRegistration())
  fireEvent.keyDown(tempo, { key: 'Escape' })
  expect(status).toHaveTextContent('빠르기 입력을 취소했습니다.')
  expect(status).not.toHaveTextContent(guidance)

  invoke()
  expect(status).toHaveTextContent(registered)
  const voices = playbackMockState.lastScore?.parts[0].staves[0].measures[0].voices
  expect(voices?.[0]).toEqual(moved?.parts[0].staves[0].measures[0].voices[0])
  expect(voices?.[1]?.events.some(event => event.type === 'note')).toBeFalsy()
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(moved)
  expect(preview.getAttribute('data-selected-event-address')).toContain('voice-2')
  expect(save).toHaveBeenCalledTimes(1)
})

it.each([
  ['native', 'duration', 'Escape'],
  ['xml', 'dot', 'Enter']
] as const)('keeps the %s score and registration when a pending tempo blocks %s', async (format, operation, resolution) => {
  const { file, registration, save } = await openRecoveredAndSave(format, createVoiceMoveFixture(true))
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-18T00:00:00Z')
  fireEvent.click(previewButton('moving 선택'))
  fireEvent.click(menuButton('도구'))
  fireEvent.click(menuItem('선택 음표 성부 이동'))
  fireEvent.click(moveVoiceButton())
  const moved = playbackMockState.lastScore!
  const preview = screen.getByTestId('notation-preview')
  expect(preview.getAttribute('data-selected-event-address')).toContain('voice-2')
  openStudioWorkspace('악보')
  const tempo = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  tempo.focus()
  fireEvent.change(tempo, { target: { value: '39' } })
  const invoke = () => {
    if (operation === 'duration') {
      const canvas = getScoreCanvas()
      canvas.focus()
      fireEvent.keyDown(canvas, { key: '4', code: 'Digit4' })
    } else {
      const button = noteToolButton('점 추가')
      button.focus()
      fireEvent.click(button)
    }
  }
  const status = fileStatus()
  const guidance = '미확정 입력을 확정하거나 취소한 뒤 다시 시도해 주세요.'
  const registered = '저장한 파일을 최근 악보에 등록했습니다.'
  invoke()
  expect(playbackMockState.lastScore).toEqual(moved)
  expect(status).toHaveTextContent(guidance)
  expect(preview).toHaveAttribute('data-selected-event-id', 'moving')
  expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
  await waitFor(() => expect(tempo).toHaveFocus())
  await act(async () => finishRegistration())
  expect(status).toHaveTextContent(registered)
  expect(status).toHaveTextContent(guidance)

  if (resolution === 'Enter') fireEvent.change(tempo, { target: { value: '96' } })
  fireEvent.keyDown(tempo, { key: resolution })
  expect(status).not.toHaveTextContent(guidance)
  const beforeEdit = playbackMockState.lastScore!
  invoke()
  const edited = playbackMockState.lastScore!
  expect(status).toHaveTextContent(registered)
  const measure = edited.parts[0].staves[0].measures[0]
  expect(measure.voices[0]).toEqual(beforeEdit.parts[0].staves[0].measures[0].voices[0])
  expect(edited.parts[0].staves[0].measures.slice(1)).toEqual(beforeEdit.parts[0].staves[0].measures.slice(1))
  expect(edited.parts[1]).toEqual(beforeEdit.parts[1])
  expect(measure.voices[1].events.find(event => event.id === 'moving')?.duration).toMatchObject(
    operation === 'duration' ? { value: 'eighth', dots: 0 } : { value: 'quarter', dots: 1 }
  )
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(beforeEdit)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
  expect(playbackMockState.lastScore).toEqual(edited)
  expect(preview.getAttribute('data-selected-event-address')).toContain('voice-2')
  expect(save).toHaveBeenCalledTimes(1)
})

it.each([
  ['native', 'pitch movement', 'Escape'],
  ['xml', 'chord accidental', 'Enter'],
  ['native', 'enharmonic respelling', 'Escape'],
  ['xml', 'pitch letter', 'Enter'],
  ['native', 'add chord member', 'Escape']
] as const)('keeps the %s score and registration when a position tempo draft blocks %s', async (format, operation, resolution) => {
  const fixture = createVoiceMoveFixture(true)
  const { voices } = fixture.parts[0].staves[0].measures[0]
  const source = voices[0].events[1]
  if (source.type !== 'note') throw new Error('Expected the moving note fixture')
  if (operation === 'chord accidental') {
    const primary = { ...source.pitch, alter: 0 as const }
    voices[0].events[1] = createRest({ id: 'chord-origin-rest', position: source.position })
    voices[1].events = [
      createRest({ id: 'chord-leading-rest' }),
      { ...source, pitch: primary, pitches: [primary, { step: 'A', octave: 4 }] },
      createRest({ id: 'chord-tail-rest', position: { tick: 2 * TICKS_PER_QUARTER }, duration: { value: 'half', dots: 0 } })
    ]
  }
  const { file, registration, save } = await openRecoveredAndSave(format, fixture)
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-18T00:00:00Z')
  fireEvent.click(previewButton('moving 선택'))
  if (operation !== 'chord accidental') {
    fireEvent.click(menuButton('도구'))
    fireEvent.click(menuItem('선택 음표 성부 이동'))
    fireEvent.click(moveVoiceButton())
  }
  const moved = playbackMockState.lastScore!
  const preview = screen.getByTestId('notation-preview')
  expect(preview.getAttribute('data-selected-event-address')).toContain('voice-2')
  openStudioWorkspace('악보')
  const tempo = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  tempo.focus()
  fireEvent.change(tempo, { target: { value: '39' } })
  const shortcuts = {
    'pitch movement': { key: 'ArrowUp', code: 'ArrowUp' },
    'enharmonic respelling': { key: 'j', code: 'KeyJ' },
    'pitch letter': { key: 'g', code: 'KeyG' },
    'add chord member': { key: 'G', code: 'KeyG', shiftKey: true }
  }
  const invoke = () => {
    if (operation !== 'chord accidental') {
      const canvas = getScoreCanvas()
      canvas.focus()
      fireEvent.keyDown(canvas, shortcuts[operation])
    } else {
      const button = noteToolButton('플랫')
      button.focus()
      fireEvent.click(button)
    }
  }
  const status = fileStatus()
  const guidance = '미확정 입력을 확정하거나 취소한 뒤 다시 시도해 주세요.'
  const registered = '저장한 파일을 최근 악보에 등록했습니다.'
  invoke()
  expect(playbackMockState.lastScore).toEqual(moved)
  expect(status).toHaveTextContent(guidance)
  expect(preview).toHaveAttribute('data-selected-event-id', 'moving')
  expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
  await waitFor(() => expect(tempo).toHaveFocus())
  await act(async () => finishRegistration())
  expect(status).toHaveTextContent(registered)
  expect(status).toHaveTextContent(guidance)

  if (resolution === 'Enter') fireEvent.change(tempo, { target: { value: '96' } })
  fireEvent.keyDown(tempo, { key: resolution })
  expect(status).not.toHaveTextContent(guidance)
  const beforeEdit = playbackMockState.lastScore!
  invoke()
  const edited = playbackMockState.lastScore!
  expect(status).toHaveTextContent(registered)
  const measure = edited.parts[0].staves[0].measures[0]
  expect(measure.voices[0]).toEqual(beforeEdit.parts[0].staves[0].measures[0].voices[0])
  expect(edited.parts[0].staves[0].measures.slice(1)).toEqual(beforeEdit.parts[0].staves[0].measures.slice(1))
  expect(edited.parts[1]).toEqual(beforeEdit.parts[1])
  const note = measure.voices[1].events.find(event => event.id === 'moving')
  const expected = {
    'pitch movement': { pitch: { step: 'F', octave: 4, alter: 2 } },
    'chord accidental': { pitches: [{ step: 'F', octave: 4, alter: -1 }, { step: 'A', octave: 4, alter: -1 }] },
    'enharmonic respelling': { pitch: { step: 'G', octave: 4, alter: -1 } },
    'pitch letter': { pitch: { step: 'G', octave: 4, alter: 0 } },
    'add chord member': { pitches: [{ step: 'F', octave: 4, alter: 1 }, { step: 'G', octave: 4 }] }
  }
  expect(note).toMatchObject(expected[operation])
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(beforeEdit)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
  expect(playbackMockState.lastScore).toEqual(edited)
  expect(preview.getAttribute('data-selected-event-address')).toContain('voice-2')
  expect(save).toHaveBeenCalledTimes(1)
})

it.each([
  ['native', 'add tie', 'Escape'],
  ['xml', 'convert grace note', 'Enter'],
  ['xml', 'remove tie', 'Escape'],
  ['native', 'attach grace note', 'Enter'],
  ['native', 'remove grace note', 'Escape']
] as const)('keeps the %s score and registration when a position tempo draft blocks %s', async (format, operation, resolution) => {
  const fixture = createVoiceMoveFixture(true)
  const { voices } = fixture.parts[0].staves[0].measures[0]
  const source = createNote({ id: 'source-marking-note', position: { tick: TICKS_PER_QUARTER }, pitch: { step: 'F', octave: 4, alter: 0 } })
  const host = createNote({ id: 'host-marking-note', position: { tick: 2 * TICKS_PER_QUARTER }, pitch: { step: operation === 'convert grace note' ? 'G' : 'F', octave: 4, alter: 0 } })
  if (operation === 'remove tie') {
    source.ties = { start: true }
    host.ties = { stop: true }
  }
  if (operation === 'remove grace note') source.graceNotes = [{ pitch: { step: 'E', octave: 4 }, slash: true }]
  const selectionId = operation === 'remove tie' ? host.id : source.id
  voices[1].events = [
    createRest({ id: 'marking-leading-rest' }), source, host,
    createRest({ id: 'marking-tail-rest', position: { tick: 3 * TICKS_PER_QUARTER } })
  ]
  const { file, registration, save } = await openRecoveredAndSave(format, fixture)
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-18T00:00:00Z')
  fireEvent.click(previewButton(`${selectionId} 선택`))
  const before = playbackMockState.lastScore!
  const preview = screen.getByTestId('notation-preview')
  openStudioWorkspace('악보')
  const tempo = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  tempo.focus()
  fireEvent.change(tempo, { target: { value: '39' } })
  const invoke = () => {
    if (operation === 'add tie') {
      const canvas = getScoreCanvas()
      canvas.focus()
      fireEvent.keyDown(canvas, { key: 't', code: 'KeyT' })
    } else {
      const buttons = {
        'convert grace note': '꾸밈음으로 변환, 단축키 Alt+Shift+G',
        'remove tie': '타이 해제, 단축키 T',
        'attach grace note': '꾸밈음 추가, 단축키 Alt+G',
        'remove grace note': '꾸밈음 제거, 단축키 Alt+G'
      }
      const button = noteToolButton(buttons[operation])
      expect(button).toBeEnabled()
      button.focus()
      fireEvent.click(button)
    }
  }
  const status = fileStatus()
  const guidance = '미확정 입력을 확정하거나 취소한 뒤 다시 시도해 주세요.'
  const registered = '저장한 파일을 최근 악보에 등록했습니다.'
  invoke()
  expect(playbackMockState.lastScore).toEqual(before)
  expect(preview).toHaveAttribute('data-selected-event-id', selectionId)
  expect(preview.getAttribute('data-selected-event-address')).toContain('voice-2')
  expect(status).toHaveTextContent(guidance)
  expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
  await waitFor(() => expect(tempo).toHaveFocus())
  await act(async () => finishRegistration())
  expect(status).toHaveTextContent(registered)
  expect(status).toHaveTextContent(guidance)

  if (resolution === 'Enter') fireEvent.change(tempo, { target: { value: '96' } })
  fireEvent.keyDown(tempo, { key: resolution })
  const ready = playbackMockState.lastScore!
  invoke()
  const edited = playbackMockState.lastScore!
  expect(status).toHaveTextContent(registered)
  const oldMeasure = ready.parts[0].staves[0].measures[0]
  const changedMeasure = edited.parts[0].staves[0].measures[0]
  const editedSource = changedMeasure.voices[1].events.find(event => event.id === source.id)
  const editedHost = changedMeasure.voices[1].events.find(event => event.id === host.id)
  expect(changedMeasure.voices[0]).toEqual(oldMeasure.voices[0])
  expect(edited.parts[0].staves[0].measures.slice(1)).toEqual(ready.parts[0].staves[0].measures.slice(1))
  expect(edited.parts[1]).toEqual(ready.parts[1])
  if (operation === 'add tie') {
    expect(editedSource).toMatchObject({ ties: { start: true } })
    expect(editedHost).toMatchObject({ ties: { stop: true } })
  } else if (operation === 'remove tie') {
    expect(editedSource).toMatchObject({ ties: undefined })
    expect(editedHost).toMatchObject({ ties: undefined })
  } else if (operation === 'attach grace note') {
    expect(editedSource).toMatchObject({ graceNotes: [{ pitch: { step: 'E', octave: 4 }, slash: true }] })
    expect(editedHost).toEqual(oldMeasure.voices[1].events.find(event => event.id === host.id))
  } else if (operation === 'remove grace note') {
    expect(editedSource).toMatchObject({ graceNotes: undefined })
    expect(editedHost).toEqual(oldMeasure.voices[1].events.find(event => event.id === host.id))
  } else {
    expect(editedSource).toBeUndefined()
    expect(editedHost).toMatchObject({ position: source.position, graceNotes: [{ pitch: source.pitch, slash: true }] })
    expect(preview).toHaveAttribute('data-selected-event-id', host.id)
    expect(edited.tempoEvents).toEqual(ready.tempoEvents)
  }
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(ready)
  expect(preview).toHaveAttribute('data-selected-event-id', selectionId)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
  expect(playbackMockState.lastScore).toEqual(edited)
  expect(preview.getAttribute('data-selected-event-address')).toContain('voice-2')
  expect(save).toHaveBeenCalledTimes(1)
})

it.each([
  ['native', 'Escape'],
  ['xml', 'Escape'],
  ['native', 'blocked save then Escape'],
  ['xml', 'blocked save then Escape'],
  ['native', 'blocked play then Escape'],
  ['xml', 'blocked play then Escape'],
  ['native', 'blocked cut then Escape'],
  ['xml', 'blocked cut then Escape'],
  ['native', 'merge then undo'],
  ['xml', 'merge then undo']
] as const)('retries %s registration after %s cancels a partial quintuplet', async (format, step) => {
  const fixture = createVoiceMoveFixture(true)
  fixture.parts[0].staves[0].measures[0].voices[1].events = [
    createRest({ id: 'tuplet-prefix' }),
    createRest({ id: 'tuplet-source', position: { tick: TICKS_PER_QUARTER } }),
    createRest({ id: 'tuplet-tail', position: { tick: 2 * TICKS_PER_QUARTER }, duration: { value: 'half', dots: 0 } })
  ]
  const { file, registration, save } = await openRecoveredAndSave(format, fixture)
  const add = vi.mocked(window.inC.recentMusicXml.add)
  let rejectRegistration!: (error: Error) => void
  add.mockImplementationOnce(() => new Promise((_, reject) => { rejectRegistration = reject }))
    .mockResolvedValueOnce([{ ...file, openedAt: '2026-12-23T00:00:00Z' }])
  fireEvent.click(registrationButton())
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))
  const preview = screen.getByTestId('notation-preview')
  fireEvent.click(within(preview).getByRole('button', { name: 'tuplet-source 선택' }))
  const menu = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
  fireEvent.click(menu.getByRole('button', { name: '추가' }))
  fireEvent.click(menu.getByRole('menuitem', { name: '다섯잇단음표 입력(5:4)' }))
  const canvas = getScoreCanvas()
  canvas.focus()
  for (const key of ['c', 'd', 'e', 'f']) fireEvent.keyDown(canvas, { key, code: `Key${key.toUpperCase()}` })
  const status = fileStatus()
  expect(status).toHaveTextContent('다섯잇단음표 4/5')
  const before = playbackMockState.lastScore
  if (step === 'merge then undo') {
    const key = format === 'native' ? 'Delete' : 'Backspace'
    fireEvent.keyDown(canvas, { key, code: key })
    expect(status).toHaveTextContent('쉼표를 지웠습니다.')
    expect(playbackMockState.lastScore).not.toEqual(before)
    fireEvent.keyDown(canvas, { key: 'z', code: 'KeyZ', ctrlKey: true })
    expect(playbackMockState.lastScore).toEqual(before)
    expect(status).toHaveTextContent('다섯잇단음표 4/5')
    expect(status).not.toHaveTextContent('쉼표를 지웠습니다.')
    expect(registrationButton(new RegExp(action))).toHaveAttribute('aria-busy', 'true')
  }
  if (step === 'blocked cut then Escape') {
    fireEvent.keyDown(canvas, { key: 'x', code: 'KeyX', ctrlKey: true })
    expect(status).toHaveTextContent('다섯잇단음표 입력을 완료하거나 취소한 뒤 선택 모드에서 잘라내 주세요.')
    expect(registrationButton(new RegExp(action))).toHaveAttribute('aria-busy', 'true')
    expect(playbackMockState.lastScore).toEqual(before)
  }
  if (step === 'blocked play then Escape') {
    fireEvent.keyDown(canvas, { key: ' ', code: 'Space' })
    expect(status).toHaveTextContent('다섯잇단음표 입력을 완료하거나 취소한 뒤 재생해 주세요.')
    expect(playbackMockState.play).not.toHaveBeenCalled()
    expect(playbackMockState.playFromEvent).not.toHaveBeenCalled()
    expect(registrationButton(new RegExp(action))).toHaveAttribute('aria-busy', 'true')
  }
  if (step === 'blocked save then Escape') {
    fireEvent.keyDown(window, { key: 's', code: 'KeyS', ctrlKey: true })
    expect(status).toHaveTextContent('다섯잇단음표 입력을 완료하거나 취소한 뒤')
    expect(registrationButton(new RegExp(action))).toHaveAttribute('aria-busy', 'true')
    expect(save).toHaveBeenCalledTimes(1)
  }
  fireEvent.keyDown(canvas, { key: 'Escape' })
  expect(status).toHaveTextContent('다섯잇단음표 입력을 취소했습니다.')
  await act(async () => rejectRegistration(new Error('Recent list write failed')))
  expect(status).toHaveTextContent('저장한 파일을 최근 악보에 등록하지 못했습니다.')
  fireEvent.click(registrationButton())
  await screen.findByText('저장한 파일을 최근 악보에 등록했습니다.')
  expect(add).toHaveBeenNthCalledWith(2, registration)
  expect(save).toHaveBeenCalledTimes(1)
  expect(playbackMockState.lastScore).toEqual(before)
})

it.each([
  ['native', 'apply triplet', 'Escape'],
  ['xml', 'start quintuplet', 'Enter'],
  ['native', 'remove triplet', 'Escape'],
  ['xml', 'finish quintuplet with note', 'Enter'],
  ['native', 'finish quintuplet with rest', 'Escape']
] as const)('keeps the %s score and registration when a position tempo draft blocks %s', async (format, operation, resolution) => {
  const editsTriplet = operation === 'apply triplet' || operation === 'remove triplet'
  const finishes = operation === 'finish quintuplet with note' || operation === 'finish quintuplet with rest'
  const finishKey = operation === 'finish quintuplet with rest' ? 'r' : 'g'
  let fixture = createVoiceMoveFixture(true)
  const { voices } = fixture.parts[0].staves[0].measures[0]
  const eighth = { value: 'eighth', dots: 0 } as const
  const prefix = createRest({ id: 'tuplet-prefix' })
  const source = editsTriplet
    ? createNote({ id: 'tuplet-source', position: { tick: TICKS_PER_QUARTER }, pitch: { step: 'D', octave: 4 }, duration: eighth })
    : createRest({ id: 'tuplet-source', position: { tick: TICKS_PER_QUARTER } })
  voices[1].events = editsTriplet
    ? [prefix, source,
        createNote({ id: 'tuplet-second', position: { tick: 1.5 * TICKS_PER_QUARTER }, pitch: { step: 'E', octave: 4 }, duration: eighth }),
        createRest({ id: 'tuplet-tail', position: { tick: 2 * TICKS_PER_QUARTER }, duration: { value: 'half', dots: 0 } })]
    : [prefix, source,
        createRest({ id: 'tuplet-tail', position: { tick: 2 * TICKS_PER_QUARTER }, duration: { value: 'half', dots: 0 } })]
  if (operation === 'remove triplet') {
    const { command } = buildTupletGroupCommandResult(fixture, { type: 'event', eventId: source.id }, () => 'triplet-filled-rest')
    if (!command) throw new Error('The triplet fixture must be a valid group')
    fixture = applyScoreCommand(fixture, command).score
  }
  const { file, registration, save } = await openRecoveredAndSave(format, fixture)
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-18T00:00:00Z')
  const preview = screen.getByTestId('notation-preview')
  fireEvent.click(within(preview).getByRole('button', { name: `${source.id} 선택` }))
  const editorStatus = document.querySelector('.editor-status')
  const quintupletMenu = () => {
    const menu = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
    fireEvent.click(menu.getByRole('button', { name: '추가' }))
    fireEvent.click(menu.getByRole('menuitem', { name: '다섯잇단음표 입력(5:4)' }))
  }
  const typeScoreKey = (key: string) => {
    const canvas = getScoreCanvas()
    canvas.focus()
    fireEvent.keyDown(canvas, { key, code: `Key${key.toUpperCase()}` })
  }
  if (finishes) {
    quintupletMenu()
    for (const key of ['c', 'd', 'e', 'f']) typeScoreKey(key)
    expect(editorStatus).toHaveTextContent('다섯잇단음표 4/5')
  }
  const before = playbackMockState.lastScore!
  const selectionBefore = preview.getAttribute('data-selected-event-id')
  openStudioWorkspace('악보')
  const tempo = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  const invoke = () => {
    if (editsTriplet) {
      const label = operation === 'remove triplet' ? /셋잇단음표 해제/ : /셋잇단음표 적용 또는 입력 준비/
      fireEvent.click(noteToolButton(label))
    } else if (finishes) {
      typeScoreKey(finishKey)
    } else quintupletMenu()
  }
  const status = fileStatus()
  const guidance = '미확정 입력을 확정하거나 취소한 뒤 다시 시도해 주세요.'
  const registered = '저장한 파일을 최근 악보에 등록했습니다.'
  tempo.focus()
  fireEvent.change(tempo, { target: { value: '39' } })
  invoke()
  expect(playbackMockState.lastScore).toEqual(before)
  expect(editorStatus).not.toHaveTextContent('다섯잇단음표 0/5')
  if (finishes) expect(editorStatus).toHaveTextContent('다섯잇단음표 4/5')
  expect(preview.getAttribute('data-selected-event-id')).toBe(selectionBefore)
  expect(preview.getAttribute('data-selected-event-address')).toContain('voice-2')
  expect(status).toHaveTextContent(guidance)
  expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
  await waitFor(() => expect(tempo).toHaveFocus())
  await act(async () => finishRegistration())
  expect(status).toHaveTextContent(registered)
  expect(status).toHaveTextContent(guidance)

  if (resolution === 'Enter') fireEvent.change(tempo, { target: { value: '96' } })
  fireEvent.keyDown(tempo, { key: resolution })
  const ready = playbackMockState.lastScore!
  if (finishes) {
    const settings = screen.getByRole('region', { name: '위치별 빠르기' })
    expect(settings).toHaveFocus()
    fireEvent.keyDown(settings, { key: finishKey, code: `Key${finishKey.toUpperCase()}` })
    expect(playbackMockState.lastScore).toEqual(ready)
    expect(editorStatus).toHaveTextContent('다섯잇단음표 4/5')
    fireEvent.keyDown(settings, { key: 'F6', code: 'F6' })
    expect(getScoreCanvas()).toHaveFocus()
    expect(preview.getAttribute('data-selected-event-address')).toContain('voice-2')
  }
  invoke()
  expect(status).toHaveTextContent(registered)
  if (operation === 'start quintuplet') {
    expect(editorStatus).toHaveTextContent('다섯잇단음표 0/5')
    expect(playbackMockState.lastScore).toEqual(ready)
    for (const key of ['c', 'd', 'e', 'f']) {
      fireEvent.keyDown(window, { key, code: `Key${key.toUpperCase()}` })
      expect(playbackMockState.lastScore).toEqual(ready)
    }
    expect(editorStatus).toHaveTextContent('다섯잇단음표 4/5')
    fireEvent.keyDown(window, { key: 'g', code: 'KeyG' })
  }
  expect(status).toHaveTextContent(registered)
  const edited = playbackMockState.lastScore!
  const measure = edited.parts[0].staves[0].measures[0]
  const group = editsTriplet ? { actualNotes: 3, normalNotes: 2 } : { actualNotes: 5, normalNotes: 4 }
  if (operation === 'remove triplet') expect(measure.voices[1].tuplets ?? []).toEqual([])
  else expect(measure.voices[1].tuplets).toEqual([expect.objectContaining(group)])
  if (operation === 'finish quintuplet with rest') {
    const lastId = measure.voices[1].tuplets?.[0].eventIds.at(-1)
    expect(measure.voices[1].events.find(event => event.id === lastId)).toMatchObject({ type: 'rest' })
  }
  expect(measure.voices[0]).toEqual(ready.parts[0].staves[0].measures[0].voices[0])
  expect(edited.parts[0].staves[0].measures.slice(1)).toEqual(ready.parts[0].staves[0].measures.slice(1))
  expect(edited.parts[1]).toEqual(ready.parts[1])
  expect(edited.tempoEvents).toEqual(ready.tempoEvents)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(ready)
  if (!editsTriplet) expect(editorStatus).toHaveTextContent('다섯잇단음표 4/5')
  if (finishes) {
    expect(status).toHaveTextContent(registered)
    expect.soft(status).not.toHaveTextContent('다섯잇단음표 입력을 완료했습니다.')
    fireEvent.keyDown(window, { key: 's', code: 'KeyS', ctrlKey: true })
    await waitFor(() => expect(status).toHaveTextContent('다섯잇단음표 입력을 완료하거나 취소'))
    expect(editorStatus).toHaveTextContent('다섯잇단음표 4/5')
    expect(playbackMockState.lastScore).toEqual(ready)
    expect(save).toHaveBeenCalledTimes(1)
  }
  fireEvent.keyDown(window, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
  expect(playbackMockState.lastScore).toEqual(edited)
  expect(preview.getAttribute('data-selected-event-address')).toContain('voice-2')
  expect(save).toHaveBeenCalledTimes(1)

  if (finishes) {
    expect(status).not.toHaveTextContent('다섯잇단음표 입력을 완료하거나 취소')
    save.mockResolvedValueOnce({ ...file, revision: 'after-redo' })
    fireEvent.keyDown(window, { key: 's', code: 'KeyS', ctrlKey: true })
    await waitFor(() => expect(status).toHaveTextContent(`${file.fileName}에 저장했습니다.`))
    expect(save).toHaveBeenCalledTimes(2)
    const request = save.mock.calls[1]![0]
    expect(request).toMatchObject({ filePath: file.filePath, expectedRevision: registration.expectedRevision })
    const saved = format === 'native' ? decodeNativeProject(request.contents).score : parseMusicXml(request.contents)
    const voice = saved.parts[0].staves[0].measures[0].voices[1]
    const tuplet = voice.tuplets?.[0]
    expect(tuplet).toMatchObject(group)
    expect(tuplet?.eventIds).toHaveLength(5)
    expect(voice.events.find(event => event.id === tuplet?.eventIds.at(-1))).toMatchObject(
      operation === 'finish quintuplet with rest' ? { type: 'rest' } : { type: 'note', pitch: { step: 'G' } }
    )
    expect(playbackMockState.lastScore).toEqual(edited)
  }
})

it.each([
  ['native', 'add range slur', 'Escape'],
  ['xml', 'add range hairpin', 'Enter'],
  ['native', 'start slur anchor', 'Escape'],
  ['xml', 'remove range slur', 'Enter'],
  ['native', 'switch range hairpin', 'Escape'],
  ['xml', 'remove range hairpin', 'Enter']
] as const)('keeps the %s score and registration when a position tempo draft blocks %s', async (format, operation, resolution) => {
  const editsSlur = operation.includes('slur')
  const startsSlur = operation === 'start slur anchor'
  const fixture = createVoiceMoveFixture(true)
  const { voices } = fixture.parts[0].staves[0].measures[0]
  const startEventId = 'draft-span-start'
  const endEventId = 'draft-span-end'
  voices[1].events = [
    createRest({ id: 'draft-span-prefix' }),
    createNote({ id: startEventId, position: { tick: TICKS_PER_QUARTER }, pitch: { step: 'D', octave: 4 } }),
    createNote({ id: endEventId, position: { tick: 2 * TICKS_PER_QUARTER }, pitch: { step: 'E', octave: 4 } }),
    createRest({ id: 'draft-span-tail', position: { tick: 3 * TICKS_PER_QUARTER } })
  ]
  const spanEndpoints = { startEventId, endEventId }
  const existingHairpin = { ...spanEndpoints, id: 'placed-hairpin', type: 'crescendo', endAnchor: 'release', engraving: { placement: 'above', offsetY: 1.25 } } as const
  if (operation === 'remove range slur') fixture.slurs?.push({ ...spanEndpoints, id: 'placed-slur', number: 2, engraving: { height: 2 } })
  if (operation === 'switch range hairpin' || operation === 'remove range hairpin') fixture.hairpins = [existingHairpin]
  const { file, registration, save } = await openRecoveredAndSave(format, fixture)
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-18T00:00:00Z')
  const select = (eventId: string, shiftKey = false) => fireEvent.click(previewButton(`${eventId} 선택`), { shiftKey })
  select(startEventId)
  if (!startsSlur) select(endEventId, true)
  const preview = screen.getByTestId('notation-preview')
  const selectedRange = preview.getAttribute('data-selected-event-ids')
  if (!startsSlur) expect(selectedRange).toBe(`${startEventId},${endEventId}`)
  const before = playbackMockState.lastScore!
  openStudioWorkspace('악보')
  const tempo = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  tempo.focus()
  fireEvent.change(tempo, { target: { value: '39' } })
  const canvas = getScoreCanvas()
  const invoke = () => {
    if (editsSlur) {
      canvas.focus()
      fireEvent.keyDown(canvas, { key: 's', code: 'KeyS' })
    } else {
      openNotationSettings('range')
      const button = rangeButton(operation === 'switch range hairpin' ? '디미누엔도 헤어핀' : '크레셴도 헤어핀')
      expect(button).toBeEnabled()
      fireEvent.click(button)
    }
  }
  const status = fileStatus()
  const guidance = '미확정 입력을 확정하거나 취소한 뒤 다시 시도해 주세요.'
  const registered = '저장한 파일을 최근 악보에 등록했습니다.'
  invoke()
  expect(playbackMockState.lastScore).toEqual(before)
  expect(preview.getAttribute('data-selected-event-ids')).toBe(selectedRange)
  expect(status).toHaveTextContent(guidance)
  expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
  await waitFor(() => expect(tempo).toHaveFocus())
  await act(async () => finishRegistration())
  expect(status).toHaveTextContent(registered)
  expect(status).toHaveTextContent(guidance)

  if (resolution === 'Enter') fireEvent.change(tempo, { target: { value: '96' } })
  fireEvent.keyDown(tempo, { key: resolution })
  const ready = playbackMockState.lastScore!
  invoke()
  if (startsSlur) {
    expect(status).toHaveTextContent('슬러 시작점을 선택했습니다.')
    expect(playbackMockState.lastScore).toEqual(ready)
    fireEvent.keyDown(canvas, { key: 'ArrowRight', code: 'ArrowRight' })
    expect(preview.getAttribute('data-selected-event-ids')).toBe(`${startEventId},${endEventId}`)
    invoke()
  }
  const edited = playbackMockState.lastScore!
  expect(status).toHaveTextContent(registered)
  if (editsSlur) {
    const expected = operation === 'remove range slur'
      ? ready.slurs?.filter(slur => slur.id !== 'placed-slur')
      : [...(ready.slurs ?? []), expect.objectContaining(spanEndpoints)]
    expect(edited.slurs).toEqual(expected)
    expect({ ...edited, slurs: ready.slurs }).toEqual(ready)
  } else {
    const expected = operation === 'remove range hairpin' ? undefined : operation === 'switch range hairpin'
      ? [{ ...existingHairpin, type: 'diminuendo' }]
      : [expect.objectContaining({ ...spanEndpoints, type: 'crescendo' })]
    expect(edited.hairpins).toEqual(expected)
    expect({ ...edited, hairpins: ready.hairpins }).toEqual(ready)
  }
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(ready)
  fireEvent.keyDown(window, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
  expect(playbackMockState.lastScore).toEqual(edited)
  expect(save).toHaveBeenCalledTimes(1)
})

it('retains a finished registration when a confirmed duration edit overwrites a following note', async () => {
  const { file, registration, score } = await openRecoveredAndSave('native', createVoiceMoveFixture())
  const add = vi.mocked(window.inC.recentMusicXml.add)
  add.mockResolvedValueOnce([{ ...file, openedAt: '2026-12-18T00:00:00Z' }])
  fireEvent.click(registrationButton())
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))
  const registered = '저장한 파일을 최근 악보에 등록했습니다.'
  const status = fileStatus()
  await waitFor(() => expect(status).toHaveTextContent(registered))

  const preview = screen.getByTestId('notation-preview')
  fireEvent.click(within(preview).getByRole('button', { name: 'moving 선택' }))
  openStudioWorkspace('악보')
  const tempo = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  tempo.focus()
  fireEvent.change(tempo, { target: { value: '39' } })
  const stretch = () => {
    const canvas = getScoreCanvas()
    canvas.focus()
    fireEvent.keyDown(canvas, { key: '6', code: 'Digit6' })
  }

  stretch()
  expect(screen.queryByRole('dialog', { name: '뒤 음표를 덮어쓸까요?' })).not.toBeInTheDocument()
  expect(playbackMockState.lastScore).toEqual(score)
  await waitFor(() => expect(tempo).toHaveFocus())
  fireEvent.keyDown(tempo, { key: 'Escape' })

  stretch()
  const warning = screen.getByRole('dialog', { name: '뒤 음표를 덮어쓸까요?' })
  fireEvent.click(within(warning).getByRole('button', { name: '덮어쓰고 음가 늘리기' }))
  expect(playbackMockState.lastScore?.parts[0].staves[0].measures[0].voices[0].events)
    .toContainEqual(expect.objectContaining({ id: 'moving', duration: { value: 'half', dots: 0 } }))
  expect(status).toHaveTextContent('뒤 음표 1개를 덮어쓰고')
  expect(status).toHaveTextContent(registered)
  expect(playbackMockState.lastScore?.parts[1]).toEqual(score.parts[1])
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(score)
})

it.each([
  ['native', false],
  ['xml', true]
] as const)('keeps %s registration through tempo-blocked voice move (registered first=%s)', async (format, registeredFirst) => {
  const { file, registration, save, score } = await openRecoveredAndSave(format, createVoiceMoveFixture(true))
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-17T00:00:00Z')
  fireEvent.click(previewButton('moving 선택'))
  openStudioWorkspace('악보')
  const tempo = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  tempo.focus()
  fireEvent.change(tempo, { target: { value: '39' } })
  const move = () => fireEvent.click(moveVoiceButton())
  const status = fileStatus()
  const registered = '저장한 파일을 최근 악보에 등록했습니다.'
  const guidance = '미확정 입력을 확정하거나 취소한 뒤 음표를 옮기세요.'
  if (registeredFirst) await act(async () => finishRegistration())

  move()
  expect(status).toHaveTextContent(guidance)
  expect(playbackMockState.lastScore).toEqual(score)
  await waitFor(() => expect(tempo).toHaveFocus())
  if (registeredFirst) expect(status).toHaveTextContent(registered)
  else expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
  fireEvent.keyDown(tempo, { key: 'Escape' })
  expect(status).not.toHaveTextContent(guidance)
  expect(status).toHaveTextContent('빠르기 입력을 취소했습니다.')
  move()
  const canvas = getScoreCanvas()
  await waitFor(() => expect(canvas.scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ block: 'center' })))
  expect(canvas).toHaveFocus()
  expect(status).toHaveTextContent('선택 음표를 2성부로 옮겼습니다.')
  if (!registeredFirst) {
    expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
    await act(async () => finishRegistration())
  }
  expect(status).toHaveTextContent(registered)
  const voices = playbackMockState.lastScore?.parts[0].staves[0].measures[0].voices
  expect(voices?.[0].events[1]).toMatchObject({ type: 'rest' })
  expect(voices?.[1].events.some(event => event.id === 'moving')).toBe(true)
  expect(save).toHaveBeenCalledTimes(1)
})

it.each([
  ['native', '도크 배치…'],
  ['xml', '실음 보기']
] as const)('keeps %s registration and reveals the tempo draft when %s is blocked', async (format, label) => {
  const source = parseMusicXml(concertPartFixture('<transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose>', ''))
  const { file, registration, save, score } = await openRecoveredAndSave(format, source)
  const concert = label === '실음 보기'
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-17T00:00:00Z')

  openStudioWorkspace('악보')
  const tempo = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  tempo.focus()
  fireEvent.change(tempo, { target: { value: '39' } })
  const invoke = () => {
    fireEvent.click(menuButton('보기'))
    fireEvent.click(screen.getByRole(concert ? 'menuitemcheckbox' : 'menuitem', { name: label }))
  }
  const guidance = concert
    ? '편집 중인 입력을 완료하거나 취소한 뒤 실음 보기를 켜 주세요.'
    : '미확정 문서 입력을 확정하거나 취소한 뒤 도크 배치를 여세요.'
  const status = fileStatus()
  invoke()
  expect(status).toHaveTextContent(guidance)
  expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
  expect(screen.queryByRole('dialog', { name: '도크 배치' })).not.toBeInTheDocument()
  expect(screen.queryByText('실음 보기 · 읽기 전용')).not.toBeInTheDocument()
  expect(playbackMockState.lastScore).toEqual(score)
  await waitFor(() => expect(tempo).toHaveFocus())
  await act(async () => finishRegistration())
  fireEvent.keyDown(tempo, { key: 'Escape' })
  expect(status).toHaveTextContent('빠르기 입력을 취소했습니다.')
  expect(status).not.toHaveTextContent(guidance)
  expect(status).toHaveTextContent('저장한 파일을 최근 악보에 등록했습니다.')

  invoke()
  if (concert) {
    expect(screen.getByText('실음 보기 · 읽기 전용')).toBeVisible()
    expect(playbackMockState.lastPreviewScore?.parts[0].staves[0].measures[0].voices[0].events[0])
      .toMatchObject({ pitch: { step: 'B', octave: 3, alter: -1 } })
    fireEvent.click(screen.getByRole('button', { name: '기보음 보기로 돌아가기' }))
  } else fireEvent.click(within(screen.getByRole('dialog', { name: '도크 배치' })).getByRole('button', { name: '배치 창 닫기' }))
  expect(playbackMockState.lastScore).toEqual(score)
  expect(status).toHaveTextContent('저장한 파일을 최근 악보에 등록했습니다.')
  expect(save).toHaveBeenCalledTimes(1)
})

it.each([
  ['native', '현재 마디 선택'],
  ['xml', '선택 음표·쉼표 잘라내기'],
  ['native', '선택 범위에 붙여넣기']
] as const)('preserves %s registration when a position tempo draft blocks %s', async (format, label) => {
  const { file, registration, save, score } = await openRecoveredAndSave(format, createPracticeLoopFixture())
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-17T00:00:00Z')

  const preview = screen.getByTestId('notation-preview')
  const choose = (id: string) => fireEvent.click(within(preview).getByRole('button', { name: id + ' 선택' }))
  choose('lower-note-1')
  fireEvent.keyDown(window, { key: 'c', code: 'KeyC', ctrlKey: true })
  choose('upper-note-1')
  openStudioWorkspace('악보')
  const tempo = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  tempo.focus()
  fireEvent.change(tempo, { target: { value: '39' } })
  const invoke = () => {
    const menu = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
    fireEvent.click(menu.getByRole('button', { name: '편집' }))
    fireEvent.click(menu.getByRole('menuitem', { name: label }))
  }
  const guidance = label === '현재 마디 선택'
    ? '미확정 입력을 확정하거나 취소한 뒤 현재 마디를 선택하세요.'
    : '미확정 입력을 확정하거나 취소한 뒤 다시 시도해 주세요.'
  const registered = '저장한 파일을 최근 악보에 등록했습니다.'
  const status = fileStatus()
  invoke()
  expect(status).toHaveTextContent(guidance)
  expect(preview).toHaveAttribute('data-selected-event-id', 'upper-note-1')
  expect(playbackMockState.lastScore).toEqual(score)
  expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
  await waitFor(() => expect(tempo).toHaveFocus())
  await act(async () => finishRegistration())
  expect(status).toHaveTextContent(registered)
  expect(status).toHaveTextContent(guidance)

  fireEvent.keyDown(tempo, { key: 'Escape' })
  expect(status).not.toHaveTextContent(guidance)
  expect(status).toHaveTextContent(registered)
  expect(status).toHaveTextContent('빠르기 입력을 취소했습니다.')
  invoke()
  expect(status).toHaveTextContent(registered)
  if (label === '현재 마디 선택') {
    expect(preview).toHaveAttribute('data-selected-measure-id', 'upper-bar-0')
    expect(playbackMockState.lastScore).toEqual(score)
  } else {
    const event = playbackMockState.lastScore?.parts[0].staves[0].measures[0].voices[0].events[1]
    expect(event).toMatchObject(label.includes('잘라내기') ? { type: 'rest' } : { type: 'note', pitch: { step: 'E' } })
  }
  expect(save).toHaveBeenCalledTimes(1)
})

it('preserves the target rehearsal mark when a position tempo draft blocks marking paste', async () => {
  const score = createPracticeLoopFixture()
  score.rehearsalMarks = [
    { id: 'source-mark', measureId: 'upper-bar-0', text: 'A' },
    { id: 'target-mark', measureId: 'upper-bar-1', text: 'B' }
  ]
  await openRecoveredAndSave('xml', score)
  const preview = within(screen.getByTestId('notation-preview'))
  const fileTools = () => within(screen.getByRole('region', { name: '파일 및 선택 도구' }))
  fireEvent.click(preview.getByRole('button', { name: '1마디 선택' }))
  openStudioWorkspace('파일')
  fireEvent.click(fileTools().getByRole('combobox', { name: '표기 필터' }))
  fireEvent.click(screen.getByRole('option', { name: '연습표' }))
  fireEvent.click(fileTools().getByRole('button', { name: '선택 마디 연습표 복사' }))
  fireEvent.click(preview.getByRole('button', { name: '2마디 선택' }))
  openStudioWorkspace('악보')
  const tempo = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  tempo.focus()
  fireEvent.change(tempo, { target: { value: '39' } })
  const paste = () => {
    fireEvent.click(menuButton('편집'))
    fireEvent.click(menuItem(/마디 연습표 교체/))
  }
  paste()
  const status = fileStatus()
  expect(status).toHaveTextContent('미확정 입력을 확정하거나 취소한 뒤 다시 시도해 주세요.')
  expect(playbackMockState.lastScore).toEqual(score)
  await waitFor(() => expect(tempo).toHaveFocus())
  fireEvent.keyDown(tempo, { key: 'Escape' })
  expect(status).toHaveTextContent('빠르기 입력을 취소했습니다.')
  paste()
  expect(playbackMockState.lastScore?.rehearsalMarks?.map(mark => mark.text)).toEqual(['A', 'A'])
  expect(status).toHaveTextContent('연습표 표기를 붙여넣었습니다.')
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(score)
  expect(status).not.toHaveTextContent('연습표 표기를 붙여넣었습니다.')
  paste()
  expect(playbackMockState.lastScore?.rehearsalMarks?.map(mark => mark.text)).toEqual(['A', 'A'])
})

it.each([
  ['native', false, 'Escape'],
  ['xml', true, 'Escape'],
  ['native', true, 'Enter']
] as const)('resolves a blocked %s open (late=%s) with %s while retaining registration', async (format, delayed, key) => {
  const { file, registration, score, save } = await openRecoveredAndSave(format)
  vi.mocked(window.confirm).mockReturnValue(true)
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-17T00:00:00Z')

  const other = { ...score, title: 'QA Different Score' }
  const replacement = format === 'native'
    ? { filePath: '/fixture/other.chromatics', fileName: 'other.chromatics', contents: encodeNativeProject(createNativeProject(other)) }
    : { filePath: '/fixture/other.mxl', fileName: 'other.mxl', contents: serializeMusicXml(other) }
  const open = vi.mocked(format === 'native' ? window.inC.project.open : window.inC.musicXml.open)
  let finishOpen!: () => void
  if (delayed) open.mockImplementationOnce(() => new Promise(resolve => { finishOpen = () => resolve(replacement) }))
  open.mockResolvedValueOnce(replacement)
  const openOther = () => {
    openStudioWorkspace('파일')
    fireEvent.click(fileAction(format === 'native' ? '프로젝트 열기' : 'MusicXML 가져오기'))
  }
  if (delayed) {
    openOther()
    expect(open).toHaveBeenCalledOnce()
  }

  openStudioWorkspace('악보')
  const input = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  input.focus()
  fireEvent.change(input, { target: { value: key === 'Enter' ? '96' : '39' } })
  if (delayed) await act(async () => finishOpen())
  else openOther()

  const guidance = '미확정 입력을 확정하거나 취소한 뒤 악보를 열어 주세요.'
  const registered = '저장한 파일을 최근 악보에 등록했습니다.'
  const status = fileStatus()
  expect(status).toHaveTextContent(guidance)
  await waitFor(() => expect(input).toHaveFocus())
  expect(open).toHaveBeenCalledTimes(delayed ? 1 : 0)
  expect(playbackMockState.lastScore).toEqual(score)
  expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
  await act(async () => finishRegistration())
  expect(status).toHaveTextContent(registered)
  expect(status).toHaveTextContent(guidance)

  fireEvent.keyDown(input, { key })
  expect(status).not.toHaveTextContent(guidance)
  expect(status).toHaveTextContent(registered)
  expect(status).toHaveTextContent(key === 'Escape' ? '빠르기 입력을 취소했습니다.' : '위치별 빠르기를 갱신했습니다.')
  expect(save).toHaveBeenCalledTimes(1)
  openOther()
  await waitFor(() => expect(playbackMockState.lastScore?.title).toBe(other.title))
  expect(open).toHaveBeenCalledTimes(delayed ? 2 : 1)
})

it.each([
  ['native', '96', 'Enter'],
  ['xml', '39', 'Escape']
] as const)('keeps %s registration when a position tempo draft is blocked and resolved with %s BPM via %s', async (format, draft, resolveKey) => {
  const { file, registration, save, score } = await openRecoveredAndSave(format)
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-17T00:00:00Z')

  openStudioWorkspace('악보')
  const input = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  input.focus()
  fireEvent.change(input, { target: { value: draft } })
  fireEvent.keyDown(input, { key: 's', code: 'KeyS', ctrlKey: true })
  const status = fileStatus()
  const blocked = '빠르기 입력을 확인해 주세요.'
  const registered = '저장한 파일을 최근 악보에 등록했습니다.'
  expect(status).toHaveTextContent(blocked)
  expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
  expect(input).toHaveFocus()
  expect(save).toHaveBeenCalledTimes(1)

  await act(async () => finishRegistration())
  expect(status).toHaveTextContent(registered)
  expect(status).toHaveTextContent(blocked)
  if (draft === '39') {
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(input).toHaveFocus()
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(status).toHaveTextContent(blocked)
  }
  fireEvent.keyDown(input, { key: resolveKey })
  expect(status).toHaveTextContent(registered)
  expect(status).not.toHaveTextContent(blocked)
  expect(status).toHaveTextContent(resolveKey === 'Enter' ? '위치별 빠르기를 갱신했습니다.' : '빠르기 입력을 취소했습니다.')
  if (resolveKey === 'Enter') expect(playbackMockState.lastScore?.tempoEvents).toEqual([
    ...score.tempoEvents ?? [], expect.objectContaining({ bpm: 96 })
  ])
  else expect(playbackMockState.lastScore).toEqual(score)
  expect(save).toHaveBeenCalledTimes(1)
})

it.each([
  ['native', 'title', 'Escape', 'older output'],
  ['xml', 'composer', 'Enter', 'none'],
  ['native', 'title', 'Escape', 'newer output'],
] as const)('keeps %s registration when %s Save is blocked and %s follows with %s', async (format, field, resolveKey, outputOrder) => {
  const { file, registration, save, score } = await openRecoveredAndSave(format)
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-17T00:00:00Z')
  openStudioWorkspace('내보내기')
  const midiButton = exportAction('MIDI 내보내기')
  const midi = vi.mocked(window.inC.midi.save)
  let finishMidi!: () => void
  midi.mockImplementationOnce(() => new Promise(resolve => {
    finishMidi = () => resolve({ fileName: 'draft-export.mid' })
  }))
  if (outputOrder === 'older output') fireEvent.click(midiButton)

  fireEvent.click(workspaceButton('악보 정보'))
  const label = field === 'title' ? '악보 제목' : '작곡가'
  fireEvent.click(screen.getByRole('button', { name: label + ' 편집' }))
  const input = screen.getByRole('textbox', { name: label })
  input.focus()
  fireEvent.change(input, { target: { value: 'Pending metadata' } })
  fireEvent.keyDown(input, { key: 's', code: 'KeyS', ctrlKey: true })

  const status = fileStatus()
  const blocked = '악보 정보 입력을 확인해 주세요.'
  expect(status).toHaveTextContent(blocked)
  expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
  expect(input).toHaveFocus()
  expect(save).toHaveBeenCalledTimes(1)
  if (outputOrder === 'older output') {
    await act(async () => finishMidi())
    expect(status).toHaveTextContent(blocked)
    expect(status).not.toHaveTextContent('draft-export.mid')
  }
  await act(async () => finishRegistration())
  expect(status).toHaveTextContent('저장한 파일을 최근 악보에 등록했습니다.')
  expect(status).toHaveTextContent(blocked)
  if (outputOrder === 'newer output') {
    fireEvent.click(midiButton)
    await act(async () => finishMidi())
    expect(status).toHaveTextContent('draft-export.mid')
  }
  fireEvent.keyDown(input, { key: resolveKey })
  expect(status).not.toHaveTextContent(blocked)
  expect(status).toHaveTextContent('저장한 파일을 최근 악보에 등록했습니다.')
  expect(playbackMockState.lastScore?.[field]).toBe(resolveKey === 'Enter' ? 'Pending metadata' : score[field])
  if (outputOrder === 'newer output') expect(status).toHaveTextContent('draft-export.mid')
  else if (resolveKey === 'Escape') expect(status).toHaveTextContent('악보 정보 입력을 취소했습니다.')
})

it.each([
  ['native', 'older PDF success'],
  ['xml', 'older PNG failure'],
  ['native', 'later PNG cancel']
] as const)('keeps %s registration and the latest displayed output through %s', async (format, scenario) => {
  const { file, registration } = await openRecoveredAndSave(format)
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-17T00:00:00Z')
  openStudioWorkspace('내보내기')
  const pdf = vi.mocked(window.inC.pdf.save)
  const png = vi.mocked(window.inC.png.save)
  const pdfButton = exportAction('PDF 변환')
  const pngButton = exportAction('PNG 내보내기')
  const status = fileStatus()
  const olderPng = scenario === 'older PNG failure'
  const laterCancel = scenario === 'later PNG cancel'
  const expected = olderPng ? 'later.pdf' : laterCancel ? 'earlier.pdf' : 'later.png'

  let finishOlder!: () => void
  if (olderPng) {
    png.mockImplementationOnce(() => new Promise((_, reject) => {
      finishOlder = () => reject(new Error('Earlier PNG write failed'))
    }))
    fireEvent.click(pngButton)
    await waitFor(() => expect(png).toHaveBeenCalledTimes(1))
    pdf.mockResolvedValueOnce({ fileName: 'later.pdf', filePath: '/fixture/later.pdf' })
    fireEvent.click(pdfButton)
  } else {
    pdf.mockImplementationOnce(() => new Promise(resolve => {
      finishOlder = () => resolve({ fileName: 'earlier.pdf', filePath: '/fixture/earlier.pdf' })
    }))
    fireEvent.click(pdfButton)
    await waitFor(() => expect(pdf).toHaveBeenCalledTimes(1))
    png.mockResolvedValueOnce(laterCancel ? null : {
      fileName: 'later.png', filePath: '/fixture/later.png', kind: 'file', pageCount: 1
    })
    fireEvent.click(pngButton)
  }
  if (laterCancel) {
    await waitFor(() => expect(png).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(pngButton).toBeEnabled())
    expect(status).not.toHaveTextContent('later.png')
  } else {
    await waitFor(() => expect(status).toHaveTextContent(expected))
  }

  await act(async () => finishOlder())
  expect(status).toHaveTextContent(expected)
  if (olderPng) {
    expect(status).not.toHaveTextContent('PNG 출력을 완료하지 못했습니다.')
    const tools = screen.getByRole('region', { name: '내보내기 작업' })
    expect(within(tools).getByRole('group', { name: 'PNG 출력 기술 정보' })).toBeVisible()
  } else {
    expect(screen.getByRole('region', { name: 'PDF 출력 결과' })).toHaveTextContent('earlier.pdf')
  }
  await act(async () => finishRegistration())
  expect(status).toHaveTextContent('저장한 파일을 최근 악보에 등록했습니다.')
  expect(status).toHaveTextContent(expected)
})

it.each([
  ['native', 'PDF', false],
  ['xml', 'PDF', true],
  ['native', 'PNG', true],
  ['xml', 'PNG', false]
] as const)('keeps %s saved-file registration with %s output and failure %s', async (format, kind, fail) => {
  const { file, registration, save } = await openRecoveredAndSave(format)
  const add = vi.mocked(window.inC.recentMusicXml.add)
  let completeRegistration!: () => void
  add.mockImplementationOnce(() => new Promise(resolve => {
    completeRegistration = () => resolve([{ ...file, openedAt: '2026-12-17T00:00:00Z' }])
  }))
  fireEvent.click(registrationButton())
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))

  const output = vi.mocked(kind === 'PDF' ? window.inC.pdf.save : window.inC.png.save)
  if (fail) output.mockRejectedValueOnce(new Error('Fixture output path is a directory'))
  else if (kind === 'PDF') vi.mocked(window.inC.pdf.save).mockResolvedValueOnce({ fileName: 'printed.pdf', filePath: '/fixture/printed.pdf' })
  else vi.mocked(window.inC.png.save).mockResolvedValueOnce({
    fileName: 'printed.png', filePath: '/fixture/printed.png', kind: 'file', pageCount: 1
  })
  openStudioWorkspace('내보내기')
  const print = exportAction(kind === 'PDF' ? 'PDF 변환' : 'PNG 내보내기')
  await waitFor(() => expect(print).toBeEnabled())
  fireEvent.click(print)

  const status = fileStatus()
  const message = fail ? kind + ' 출력을 완료하지 못했습니다.' : 'printed.' + kind.toLowerCase()
  await waitFor(() => expect(status).toHaveTextContent(message))
  expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
  if (fail) {
    const details = screen.getByRole('group', { name: kind + ' 출력 기술 정보' })
    expect(screen.getAllByRole('group', { name: kind + ' 출력 기술 정보' })).toHaveLength(1)
    fireEvent.click(within(details).getByRole('button', { name: kind + ' 출력 기술 정보' }))
    expect(within(details).getByText('Fixture output path is a directory')).toBeVisible()
  }
  await act(async () => completeRegistration())
  expect(status).toHaveTextContent('저장한 파일을 최근 악보에 등록했습니다.')
  expect(status).toHaveTextContent(message)
  if (fail) {
    const details = screen.getByRole('group', { name: kind + ' 출력 기술 정보' })
    expect(within(details).getByText('Fixture output path is a directory')).toBeVisible()
  }
  expect(save).toHaveBeenCalledTimes(1)
})

it.each([
  ['native', 'copy first'],
  ['xml', 'registration first'],
  ['xml', 'protected path'],
  ['native', 'register during copy'],
  ['xml', 'cancel first'],
] as const)('keeps %s saved-file registration through MusicXML copy with %s', async (format, order) => {
  const { file, registration, save } = await openRecoveredAndSave(format)
  const add = vi.mocked(window.inC.recentMusicXml.add)
  let completeRegistration!: () => void
  add.mockImplementationOnce(() => new Promise(resolve => {
    completeRegistration = () => resolve([{ ...file, openedAt: '2026-12-17T00:00:00Z' }])
  }))
  const startRegistration = async () => {
    fireEvent.click(registrationButton())
    await waitFor(() => expect(add).toHaveBeenCalledWith(registration))
  }
  if (order !== 'register during copy') await startRegistration()

  const copy = vi.mocked(window.inC.musicXml.exportCopy)
  let completeCopy!: () => void
  copy.mockImplementationOnce(() => new Promise((resolve, reject) => {
    completeCopy = order === 'protected path'
      ? () => reject(new Error('열거나 저장한 원본 악보와 다른 경로로 내보내 주세요.'))
      : () => resolve(order === 'cancel first' ? null : { fileName: 'exported.mxl', filePath: '/fixture/exported.mxl' })
  }))
  openStudioWorkspace('내보내기')
  const copyButton = exportAction('MusicXML 내보내기')
  fireEvent.click(copyButton)
  await waitFor(() => expect(copy).toHaveBeenCalledTimes(1))
  if (order === 'register during copy') await startRegistration()
  const status = fileStatus()
  const pending = () => registrationButton(action + ' · 처리 중')
  const completed = '저장한 파일을 최근 악보에 등록했습니다.'
  expect(status).toHaveTextContent('MusicXML 사본을 내보내는 중입니다.')
  expect(pending()).toHaveAttribute('aria-busy', 'true')

  if (order === 'registration first') {
    await act(async () => completeRegistration())
    expect(status).toHaveTextContent(completed)
    expect(status).toHaveTextContent('MusicXML 사본을 내보내는 중입니다.')
  }
  await act(async () => completeCopy())
  if (order === 'cancel first') {
    expect(status).not.toHaveTextContent('MusicXML 사본을 내보내는 중입니다.')
    expect(pending()).toHaveAttribute('aria-busy', 'true')
    copy.mockResolvedValueOnce({ fileName: 'exported.mxl', filePath: '/fixture/exported.mxl' })
    fireEvent.click(copyButton)
  }
  if (order === 'protected path') {
    expect(status).toHaveTextContent('원본 악보를 보존했습니다.')
    expect(screen.getByRole('group', { name: 'MusicXML 내보내기 기술 정보' })).toBeInTheDocument()
  } else {
    await waitFor(() => expect(status).toHaveTextContent('exported.mxl로 MusicXML을 내보냈습니다.'))
  }
  if (order !== 'registration first') {
    expect(pending()).toHaveAttribute('aria-busy', 'true')
    await act(async () => completeRegistration())
  }
  expect(status).toHaveTextContent(completed)
  expect(status).toHaveTextContent(order === 'protected path' ? '원본 악보를 보존했습니다.' : 'exported.mxl')
  expect(save).toHaveBeenCalledTimes(1)
})

it.each([
  ['native', 'MIDI first'],
  ['xml', 'registration first'],
  ['xml', 'MIDI failure'],
] as const)('keeps %s recent registration and export feedback with %s', async (format, order) => {
  const { file, registration, save } = await openRecoveredAndSave(format)
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-17T00:00:00Z')

  const midi = vi.mocked(window.inC.midi.save)
  let finishMidi!: () => void
  midi.mockImplementationOnce(() => new Promise((resolve, reject) => {
    finishMidi = order === 'MIDI failure'
      ? () => reject(new Error('MIDI destination is a directory'))
      : () => resolve({ fileName: 'score.mid' })
  }))
  openStudioWorkspace('내보내기')
  fireEvent.click(exportAction('MIDI 내보내기'))
  await waitFor(() => expect(midi).toHaveBeenCalledTimes(1))

  const completed = '저장한 파일을 최근 악보에 등록했습니다.'
  if (order === 'registration first') {
    await act(async () => finishRegistration())
    await screen.findByText(completed)
  }
  await act(async () => finishMidi())
  const status = document.querySelector('.studio-status__readout')
  const result = order === 'MIDI failure' ? 'MIDI 내보내기를 완료하지 못했습니다.' : 'score.mid'
  expect(status).toHaveTextContent(result)
  if (order !== 'registration first') {
    expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
    await act(async () => finishRegistration())
  }
  await screen.findByText(completed)
  expect(status).toHaveTextContent(result)
  expect(save).toHaveBeenCalledTimes(1)
})

it('keeps recent registration through a refused pitch movement while MIDI is pending', async () => {
  const score = singleHarmonyFixture()
  const note = score.parts[0].staves[0].measures[0].voices[0].events[0]
  if (note.type !== 'note') throw new Error('Expected a note at the first edit position')
  note.pitch = { step: 'C', octave: 5, alter: 2 }
  const { file, registration } = await openRecoveredAndSave('native', score)
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-17T00:00:00Z')
  let finishMidi!: () => void
  const midi = vi.mocked(window.inC.midi.save)
  midi.mockImplementationOnce(() => new Promise(resolve => {
    finishMidi = () => resolve({ fileName: 'score.mid' })
  }))
  openStudioWorkspace('내보내기')
  fireEvent.click(exportAction('MIDI 내보내기'))
  await waitFor(() => expect(midi).toHaveBeenCalledTimes(1))
  fireEvent.click(previewButton(note.id + ' 선택'))
  fireEvent.keyDown(window, { key: 'ArrowUp', code: 'ArrowUp' })
  expect(playbackMockState.lastScore).toEqual(score)
  expect(fileStatus()).toHaveTextContent('선택한 음표 또는 화음을 이동할 수 없습니다.')
  expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
  await act(async () => finishRegistration())
  await act(async () => finishMidi())
  await screen.findByText('저장한 파일을 최근 악보에 등록했습니다.')
  expect(fileStatus()).toHaveTextContent('score.mid')
})

it.each(['native', 'xml'] as const)('registers the saved %s file after retry without another save or recovery cleanup', async format => {
  const { registration, save } = await openRecoveredAndSave(format)
  vi.mocked(window.inC.recentMusicXml.repair)
    .mockResolvedValueOnce({ files: [], archivedPath: archivePath })
    .mockResolvedValueOnce({ files: [] })
  vi.mocked(window.inC.recentMusicXml.add).mockRejectedValueOnce(
    new Error(format === 'xml' ? invalidRecentRegistrationTargetMessage : recentRegistrationRevisionMismatchMessage)
  )
  const clears = vi.mocked(window.inC.autosave.clear).mock.calls.length
  const button = registrationButton()
  expect(fireEvent.keyDown(button, { key: ' ', code: 'Space' })).toBe(true)
  fireEvent.click(button)
  await screen.findByText(format === 'xml' ? /saved\.mxl의 저장 위치를 확인해 주세요/ : /saved\.chromatics이 저장 당시의 내용과 다릅니다/)
  fireEvent.click(registrationButton())
  await screen.findByText('저장한 파일을 최근 악보에 등록했습니다.')
  expect(vi.mocked(window.inC.recentMusicXml.add).mock.calls).toEqual([[registration], [registration]])
  expect(save).toHaveBeenCalledTimes(1)
  expect(window.inC.autosave.clear).toHaveBeenCalledTimes(clears)
  expect(screen.queryByRole('button', { name: action })).not.toBeInTheDocument()
  const details = within(screen.getByRole('group', { name: '최근 악보 목록 기술 정보' }))
  fireEvent.click(details.getByRole('button', { name: '기술 정보' }))
  expect(details.getByText(archivePath)).toBeVisible()
})

it('keeps the repair button focused and blocks repeated activation until registration settles', async () => {
  const { registration, save } = await openRecoveredAndSave('native')
  const canvas = getScoreCanvas()
  fireEvent.click(workspaceButton('악보로 이동'))
  const preview = screen.getByTestId('notation-preview')
  const selectedEvent = preview.getAttribute('data-selected-event-id')
  expect(canvas).toHaveFocus()
  expect(selectedEvent).toBeTruthy()
  let failRegistration!: (error: Error) => void
  vi.mocked(window.inC.recentMusicXml.repair).mockResolvedValueOnce({ files: [], archivedPath: archivePath })
  vi.mocked(window.inC.recentMusicXml.add)
    .mockImplementationOnce(() => new Promise((_, reject) => { failRegistration = reject }))
  const button = registrationButton()
  button.focus()
  fireEvent.click(button)
  await waitFor(() => expect(window.inC.recentMusicXml.add).toHaveBeenCalledWith(registration))
  expect(button).toHaveFocus()
  expect(button).toHaveAttribute('aria-busy', 'true')
  expect(button).toHaveAttribute('aria-disabled', 'true')
  expect(button).toBeEnabled()
  fireEvent.click(button)
  expect(window.inC.recentMusicXml.repair).toHaveBeenCalledTimes(1)
  expect(window.inC.recentMusicXml.add).toHaveBeenCalledTimes(1)
  await act(async () => failRegistration(new Error('Recent add failed')))
  await screen.findByText(/저장한 파일을 최근 악보에 등록하지 못했습니다/)
  expect(button).toHaveFocus()
  expect(button).toHaveAttribute('aria-busy', 'false')
  expect(button).not.toHaveAttribute('aria-disabled')
  fireEvent.click(button)
  await screen.findByText('저장한 파일을 최근 악보에 등록했습니다.')
  expect(canvas).toHaveFocus()
  expect(preview).toHaveAttribute('data-selected-event-id', selectedEvent)
  expect(save).toHaveBeenCalledTimes(1)
})

it.each([
  ['native', 'change', '이 보표의 마디 내용을 온마디 쉼표로 바꿨습니다.'],
  ['xml', 'empty', '이 보표의 마디가 이미 비어 있습니다.'],
  ['native', 'protected', '연결된 타이·선 기호 또는 잇단음표가 있습니다.']
] as const)('keeps %s recent registration when clearing a measure (%s)', async (format, kind, message) => {
  const source = singleHarmonyFixture()
  const measure = source.parts[0].staves[0].measures[1]
  const voice = measure.voices[0]
  source.rehearsalMarks = [{ id: 'kept-mark', measureId: measure.id, text: 'B' }]
  if (kind === 'empty') voice.events = [createFullMeasureRest({ id: 'only-rest' })]
  if (kind === 'protected') {
    source.slurs = [{ id: 'protected', startEventId: voice.events[0].id, endEventId: voice.events[1].id }]
  }
  const { file, registration, save } = await openRecoveredAndSave(format, source)
  const entry = { ...file, openedAt: '2026-12-17T00:00:00Z' }
  let finish!: (entries: typeof entry[]) => void
  vi.mocked(window.inC.recentMusicXml.repair).mockResolvedValueOnce({ files: [], archivedPath: archivePath })
  const add = vi.mocked(window.inC.recentMusicXml.add)
  add.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  fireEvent.click(registrationButton())
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))

  const preview = within(screen.getByTestId('notation-preview'))
  fireEvent.click(preview.getByRole('button', { name: '2마디 선택' }))
  fireEvent.keyDown(window, { key: 'Delete', code: 'Delete' })
  const status = fileStatus()
  expect(status).toHaveTextContent(message)
  if (kind === 'change') {
    const expected = structuredClone(source)
    expected.parts[0].staves[0].measures[1].voices[0].events = [createFullMeasureRest({ id: expect.any(String) })]
    expect(playbackMockState.lastScore).toEqual(expected)
  } else expect(playbackMockState.lastScore).toEqual(source)
  expect(registrationButton(new RegExp(action))).toHaveAttribute('aria-busy', 'true')
  await act(async () => finish([entry]))
  expect(status).toHaveTextContent('저장한 파일을 최근 악보에 등록했습니다.')
  expect(status).toHaveTextContent(message)
  if (kind === 'change') {
    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
    expect(playbackMockState.lastScore).toEqual(source)
    expect(status).not.toHaveTextContent(message)
    expect(status).toHaveTextContent('저장한 파일을 최근 악보에 등록했습니다.')
  }
  expect(save).toHaveBeenCalledTimes(1)
  expect(add).toHaveBeenCalledTimes(1)
})

it('keeps registration retry available across repeated measure clear and undo', async () => {
  const source = singleHarmonyFixture()
  const { file, registration, save } = await openRecoveredAndSave('native', source)
  const add = vi.mocked(window.inC.recentMusicXml.add)
  vi.mocked(window.inC.recentMusicXml.repair).mockResolvedValue({ files: [], archivedPath: archivePath })
  add.mockRejectedValueOnce(new Error('index unavailable')).mockResolvedValueOnce([
    { ...file, openedAt: '2026-12-17T00:00:00Z' }
  ])
  fireEvent.click(registrationButton())
  const failure = '저장한 파일을 최근 악보에 등록하지 못했습니다. 다시 시도해 주세요.'
  await screen.findByText(failure)
  const status = fileStatus()
  fireEvent.click(within(screen.getByTestId('notation-preview')).getByRole('button', { name: '2마디 선택' }))
  const clear = () => fireEvent.keyDown(window, { key: 'Delete', code: 'Delete' })
  clear()
  expect(status).toHaveTextContent('온마디 쉼표로 바꿨습니다.')
  const cleared = structuredClone(playbackMockState.lastScore)
  clear()
  expect(playbackMockState.lastScore).toEqual(cleared)
  expect(status).toHaveTextContent('이 보표의 마디가 이미 비어 있습니다.')
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(source)
  expect(status).not.toHaveTextContent('이미 비어 있습니다.')
  fireEvent.keyDown(window, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
  expect(playbackMockState.lastScore).toEqual(cleared)
  clear()
  expect(status).toHaveTextContent('이미 비어 있습니다.')
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(source)
  expect(status).not.toHaveTextContent('이미 비어 있습니다.')
  expect(status).toHaveTextContent(failure)
  fireEvent.click(registrationButton())
  await screen.findByText('저장한 파일을 최근 악보에 등록했습니다.')
  expect(add).toHaveBeenLastCalledWith(registration)
  expect(add).toHaveBeenCalledTimes(2)
  expect(save).toHaveBeenCalledTimes(1)
})

it.each(['Delete', 'copy', 'other filter'])('keeps filtered measure feedback consistent after delete and %s', async next => {
  const source = singleHarmonyFixture()
  const measures = source.parts[0].staves[0].measures
  source.rehearsalMarks = [
    { id: 'copied', measureId: measures[0].id, text: 'A' },
    { id: 'target', measureId: measures[1].id, text: 'B' }
  ]
  await openRecoveredAndSave('native', source)
  const preview = within(screen.getByTestId('notation-preview'))
  const status = fileStatus()
  const choose = (name: string) => {
    fireEvent.click(screen.getByRole('combobox', { name: '표기 필터' }))
    fireEvent.click(screen.getByRole('option', { name }))
  }
  const copy = () => fireEvent.keyDown(window, { key: 'c', code: 'KeyC', ctrlKey: true })
  const remove = () => fireEvent.keyDown(window, { key: 'Delete', code: 'Delete' })
  choose('연습표')
  fireEvent.click(preview.getByRole('button', { name: '1마디 선택' }))
  copy()
  fireEvent.click(preview.getByRole('button', { name: '2마디 선택' }))
  remove()
  expect(status).toHaveTextContent('연습표 표기를 지웠습니다.')
  if (next === 'other filter') choose('보표 글자')
  if (next === 'copy') copy()
  else remove()
  const noMatch = '선택한 마디에 필터와 일치하는 표기가 없습니다.'
  expect(status).toHaveTextContent(noMatch)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(source)
  expect(registrationButton()).toBeEnabled()
  if (next === 'other filter') {
    expect(status).toHaveTextContent(noMatch)
    choose('연습표')
  } else expect(status).not.toHaveTextContent(noMatch)
  fireEvent.keyDown(window, { key: 'v', code: 'KeyV', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual({
    ...source, rehearsalMarks: [
      source.rehearsalMarks[0],
      { id: expect.any(String), measureId: measures[1].id, text: 'A' }
    ]
  })
})

it.each([
  ['rehearsalMarks', '연습표', 'native'],
  ['staffTexts', '보표 글자', 'xml'],
  ['systemTexts', '시스템 텍스트', 'native'],
  ['expressionTexts', '표현 텍스트', 'xml']
] as const)('retains registration and history when editing a selected %s field', async (family, label, format) => {
  const source = singleHarmonyFixture()
  const measureId = source.parts[0].staves[0].measures[0].id
  const texts = [
    { id: 'neighbor', measureId, text: 'First' },
    { id: 'edit', measureId, text: 'Second' }
  ]
  if (family === 'expressionTexts') source.expressionTexts = texts.map(t => ({ ...t, tick: TICKS_PER_QUARTER }))
  else source[family] = texts

  const { save } = await openRecoveredAndSave(format, source)
  const status = fileStatus()
  const field = () => screen.getByRole('textbox', { name: '선택 요약 ' + label })
  const select = () => fireEvent.click(previewButton(label + ' Second 속성 열기'))
  select()
  fireEvent.change(field(), { target: { value: 'Discard' } })
  fireEvent.keyDown(field(), { key: 'Escape' })
  expect(field()).toHaveValue('Second')
  expect(playbackMockState.lastScore).toEqual(source)
  select()
  expect(field()).toHaveFocus()
  fireEvent.change(field(), { target: { value: 'Updated' } })
  fireEvent.keyDown(field(), { key: 'Enter' })
  const changed = structuredClone(source)
  changed[family]![1].text = 'Updated'
  expect(playbackMockState.lastScore).toEqual(changed)
  const notice = label + '를 갱신했습니다.'
  if (family === 'systemTexts' || family === 'expressionTexts') expect(status).toHaveTextContent(notice)
  expect(screen.queryByRole('button', { name: action })).toBeEnabled()
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(source)
  expect(status).not.toHaveTextContent(notice)
  expect(field()).toHaveValue('Second')
  fireEvent.keyDown(field(), { key: 'Escape' })
  fireEvent.keyDown(window, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
  expect(playbackMockState.lastScore).toEqual(changed)
  expect(registrationButton()).toBeEnabled()
  expect(save).toHaveBeenCalledTimes(1)
})

it('removes only the completed chord edit notice when undo restores the selected symbol', async () => {
  const source = singleHarmonyFixture()
  await openRecoveredAndSave('native', source)
  const status = fileStatus()
  fireEvent.doubleClick(previewButton('코드 심벌 G7/B 속성 열기'))
  const field = screen.getByRole('textbox', { name: '선택 요약 코드' })
  expect(field).toHaveFocus()
  fireEvent.change(field, { target: { value: 'Dm' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  const changed = structuredClone(playbackMockState.lastScore!)
  expect(changed.harmonies![1]).toMatchObject({ id: 'h-source-second', text: 'Dm' })
  expect(changed.harmonies![0]).toEqual(source.harmonies![0])
  expect(status).toHaveTextContent('코드 심벌을 갱신했습니다.')
  expect(registrationButton()).toBeEnabled()
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(source)
  expect(status).not.toHaveTextContent('코드 심벌을 갱신했습니다.')
  expect(registrationButton()).toBeEnabled()
})

it.each(['effective', 'stored'])('preserves the registration retry across a selected %s dynamic edit and undo', async which => {
  const { source } = measureDynamicsFixture()
  await openRecoveredAndSave('native', source)
  const status = fileStatus()
  const pick = (name: string, option: string) => {
    fireEvent.click(screen.getByRole('combobox', { name }))
    fireEvent.click(within(screen.getByRole('listbox', { name })).getByRole('option', { name: option }))
  }
  pick('셈여림 대상', which === 'effective' ? '1 · p · 표시·재생' : '2 · ff · 원본 보관')
  pick('선택 셈여림', 'f')
  const expected = structuredClone(source)
  expected.dynamics![which === 'effective' ? 0 : 1].value = 'f'
  expect(playbackMockState.lastScore).toEqual(expected)
  const notice = which === 'effective' ? '선택한 셈여림만 수정했습니다.' : '선택한 원본 보관 셈여림만 수정했습니다.'
  expect(status).toHaveTextContent(notice)
  expect(screen.queryByRole('button', { name: action })).toBeEnabled()
  fireEvent.keyDown(screen.getByRole('combobox', { name: '선택 셈여림' }), { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(source)
  expect(status).not.toHaveTextContent(notice)
  expect(registrationButton()).toBeEnabled()
})

it.each(['cancel', 'retype', 'picker'])('keeps a rejected chord pending across save until resolved by %s', async resolution => {
  const source = singleHarmonyFixture()
  const { save } = await openRecoveredAndSave('native', source)
  const status = fileStatus()
  fireEvent.doubleClick(previewButton('코드 심벌 G7/B 속성 열기'))
  const field = screen.getByRole('textbox', { name: '선택 요약 코드' })
  expect(field).toHaveFocus()
  fireEvent.change(field, { target: { value: 'H13' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(status).toHaveTextContent('지원하는 코드 심벌 형식으로 입력해 주세요.')
  expect(playbackMockState.lastScore).toEqual(source)
  expect(field).toHaveValue('H13')
  await act(async () => { fireEvent.keyDown(window, { key: 's', code: 'KeyS', ctrlKey: true }) })
  await waitFor(() => expect(field).toHaveFocus())
  expect(save).toHaveBeenCalledTimes(1)
  expect(field).toHaveValue('H13')
  if (resolution === 'picker') {
    fireEvent.click(screen.getByRole('combobox', { name: '코드 대상' }))
    fireEvent.click(screen.getByRole('option', { name: /Cmaj7/ }))
  } else if (resolution === 'retype') {
    fireEvent.change(field, { target: { value: 'G7/B' } })
    fireEvent.keyDown(field, { key: 'Enter' })
  } else {
    fireEvent.keyDown(field, { key: 'Escape' })
  }
  expect(screen.getByRole('textbox', { name: '선택 요약 코드' })).toHaveValue(resolution === 'picker' ? 'Cmaj7' : 'G7/B')
  expect(status).toHaveTextContent('0회 수정')
  expect(status).not.toHaveTextContent('지원하는 코드 심벌 형식')
  expect(playbackMockState.lastScore).toEqual(source)
  expect(registrationButton()).toBeEnabled()
})

it.each(['voice key', 'voice button', 'staff', 'note input'])('protects a rejected chord when switching the input target via %s', async via => {
  const source = singleHarmonyFixture()
  await openRecoveredAndSave('native', source)
  const status = fileStatus()
  const switchTarget = () => {
    if (via === 'staff') {
      fireEvent.click(screen.getByRole('combobox', { name: '입력 보표' }))
      const choices = within(screen.getByRole('listbox', { name: '입력 보표' }))
      fireEvent.click(choices.getAllByRole('option')[1])
    } else if (via === 'voice button') {
      fireEvent.click(within(screen.getByRole('group', { name: '입력 성부' })).getByRole('button', { name: '2성부' }))
    } else {
      const key = via === 'voice key' ? 'v' : 'n'
      fireEvent.keyDown(window, { key, code: 'Key' + key.toUpperCase() })
    }
  }

  fireEvent.doubleClick(previewButton('코드 심벌 G7/B 속성 열기'))
  const field = screen.getByRole('textbox', { name: '선택 요약 코드' })
  fireEvent.change(field, { target: { value: 'H13' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  switchTarget()
  expect(playbackMockState.lastScore).toEqual(source)
  expect(field).toHaveValue('H13')
  expect(registrationButton()).toBeEnabled()
  await waitFor(() => expect(field).toHaveFocus())
  expect(field).toHaveAccessibleDescription(/Enter로 값을 확정하거나 Escape로 취소/)
  fireEvent.keyDown(field, { key: 'Escape' })
  switchTarget()
  expect(status).toHaveTextContent(via === 'note input' ? '음표 입력' : via === 'staff' ? '전환했습니다.' : '2성부로 전환했습니다.')
  expect(screen.queryByRole('button', { name: action })).toBeEnabled()
})

it('keeps a copied chord when the current chord draft is rejected, then accepts an explicit new copy', async () => {
  const source = singleHarmonyFixture()
  await openRecoveredAndSave('xml', source)
  const status = fileStatus()
  const shortcut = (key: string) => fireEvent.keyDown(window, { key, code: 'Key' + key.toUpperCase(), ctrlKey: true })
  const open = (symbol: string) => {
    fireEvent.doubleClick(previewButton('코드 심벌 ' + symbol + ' 속성 열기'))
    return screen.getByRole('textbox', { name: '선택 요약 코드' })
  }
  const paste = (text: string) => {
    fireEvent.click(previewButton('primary-bar-2-a 선택'))
    shortcut('v')
    const harmonies = playbackMockState.lastScore!.harmonies!
    expect(harmonies.slice(0, -1)).toEqual(source.harmonies)
    expect(harmonies.at(-1)).toMatchObject({ measureId: 'primary-bar-2', tick: 0, text })
    expect(registrationButton()).toBeEnabled()
  }
  fireEvent.keyDown(open('Cmaj7'), { key: 'Escape' })
  shortcut('c')
  expect(status).toHaveTextContent('선택한 코드 심벌 1개를 복사했습니다.')
  const input = open('G7/B')
  fireEvent.change(input, { target: { value: 'H13' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  shortcut('c')
  expect(status).toHaveTextContent('지원하는 코드 심벌 형식')
  expect(input).toHaveValue('H13')
  await waitFor(() => expect(input).toHaveFocus())
  expect(input).toHaveAccessibleDescription(/Enter로 값을 확정하거나 Escape로 취소/)
  fireEvent.keyDown(input, { key: 'Escape' })
  paste('Cmaj7')
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(source)
  fireEvent.keyDown(open('G7/B'), { key: 'Escape' })
  shortcut('c')
  paste('G7/B')
})

it.each(['voice', 'copy'])('keeps a deferred rehearsal mark until Enter after %s', async via => {
  const source = singleHarmonyFixture()
  source.rehearsalMarks = [{ id: 'draft', measureId: source.parts[0].staves[0].measures[0].id, text: 'A' }]
  const { save } = await openRecoveredAndSave('native', source)
  fireEvent.click(previewButton('연습표 A 속성 열기'))
  const field = screen.getByRole('textbox', { name: '선택 요약 연습표' })
  fireEvent.change(field, { target: { value: 'Adagio' } })
  act(() => menuButton('파일').focus())
  if (via === 'voice') {
    fireEvent.click(within(screen.getByRole('group', { name: '입력 성부' })).getByRole('button', { name: '2성부' }))
  } else {
    fireEvent.keyDown(window, { key: 'c', code: 'KeyC', ctrlKey: true })
  }

  await waitFor(() => expect(field).toHaveFocus())
  expect(field).toHaveValue('Adagio')
  expect(field).toHaveAccessibleDescription(via === 'voice' ? /성부를 전환/ : /표기를 복사/)
  expect(playbackMockState.lastScore).toEqual(source)
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(playbackMockState.lastScore?.rehearsalMarks).toEqual([{ ...source.rehearsalMarks[0], text: 'Adagio' }])
  fireEvent.keyDown(window, { key: 'c', code: 'KeyC', ctrlKey: true })
  expect(fileStatus()).toHaveTextContent('복사했습니다')
  expect(registrationButton()).toBeEnabled()
  expect(save).toHaveBeenCalledTimes(1)
})

it.each(['score to part', 'part to score', 'different part', 'deferred rehearsal mark'])(
  'protects an unconfirmed marking during a score view change (%s)',
  async route => {
    const source = singleHarmonyFixture()
    const rehearsal = route === 'deferred rehearsal mark'
    const fromPart = route === 'part to score' || route === 'different part'
    const measureId = source.parts[0].staves[0].measures[0].id
    if (rehearsal) source.rehearsalMarks = [{ id: 'view-mark', measureId, text: 'A' }]
    const { save, file } = await openRecoveredAndSave('native', source)
    if (fromPart) chooseScoreView('악보 보기', 'part')
    const request = () => {
      if (route === 'different part') chooseScoreView('파트보 선택', source.parts[1].id)
      else chooseScoreView('악보 보기', fromPart ? 'score' : 'part')
    }
    if (rehearsal) fireEvent.click(previewButton('연습표 A 속성 열기'))
    else fireEvent.doubleClick(previewButton('코드 심벌 G7/B 속성 열기'))
    const field = screen.getByRole('textbox', { name: rehearsal ? '선택 요약 연습표' : '선택 요약 코드' })
    const draft = rehearsal ? 'Adagio' : 'H13'
    fireEvent.change(field, { target: { value: draft } })
    if (rehearsal) act(() => menuButton('파일').focus())
    else fireEvent.keyDown(field, { key: 'Enter' })
    request()
    await waitFor(() => expect(field).toHaveFocus())
    expect(field).toHaveValue(draft)
    expect(field).toHaveAccessibleDescription(/악보 보기/)
    const status = fileStatus()
    expect(status).toHaveTextContent(fromPart ? '파트보: ' + source.parts[0].name : '총보')
    expect(registrationButton()).toBeEnabled()
    expect(playbackMockState.lastScore).toEqual(source)
    const saveKey = { key: 's', code: 'KeyS', ctrlKey: true }
    fireEvent.keyDown(field, saveKey)
    expect(save).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(field, { key: rehearsal ? 'Enter' : 'Escape' })
    request()
    const expected = structuredClone(source)
    if (rehearsal) expected.rehearsalMarks![0].text = draft
    const part = source.parts[route === 'different part' ? 1 : 0]
    expect(status).toHaveTextContent(route === 'part to score' ? '총보' : '파트보: ' + part.name)
    expect(registrationButton()).toBeEnabled()
    save.mockResolvedValueOnce({ fileName: file.fileName, filePath: file.filePath })
    fireEvent.keyDown(window, saveKey)
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2))
    const saved = decodeNativeProject(save.mock.calls[1]![0].contents)
    expect(saved.score).toEqual(expected)
    expect(saved.view).toEqual(route === 'part to score' ? { mode: 'score' } : { mode: 'part', partId: part.id })
  }
)

it.each(['score', 'part'])('protects an unconfirmed marking when following a chord tie warning in %s view', async view => {
  const { createUnequalChordTieScore } = await import('../../testing/chord-tie-fixture')
  const source = singleHarmonyFixture()
  const tied = createUnequalChordTieScore('changed-member').parts[0].staves[0].measures
  const violin = source.parts[1]
  const events = violin.staves[0].measures[0].voices[0].events
  for (const [i, event] of events.entries()) {
    const note = tied[i].voices[0].events[0]
    if (note.type !== 'note' || event.type !== 'note') throw new Error('Expected chord notes')
    event.pitch = note.pitch
    event.pitches = note.pitches
    event.ties = note.ties
  }
  const { save, file } = await openRecoveredAndSave('native', source)
  if (view === 'part') chooseScoreView('악보 보기', 'part')
  const canvas = getScoreCanvas()
  canvas.scrollIntoView = vi.fn()
  const warning = screen.getByRole('button', { name: /타이 음표 선택/ })
  const follow = () => fireEvent.click(warning)
  fireEvent.doubleClick(previewButton('코드 심벌 G7/B 속성 열기'))
  const field = screen.getByRole('textbox', { name: '선택 요약 코드' })
  fireEvent.change(field, { target: { value: 'H13' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  follow()
  await waitFor(() => expect(field).toHaveFocus())
  expect(field).toHaveValue('H13')
  expect(field).toHaveAccessibleDescription(/악보를 선택/)
  const status = fileStatus()
  expect(status).toHaveTextContent(view === 'part' ? '파트보: Piano' : '총보')
  const saveKey = { key: 's', code: 'KeyS', ctrlKey: true }
  fireEvent.keyDown(field, saveKey)
  expect(save).toHaveBeenCalledTimes(1)
  expect(registrationButton()).toBeEnabled()
  fireEvent.keyDown(field, { key: 'Escape' })
  follow()
  await waitFor(() => expect(canvas).toHaveFocus())
  expect(canvas.scrollIntoView).toHaveBeenCalledOnce()
  expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-id', events[0].id)
  expect(status).toHaveTextContent(view === 'part' ? '파트보: Violin' : '총보')
  save.mockResolvedValueOnce({ fileName: file.fileName, filePath: file.filePath })
  fireEvent.keyDown(window, saveKey)
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2))
  const saved = decodeNativeProject(save.mock.calls[1]![0].contents)
  expect(saved.score).toEqual(source)
  expect(saved.view).toEqual(view === 'part' ? { mode: 'part', partId: violin.id } : { mode: 'score' })
})

it.each(['neighbor', 'newer copy'])('keeps independent feedback on measure undo after %s', async next => {
  const source = singleHarmonyFixture()
  const bars = source.parts[0].staves[0].measures
  bars[2].voices[0].events = [createFullMeasureRest({ id: 'neighbor-rest' })]
  await openRecoveredAndSave('native', source)
  const preview = within(screen.getByTestId('notation-preview'))
  const status = fileStatus()
  fireEvent.click(preview.getByRole('button', { name: '2마디 선택' }))
  fireEvent.keyDown(window, { key: 'Delete', code: 'Delete' })
  expect(status).toHaveTextContent('온마디 쉼표로 바꿨습니다.')
  if (next === 'neighbor') {
    fireEvent.click(preview.getByRole('button', { name: '3마디 선택' }))
    fireEvent.keyDown(window, { key: 'Delete', code: 'Delete' })
  } else {
    fireEvent.click(preview.getByRole('button', { name: bars[0].voices[0].events[0].id + ' 선택' }))
    fireEvent.keyDown(window, { key: 'c', code: 'KeyC', ctrlKey: true })
  }
  const message = next === 'neighbor' ? '이 보표의 마디가 이미 비어 있습니다.' : '복사했습니다.'
  expect(status).toHaveTextContent(message)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(source)
  expect(status).toHaveTextContent(message)
  expect(registrationButton()).toBeEnabled()
})

it.each([
  ['native', 'marking'],
  ['xml', 'notes'],
  ['native', 'empty marking'],
  ['xml', 'wrong target'],
  ['native', 'filtered out notes']
] as const)('keeps recent %s registration through %s deletion', async (format, deletion) => {
  const source = singleHarmonyFixture()
  const measures = source.parts[0].staves[0].measures
  source.rehearsalMarks = [
    { id: 'filter-proof-a', measureId: measures[0].id, text: 'QA-A' },
    { id: 'filter-proof-b', measureId: measures[1].id, text: 'QA-B' }
  ]
  const { file, registration, save } = await openRecoveredAndSave(format, source)
  const entry = { ...file, openedAt: '2026-12-17T00:00:00Z' }
  let finishRegistration!: (entries: typeof entry[]) => void
  vi.mocked(window.inC.recentMusicXml.repair).mockResolvedValueOnce({ files: [], archivedPath: archivePath })
  const add = vi.mocked(window.inC.recentMusicXml.add)
  add.mockImplementationOnce(() => new Promise(resolve => { finishRegistration = resolve }))
  fireEvent.click(registrationButton())
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))

  const noteFilter = deletion === 'notes' || deletion === 'filtered out notes'
  fireEvent.click(screen.getByRole('combobox', { name: noteFilter ? '선택 필터' : '표기 필터' }))
  fireEvent.click(screen.getByRole('option', { name: noteFilter
    ? deletion === 'notes' ? '음표만' : '쉼표만' : '연습표' }))
  const expected = structuredClone(source)
  if (noteFilter) {
    const voice = measures[1].voices[0]
    fireEvent.click(previewButton(voice.events[0].id + ' 선택'))
    fireEvent.click(previewButton(voice.events[1].id + ' 선택'), { shiftKey: true })
    if (deletion === 'notes') expected.parts[0].staves[0].measures[1].voices[0].events =
      voice.events.map(({ id, position, duration }) => ({ type: 'rest', id, position, duration }))
  } else if (deletion === 'wrong target') {
    fireEvent.click(previewButton(measures[0].voices[0].events[0].id + ' 선택'))
  } else {
    const measure = measures[deletion === 'marking' ? 0 : 2]
    const preview = screen.getByTestId('notation-preview')
    fireEvent.click(within(preview).getByRole('button', { name: measure.number + '마디 선택' }))
    if (deletion === 'marking') expected.rehearsalMarks = [source.rehearsalMarks[1]]
  }
  fireEvent.keyDown(window, { key: 'Delete', code: 'Delete' })
  expect(playbackMockState.lastScore).toEqual(expected)
  const message = {
    marking: /연습표 표기를 지웠습니다/,
    notes: /2개 이벤트를 지웠습니다/,
    'empty marking': /필터와 일치하는 표기가 없습니다/,
    'wrong target': /표기 필터는 마디를 선택한 뒤/,
    'filtered out notes': /필터와 일치하는 이벤트가 없습니다/
  }[deletion]
  const status = fileStatus()
  expect(status).toHaveTextContent(message)
  expect(registrationButton(new RegExp(action))).toHaveAttribute('aria-busy', 'true')
  await act(async () => finishRegistration([entry]))
  expect(status).toHaveTextContent('저장한 파일을 최근 악보에 등록했습니다.')
  expect(status).toHaveTextContent(message)
  if (deletion === 'marking' || deletion === 'notes') {
    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
    expect(playbackMockState.lastScore).toEqual(source)
    expect(status).not.toHaveTextContent(message)
    expect(status).toHaveTextContent('저장한 파일을 최근 악보에 등록했습니다.')
  }
  expect(window.inC.recentMusicXml.add).toHaveBeenCalledTimes(1)
  expect(save).toHaveBeenCalledTimes(1)
})

it.each([archivePath, undefined])('keeps focus on the file details during registration with archive %s', async archivedPath => {
  const { file, registration } = await openRecoveredAndSave('xml')
  const recent = { ...file, openedAt: '2026-12-16T00:00:00Z' }
  let finishRegistration!: (files: typeof recent[]) => void
  vi.mocked(window.inC.recentMusicXml.repair).mockResolvedValueOnce({ files: [], archivedPath })
  vi.mocked(window.inC.recentMusicXml.add)
    .mockImplementationOnce(() => new Promise(resolve => { finishRegistration = resolve }))
  const button = registrationButton()
  button.focus()
  fireEvent.click(button)
  await waitFor(() => expect(window.inC.recentMusicXml.add).toHaveBeenCalledWith(registration))
  const details = screen.getByRole('group', { name: 'MusicXML 저장 기술 정보' })
  const toggle = within(details).getByRole('button', { name: '기술 정보' })
  toggle.focus()
  await act(async () => finishRegistration([recent]))
  const resultDetails = screen.getByRole('group', { name: '최근 악보 목록 기술 정보' })
  expect(within(resultDetails).getByRole('button', { name: '기술 정보' })).toHaveFocus()
  fireEvent.click(toggle)
  expect(within(resultDetails).getByText(archivedPath ?? file.filePath)).toBeVisible()
})

it.each(['before', 'during'] as const)('keeps the registration action through an autosave failure %s repair', async timing => {
  const { file, save } = await openRecoveredAndSave('xml')
  const entry = { ...file, openedAt: '2026-12-16T00:00:00Z' }
  let finishRegistration!: (rows: typeof entry[]) => void
  vi.mocked(window.inC.recentMusicXml.repair).mockResolvedValueOnce({ files: [], archivedPath: archivePath })
  vi.mocked(window.inC.recentMusicXml.add)
    .mockImplementationOnce(() => new Promise(resolve => { finishRegistration = resolve }))
  const write = vi.mocked(window.inC.autosave.write)
  write.mockRejectedValueOnce(new Error('Recovery write failed'))
  const button = registrationButton()
  if (timing === 'during') fireEvent.click(button)
  fireEvent.keyDown(window, { key: 'ArrowUp', code: 'ArrowUp' })
  const status = fileStatus()
  await waitFor(() => expect(status).toHaveTextContent('자동저장에 실패했습니다.'), { timeout: 3000 })
  expect(button).toBeInTheDocument()
  expect(screen.getByRole('group', { name: '자동저장 기술 정보' })).toBeInTheDocument()
  if (timing === 'before') fireEvent.click(button)
  await waitFor(() => expect(finishRegistration).toBeTypeOf('function'))
  await act(async () => finishRegistration([entry]))
  expect(status).toHaveTextContent('저장한 파일을 최근 악보에 등록했습니다.')
  expect(status).toHaveTextContent('자동저장에 실패했습니다.')
  expect(save).toHaveBeenCalledTimes(1)
  fireEvent.keyDown(window, { key: 'ArrowDown', code: 'ArrowDown' })
  await waitFor(() => expect(status).not.toHaveTextContent('자동저장에 실패했습니다.'), { timeout: 3000 })
  expect(status).toHaveTextContent('저장한 파일을 최근 악보에 등록했습니다.')
})

it('keeps a focused autosave diagnostic readable while recovery resumes', async () => {
  await openRecoveredAndSave('xml')
  let finishAutosave!: () => void
  const write = vi.mocked(window.inC.autosave.write)
  write.mockRejectedValueOnce(new Error('Recovery write failed'))
  write.mockImplementationOnce(() => new Promise(resolve => {
    finishAutosave = () => resolve({ title: 'Recovered draft', updatedAt: '2026-12-16T00:00:00Z', version: 'test' })
  }))
  fireEvent.keyDown(window, { key: 'ArrowUp', code: 'ArrowUp' })
  const status = fileStatus()
  await waitFor(() => expect(status).toHaveTextContent('자동저장에 실패했습니다.'), { timeout: 3000 })
  fireEvent.keyDown(window, { key: 'ArrowDown', code: 'ArrowDown' })
  await waitFor(() => expect(finishAutosave).toBeTypeOf('function'), { timeout: 3000 })
  const group = screen.getByRole('group', { name: '자동저장 기술 정보' })
  const diagnostic = within(group).getByRole('button', { name: '자동저장 기술 정보' })
  diagnostic.focus()
  fireEvent.click(diagnostic)
  await act(async () => finishAutosave())
  expect(diagnostic).toHaveFocus()
  expect(within(group).getByText('Recovery write failed')).toBeVisible()
  expect(status).toHaveTextContent('자동저장 복구본을 갱신했습니다.')
  const registration = registrationButton()
  await act(async () => registration.focus())
  expect(group).not.toBeInTheDocument()
  expect(registration).toHaveFocus()
})

it('keeps a later document result when the saved-file registration finishes', async () => {
  const { registration, save, score } = await openRecoveredAndSave('xml')
  let finishRepair!: (result: { files: []; archivedPath: string }) => void
  vi.mocked(window.inC.recentMusicXml.repair).mockImplementationOnce(() => new Promise(resolve => { finishRepair = resolve }))
  const other = { ...score, title: 'New document after repair' }
  vi.mocked(window.inC.musicXml.open).mockResolvedValueOnce({
    filePath: '/fixture/other.mxl', fileName: 'other.mxl', contents: serializeMusicXml(other)
  })
  vi.mocked(window.confirm).mockReturnValue(true)
  fireEvent.click(registrationButton())
  openStudioWorkspace('파일')
  fireEvent.click(fileAction('MusicXML 가져오기'))
  await waitFor(() => expect(playbackMockState.lastScore?.title).toBe(other.title))
  const status = fileStatus()
  const current = status.textContent
  await act(async () => finishRepair({ files: [], archivedPath: archivePath }))
  expect(window.inC.recentMusicXml.add).toHaveBeenCalledWith(registration)
  expect(status.textContent).toBe(current)
  expect(save).toHaveBeenCalledTimes(1)
})

it.each([
  ['native', 'cancelled'],
  ['xml', 'cancelled'],
  ['native', 'failed'],
  ['xml', 'failed']
] as const)('continues registering the saved %s file after a %s open', async (format, outcome) => {
  const { file, registration, save } = await openRecoveredAndSave(format)
  const entry = { ...file, openedAt: '2026-12-16T00:00:00Z' }
  let finishRegistration!: (entries: typeof entry[]) => void
  vi.mocked(window.inC.recentMusicXml.repair).mockResolvedValueOnce({ files: [], archivedPath: archivePath })
  vi.mocked(window.inC.recentMusicXml.add)
    .mockImplementationOnce(() => new Promise(resolve => { finishRegistration = resolve }))
  const open = vi.mocked(format === 'native' ? window.inC.project.open : window.inC.musicXml.open)
  if (outcome === 'failed') open.mockRejectedValueOnce(new Error('Could not read the other score'))
  else open.mockResolvedValueOnce(null)

  const preview = screen.getByTestId('notation-preview')
  const selectedEvent = preview.getAttribute('data-selected-event-id')
  fireEvent.click(registrationButton())
  await waitFor(() => expect(window.inC.recentMusicXml.add).toHaveBeenCalledWith(registration))
  openStudioWorkspace('파일')
  await act(async () => fireEvent.click(fileAction(format === 'native' ? '프로젝트 열기' : 'MusicXML 가져오기')))
  expect(open).toHaveBeenCalledTimes(1)

  const status = fileStatus()
  const warning = format === 'native' ? '프로젝트를 열지 못했습니다.' : 'MusicXML을 가져오지 못했습니다.'
  expect(registrationButton(new RegExp(action))).toHaveAttribute('aria-busy', 'true')
  let diagnostic: HTMLElement | undefined
  if (outcome === 'failed') {
    expect(status).toHaveTextContent(warning)
    const label = format === 'native' ? '프로젝트 열기 기술 정보' : 'MusicXML 가져오기 기술 정보'
    diagnostic = within(screen.getByRole('group', { name: label })).getByRole('button', { name: label })
    diagnostic.focus()
    fireEvent.click(diagnostic)
  }
  await act(async () => finishRegistration([entry]))
  expect(status).toHaveTextContent('저장한 파일을 최근 악보에 등록했습니다.')
  if (diagnostic) {
    expect(status).toHaveTextContent(warning)
    expect(diagnostic).toHaveFocus()
    expect(screen.getByText('Could not read the other score')).toBeVisible()
  }
  expect(screen.queryByRole('button', { name: new RegExp(action) })).not.toBeInTheDocument()
  expect(preview).toHaveAttribute('data-selected-event-id', selectedEvent)
  expect(window.inC.recentMusicXml.add).toHaveBeenCalledTimes(1)
  expect(save).toHaveBeenCalledTimes(1)
})

it('accepts the completed registration after cancelling a later save dialog', async () => {
  const { file, registration, save } = await openRecoveredAndSave('native')
  const entry = { ...file, openedAt: '2026-12-16T00:00:00Z' }
  let finishRegistration!: (entries: typeof entry[]) => void
  vi.mocked(window.inC.recentMusicXml.repair).mockResolvedValueOnce({ files: [], archivedPath: archivePath })
  vi.mocked(window.inC.recentMusicXml.add)
    .mockImplementationOnce(() => new Promise(resolve => { finishRegistration = resolve }))
  save.mockResolvedValueOnce(null)
  fireEvent.click(registrationButton())
  await waitFor(() => expect(window.inC.recentMusicXml.add).toHaveBeenCalledWith(registration))
  openStudioWorkspace('파일')
  await act(async () => fireEvent.click(fileAction('프로젝트 다른 이름으로 저장')))
  expect(save).toHaveBeenCalledTimes(2)
  await act(async () => finishRegistration([entry]))
  expect(fileStatus()).toHaveTextContent('저장한 파일을 최근 악보에 등록했습니다.')
  expect(window.inC.recentMusicXml.add).toHaveBeenCalledTimes(1)
})

it.each([
  ['native', 'open', 'cancel'],
  ['xml', 'reading', 'commit'],
  ['native', 'reading', 'cancel'],
  ['xml', 'new', 'retry'],
  ['native', 'open', 'retry after commit'],
  ['native', 'title', 'commit']
] as const)('keeps %s registration through a blocked %s command and draft %s', async (format, command, resolution) => {
  const { file, registration, save, score } = await openRecoveredAndSave(format)
  const entry = { ...file, openedAt: '2026-12-16T00:00:00Z' }
  let finishRegistration!: (entries: typeof entry[]) => void
  let failRegistration!: (error: Error) => void
  vi.mocked(window.inC.recentMusicXml.repair).mockResolvedValueOnce({ files: [], archivedPath: archivePath })
  const add = vi.mocked(window.inC.recentMusicXml.add)
  add.mockImplementationOnce(() => new Promise((resolve, reject) => {
    finishRegistration = resolve
    failRegistration = reject
  }))
  fireEvent.click(registrationButton())
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))

  const native = format === 'native'
  const open = vi.mocked(native ? window.inC.project.open : window.inC.musicXml.open)
  const otherScore = { ...score, title: 'Other score for the pending open' }
  const otherName = native ? 'other.chromatics' : 'other.mxl'
  const other = { fileName: otherName, filePath: '/fixture/' + otherName, contents: native
    ? encodeNativeProject(createNativeProject(otherScore)) : serializeMusicXml(otherScore) }
  let finishOpen!: (file: typeof other) => void
  const label = command === 'new' ? '새 악보 만들기' : native ? '프로젝트 열기' : 'MusicXML 가져오기'
  const runCommand = () => {
    const menus = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
    fireEvent.click(menus.getByRole('button', { name: '파일' }))
    fireEvent.click(menus.getByRole('menuitem', { name: label }))
  }
  if (command === 'reading') {
    open.mockImplementationOnce(() => new Promise(resolve => { finishOpen = resolve }))
    runCommand()
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1))
  }
  const title = command === 'title'
  if (title) fireEvent.click(screen.getByRole('button', { name: '악보 제목 수정' }))
  else openStudioWorkspace('음표')
  const fieldLabel = title ? '악보 제목' : '선택 요약 코드'
  const field = screen.getByRole('textbox', { name: fieldLabel })
  const draft = title ? 'Updated draft title' : 'C7'
  act(() => field.focus())
  if (!title) fireEvent.compositionStart(field)
  fireEvent.change(field, { target: { value: draft } })
  const preview = screen.getByTestId('notation-preview')
  const selectedEvent = preview.getAttribute('data-selected-event-id')
  if (command === 'reading') await act(async () => finishOpen(other))
  else {
    if (title) fireEvent.click(screen.getByRole('button', { name: label }))
    else runCommand()
    expect(open).not.toHaveBeenCalled()
  }

  const status = fileStatus()
  expect(status).toHaveTextContent('미확정 입력을 확정하거나 취소한 뒤')
  expect(registrationButton(new RegExp(action))).toHaveAttribute('aria-busy', 'true')
  expect(playbackMockState.lastScore).toEqual(score)
  expect(screen.getByRole('textbox', { name: fieldLabel })).toHaveValue(draft)

  const retry = resolution.startsWith('retry')
  const commit = resolution === 'commit' || resolution === 'retry after commit'
  if (retry) {
    await act(async () => failRegistration(new Error('Recent list write failed')))
    expect(status).toHaveTextContent('저장한 파일을 최근 악보에 등록하지 못했습니다.')
    expect(screen.getByRole('textbox', { name: fieldLabel })).toHaveValue(draft)
  } else {
    await act(async () => finishRegistration([entry]))
    expect(status).toHaveTextContent('저장한 파일을 최근 악보에 등록했습니다.')
    expect(screen.getByRole('textbox', { name: fieldLabel })).toHaveValue(draft)
  }

  const retained = screen.getByRole('textbox', { name: fieldLabel })
  act(() => retained.focus())
  expect(retained).toHaveFocus()
  if (!title) fireEvent.compositionEnd(retained)
  fireEvent.keyDown(retained, { key: commit ? 'Enter' : 'Escape' })
  if (commit && !title) {
    expect(playbackMockState.lastScore?.harmonies?.some(item => item.text === draft)).toBe(true)
    expect(status).toHaveTextContent('코드 심벌을 갱신했습니다.')
  }
  if (retry) {
    fireEvent.click(registrationButton())
    await screen.findByText('저장한 파일을 최근 악보에 등록했습니다.')
  }
  expect(status).toHaveTextContent('저장한 파일을 최근 악보에 등록했습니다.')
  expect(preview).toHaveAttribute('data-selected-event-id', selectedEvent)
  expect(add).toHaveBeenCalledTimes(retry ? 2 : 1)
  expect(save).toHaveBeenCalledTimes(1)
  if (title) expect(playbackMockState.lastScore?.title).toBe(draft)
})

it.each([
  ['native', 'empty field', 'pending'],
  ['xml', 'Delete', 'pending'],
  ['xml', 'empty field', 'complete'],
  ['native', 'Delete', 'retry']
] as const)('keeps %s registration %s deletion when %s', async (format, method, registrationState) => {
  const source = singleHarmonyFixture()
  const { file, registration, save } = await openRecoveredAndSave(format, source)
  const entry = { ...file, openedAt: '2026-12-17T00:00:00Z' }
  const completeMessage = '저장한 파일을 최근 악보에 등록했습니다.'
  let finishRegistration!: (entries: typeof entry[]) => void
  const add = vi.mocked(window.inC.recentMusicXml.add)
  vi.mocked(window.inC.recentMusicXml.repair).mockResolvedValueOnce({ files: [], archivedPath: archivePath })
  if (registrationState === 'pending') {
    add.mockImplementationOnce(() => new Promise(resolve => { finishRegistration = resolve }))
  } else if (registrationState === 'retry') {
    add.mockRejectedValueOnce(new Error('Recent list write failed'))
  }
  fireEvent.click(registrationButton())
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))
  if (registrationState === 'complete') await screen.findByText(completeMessage)
  if (registrationState === 'retry') await screen.findByText('저장한 파일을 최근 악보에 등록하지 못했습니다. 다시 시도해 주세요.')

  const label = '코드 심벌 G7/B 속성 열기'
  const symbol = previewButton(label)
  if (method === 'empty field') {
    fireEvent.doubleClick(symbol)
    const field = screen.getByRole('textbox', { name: '선택 요약 코드' })
    act(() => field.focus())
    fireEvent.change(field, { target: { value: '' } })
    fireEvent.keyDown(field, { key: 'Enter' })
  } else {
    fireEvent.click(symbol)
    fireEvent.keyDown(window, { key: 'Delete', code: 'Delete' })
  }
  const removed = { ...source, harmonies: source.harmonies!.filter(harmony => harmony.id !== 'h-source-second') }
  expect(playbackMockState.lastScore).toEqual(removed)
  const status = fileStatus()
  expect(status).toHaveTextContent('선택한 코드 심벌을 지웠습니다.')
  if (registrationState === 'pending') {
    expect(registrationButton(new RegExp(action))).toHaveAttribute('aria-busy', 'true')
    await act(async () => finishRegistration([entry]))
  }
  if (registrationState === 'retry') {
    expect(registrationButton()).toBeEnabled()
  } else expect(status).toHaveTextContent(completeMessage)

  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(source)
  expect(status).not.toHaveTextContent('선택한 코드 심벌을 지웠습니다.')
  if (registrationState === 'retry') expect(registrationButton()).toBeEnabled()
  else expect(status).toHaveTextContent(completeMessage)
  expect(previewButton(label)).toHaveAttribute('aria-pressed', 'true')
  fireEvent.keyDown(window, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
  expect(playbackMockState.lastScore).toEqual(removed)
  if (registrationState === 'retry') {
    fireEvent.click(registrationButton())
    await screen.findByText(completeMessage)
    expect(add).toHaveBeenCalledTimes(2)
  } else expect(add).toHaveBeenCalledTimes(1)
  expect(status).toHaveTextContent(completeMessage)
  expect(save).toHaveBeenCalledTimes(1)
})

it.each([
  ['native', 'copy', 'pending'],
  ['xml', 'cut', 'pending'],
  ['native', 'cut', 'retry'],
  ['xml', 'copy', 'complete']
] as const)('keeps %s registration through %s and paste when %s', async (format, transfer, registrationState) => {
  const source = singleHarmonyFixture()
  const measures = source.parts[0].staves[0].measures
  const staff = source.parts[0].staves[0]
  for (const [index, steps] of [[1, ['D', 'G', 'A']], [2, ['E', 'F', 'C']]] as const) {
    measures[index].voices[0].events = steps.map((step, part) => createNote({
      id: `clipboard-proof-${index}-${part}`,
      pitch: { step, octave: 5 },
      position: { tick: (part === 0 ? 0 : part + 1) * TICKS_PER_QUARTER },
      duration: { value: part === 0 ? 'half' : 'quarter', dots: 0 }
    }))
  }
  const { file, registration, save } = await openRecoveredAndSave(format, source)
  const recent = { ...file, openedAt: '2026-12-17T00:00:00Z' }
  const complete = '저장한 파일을 최근 악보에 등록했습니다.'
  const retry = '저장한 파일을 최근 악보에 등록하지 못했습니다.'
  const status = fileStatus()
  const add = vi.mocked(window.inC.recentMusicXml.add)
  let finishRegistration!: (entries: typeof recent[]) => void
  vi.mocked(window.inC.recentMusicXml.repair).mockResolvedValueOnce({ files: [], archivedPath: archivePath })
  if (registrationState === 'pending') add.mockImplementationOnce(() => new Promise(resolve => { finishRegistration = resolve }))
  if (registrationState === 'retry') add.mockRejectedValueOnce(new Error('Recent list write failed'))
  fireEvent.click(registrationButton())
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))
  if (registrationState === 'complete') await screen.findByText(complete)
  if (registrationState === 'retry') await screen.findByText(new RegExp(retry))

  const eventKey = (letter: string, shiftKey = false) =>
    fireEvent.keyDown(window, { key: letter, code: 'Key' + letter.toUpperCase(), ctrlKey: true, shiftKey })
  const select = (id: string, shiftKey = false) =>
    fireEvent.click(previewButton(id + ' 선택'), { shiftKey })
  const pair = (index: number) => {
    select(staff.measures[index].voices[0].events[0].id)
    select(staff.measures[index].voices[0].events[1].id, true)
  }
  const playbackEvents = (index: number) => playbackMockState.lastScore!.parts[0].staves[0].measures[index].voices[0].events
  const showRegistration = () => {
    if (registrationState === 'complete') expect(status).toHaveTextContent(complete)
    else {
      expect(registrationButton(new RegExp(action)))
        .toHaveAttribute('aria-busy', registrationState === 'pending' ? 'true' : 'false')
      if (registrationState === 'retry') expect(status).toHaveTextContent(retry)
    }
  }
  pair(1)
  eventKey(transfer === 'cut' ? 'x' : 'c')
  expect(status).toHaveTextContent(transfer === 'cut' ? '2개 이벤트를 잘라냈습니다.' : '2개 이벤트를 복사했습니다.')
  const transferred = playbackMockState.lastScore
  expect(playbackEvents(1).map(event => event.type)).toEqual(transfer === 'cut' ? ['rest', 'note'] : ['note', 'note', 'note'])
  if (transfer === 'cut') expect(playbackEvents(1)[0]).toMatchObject({
    type: 'rest', position: { tick: 0 }, duration: { value: 'half', dots: 1 }
  })
  expect(playbackEvents(1).at(-1)).toEqual(measures[1].voices[0].events[2])
  showRegistration()

  select(measures[2].voices[0].events[0].id)
  const preview = screen.getByTestId('notation-preview')
  const before = preview.getAttribute('data-selected-event-id')
  eventKey('v')
  expect(status).toHaveTextContent(/복사한 범위와 길이가 같/)
  expect(preview).toHaveAttribute('data-selected-event-id', before)
  expect(playbackMockState.lastScore).toEqual(transferred)
  showRegistration()

  pair(2)
  eventKey('v')
  expect(status).toHaveTextContent('2개 이벤트를 붙여넣었습니다.')
  const pasted = playbackMockState.lastScore
  expect(playbackEvents(2).map(event => event.type === 'note' && event.pitch.step)).toEqual(['D', 'G', 'C'])
  showRegistration()
  if (registrationState === 'pending') await act(async () => finishRegistration([recent]))
  if (registrationState === 'retry') {
    fireEvent.click(registrationButton())
    await screen.findByText(complete)
    expect(add).toHaveBeenCalledTimes(2)
  } else expect(add).toHaveBeenCalledTimes(1)
  expect(status).toHaveTextContent(complete)
  expect(status).toHaveTextContent('2개 이벤트를 붙여넣었습니다.')
  eventKey('z')
  expect(playbackMockState.lastScore).toEqual(transferred)
  if (transfer === 'cut') {
    eventKey('z')
    expect(playbackMockState.lastScore).toEqual(source)
    eventKey('Z', true)
    expect(playbackMockState.lastScore).toEqual(transferred)
  }
  eventKey('Z', true)
  expect(playbackMockState.lastScore).toEqual(pasted)
  expect(save).toHaveBeenCalledTimes(1)
})

it.each([
  ['native', 'apply octave mark', 'Escape'],
  ['xml', 'move selected endpoint', 'Enter'],
  ['native', 'switch octave mark', 'Enter'],
  ['xml', 'remove octave mark', 'Escape'],
  ['native', 'delete selected span by button', 'Escape'],
  ['xml', 'delete selected span by key', 'Enter']
] as const)('keeps the %s score and registration when a position tempo draft blocks %s', async (format, operation, resolution) => {
  const editsOctave = operation.includes('octave')
  const editsEndpoint = operation === 'move selected endpoint'
  const fixture = createVoiceMoveFixture(true)
  const { voices } = fixture.parts[0].staves[0].measures[0]
  const startEventId = 'octave-draft-start'
  const endEventId = 'octave-draft-end'
  const nextEventId = 'octave-draft-next'
  voices[1].events = [
    createRest({ id: 'octave-draft-prefix' }),
    createNote({ id: startEventId, position: { tick: TICKS_PER_QUARTER }, pitch: { step: 'D', octave: 4 } }),
    createNote({ id: endEventId, position: { tick: 2 * TICKS_PER_QUARTER }, pitch: { step: 'E', octave: 4 } }),
    createNote({ id: nextEventId, position: { tick: 3 * TICKS_PER_QUARTER }, pitch: { step: 'F', octave: 4 } })
  ]
  const endpoints = { startEventId, endEventId }
  const placedHairpin = { ...endpoints, id: 'octave-test-hairpin', type: 'crescendo', engraving: { placement: 'above', offsetY: 1.25 } } as const
  if (!editsOctave) fixture.hairpins = [placedHairpin]
  if (editsOctave && operation !== 'apply octave mark') {
    fixture.octaveShifts = [{ ...endpoints, id: 'existing-octave', type: '8va' }]
  }

  const { file, registration, save } = await openRecoveredAndSave(format, fixture)
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-18T00:00:00Z')
  const preview = screen.getByTestId('notation-preview')
  fireEvent.click(within(preview).getByRole('button', { name: startEventId + ' 선택' }))
  if (editsOctave) {
    fireEvent.click(within(preview).getByRole('button', { name: endEventId + ' 선택' }), { shiftKey: true })
    expect(preview).toHaveAttribute('data-selected-event-ids', startEventId + ',' + endEventId)
  } else {
    openStudioWorkspace('표기 객체')
    chooseSpanReference('hairpin:' + placedHairpin.id)
    expectSpanEndpoint('표기 끝점', endEventId)
  }
  const selected = preview.getAttribute('data-selected-event-ids')
  const before = playbackMockState.lastScore!
  openStudioWorkspace('악보')
  const tempo = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  tempo.focus()
  fireEvent.change(tempo, { target: { value: '39' } })

  const invoke = () => {
    if (editsOctave) {
      openNotationSettings('range')
      fireEvent.click(rangeButton(operation === 'switch octave mark' ? '8vb' : '8va'))
    } else if (editsEndpoint) {
      chooseSpanEndpoint('표기 끝점', nextEventId)
    } else if (operation === 'delete selected span by button') {
      fireEvent.click(spanPropertyButton('선택 표기 삭제'))
    } else {
      const canvas = getScoreCanvas()
      canvas.focus()
      fireEvent.keyDown(canvas, { key: 'Delete', code: 'Delete' })
    }
  }

  invoke()
  const status = fileStatus()
  const guidance = '미확정 입력을 확정하거나 취소한 뒤 다시 시도해 주세요.'
  const registered = '저장한 파일을 최근 악보에 등록했습니다.'
  expect(playbackMockState.lastScore).toEqual(before)
  expect(preview.getAttribute('data-selected-event-ids')).toBe(selected)
  if (!editsOctave) expectSpanEndpoint('표기 끝점', endEventId)
  expect(status).toHaveTextContent(guidance)
  expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
  await waitFor(() => expect(tempo).toHaveFocus())
  await act(async () => finishRegistration())
  expect(status).toHaveTextContent(registered)
  expect(status).toHaveTextContent(guidance)

  if (resolution === 'Enter') fireEvent.change(tempo, { target: { value: '96' } })
  fireEvent.keyDown(tempo, { key: resolution })
  const ready = playbackMockState.lastScore!
  invoke()

  const edited = playbackMockState.lastScore!
  expect(status).toHaveTextContent(registered)
  if (editsOctave) {
    const expected = operation === 'remove octave mark' ? undefined :
      [expect.objectContaining({ ...endpoints, type: operation === 'switch octave mark' ? '8vb' : '8va' })]
    expect(edited.octaveShifts).toEqual(expected)
    expect({ ...edited, octaveShifts: ready.octaveShifts }).toEqual(ready)
  } else {
    expect(edited.hairpins).toEqual(editsEndpoint ? [{ ...placedHairpin, endEventId: nextEventId }] : undefined)
    expect({ ...edited, hairpins: ready.hairpins }).toEqual(ready)
  }
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(ready)
  fireEvent.keyDown(window, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
  expect(playbackMockState.lastScore).toEqual(edited)
  expect(save).toHaveBeenCalledTimes(1)
})

it.each([
  ['placement', 'Escape', { placement: 'below', offsetX: 0, offsetY: 1.25, height: 2 }],
  ['reset', 'Enter', undefined],
  ['numeric input', 'Enter', { placement: 'above', offsetX: 0, offsetY: 2.5, height: 2 }],
  ['keyboard nudge', 'Escape', { placement: 'above', offsetX: 0, offsetY: 1, height: 2 }]
] as const)('protects the position tempo draft and recent registration during manual span %s', async (operation, resolution, expected) => {
  const fixture = createVoiceMoveFixture(true)
  const { voices } = fixture.parts[0].staves[0].measures[0]
  const startEventId = 'placement-draft-start'
  const endEventId = 'placement-draft-end'
  voices[1].events = [
    createRest({ id: 'placement-draft-prefix' }),
    createNote({ id: startEventId, position: { tick: TICKS_PER_QUARTER }, pitch: { step: 'D', octave: 4 } }),
    createNote({ id: endEventId, position: { tick: 2 * TICKS_PER_QUARTER }, pitch: { step: 'E', octave: 4 } }),
    createRest({ id: 'placement-draft-tail', position: { tick: 3 * TICKS_PER_QUARTER } })
  ]
  const span = {
    id: 'manually-placed-hairpin', startEventId, endEventId, type: 'crescendo',
    engraving: { placement: 'above', offsetX: 0, offsetY: 1.25, height: 2 }
  } as const
  fixture.hairpins = [span]
  const { file, registration, save } = await openRecoveredAndSave('native', fixture)
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-18T00:00:00Z')
  const preview = screen.getByTestId('notation-preview')
  fireEvent.click(within(preview).getByRole('button', { name: startEventId + ' 선택' }))
  chooseSpanReference('hairpin:' + span.id)
  fireEvent.click(spanPropertyButton('배치 · 형상'))
  const offset = screen.getByRole('spinbutton', { name: '표기 세로 이동' })

  // The preview test double does not paint SVG; set up only the real key target.
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'g')
  node.classList.add('notation-span-target')
  node.dataset.spanKind = 'hairpin'
  node.dataset.spanId = span.id
  node.setAttribute('tabindex', '0')
  preview.append(node)
  const invoke = () => {
    if (operation === 'placement') {
      fireEvent.click(screen.getByRole('combobox', { name: '표기 배치' }))
      fireEvent.click(screen.getByRole('option', { name: '보표 아래' }))
    } else if (operation === 'reset') {
      fireEvent.click(spanPropertyButton('표기 자동 배치 복원'))
    } else if (operation === 'numeric input') {
      act(() => offset.focus())
      fireEvent.keyDown(offset, { key: 'Enter' })
    } else {
      act(() => node.focus())
      fireEvent.keyDown(node, { key: 'ArrowUp', code: 'ArrowUp' })
    }
  }

  openStudioWorkspace('악보')
  const tempo = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  act(() => tempo.focus())
  fireEvent.change(tempo, { target: { value: '39' } })
  if (operation === 'numeric input') {
    act(() => offset.focus())
    fireEvent.change(offset, { target: { value: '2.5' } })
  }
  const before = playbackMockState.lastScore!
  const status = fileStatus()
  const guidance = '미확정 입력을 확정하거나 취소한 뒤 다시 시도해 주세요.'
  const registered = '저장한 파일을 최근 악보에 등록했습니다.'
  invoke()
  expect(playbackMockState.lastScore).toEqual(before)
  expect(status).toHaveTextContent(guidance)
  expect(editorLabel('선택 표기 ID')).toHaveTextContent(span.id)
  expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
  await waitFor(() => expect(tempo).toHaveFocus())
  expect(tempo).toHaveValue(39)
  expect(offset).toHaveValue(operation === 'numeric input' ? 2.5 : 1.25)
  await act(async () => finishRegistration())
  expect(status).toHaveTextContent(registered)

  if (resolution === 'Enter') fireEvent.change(tempo, { target: { value: '96' } })
  fireEvent.keyDown(tempo, { key: resolution })
  const ready = playbackMockState.lastScore!
  invoke()
  const edited = playbackMockState.lastScore!
  expect(edited.hairpins).toEqual([{ ...span, engraving: expected }])
  expect({ ...edited, hairpins: ready.hairpins }).toEqual(ready)
  expect(status).toHaveTextContent(registered)

  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(ready)
  fireEvent.keyDown(window, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
  expect(playbackMockState.lastScore).toEqual(edited)
  expect(save).toHaveBeenCalledTimes(1)
})

it.each([
  ['accent toggle', '악센트', 'Escape'],
  ['rest fermata', '페르마타', 'Enter'],
  ['breath replacement', '중지표', 'Escape'],
  ['ornament toggle', '트릴', 'Enter'],
  ['selected mark delete', '스타카토', 'Escape']
] as const)('protects an unresolved position tempo during %s on voice two', async (operation, label, resolution) => {
  const fixture = createVoiceMoveFixture(true)
  const { voices } = fixture.parts[0].staves[0].measures[0]
  const rest = createRest({ id: 'mark-draft-rest' })
  const note = createNote({
    id: 'mark-draft-note', position: { tick: TICKS_PER_QUARTER }, pitch: { step: 'D', octave: 4 },
    articulations: ['staccato', 'accent'], ornaments: ['mordent'], breathMark: 'breath'
  })
  voices[1].events = [rest, note,
    createNote({ id: 'mark-draft-neighbor', position: { tick: 2 * TICKS_PER_QUARTER }, pitch: { step: 'E', octave: 4 } }),
    createRest({ id: 'mark-draft-tail', position: { tick: 3 * TICKS_PER_QUARTER } })
  ]
  const { file, registration, save } = await openRecoveredAndSave('native', fixture)
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-18T00:00:00Z')
  const preview = screen.getByTestId('notation-preview')
  const target = operation === 'rest fermata' ? rest : note
  fireEvent.click(within(preview).getByRole('button', { name: target.id + ' 선택' }))
  const mark = operation === 'selected mark delete'
    ? within(preview).getByRole('button', { name: label + ' 선택' })
    : undefined
  if (mark) fireEvent.click(mark)
  expect(preview).toHaveAttribute('data-selected-event-id', target.id)
  expect(preview.getAttribute('data-selected-event-address')).toContain('voice-2')
  openStudioWorkspace('악보')
  const tempo = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  act(() => tempo.focus())
  fireEvent.change(tempo, { target: { value: '39' } })
  const invoke = () => {
    if (mark) {
      const canvas = getScoreCanvas()
      act(() => canvas.focus())
      fireEvent.keyDown(canvas, { key: 'Delete', code: 'Delete' })
    } else {
      const dock = screen.getByRole('complementary', { name: '속성 도크' })
      fireEvent.click(within(dock).getByRole('button', { name: label }))
    }
  }
  const before = playbackMockState.lastScore!
  const status = fileStatus()
  const guidance = '미확정 입력을 확정하거나 취소한 뒤 다시 시도해 주세요.'
  const registered = '저장한 파일을 최근 악보에 등록했습니다.'
  invoke()
  expect(playbackMockState.lastScore).toEqual(before)
  expect(preview).toHaveAttribute('data-selected-event-id', target.id)
  if (mark) expect(mark).toHaveAttribute('aria-pressed', 'true')
  expect(status).toHaveTextContent(guidance)
  expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
  await waitFor(() => expect(tempo).toHaveFocus())
  await act(async () => finishRegistration())
  expect(status).toHaveTextContent(registered)

  if (resolution === 'Enter') fireEvent.change(tempo, { target: { value: '96' } })
  fireEvent.keyDown(tempo, { key: resolution })
  const ready = playbackMockState.lastScore!
  invoke()
  const edited = playbackMockState.lastScore!
  const expected = structuredClone(ready)
  const events = expected.parts[0].staves[0].measures[0].voices[1].events
  const event = events.find(event => event.id === target.id)!
  if (operation === 'rest fermata') event.fermata = true
  else if (operation === 'breath replacement') event.breathMark = 'caesura'
  else if (event.type === 'note') {
    if (operation === 'accent toggle') event.articulations = ['staccato']
    else if (operation === 'ornament toggle') event.ornaments = ['mordent', 'trill']
    else event.articulations = ['accent']
  }
  expect(edited).toEqual(expected)
  expect(status).toHaveTextContent(registered)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(ready)
  fireEvent.keyDown(window, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
  expect(playbackMockState.lastScore).toEqual(edited)
  expect(save).toHaveBeenCalledTimes(1)
})

it.each([
  ['single add', '2줄', 'Escape'],
  ['single change', '3줄', 'Enter'],
  ['single remove', '없음', 'Escape'],
  ['range add', '', 'Enter'],
  ['range remove', '', 'Escape'],
  ['endpoint change', '3줄', 'Escape'],
  ['endpoint remove', '없음', 'Enter']
] as const)('protects a pending tempo and recent registration during tremolo %s', async (operation, label, resolution) => {
  const fixture = createVoiceMoveFixture(true)
  const { voices } = fixture.parts[0].staves[0].measures[0]
  const single = operation.startsWith('single')
  const range = operation.startsWith('range')
  const startEventId = 'tremolo-draft-start'
  const endEventId = 'tremolo-draft-end'
  voices[1].events = [
    createRest({ id: 'tremolo-draft-lead' }),
    createNote({
      id: startEventId, position: { tick: TICKS_PER_QUARTER }, pitch: { step: 'D', octave: 4 },
      tremolo: single && operation !== 'single add' ? { type: 'single', marks: 1 } : undefined
    }),
    createNote({ id: endEventId, position: { tick: 2 * TICKS_PER_QUARTER }, pitch: { step: 'E', octave: 4 } }),
    createRest({ id: 'tremolo-draft-tail', position: { tick: 3 * TICKS_PER_QUARTER } })
  ]
  if (!single && operation !== 'range add') {
    voices[1].tremoloPairs = [{ startEventId, endEventId, marks: 2 }]
  }
  const { file, registration, save } = await openRecoveredAndSave('native', fixture)
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-18T00:00:00Z')
  const preview = screen.getByTestId('notation-preview')
  const choose = (id: string, shiftKey = false) =>
    fireEvent.click(within(preview).getByRole('button', { name: id + ' 선택' }), { shiftKey })
  choose(operation.startsWith('endpoint') ? endEventId : startEventId)
  if (range) choose(endEventId, true)
  else {
    openStudioWorkspace('음표')
    expect(preview.getAttribute('data-selected-event-address')).toContain('voice-2')
  }
  const selectionAttributes = ['data-selected-event-id', 'data-selected-event-ids'] as const
  const selection = selectionAttributes.map(name => preview.getAttribute(name))
  const before = playbackMockState.lastScore!
  openStudioWorkspace('악보')
  const tempo = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  act(() => tempo.focus())
  fireEvent.change(tempo, { target: { value: '39' } })

  const invoke = () => {
    if (range) {
      openNotationSettings('range')
      fireEvent.click(rangeButton('교대 트레몰로'))
    } else {
      const combo = screen.getByRole('combobox', { name: single ? '트레몰로' : '교대 트레몰로' })
      fireEvent.click(combo)
      fireEvent.click(screen.getByRole('option', { name: label }))
    }
  }
  const status = fileStatus()
  const guidance = '미확정 입력을 확정하거나 취소한 뒤 다시 시도해 주세요.'
  const registered = '저장한 파일을 최근 악보에 등록했습니다.'
  invoke()
  expect(playbackMockState.lastScore).toEqual(before)
  expect(selectionAttributes.map(name => preview.getAttribute(name))).toEqual(selection)
  expect(status).toHaveTextContent(guidance)
  expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
  await waitFor(() => expect(tempo).toHaveFocus())
  await act(async () => finishRegistration())
  expect(status).toHaveTextContent(registered)

  if (resolution === 'Enter') fireEvent.change(tempo, { target: { value: '96' } })
  fireEvent.keyDown(tempo, { key: resolution })
  const ready = playbackMockState.lastScore!
  invoke()
  const edited = playbackMockState.lastScore!
  const expected = structuredClone(ready)
  const voice = expected.parts[0].staves[0].measures[0].voices[1]
  if (single) {
    const note = voice.events[1]
    if (note.type !== 'note') throw Error('Expected the selected note')
    note.tremolo = operation === 'single remove' ? undefined : { type: 'single', marks: operation === 'single add' ? 2 : 3 }
  } else {
    voice.tremoloPairs = operation.endsWith('remove') ? undefined :
      [{ startEventId, endEventId, marks: range ? 2 : 3 }]
  }
  expect(edited).toEqual(expected)
  expect(status).toHaveTextContent(registered)
  expect(selectionAttributes.map(name => preview.getAttribute(name))).toEqual(selection)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(ready)
  fireEvent.keyDown(window, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
  expect(playbackMockState.lastScore).toEqual(edited)
  expect(save).toHaveBeenCalledTimes(1)
})

it.each(['attach first', 'attach second', 'convert endpoint', 'convert before pair'] as const)(
  'preserves the existing tremolo and recent registration when trying to %s',
  async operation => {
    const fixture = createVoiceMoveFixture(true)
    const { voices } = fixture.parts[0].staves[0].measures[0]
    const lead = createNote({ id: 'grace-pair-lead', pitch: { step: 'E', octave: 4 } })
    const first = createNote({ id: 'grace-pair-first', position: { tick: TICKS_PER_QUARTER }, pitch: { step: 'F', octave: 4, alter: 1 } })
    const second = createNote({ id: 'grace-pair-second', position: { tick: 2 * TICKS_PER_QUARTER }, pitch: { step: 'G', octave: 4 } })
    const pair = { startEventId: first.id, endEventId: second.id, marks: 2 } as const
    voices[1].events = [lead, first, second, createRest({ id: 'grace-pair-tail', position: { tick: 3 * TICKS_PER_QUARTER } })]
    voices[1].tremoloPairs = [pair]
    const { file, registration, save } = await openRecoveredAndSave('native', fixture)
    const finishRegistration = await startPendingRegistration(file, registration, '2026-12-18T00:00:00Z')
    const preview = screen.getByTestId('notation-preview')
    const chosen = operation === 'convert before pair' ? lead : operation === 'attach second' ? second : first
    const choose = (id: string, shiftKey = false) =>
      fireEvent.click(within(preview).getByRole('button', { name: id + ' 선택' }), { shiftKey })
    const useGrace = () => {
      const canvas = getScoreCanvas()
      act(() => canvas.focus())
      fireEvent.keyDown(canvas, { key: 'g', code: 'KeyG', altKey: true, shiftKey: operation.startsWith('convert') })
    }
    choose(chosen.id)
    const before = playbackMockState.lastScore!
    const status = fileStatus()
    useGrace()
    expect(playbackMockState.lastScore).toEqual(before)
    expect(preview).toHaveAttribute('data-selected-event-id', chosen.id)
    expect(status).toHaveTextContent('교대 트레몰로를 먼저 해제')
    expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
    await act(async () => finishRegistration())
    expect(status).toHaveTextContent('저장한 파일을 최근 악보에 등록했습니다.')

    choose(first.id)
    choose(second.id, true)
    openNotationSettings('range')
    fireEvent.click(rangeButton('교대 트레몰로'))
    choose(chosen.id)
    const ready = playbackMockState.lastScore!
    expect(ready.parts[0].staves[0].measures[0].voices[1].tremoloPairs).toBeUndefined()
    useGrace()
    const edited = playbackMockState.lastScore!
    const result = edited.parts[0].staves[0].measures[0].voices
    expect(result[0]).toEqual(ready.parts[0].staves[0].measures[0].voices[0])
    expect(edited.parts[1]).toEqual(ready.parts[1])
    const converted = operation.startsWith('convert')
    if (converted) {
      const host = operation === 'convert before pair' ? first : second
      expect(result[1].events.find(event => event.id === chosen.id)).toBeUndefined()
      expect(result[1].events.find(event => event.id === host.id)).toMatchObject({
        position: chosen.position, graceNotes: [{ pitch: chosen.pitch, slash: true }]
      })
      expect(preview).toHaveAttribute('data-selected-event-id', host.id)
    } else {
      expect(result[1].events.find(event => event.id === chosen.id)).toMatchObject({
        position: chosen.position, duration: chosen.duration, graceNotes: [{ slash: true }]
      })
    }
    expect(status).toHaveTextContent('저장한 파일을 최근 악보에 등록했습니다.')
    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
    expect(playbackMockState.lastScore).toEqual(ready)
    fireEvent.keyDown(window, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
    expect(playbackMockState.lastScore).toEqual(edited)
    expect(save).toHaveBeenCalledTimes(1)
  }
)

it.each([
  { mark: 'trill', method: 'button', endpoint: 'first', label: '트릴', category: '장식음' },
  { mark: 'fermata', method: 'button', endpoint: 'second', label: '페르마타', category: '정지 기호' },
  { mark: 'trill', method: 'drag', endpoint: 'second', label: '트릴', category: '장식음' },
  { mark: 'fermata', method: 'drag', endpoint: 'first', label: '페르마타', category: '정지 기호' }
] as const)('protects the alternating tremolo during $mark $method on the $endpoint endpoint', async ({
  mark, method, endpoint, label, category
}) => {
  const fixture = createVoiceMoveFixture(true)
  const measure = fixture.parts[0].staves[0].measures[0]
  const voice = measure.voices[1]
  const first = createNote({ id: 'mark-pair-first', position: { tick: TICKS_PER_QUARTER }, pitch: { step: 'D', octave: 4 } })
  const second = createNote({ id: 'mark-pair-second', position: { tick: 2 * TICKS_PER_QUARTER }, pitch: { step: 'F', octave: 4 } })
  const plain = createNote({ id: 'mark-pair-neighbor', position: { tick: 3 * TICKS_PER_QUARTER }, pitch: { step: 'E', octave: 4 } })
  voice.events = [createRest({ id: 'mark-pair-head' }), first, second, plain]
  voice.tremoloPairs = [{ startEventId: first.id, endEventId: second.id, marks: 2 }]
  const { file, registration, save } = await openRecoveredAndSave('native', fixture)
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-18T00:00:00Z')
  const status = fileStatus()
  const preview = screen.getByTestId('notation-preview')
  const target = endpoint === 'first' ? first : second
  const choose = (id: string, shiftKey = false) =>
    fireEvent.click(within(preview).getByRole('button', { name: id + ' 선택' }), { shiftKey })
  const invoke = (id: string) => {
    if (method === 'button') {
      fireEvent.click(within(screen.getByRole('complementary', { name: '속성 도크' })).getByRole('button', { name: label }))
      return
    }
    openStudioWorkspace('표기 객체')
    const palette = within(screen.getByRole('complementary', { name: '고정 팔레트' }))
    const group = palette.getByRole('button', { name: category })
    if (group.getAttribute('aria-expanded') !== 'true') fireEvent.click(group)
    const tile = palette.getByRole('button', { name: label + ' 적용 또는 해제' })
    const node = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    node.classList.add('notation-event', 'vf-stavenote')
    node.dataset.eventId = id
    node.dataset.measureId = measure.id
    preview.append(node)
    const values = new Map<string, string>()
    const dataTransfer = {
      effectAllowed: 'none', dropEffect: 'none',
      setData: (type: string, value: string) => values.set(type, value),
      getData: (type: string) => values.get(type) ?? '',
      get types() { return Array.from(values.keys()) }
    }
    expect(tile).toHaveAttribute('draggable', 'true')
    fireEvent.dragStart(tile, { dataTransfer })
    fireEvent.dragOver(node, { dataTransfer })
    const guidance = palette.getByLabelText(category + ' 끌기 안내').textContent
    fireEvent.drop(node, { dataTransfer })
    node.remove()
    return guidance
  }

  const startingSelection = method === 'button' ? target : plain
  choose(startingSelection.id)
  const original = playbackMockState.lastScore!
  const blockedHint = invoke(target.id)
  expect(playbackMockState.lastScore).toEqual(original)
  expect(preview).toHaveAttribute('data-selected-event-id', startingSelection.id)
  expect(status).toHaveTextContent('교대 트레몰로를 먼저 해제')
  if (method === 'drag') expect(blockedHint).toContain('교대 트레몰로를 먼저 해제')
  expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
  expect(document.querySelector('.studio-palette-drop-highlight')).not.toBeInTheDocument()
  await act(async () => finishRegistration())
  expect(status).toHaveTextContent('저장한 파일을 최근 악보에 등록했습니다.')

  if (method === 'drag') {
    choose(target.id)
    invoke(plain.id)
    const neighborEdited = playbackMockState.lastScore!
    const expected = structuredClone(original)
    const expectedVoice = expected.parts[0].staves[0].measures[0].voices[1]
    const neighbor = expectedVoice.events.find(event => event.id === plain.id)
    if (neighbor?.type !== 'note') throw Error('Expected the neighboring note')
    if (mark === 'fermata') neighbor.fermata = true
    else neighbor.ornaments = ['trill']
    expect(neighborEdited).toEqual(expected)
    expect(preview).toHaveAttribute('data-selected-event-id', plain.id)
    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
    expect(playbackMockState.lastScore).toEqual(original)
  }

  choose(first.id)
  choose(second.id, true)
  openNotationSettings('range')
  fireEvent.click(rangeButton('교대 트레몰로'))
  choose(startingSelection.id)
  const ready = playbackMockState.lastScore!
  const expected = structuredClone(ready)
  const expectedVoice = expected.parts[0].staves[0].measures[0].voices[1]
  expect(expectedVoice.tremoloPairs).toBeUndefined()
  const note = expectedVoice.events.find(event => event.id === target.id)
  if (note?.type !== 'note') throw Error('Expected the target note')
  if (mark === 'fermata') note.fermata = true
  else note.ornaments = ['trill']
  invoke(target.id)
  expect(playbackMockState.lastScore).toEqual(expected)
  expect(preview).toHaveAttribute('data-selected-event-id', target.id)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(ready)
  fireEvent.keyDown(window, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
  expect(playbackMockState.lastScore).toEqual(expected)
  expect(save).toHaveBeenCalledTimes(1)
})

it.each([
  { selection: 'endpoint', via: 'keyboard', crossbar: false },
  { selection: 'neighbor', via: 'button', crossbar: false },
  { selection: 'neighbor', via: 'keyboard', crossbar: true }
] as const)('protects a paired tremolo when tying from $selection with $via across bar=$crossbar', async ({
  selection, via, crossbar
}) => {
  const fixture = createVoiceMoveFixture(true)
  const measures = fixture.parts[0].staves[0].measures
  const inBar = measures[0].voices[1]
  const first = createNote({ id:'tie-tremolo-first', position:{tick:(crossbar ? 2 : 1)*TICKS_PER_QUARTER}, pitch:{step:'D',octave:4} })
  const second = createNote({ id:'tie-tremolo-second', position:{tick:(crossbar ? 3 : 2)*TICKS_PER_QUARTER}, pitch:{step:'F',octave:4} })
  const neighbor = createNote({ id:'tie-tremolo-neighbor', position:{tick:crossbar ? 0 : 3*TICKS_PER_QUARTER}, pitch:{step:'F',octave:4} })
  inBar.events = crossbar
    ? [createRest({id:'tie-pair-head',duration:{value:'half',dots:0}}),first,second]
    : [createRest({id:'tie-pair-head'}),first,second,neighbor]
  if (crossbar) {
    const nextVoice = measures[1].voices.find(voice => voice.id === inBar.id)
    const events = [neighbor, createRest({id:'tie-pair-next-tail',position:{tick:TICKS_PER_QUARTER},duration:{value:'half',dots:1}})]
    if (nextVoice) nextVoice.events = events
    else measures[1].voices.push({id:inBar.id,events})
  }
  inBar.tremoloPairs = [{startEventId:first.id,endEventId:second.id,marks:2}]

  const {file,registration,save} = await openRecoveredAndSave('native',fixture)
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-18T00:00:00Z')
  const preview = screen.getByTestId('notation-preview')
  const chosen = selection === 'endpoint' ? second : neighbor
  const choose = (id:string, shiftKey=false) =>
    fireEvent.click(within(preview).getByRole('button',{name:id+' 선택'}),{shiftKey})
  choose(chosen.id)
  const original = playbackMockState.lastScore!
  const status = fileStatus()
  const control = () => noteToolButton('타이 추가, 단축키 T')
  const pressTie = () => fireEvent.keyDown(window,{key:'t',code:'KeyT'})
  if (crossbar) {
    openStudioWorkspace('악보')
    const tempo = screen.getByRole('spinbutton',{name:'위치별 빠르기 BPM'})
    act(() => tempo.focus())
    fireEvent.change(tempo,{target:{value:'39'}})
    pressTie()
    expect(status).toHaveTextContent('미확정 입력을 확정하거나 취소')
    expect(playbackMockState.lastScore).toEqual(original)
    expect(tempo).toHaveValue(39)
    await waitFor(() => expect(tempo).toHaveFocus())
    fireEvent.keyDown(tempo,{key:'Escape',code:'Escape'})
  }
  if (via === 'button') fireEvent.click(control())
  else pressTie()
  expect(playbackMockState.lastScore).toEqual(original)
  expect(control()).toBeDisabled()
  if (via === 'button') pressTie()
  expect(status).toHaveTextContent('교대 트레몰로를 먼저 해제')
  expect(preview).toHaveAttribute('data-selected-event-id',chosen.id)
  expect(registrationButton(action+' · 처리 중')).toHaveAttribute('aria-busy','true')
  await act(async () => finishRegistration())

  choose(first.id)
  choose(second.id,true)
  openNotationSettings('range')
  fireEvent.click(rangeButton('교대 트레몰로'))
  choose(chosen.id)
  const ready = playbackMockState.lastScore!
  expect(ready.parts[0].staves[0].measures[0].voices[1].tremoloPairs).toBeUndefined()
  expect(control()).toBeEnabled()
  if (via === 'button') fireEvent.click(control())
  else pressTie()
  const edited = playbackMockState.lastScore!
  const expected = structuredClone(ready)
  const bars = expected.parts[0].staves[0].measures
  const from = bars[0].voices[1].events.find(event=>event.id===second.id)
  const to = bars[crossbar ? 1 : 0].voices[1].events.find(event=>event.id===neighbor.id)
  if (from?.type !== 'note' || to?.type !== 'note') throw Error('Expected both tie endpoints')
  from.ties = {start:true}
  to.ties = {stop:true}
  expect(edited).toEqual(expected)
  fireEvent.keyDown(window,{key:'z',code:'KeyZ',ctrlKey:true})
  expect(playbackMockState.lastScore).toEqual(ready)
  fireEvent.keyDown(window,{key:'Z',code:'KeyZ',ctrlKey:true,shiftKey:true})
  expect(playbackMockState.lastScore).toEqual(expected)
  expect(save).toHaveBeenCalledTimes(1)
})

it.each(['shorten', 'add dot', 'remove dot', 'overlap'] as const)(
  'protects the alternating tremolo during a %s duration edit', async operation => {
    const score = createVoiceMoveFixture(true)
    const voice = score.parts[0].staves[0].measures[0].voices[1]
    const dotPair = operation === 'remove dot'
    const lead = createNote({id:'duration-tremolo-lead',pitch:{step:'C',octave:4}})
    const first = createNote({
      id:'duration-tremolo-first',position:{tick:dotPair ? 0 : TICKS_PER_QUARTER},
      pitch:{step:'D',octave:4},duration:{value:'quarter',dots:dotPair ? 1 : 0}
    })
    const second = createNote({
      id:'duration-tremolo-second',position:{tick:(dotPair ? 1.5 : 2)*TICKS_PER_QUARTER},
      pitch:{step:'G',octave:4},duration:first.duration
    })
    const tail = createRest({id:'duration-tremolo-tail',position:{tick:3*TICKS_PER_QUARTER}})
    voice.events = dotPair ? [first,second,tail] : [lead,first,second,tail]
    voice.tremoloPairs = [{startEventId:first.id,endEventId:second.id,marks:2}]

    const {file,registration,save} = await openRecoveredAndSave('native',score)
    const finishRegistration = await startPendingRegistration(file, registration, '2026-12-18T00:00:00Z')
    const preview = screen.getByTestId('notation-preview')
    const chosen = operation === 'overlap' ? lead : operation === 'add dot' ? second : first
    const choose = (id:string,shiftKey=false) =>
      fireEvent.click(within(preview).getByRole('button',{name:id+' 선택'}),{shiftKey})
    const buttonName = {
      shorten:'8분음표, 단축키 4', 'add dot':'점 추가', 'remove dot':'점 줄이기', overlap:'2분음표, 단축키 6'
    }[operation]
    const overwriteName = '뒤 음표를 덮어쓸까요?'
    const edit = () => fireEvent.click(noteToolButton(buttonName))
    const acceptOverwrite = (dialog:HTMLElement) =>
      fireEvent.click(within(dialog).getByRole('button',{name:'덮어쓰고 음가 늘리기'}))
    choose(chosen.id)
    const original = playbackMockState.lastScore!
    const status = fileStatus()
    edit()
    const firstDialog = screen.queryByRole('dialog',{name:overwriteName})
    if (firstDialog) acceptOverwrite(firstDialog)
    expect(playbackMockState.lastScore).toEqual(original)
    expect(firstDialog).toBeNull()
    if (operation.includes('dot')) {
      expect(noteToolButton(buttonName)).toBeDisabled()
      const key = operation === 'add dot' ? '.' : ','
      fireEvent.keyDown(window,{key,code:operation === 'add dot' ? 'Period' : 'Comma'})
    }
    expect(status).toHaveTextContent('교대 트레몰로를 먼저 해제')
    expect(preview).toHaveAttribute('data-selected-event-id',chosen.id)
    expect(registrationButton(action+' · 처리 중')).toHaveAttribute('aria-busy','true')
    await act(async () => finishRegistration())

    choose(first.id)
    choose(second.id,true)
    openNotationSettings('range')
    fireEvent.click(rangeButton('교대 트레몰로'))
    choose(chosen.id)
    const ready = playbackMockState.lastScore!
    expect(ready.parts[0].staves[0].measures[0].voices[1].tremoloPairs).toBeUndefined()
    edit()
    if (operation === 'overlap') acceptOverwrite(screen.getByRole('dialog',{name:overwriteName}))
    const changed = playbackMockState.lastScore!
    const voices = changed.parts[0].staves[0].measures[0].voices
    expect(voices[0]).toEqual(ready.parts[0].staves[0].measures[0].voices[0])
    expect(voices[1].events.find(event=>event.id===chosen.id)).toMatchObject({
      duration:{value:operation==='shorten'?'eighth':operation==='overlap'?'half':'quarter',dots:operation==='add dot'?1:0}
    })
    if (operation === 'overlap') expect(voices[1].events.find(event=>event.id===first.id)).toBeUndefined()
    const peer = chosen.id===second.id ? first : second
    expect(voices[1].events.find(event=>event.id===peer.id)).toMatchObject({position:peer.position,pitch:peer.pitch})
    expect(changed.parts[1]).toEqual(ready.parts[1])
    fireEvent.keyDown(window,{key:'z',code:'KeyZ',ctrlKey:true})
    expect(playbackMockState.lastScore).toEqual(ready)
    fireEvent.keyDown(window,{key:'Z',code:'KeyZ',ctrlKey:true,shiftKey:true})
    expect(playbackMockState.lastScore).toEqual(changed)
    expect(save).toHaveBeenCalledTimes(1)
  }
)

it.each([
  { operation: 'rest', range: false },
  { operation: 'delete', range: false },
  { operation: 'rest', range: true },
  { operation: 'delete', range: true }
] as const)('protects one selected tremolo endpoint during $operation (range $range)', async ({ operation, range }) => {
  const score = createVoiceMoveFixture(true)
  const voice = score.parts[0].staves[0].measures[0].voices[1]
  const lead = createNote({ id: 'partial-lead', pitch: { step: 'C', octave: 4 } })
  const start = createNote({ id: 'partial-start', position: { tick: TICKS_PER_QUARTER }, pitch: { step: 'D', octave: 4 } })
  const stop = createNote({ id: 'partial-stop', position: { tick: 2 * TICKS_PER_QUARTER }, pitch: { step: 'G', octave: 4 } })
  const tail = createRest({ id: 'partial-tail', position: { tick: 3 * TICKS_PER_QUARTER } })
  voice.events = [lead, start, stop, tail]
  voice.tremoloPairs = [{ startEventId: start.id, endEventId: stop.id, marks: 2 }]

  const { file, registration, save } = await openRecoveredAndSave('native', score)
  const finishRegistration = await startPendingRegistration(file, registration, '2026-12-18T00:00:00Z')

  const preview = screen.getByTestId('notation-preview')
  const select = (id: string, shiftKey = false) =>
    fireEvent.click(within(preview).getByRole('button', { name: id + ' 선택' }), { shiftKey })
  const choose = () => {
    if (range) {
      select(lead.id)
      select(start.id, true)
    } else {
      select(operation === 'rest' ? start.id : stop.id)
    }
  }
  const stateAttribute = range ? 'data-selected-event-ids' : 'data-selected-event-id'
  const edit = () => fireEvent.keyDown(window, operation === 'rest'
    ? { key: '0', code: 'Digit0' }
    : { key: 'Delete', code: 'Delete' })
  choose()
  const selected = preview.getAttribute(stateAttribute)
  const protectedScore = playbackMockState.lastScore!
  edit()
  expect(playbackMockState.lastScore).toEqual(protectedScore)
  expect(preview).toHaveAttribute(stateAttribute, selected)
  expect(fileStatus()).toHaveTextContent('교대 트레몰로를 먼저 해제')
  if (operation === 'rest') expect(noteToolButton('쉼표로 변환')).toBeDisabled()
  expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
  await act(async () => finishRegistration())

  select(start.id)
  select(stop.id, true)
  openNotationSettings('range')
  fireEvent.click(rangeButton('교대 트레몰로'))
  choose()
  const detached = playbackMockState.lastScore!
  expect(detached.parts[0].staves[0].measures[0].voices[1].tremoloPairs).toBeUndefined()
  if (operation === 'rest') {
    const toolbar = noteToolButton('쉼표로 변환')
    expect(toolbar).toBeEnabled()
    fireEvent.click(toolbar)
  } else {
    edit()
  }
  const edited = playbackMockState.lastScore!
  const voices = edited.parts[0].staves[0].measures[0].voices
  expect(voices[0]).toEqual(detached.parts[0].staves[0].measures[0].voices[0])
  expect(edited.parts[1]).toEqual(detached.parts[1])
  const peer = !range && operation === 'delete' ? start : stop
  const left = range ? lead : operation === 'rest' ? start : stop
  expect(voices[1].events.find(event => event.id === peer.id)).toMatchObject({
    type: 'note', pitch: peer.pitch, duration: peer.duration, position: peer.position
  })
  expect(voices[1].events.find(event => event.id === left.id)).toMatchObject({
    type: 'rest', position: left.position, duration: { value: operation === 'delete' ? 'half' : 'quarter', dots: 0 }
  })
  if (range && operation === 'rest') {
    expect(voices[1].events.find(event => event.id === start.id)).toMatchObject({
      type: 'rest', position: start.position, duration: start.duration
    })
  }
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(detached)
  fireEvent.keyDown(window, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
  expect(playbackMockState.lastScore).toEqual(edited)
  expect(save).toHaveBeenCalledTimes(1)
})

it('protects an alternating tremolo from rest entry at the input caret', async () => {
  const score = createVoiceMoveFixture(true)
  const voice = score.parts[0].staves[0].measures[0].voices[1]
  const start = createNote({ id: 'entry-start', pitch: { step: 'F', octave: 4 } })
  const stop = createNote({ id: 'entry-stop', position: { tick: TICKS_PER_QUARTER }, pitch: { step: 'D', octave: 4 } })
  voice.events = [
    start, stop,
    createRest({ id: 'entry-tail', position: { tick: 2 * TICKS_PER_QUARTER }, duration: { value: 'half', dots: 0 } })
  ]
  voice.tremoloPairs = [{ startEventId: start.id, endEventId: stop.id, marks: 2 }]

  await openRecoveredAndSave('native', score)
  const preview = screen.getByTestId('notation-preview')
  const press = (key: string, code: string) => fireEvent.keyDown(window, { key, code })
  const select = (id: string, shiftKey = false) =>
    fireEvent.click(within(preview).getByRole('button', { name: id + ' 선택' }), { shiftKey })
  const prepare = () => {
    select(start.id)
    press('n', 'KeyN')
    press('5', 'Digit5')
    expect(preview).toHaveAttribute('data-input-tick', '0')
  }
  prepare()
  const original = playbackMockState.lastScore!
  press('0', 'Digit0')
  expect(playbackMockState.lastScore).toEqual(original)
  expect(preview).toHaveAttribute('data-input-tick', '0')
  expect(fileStatus()).toHaveTextContent('교대 트레몰로를 먼저 해제')
  expect(noteToolButton('쉼표 넣기')).toBeDisabled()

  press('Escape', 'Escape')
  select(start.id)
  select(stop.id, true)
  openNotationSettings('range')
  fireEvent.click(rangeButton('교대 트레몰로'))
  const detached = playbackMockState.lastScore!
  prepare()
  const rest = noteToolButton('쉼표 넣기')
  expect(rest).toBeEnabled()
  fireEvent.click(rest)
  const edited = playbackMockState.lastScore!
  const voices = edited.parts[0].staves[0].measures[0].voices
  expect(voices[1].events.slice(0, 2)).toMatchObject([
    { id: start.id, type: 'rest', duration: start.duration },
    { id: stop.id, type: 'note', pitch: stop.pitch, position: stop.position }
  ])
  expect(voices[0]).toEqual(detached.parts[0].staves[0].measures[0].voices[0])
  expect(preview).toHaveAttribute('data-input-tick', String(TICKS_PER_QUARTER))
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(detached)
  fireEvent.keyDown(window, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
  expect(playbackMockState.lastScore).toEqual(edited)
})

it.each(['shorten', 'dot', 'tie from end', 'tie into start'] as const)(
  'protects the alternating tremolo during note entry with %s', async operation => {
    const score = createVoiceMoveFixture(true)
    const measures = score.parts[0].staves[0].measures
    const quarter = TICKS_PER_QUARTER
    const tied = operation.startsWith('tie')
    const into = operation === 'tie into start'
    const offset = operation === 'tie from end' ? 2 * quarter : 0
    const start = createNote({ id: 'note-entry-start', position: { tick: offset }, pitch: { step: 'G', octave: 4 } })
    const stop = createNote({ id: 'note-entry-stop', position: { tick: offset + quarter }, pitch: { step: 'D', octave: 4 } })
    const lead = createNote({ id: 'note-entry-leading', position: { tick: 3 * quarter }, pitch: { step: 'F', octave: 4 } })
    const rest = (id: string, tick: number, full = false) =>
      createRest({ id, position: { tick }, duration: { value: full ? 'whole' : 'half', dots: 0 } })
    const pair = {
      id: 'voice-2',
      events: offset ? [rest('note-entry-lead-rest', 0), start, stop] : [start, stop, rest('note-entry-tail', 2 * quarter)],
      tremoloPairs: [{ startEventId: start.id, endEventId: stop.id, marks: 2 as const }]
    }
    measures[0].voices[1] = into ? {
      id: 'voice-2',
      events: [rest('note-entry-leading-half', 0),
        createRest({ id: 'note-entry-leading-quarter', position: { tick: 2 * quarter } }), lead]
    } : pair
    if (tied) measures[1].voices[1] = into ? pair : { id: 'voice-2', events: [rest('note-entry-next', 0, true)] }

    const { save } = await openRecoveredAndSave('native', score)
    const preview = screen.getByTestId('notation-preview')
    const select = (id: string, shiftKey = false) =>
      fireEvent.click(within(preview).getByRole('button', { name: id + ' 선택' }), { shiftKey })
    const press = (key: string, code: string) => fireEvent.keyDown(window, { key, code })
    const chosen = into ? lead : operation === 'shorten' ? start : stop
    const prepare = () => {
      select(chosen.id)
      press('n', 'KeyN')
      const digit = tied ? '6' : operation === 'shorten' ? '4' : '5'
      press(digit, 'Digit' + digit)
      if (operation === 'dot') press('.', 'Period')
      expect(preview).toHaveAttribute('data-input-tick', String(chosen.position.tick))
    }
    prepare()
    const original = playbackMockState.lastScore!
    press('a', 'KeyA')
    expect(playbackMockState.lastScore).toEqual(original)
    expect(preview).toHaveAttribute('data-input-tick', String(chosen.position.tick))
    expect(fileStatus()).toHaveTextContent('교대 트레몰로를 먼저 해제')

    press('Escape', 'Escape')
    select(start.id)
    select(stop.id, true)
    openNotationSettings('range')
    fireEvent.click(rangeButton('교대 트레몰로'))
    const detached = playbackMockState.lastScore!
    expect(detached.parts[0].staves[0].measures[into ? 1 : 0].voices[1].tremoloPairs).toBeUndefined()
    prepare()
    press('a', 'KeyA')
    const edited = playbackMockState.lastScore!
    const bars = edited.parts[0].staves[0].measures
    expect(edited.parts[1]).toEqual(detached.parts[1])
    for (const [index, bar] of bars.entries()) expect(bar.voices[0]).toEqual(detached.parts[0].staves[0].measures[index].voices[0])
    expect(bars[0].voices[1].events.find(event => event.id === chosen.id)).toMatchObject({
      type: 'note',
      pitch: { step: 'A' },
      duration: { value: operation === 'shorten' ? 'eighth' : 'quarter', dots: operation === 'dot' ? 1 : 0 },
      ...(tied ? { ties: { start: true } } : {})
    })
    if (tied) expect(bars[1].voices[1].events[0]).toMatchObject({
      type: 'note', pitch: { step: 'A' }, position: { tick: 0 }, ties: { stop: true }
    })
    const untouched = chosen.id === start.id ? stop : into ? stop : start
    expect(bars[into ? 1 : 0].voices[1].events.find(event => event.id === untouched.id)).toMatchObject({
      type: 'note', pitch: untouched.pitch, position: untouched.position, duration: untouched.duration
    })
    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
    expect(playbackMockState.lastScore).toEqual(detached)
    fireEvent.keyDown(window, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
    expect(playbackMockState.lastScore).toEqual(edited)
    expect(save).toHaveBeenCalledTimes(1)
  }
)

it.each(['first endpoint', 'last endpoint'] as const)(
  'protects a partially included alternating tremolo on applying a triplet from the %s edge', async edge => {
    const fixture = createVoiceMoveFixture(true)
    const quarter = TICKS_PER_QUARTER
    const voice = fixture.parts[0].staves[0].measures[0].voices[1]
    const lead = createNote({ id: 'triplet-boundary-lead', pitch: { step: 'E', octave: 4 } })
    const first = createNote({ id: 'triplet-boundary-first', position: { tick: quarter }, pitch: { step: 'D', octave: 4 } })
    const last = createNote({ id: 'triplet-boundary-last', position: { tick: 2 * quarter }, pitch: { step: 'F', octave: 4 } })
    const tail = createNote({ id: 'triplet-boundary-tail', position: { tick: 3 * quarter }, pitch: { step: 'G', octave: 4 } })
    voice.events = [lead, first, last, tail]
    voice.tremoloPairs = [{ startEventId: first.id, endEventId: last.id, marks: 2 }]

    const { file, registration, save } = await openRecoveredAndSave('native', fixture)
    const finishRegistration = await startPendingRegistration(file, registration, '2026-12-18T00:00:00Z')

    const preview = screen.getByTestId('notation-preview')
    const select = (id: string, shiftKey = false) =>
      fireEvent.click(within(preview).getByRole('button', { name: id + ' 선택' }), { shiftKey })
    const start = edge === 'first endpoint' ? lead : last
    const viaKey = edge === 'last endpoint'
    const applyTriplet = () => {
      if (viaKey) fireEvent.keyDown(window, { key: '3', code: 'Digit3', ctrlKey: true })
      else fireEvent.click(noteToolButton(/셋잇단음표 적용 또는 입력 준비/))
    }
    select(start.id)
    const before = playbackMockState.lastScore!
    applyTriplet()
    expect(playbackMockState.lastScore).toEqual(before)
    expect(preview).toHaveAttribute('data-selected-event-id', start.id)
    const status = fileStatus()
    expect(status).toHaveTextContent('교대 트레몰로를 먼저 해제')
    expect(document.querySelector('.studio-input-context')).toHaveAttribute('data-input-active', 'false')
    expect(registrationButton(action + ' · 처리 중')).toHaveAttribute('aria-busy', 'true')
    await act(async () => finishRegistration())

    select(first.id)
    select(last.id, true)
    openNotationSettings('range')
    fireEvent.click(rangeButton('교대 트레몰로'))
    const detached = playbackMockState.lastScore!
    select(start.id)
    applyTriplet()
    const grouped = playbackMockState.lastScore!
    const voices = grouped.parts[0].staves[0].measures[0].voices
    const member = edge === 'first endpoint' ? first : tail
    const untouched = edge === 'first endpoint' ? last : first
    expect(voices[1].tuplets).toEqual([expect.objectContaining({
      actualNotes: 3, normalNotes: 2,
      eventIds: [start.id, member.id, expect.any(String)]
    })])
    expect(voices[1].events.find(event => event.id === untouched.id)).toMatchObject({
      position: untouched.position, pitch: untouched.pitch, duration: untouched.duration
    })
    expect(voices[0]).toEqual(detached.parts[0].staves[0].measures[0].voices[0])
    expect(grouped.parts[1]).toEqual(detached.parts[1])
    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
    expect(playbackMockState.lastScore).toEqual(detached)
    fireEvent.keyDown(window, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
    expect(playbackMockState.lastScore).toEqual(grouped)
    expect(save).toHaveBeenCalledTimes(1)
  }
)
