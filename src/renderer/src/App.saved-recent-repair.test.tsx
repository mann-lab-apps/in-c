// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import {
  invalidRecentIndexMessage, invalidRecentRegistrationTargetMessage, recentRegistrationRevisionMismatchMessage
} from '../../desktop-recent-index'
import { parseMusicXml, serializeMusicXml } from '../../musicxml'
import { createNativeProject, encodeNativeProject } from '../../project/schema'
import { createPartSpanResetFixture } from '../../testing/part-span-reset-fixture'
import { createPracticeLoopFixture } from '../../testing/practice-loop-fixture'
import { concertPartFixture } from '../../testing/concert-part-fixture'
import { createVoiceMoveFixture } from '../../testing/voice-move-fixture'
import { singleHarmonyFixture } from '../../testing/single-harmony-fixture'
import { createNote, TICKS_PER_QUARTER } from '../../score-core'
import { openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'

vi.mock('./image-export/raster', () => ({
  rasterizePngPages: async () => ({ pages: [{ pageNumber: 1, bytes: new Uint8Array([137, 80, 78, 71]) }], totalPages: 1 })
}))

registerAppTestHooks()

const action = '최근 목록 복구 및 저장 파일 등록'
const archivePath = '/fixture/profile/recent-index-backup.json'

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
  openStudioWorkspace('파일')
  fireEvent.click(screen.getByRole('button', { name: format === 'native' ? '프로젝트 저장' : 'MusicXML로 저장' }))
  await screen.findByRole('button', { name: action })
  return { file, registration: { ...file, requireExistingFile: true, expectedRevision: revision }, save, score }
}

it.each([
  ['native', 'delete'],
  ['xml', 'rest']
] as const)('preserves %s registration and the moved note when a draft blocks %s', async (format, operation) => {
  const { file, registration, save } = await openRecoveredAndSave(format, createVoiceMoveFixture(true))
  const add = vi.mocked(window.inC.recentMusicXml.add)
  let finishRegistration!: () => void
  add.mockImplementationOnce(() => new Promise(resolve => {
    finishRegistration = () => resolve([{ ...file, openedAt: '2026-12-17T00:00:00Z' }])
  }))
  fireEvent.click(screen.getByRole('button', { name: action }))
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))
  fireEvent.click(screen.getByRole('button', { name: 'moving 선택' }))
  fireEvent.click(screen.getByRole('button', { name: '도구' }))
  fireEvent.click(screen.getByRole('menuitem', { name: '선택 음표 성부 이동' }))
  fireEvent.click(screen.getByRole('button', { name: '선택 음표를 성부로 옮기기' }))
  const moved = playbackMockState.lastScore
  const preview = screen.getByTestId('notation-preview')
  expect(preview.getAttribute('data-selected-event-address')).toContain('voice-2')
  openStudioWorkspace('악보')
  const tempo = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  tempo.focus()
  fireEvent.change(tempo, { target: { value: '39' } })
  const invoke = () => {
    if (operation === 'delete') {
      fireEvent.click(screen.getByRole('button', { name: '편집' }))
      fireEvent.click(screen.getByRole('menuitem', { name: '음표 지우기' }))
    } else {
      const canvas = screen.getByLabelText('악보 캔버스')
      canvas.focus()
      fireEvent.keyDown(canvas, { key: '0', code: 'Digit0' })
    }
  }

  invoke()
  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
  const guidance = '미확정 입력을 확정하거나 취소한 뒤 다시 시도해 주세요.'
  const registered = '저장한 파일을 최근 악보에 등록했습니다.'
  expect(status).toHaveTextContent(guidance)
  expect(playbackMockState.lastScore).toEqual(moved)
  expect(preview).toHaveAttribute('data-selected-event-id', 'moving')
  expect(screen.getByRole('button', { name: action + ' · 처리 중' })).toHaveAttribute('aria-busy', 'true')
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
  ['native', false],
  ['xml', true]
] as const)('keeps %s registration through tempo-blocked voice move (registered first=%s)', async (format, registeredFirst) => {
  const { file, registration, save, score } = await openRecoveredAndSave(format, createVoiceMoveFixture(true))
  const add = vi.mocked(window.inC.recentMusicXml.add)
  let finishRegistration!: () => void
  add.mockImplementationOnce(() => new Promise(resolve => {
    finishRegistration = () => resolve([{ ...file, openedAt: '2026-12-17T00:00:00Z' }])
  }))
  fireEvent.click(screen.getByRole('button', { name: action }))
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))
  fireEvent.click(screen.getByRole('button', { name: 'moving 선택' }))
  openStudioWorkspace('악보')
  const tempo = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  tempo.focus()
  fireEvent.change(tempo, { target: { value: '39' } })
  const move = () => fireEvent.click(screen.getByRole('button', { name: '선택 음표를 성부로 옮기기' }))
  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
  const registered = '저장한 파일을 최근 악보에 등록했습니다.'
  const guidance = '미확정 입력을 확정하거나 취소한 뒤 음표를 옮기세요.'
  if (registeredFirst) await act(async () => finishRegistration())

  move()
  expect(status).toHaveTextContent(guidance)
  expect(playbackMockState.lastScore).toEqual(score)
  await waitFor(() => expect(tempo).toHaveFocus())
  if (registeredFirst) expect(status).toHaveTextContent(registered)
  else expect(screen.getByRole('button', { name: action + ' · 처리 중' })).toHaveAttribute('aria-busy', 'true')
  fireEvent.keyDown(tempo, { key: 'Escape' })
  expect(status).not.toHaveTextContent(guidance)
  expect(status).toHaveTextContent('빠르기 입력을 취소했습니다.')
  move()
  expect(status).toHaveTextContent('선택 음표를 2성부로 옮겼습니다.')
  if (!registeredFirst) {
    expect(screen.getByRole('button', { name: action + ' · 처리 중' })).toHaveAttribute('aria-busy', 'true')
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
  const add = vi.mocked(window.inC.recentMusicXml.add)
  let finishRegistration!: () => void
  add.mockImplementationOnce(() => new Promise(resolve => {
    finishRegistration = () => resolve([{ ...file, openedAt: '2026-12-17T00:00:00Z' }])
  }))
  fireEvent.click(screen.getByRole('button', { name: action }))
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))

  openStudioWorkspace('악보')
  const tempo = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  tempo.focus()
  fireEvent.change(tempo, { target: { value: '39' } })
  const invoke = () => {
    fireEvent.click(screen.getByRole('button', { name: '보기' }))
    fireEvent.click(screen.getByRole(concert ? 'menuitemcheckbox' : 'menuitem', { name: label }))
  }
  const guidance = concert
    ? '편집 중인 입력을 완료하거나 취소한 뒤 실음 보기를 켜 주세요.'
    : '미확정 문서 입력을 확정하거나 취소한 뒤 도크 배치를 여세요.'
  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
  invoke()
  expect(status).toHaveTextContent(guidance)
  expect(screen.getByRole('button', { name: action + ' · 처리 중' })).toHaveAttribute('aria-busy', 'true')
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
  const add = vi.mocked(window.inC.recentMusicXml.add)
  let finishRegistration!: () => void
  add.mockImplementationOnce(() => new Promise(resolve => {
    finishRegistration = () => resolve([{ ...file, openedAt: '2026-12-17T00:00:00Z' }])
  }))
  fireEvent.click(screen.getByRole('button', { name: action }))
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))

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
  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
  invoke()
  expect(status).toHaveTextContent(guidance)
  expect(preview).toHaveAttribute('data-selected-event-id', 'upper-note-1')
  expect(playbackMockState.lastScore).toEqual(score)
  expect(screen.getByRole('button', { name: action + ' · 처리 중' })).toHaveAttribute('aria-busy', 'true')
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
    fireEvent.click(screen.getByRole('button', { name: '편집' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /마디 연습표 교체/ }))
  }
  paste()
  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
  expect(status).toHaveTextContent('미확정 입력을 확정하거나 취소한 뒤 다시 시도해 주세요.')
  expect(playbackMockState.lastScore).toEqual(score)
  await waitFor(() => expect(tempo).toHaveFocus())
  fireEvent.keyDown(tempo, { key: 'Escape' })
  expect(status).toHaveTextContent('빠르기 입력을 취소했습니다.')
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
  const add = vi.mocked(window.inC.recentMusicXml.add)
  let finishRegistration!: () => void
  add.mockImplementationOnce(() => new Promise(resolve => {
    finishRegistration = () => resolve([{ ...file, openedAt: '2026-12-17T00:00:00Z' }])
  }))
  fireEvent.click(screen.getByRole('button', { name: action }))
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))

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
    fireEvent.click(screen.getByRole('button', { name: format === 'native' ? '프로젝트 열기' : 'MusicXML 가져오기' }))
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
  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
  expect(status).toHaveTextContent(guidance)
  await waitFor(() => expect(input).toHaveFocus())
  expect(open).toHaveBeenCalledTimes(delayed ? 1 : 0)
  expect(playbackMockState.lastScore).toEqual(score)
  expect(screen.getByRole('button', { name: action + ' · 처리 중' })).toHaveAttribute('aria-busy', 'true')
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
  const add = vi.mocked(window.inC.recentMusicXml.add)
  let finishRegistration!: () => void
  add.mockImplementationOnce(() => new Promise(resolve => {
    finishRegistration = () => resolve([{ ...file, openedAt: '2026-12-17T00:00:00Z' }])
  }))
  fireEvent.click(screen.getByRole('button', { name: action }))
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))

  openStudioWorkspace('악보')
  const input = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  input.focus()
  fireEvent.change(input, { target: { value: draft } })
  fireEvent.keyDown(input, { key: 's', code: 'KeyS', ctrlKey: true })
  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
  const blocked = '빠르기 입력을 확인해 주세요.'
  const registered = '저장한 파일을 최근 악보에 등록했습니다.'
  expect(status).toHaveTextContent(blocked)
  expect(screen.getByRole('button', { name: action + ' · 처리 중' })).toHaveAttribute('aria-busy', 'true')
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
  const add = vi.mocked(window.inC.recentMusicXml.add)
  let finishRegistration!: () => void
  add.mockImplementationOnce(() => new Promise(resolve => {
    finishRegistration = () => resolve([{ ...file, openedAt: '2026-12-17T00:00:00Z' }])
  }))
  fireEvent.click(screen.getByRole('button', { name: action }))
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))
  openStudioWorkspace('내보내기')
  const midiButton = screen.getByRole('button', { name: 'MIDI 내보내기' })
  const midi = vi.mocked(window.inC.midi.save)
  let finishMidi!: () => void
  midi.mockImplementationOnce(() => new Promise(resolve => {
    finishMidi = () => resolve({ fileName: 'draft-export.mid' })
  }))
  if (outputOrder === 'older output') fireEvent.click(midiButton)

  fireEvent.click(screen.getByRole('button', { name: '악보 정보' }))
  const label = field === 'title' ? '악보 제목' : '작곡가'
  fireEvent.click(screen.getByRole('button', { name: label + ' 편집' }))
  const input = screen.getByRole('textbox', { name: label })
  input.focus()
  fireEvent.change(input, { target: { value: 'Pending metadata' } })
  fireEvent.keyDown(input, { key: 's', code: 'KeyS', ctrlKey: true })

  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
  const blocked = '악보 정보 입력을 확인해 주세요.'
  expect(status).toHaveTextContent(blocked)
  expect(screen.getByRole('button', { name: action + ' · 처리 중' })).toHaveAttribute('aria-busy', 'true')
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
  const add = vi.mocked(window.inC.recentMusicXml.add)
  let finishRegistration!: () => void
  add.mockImplementationOnce(() => new Promise(resolve => {
    finishRegistration = () => resolve([{ ...file, openedAt: '2026-12-17T00:00:00Z' }])
  }))
  fireEvent.click(screen.getByRole('button', { name: action }))
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))
  openStudioWorkspace('내보내기')
  const pdf = vi.mocked(window.inC.pdf.save)
  const png = vi.mocked(window.inC.png.save)
  const pdfButton = screen.getByRole('button', { name: 'PDF 변환' })
  const pngButton = screen.getByRole('button', { name: 'PNG 내보내기' })
  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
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
  fireEvent.click(screen.getByRole('button', { name: action }))
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))

  const output = vi.mocked(kind === 'PDF' ? window.inC.pdf.save : window.inC.png.save)
  if (fail) output.mockRejectedValueOnce(new Error('Fixture output path is a directory'))
  else if (kind === 'PDF') vi.mocked(window.inC.pdf.save).mockResolvedValueOnce({ fileName: 'printed.pdf', filePath: '/fixture/printed.pdf' })
  else vi.mocked(window.inC.png.save).mockResolvedValueOnce({
    fileName: 'printed.png', filePath: '/fixture/printed.png', kind: 'file', pageCount: 1
  })
  openStudioWorkspace('내보내기')
  const print = screen.getByRole('button', { name: kind === 'PDF' ? 'PDF 변환' : 'PNG 내보내기' })
  await waitFor(() => expect(print).toBeEnabled())
  fireEvent.click(print)

  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
  const message = fail ? kind + ' 출력을 완료하지 못했습니다.' : 'printed.' + kind.toLowerCase()
  await waitFor(() => expect(status).toHaveTextContent(message))
  expect(screen.getByRole('button', { name: action + ' · 처리 중' })).toHaveAttribute('aria-busy', 'true')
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
    fireEvent.click(screen.getByRole('button', { name: action }))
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
  const copyButton = screen.getByRole('button', { name: 'MusicXML 내보내기' })
  fireEvent.click(copyButton)
  await waitFor(() => expect(copy).toHaveBeenCalledTimes(1))
  if (order === 'register during copy') await startRegistration()
  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
  const pending = () => screen.getByRole('button', { name: action + ' · 처리 중' })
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
  const add = vi.mocked(window.inC.recentMusicXml.add)
  let finishRegistration!: () => void
  add.mockImplementationOnce(() => new Promise(resolve => {
    finishRegistration = () => resolve([{ ...file, openedAt: '2026-12-17T00:00:00Z' }])
  }))
  fireEvent.click(screen.getByRole('button', { name: action }))
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))

  const midi = vi.mocked(window.inC.midi.save)
  let finishMidi!: () => void
  midi.mockImplementationOnce(() => new Promise((resolve, reject) => {
    finishMidi = order === 'MIDI failure'
      ? () => reject(new Error('MIDI destination is a directory'))
      : () => resolve({ fileName: 'score.mid' })
  }))
  openStudioWorkspace('내보내기')
  fireEvent.click(screen.getByRole('button', { name: 'MIDI 내보내기' }))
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
    expect(screen.getByRole('button', { name: action + ' · 처리 중' })).toHaveAttribute('aria-busy', 'true')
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
  const add = vi.mocked(window.inC.recentMusicXml.add)
  let finishRegistration!: () => void
  add.mockImplementationOnce(() => new Promise(resolve => {
    finishRegistration = () => resolve([{ ...file, openedAt: '2026-12-17T00:00:00Z' }])
  }))
  fireEvent.click(screen.getByRole('button', { name: action }))
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))
  let finishMidi!: () => void
  const midi = vi.mocked(window.inC.midi.save)
  midi.mockImplementationOnce(() => new Promise(resolve => {
    finishMidi = () => resolve({ fileName: 'score.mid' })
  }))
  openStudioWorkspace('내보내기')
  fireEvent.click(screen.getByRole('button', { name: 'MIDI 내보내기' }))
  await waitFor(() => expect(midi).toHaveBeenCalledTimes(1))
  fireEvent.click(screen.getByRole('button', { name: note.id + ' 선택' }))
  fireEvent.keyDown(window, { key: 'ArrowUp', code: 'ArrowUp' })
  expect(playbackMockState.lastScore).toEqual(score)
  expect(screen.getByRole('status', { name: '편집 및 파일 상태' })).toHaveTextContent('선택한 음표 또는 화음을 이동할 수 없습니다.')
  expect(screen.getByRole('button', { name: action + ' · 처리 중' })).toHaveAttribute('aria-busy', 'true')
  await act(async () => finishRegistration())
  await act(async () => finishMidi())
  await screen.findByText('저장한 파일을 최근 악보에 등록했습니다.')
  expect(screen.getByRole('status', { name: '편집 및 파일 상태' })).toHaveTextContent('score.mid')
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
  const button = screen.getByRole('button', { name: action })
  expect(fireEvent.keyDown(button, { key: ' ', code: 'Space' })).toBe(true)
  fireEvent.click(button)
  await screen.findByText(format === 'xml' ? /saved\.mxl의 저장 위치를 확인해 주세요/ : /saved\.chromatics이 저장 당시의 내용과 다릅니다/)
  fireEvent.click(screen.getByRole('button', { name: action }))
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
  const canvas = screen.getByLabelText('악보 캔버스')
  canvas.scrollIntoView = vi.fn()
  fireEvent.click(screen.getByRole('button', { name: '악보로 이동' }))
  const preview = screen.getByTestId('notation-preview')
  const selectedEvent = preview.getAttribute('data-selected-event-id')
  expect(canvas).toHaveFocus()
  expect(selectedEvent).toBeTruthy()
  let failRegistration!: (error: Error) => void
  vi.mocked(window.inC.recentMusicXml.repair).mockResolvedValueOnce({ files: [], archivedPath: archivePath })
  vi.mocked(window.inC.recentMusicXml.add)
    .mockImplementationOnce(() => new Promise((_, reject) => { failRegistration = reject }))
  const button = screen.getByRole('button', { name: action })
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
  fireEvent.click(screen.getByRole('button', { name: action }))
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))

  const noteFilter = deletion === 'notes' || deletion === 'filtered out notes'
  fireEvent.click(screen.getByRole('combobox', { name: noteFilter ? '선택 필터' : '표기 필터' }))
  fireEvent.click(screen.getByRole('option', { name: noteFilter
    ? deletion === 'notes' ? '음표만' : '쉼표만' : '연습표' }))
  const expected = structuredClone(source)
  if (noteFilter) {
    const voice = measures[1].voices[0]
    fireEvent.click(screen.getByRole('button', { name: voice.events[0].id + ' 선택' }))
    fireEvent.click(screen.getByRole('button', { name: voice.events[1].id + ' 선택' }), { shiftKey: true })
    if (deletion === 'notes') expected.parts[0].staves[0].measures[1].voices[0].events =
      voice.events.map(({ id, position, duration }) => ({ type: 'rest', id, position, duration }))
  } else if (deletion === 'wrong target') {
    fireEvent.click(screen.getByRole('button', { name: measures[0].voices[0].events[0].id + ' 선택' }))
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
  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
  expect(status).toHaveTextContent(message)
  expect(screen.getByRole('button', { name: new RegExp(action) })).toHaveAttribute('aria-busy', 'true')
  await act(async () => finishRegistration([entry]))
  expect(status).toHaveTextContent('저장한 파일을 최근 악보에 등록했습니다.')
  expect(status).toHaveTextContent(message)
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
  const button = screen.getByRole('button', { name: action })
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
  const button = screen.getByRole('button', { name: action })
  if (timing === 'during') fireEvent.click(button)
  fireEvent.keyDown(window, { key: 'ArrowUp', code: 'ArrowUp' })
  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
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
  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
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
  const registration = screen.getByRole('button', { name: action })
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
  fireEvent.click(screen.getByRole('button', { name: action }))
  openStudioWorkspace('파일')
  fireEvent.click(screen.getByRole('button', { name: 'MusicXML 가져오기' }))
  await waitFor(() => expect(playbackMockState.lastScore?.title).toBe(other.title))
  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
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
  fireEvent.click(screen.getByRole('button', { name: action }))
  await waitFor(() => expect(window.inC.recentMusicXml.add).toHaveBeenCalledWith(registration))
  openStudioWorkspace('파일')
  await act(async () => fireEvent.click(screen.getByRole('button', { name: format === 'native' ? '프로젝트 열기' : 'MusicXML 가져오기' })))
  expect(open).toHaveBeenCalledTimes(1)

  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
  const warning = format === 'native' ? '프로젝트를 열지 못했습니다.' : 'MusicXML을 가져오지 못했습니다.'
  expect(screen.getByRole('button', { name: new RegExp(action) })).toHaveAttribute('aria-busy', 'true')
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
  fireEvent.click(screen.getByRole('button', { name: action }))
  await waitFor(() => expect(window.inC.recentMusicXml.add).toHaveBeenCalledWith(registration))
  openStudioWorkspace('파일')
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '프로젝트 다른 이름으로 저장' })))
  expect(save).toHaveBeenCalledTimes(2)
  await act(async () => finishRegistration([entry]))
  expect(screen.getByRole('status', { name: '편집 및 파일 상태' })).toHaveTextContent('저장한 파일을 최근 악보에 등록했습니다.')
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
  fireEvent.click(screen.getByRole('button', { name: action }))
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

  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
  expect(status).toHaveTextContent('미확정 입력을 확정하거나 취소한 뒤')
  expect(screen.getByRole('button', { name: new RegExp(action) })).toHaveAttribute('aria-busy', 'true')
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
    fireEvent.click(screen.getByRole('button', { name: action }))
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
  fireEvent.click(screen.getByRole('button', { name: action }))
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))
  if (registrationState === 'complete') await screen.findByText(completeMessage)
  if (registrationState === 'retry') await screen.findByText('저장한 파일을 최근 악보에 등록하지 못했습니다. 다시 시도해 주세요.')

  const label = '코드 심벌 G7/B 속성 열기'
  const symbol = screen.getByRole('button', { name: label })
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
  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
  expect(status).toHaveTextContent(/선택한 코드 심벌.+지웠습니다/)
  if (registrationState === 'pending') {
    expect(screen.getByRole('button', { name: new RegExp(action) })).toHaveAttribute('aria-busy', 'true')
    await act(async () => finishRegistration([entry]))
  }
  if (registrationState === 'retry') {
    expect(screen.getByRole('button', { name: action })).toBeEnabled()
  } else expect(status).toHaveTextContent(completeMessage)

  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(source)
  expect(screen.getByRole('button', { name: label })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.keyDown(window, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
  expect(playbackMockState.lastScore).toEqual(removed)
  if (registrationState === 'retry') {
    fireEvent.click(screen.getByRole('button', { name: action }))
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
  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
  const add = vi.mocked(window.inC.recentMusicXml.add)
  let finishRegistration!: (entries: typeof recent[]) => void
  vi.mocked(window.inC.recentMusicXml.repair).mockResolvedValueOnce({ files: [], archivedPath: archivePath })
  if (registrationState === 'pending') add.mockImplementationOnce(() => new Promise(resolve => { finishRegistration = resolve }))
  if (registrationState === 'retry') add.mockRejectedValueOnce(new Error('Recent list write failed'))
  fireEvent.click(screen.getByRole('button', { name: action }))
  await waitFor(() => expect(add).toHaveBeenCalledWith(registration))
  if (registrationState === 'complete') await screen.findByText(complete)
  if (registrationState === 'retry') await screen.findByText(new RegExp(retry))

  const eventKey = (letter: string, shiftKey = false) =>
    fireEvent.keyDown(window, { key: letter, code: 'Key' + letter.toUpperCase(), ctrlKey: true, shiftKey })
  const select = (id: string, shiftKey = false) =>
    fireEvent.click(screen.getByRole('button', { name: id + ' 선택' }), { shiftKey })
  const pair = (index: number) => {
    select(staff.measures[index].voices[0].events[0].id)
    select(staff.measures[index].voices[0].events[1].id, true)
  }
  const playbackEvents = (index: number) => playbackMockState.lastScore!.parts[0].staves[0].measures[index].voices[0].events
  const showRegistration = () => {
    if (registrationState === 'complete') expect(status).toHaveTextContent(complete)
    else {
      expect(screen.getByRole('button', { name: new RegExp(action) }))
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
    fireEvent.click(screen.getByRole('button', { name: action }))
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
