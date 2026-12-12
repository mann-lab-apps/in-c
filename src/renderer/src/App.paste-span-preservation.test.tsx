// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { TICKS_PER_QUARTER as T, createMeasure, createNote, createPart, createScore, createStaff, createTimePosition, createVoice } from '../../score-core'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../../project/schema'
import { createPracticeLoopFixture } from '../../testing/practice-loop-fixture'
import { parseMusicXml, serializeMusicXml, serializeMusicXmlWithReport } from '../../musicxml'
import { serializeMidi } from './midi/serialize-midi'
import { createPlaybackTimeline } from './playback/timeline'
import { openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'

vi.mock('../../musicxml', async importOriginal => {
  const actual = await importOriginal<typeof import('../../musicxml')>()
  return { ...actual, serializeMusicXmlWithReport: vi.fn(actual.serializeMusicXmlWithReport) }
})

registerAppTestHooks()
const spanPasteReason = '구간 기호의 연결 위치를 보호하기 위해 붙여넣을 수 없습니다. 연결된 끝점이 없는 대상 범위를 선택해 주세요.'
const octavePasteReason = '기존 옥타브 표시를 유지하려면 양끝을 포함하고, 새 음표의 시작 위치와 마지막 음의 끝 박을 맞춰 주세요.'
const copyReason = '슬러와 헤어핀은 같은 보표·성부에서 양쪽 끝을 모두 선택해 주세요. 다른 구간 기호의 끝점은 범위에서 제외해 주세요.'

it.each(['slur', 'hairpin', 'octave'] as const)('studio.paste-span-preservation keeps Native valid for %s', async kind => {
  const score = createScore({ parts: [createPart({ staves: [createStaff({ measures: [createMeasure({ voices: [createVoice({ events:
    (['C', 'D', 'E', 'F'] as const).map((step, i) => createNote({ id: `n${i}`, position: createTimePosition(i * T), pitch: { step, octave: 4 } }))
  })] })] })] })] })
  if (kind === 'slur') score.slurs = [{ id: 'affected', startEventId: 'n2', endEventId: 'n3', engraving: { offsetY: 0, height: 4 } }, { id: 'neighbor', startEventId: 'n0', endEventId: 'n1', engraving: { offsetY: -2 } }]
  if (kind === 'hairpin') score.hairpins = [{ id: 'keep', startEventId: 'n2', endEventId: 'n3', type: 'crescendo', engraving: { offsetY: 0, height: 4 } }]
  if (kind === 'octave') score.octaveShifts = [{ id: 'keep', type: '8va', startEventId: 'n2', endEventId: 'n3' }]
  const project = createNativeProject(score)
  window.history.replaceState({}, '', '/?fixture=release-test')
  vi.mocked(window.inC.project.open).mockResolvedValueOnce({ filePath: '/fixture/paste-span.chromatics', fileName: 'paste-span.chromatics', contents: encodeNativeProject(project) })
  vi.mocked(window.inC.project.save).mockResolvedValue({ filePath: '/fixture/paste-span-saved.chromatics', fileName: 'paste-span-saved.chromatics' })
  const { App } = await import('./App'); render(<App />); openStudioWorkspace('파일')
  fireEvent.click(screen.getByRole('button', { name: '프로젝트 열기' })); await waitFor(() => expect(playbackMockState.lastScore).toEqual(score))
  fireEvent.click(screen.getByRole('button', { name: 'n0 선택' })); fireEvent.keyDown(window, { key: 'c', code: 'KeyC', ctrlKey: true })
  fireEvent.click(screen.getByRole('button', { name: 'n2 선택' }))
  openStudioWorkspace('파일')
  const pasteLabel = kind === 'slur' ? '선택 범위에 붙여넣기 · 슬러 1개 제거' : '선택 범위에 붙여넣기'
  const paste = screen.getByRole('button', { name: pasteLabel })
  if (kind === 'slur') {
    expect(paste).toBeEnabled()
    expect(paste).toHaveTextContent('슬러 1개 제거')
    expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
  }
  else expect(paste).toHaveAccessibleDescription(kind === 'octave' ? octavePasteReason : spanPasteReason)
  fireEvent.keyDown(window, { key: 'v', code: 'KeyV', ctrlKey: true })
  if (kind === 'slur') {
    expect(playbackMockState.lastScore!.slurs).toEqual([score.slurs![1]])
    const inserted = playbackMockState.lastScore!.parts[0].staves[0].measures[0].voices[0].events[2]
    expect(inserted).toMatchObject({ pitch: { step: 'C', octave: 4 } })
    expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-id', inserted.id)
    expect(document.querySelector('.studio-status__result')).toHaveTextContent('슬러 1개를 제거했습니다.')
    expect(document.querySelector('.editor-status')).toHaveTextContent('1회 수정')
  } else {
    expect(playbackMockState.lastScore).toEqual(score)
    expect(document.querySelector('.studio-status__result')).toHaveTextContent(kind === 'octave' ? octavePasteReason : spanPasteReason)
    expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
  }
  expect(() => createNativeProject(playbackMockState.lastScore!)).not.toThrow()
  const completed = structuredClone(playbackMockState.lastScore!)
  openStudioWorkspace('파일'); await act(async () => fireEvent.click(screen.getByRole('button', { name: '프로젝트 저장' })))
  expect(window.inC.project.save).toHaveBeenCalledOnce()
  expect(decodeNativeProject(vi.mocked(window.inC.project.save).mock.calls[0]![0].contents).score).toEqual(completed)
  if (kind === 'slur') { fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true }); expect(playbackMockState.lastScore).toEqual(score) }
})

it.each(['event', 'time'] as const)('reports preserving a slur and a hairpin, copying a %s hairpin and removing a partial slur', async end => {
  const score = createPracticeLoopFixture()
  const source = { id: 'copied-hairpin', type: 'crescendo' as const, startEventId: 'upper-note-0' }
  const destination = { id: 'destination-hairpin', type: 'diminuendo' as const, startEventId: 'lower-note-4',
    ...(end === 'event'
      ? { endTime: { measureId: 'lower-bar-1', voiceId: 'lower-voice', tick: 2 * T } }
      : { endEventId: 'lower-note-5', endAnchor: 'onset' as const }) }
  score.hairpins = [end === 'time'
    ? { ...source, endTime: { measureId: 'upper-bar-0', voiceId: 'upper-voice', tick: 1.5 * T } }
    : { ...source, endEventId: 'upper-note-1', endAnchor: 'release' }, destination]
  score.slurs = [
    { id: 'first', startEventId: 'lower-note-4', endEventId: 'lower-note-5' },
    { id: 'second', startEventId: 'lower-note-5', endEventId: 'lower-note-6' },
    { id: 'neighbor', startEventId: 'lower-note-6', endEventId: 'lower-note-7' }
  ]
  const project = createNativeProject(score)
  window.history.replaceState({}, '', '/?fixture=release-test')
  vi.mocked(window.inC.project.open).mockResolvedValueOnce({
    filePath: '/fixture/paste-slurs-with-hairpin.chromatics',
    fileName: 'paste-slurs-with-hairpin.chromatics',
    contents: encodeNativeProject(project)
  })
  const { App } = await import('./App')
  render(<App />)
  openStudioWorkspace('파일')
  fireEvent.click(screen.getByRole('button', { name: '프로젝트 열기' }))
  await screen.findByText('paste-slurs-with-hairpin.chromatics을 열었습니다.')
  const select = (id: string, shiftKey = false) =>
    fireEvent.click(within(screen.getByTestId('notation-preview')).getByRole('button', { name: `${id} 선택` }), { shiftKey })
  const shortcut = (key: string, shiftKey = false) =>
    fireEvent.keyDown(window, { key, code: `Key${key.toUpperCase()}`, ctrlKey: true, shiftKey })
  select('upper-note-0'); select('upper-note-1', true); shortcut('c')
  select('lower-note-4'); select('lower-note-5', true)
  openStudioWorkspace('파일')
  expect(screen.getByRole('button', { name: '선택 범위에 붙여넣기 · 슬러 1개 제거 · 기존 슬러 1개 연결 유지 · 기존 헤어핀 1개 연결 유지 · 헤어핀 1개 추가' })).toBeEnabled()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('헤어핀 1개를 함께 복사했습니다.')
  select('upper-note-0'); select('upper-note-1', true)
  openStudioWorkspace('파일')
  expect(screen.getByRole('button', { name: '선택 범위에 붙여넣기' })).toHaveAccessibleDescription(spanPasteReason)
  shortcut('v')
  expect(playbackMockState.lastScore).toEqual(project.score)
  select('lower-note-8'); select('lower-note-9', true)
  openStudioWorkspace('파일')
  expect(screen.getByRole('button', { name: '선택 범위에 붙여넣기 · 헤어핀 1개 추가' })).toBeEnabled()
  expect(playbackMockState.lastScore).toEqual(project.score)

  select('lower-note-4'); select('lower-note-5', true); shortcut('v')
  const pasted = structuredClone(playbackMockState.lastScore!)
  const notes = pasted.parts[1].staves[0].measures[1].voices[0].events
  expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-id', notes[0].id)
  expect(document.querySelector('.studio-status__result')).toHaveTextContent(
    '슬러 1개를 제거했습니다. 기존 슬러 1개의 연결을 유지했습니다. 기존 헤어핀 1개의 연결을 유지했습니다. 헤어핀 1개를 추가했습니다.')
  expect(pasted.slurs).toEqual([
    { ...score.slurs[0], startEventId: notes[0].id, endEventId: notes[1].id },
    score.slurs[2]
  ])
  expect(pasted.hairpins).toHaveLength(3)
  expect(pasted.hairpins![1]).toEqual({
    ...destination, startEventId: notes[0].id, ...('endTime' in destination ? {} : { endEventId: notes[1].id })
  })
  expect(pasted.hairpins![2]).toMatchObject(end === 'time'
    ? { startEventId: notes[0].id, endTime: { measureId: 'lower-bar-1', voiceId: 'lower-voice', tick: 1.5 * T } }
    : { startEventId: notes[0].id, endEventId: notes[1].id, endAnchor: 'release' })
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(project.score)
  shortcut('z', true)
  expect(playbackMockState.lastScore).toEqual(pasted)

  select(notes[0].id); select(notes[1].id, true)
  openStudioWorkspace('파일')
  expect(screen.getByRole('button', { name: '선택 범위에 붙여넣기 · 기존 슬러 1개 연결 유지 · 기존 헤어핀 2개 연결 유지 · 같은 헤어핀 1개 재사용' }))
    .toBeEnabled()
  shortcut('v')
  const repeated = playbackMockState.lastScore!
  expect(repeated.slurs?.map(span => span.id)).toEqual(pasted.slurs?.map(span => span.id))
  expect(repeated.hairpins?.map(span => span.id)).toEqual(pasted.hairpins?.map(span => span.id))
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('같은 헤어핀 1개를 재사용했습니다.')
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent('추가했습니다')
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(pasted)

  select('upper-note-0'); shortcut('c')
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('1개 이벤트를 복사했습니다.')
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent('헤어핀')
  select('lower-note-8')
  openStudioWorkspace('파일')
  expect(screen.getByRole('button', { name: '선택 범위에 붙여넣기' })).toBeEnabled()
  shortcut('v')
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent('헤어핀')
  expect(playbackMockState.lastScore!.hairpins).toEqual(pasted.hairpins)
})

it.each([
  ['paste', 'hairpin', spanPasteReason], ['paste', 'slur', spanPasteReason], ['paste', 'octave', octavePasteReason],
  ['copy', 'hairpin', copyReason], ['copy', 'slur', copyReason]
] as const)('explains a multi-measure %s blocked by a %s and keeps the clipboard', async (action, kind, reason) => {
  const score = createPracticeLoopFixture()
  const endpoints = { id: 'protected', startEventId: 'lower-note-2', endEventId: 'lower-note-8' }
  if (kind === 'hairpin') score.hairpins = [{ ...endpoints, type: 'crescendo' }]
  if (kind === 'slur') score.slurs = [endpoints]
  if (kind === 'octave') score.octaveShifts = [{ ...endpoints, type: '8va' }]
  window.history.replaceState({}, '', '/?fixture=release-test')
  vi.mocked(window.inC.project.open).mockResolvedValueOnce({
    filePath: '/fixture/span-bars.chromatics', fileName: 'span-bars.chromatics', contents: encodeNativeProject(createNativeProject(score))
  })
  const { App } = await import('./App')
  render(<App />)
  openStudioWorkspace('파일')
  fireEvent.click(screen.getByRole('button', { name: '프로젝트 열기' }))
  await screen.findByText('span-bars.chromatics을 열었습니다.')
  const original = structuredClone(playbackMockState.lastScore)
  const select = (id: string, shiftKey = false) =>
    fireEvent.click(within(screen.getByTestId('notation-preview')).getByRole('button', { name: `${id} 선택` }), { shiftKey })
  const shortcut = (key: string) => fireEvent.keyDown(window, { key, code: `Key${key.toUpperCase()}`, ctrlKey: true })
  select('upper-note-0')
  if (action === 'paste') select('upper-note-7', true)
  shortcut('c')
  select('lower-note-0')
  if (kind !== 'octave') select('lower-note-7', true)
  openStudioWorkspace('파일')
  const button = screen.getByRole('button', { name: action === 'copy' ? '선택 범위 복사' : '선택 범위에 붙여넣기' })
  expect(button).toHaveAttribute('aria-disabled', 'true')
  expect(button).toHaveAccessibleDescription(reason)
  shortcut(action === 'copy' ? 'c' : 'v')
  expect(document.querySelector('.studio-status__result')).toHaveTextContent(reason)
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
  expect(playbackMockState.lastScore).toEqual(original)

  select(action === 'copy' ? 'lower-note-4' : 'upper-note-4')
  shortcut('v')
  expect(document.querySelector('.editor-status')).toHaveTextContent('1회 수정')
  expect(playbackMockState.lastScore!.hairpins).toEqual(original!.hairpins)
  expect(playbackMockState.lastScore!.slurs).toEqual(original!.slurs)
  expect(playbackMockState.lastScore!.octaveShifts).toEqual(original!.octaveShifts)
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(original)
})

it.each(['independent', 'overlapping'] as const)('checks playback before accepting a changed MusicXML hairpin order for %s spans', async shape => {
  const score = createPracticeLoopFixture()
  score.hairpins = [
    { id: 'first', type: 'crescendo', startEventId: shape === 'overlapping' ? 'upper-note-0' : 'upper-note-4',
      endEventId: 'upper-note-5', endAnchor: 'onset' },
    { id: 'second', type: 'diminuendo', startEventId: 'upper-note-1', endEventId: 'upper-note-2', endAnchor: 'onset' }
  ]
  const project = createNativeProject(score)
  const exported = parseMusicXml(serializeMusicXml(project.score))
  expect(exported.hairpins?.map(span => span.type)).toEqual(['diminuendo', 'crescendo'])
  const unchanged = shape === 'independent'
  const velocities = (value: typeof score) => createPlaybackTimeline(value).events.map(event =>
    [event.velocityStart, event.velocityEnd, event.velocityStartBeat, event.velocityEndBeat, event.sampleHairpinVelocity])
  expect(JSON.stringify(velocities(exported)) === JSON.stringify(velocities(project.score))).toBe(unchanged)

  window.history.replaceState({}, '', '/?fixture=release-test')
  vi.mocked(window.inC.project.open).mockResolvedValueOnce({
    filePath: '/fixture/hairpin-order.chromatics', fileName: 'hairpin-order.chromatics', contents: encodeNativeProject(project)
  })
  vi.mocked(window.inC.musicXml.save).mockResolvedValue({ filePath: '/fixture/hairpin-order.musicxml', fileName: 'hairpin-order.musicxml' })
  const { App } = await import('./App')
  render(<App />)
  openStudioWorkspace('파일')
  fireEvent.click(screen.getByRole('button', { name: '프로젝트 열기' }))
  await screen.findByText('hairpin-order.chromatics을 열었습니다.')
  fireEvent.click(screen.getByRole('button', { name: 'MusicXML로 저장' }))
  if (unchanged) {
    await waitFor(() => expect(window.inC.musicXml.save).toHaveBeenCalledOnce())
    const saved = parseMusicXml(vi.mocked(window.inC.musicXml.save).mock.calls[0]![0].contents)
    expect(serializeMidi(saved)).toEqual(serializeMidi(project.score))
  } else {
    await screen.findByText(/헤어핀 정보가 MusicXML에서 달라질 수 있어 파일을 쓰지 않았습니다/)
    expect(window.inC.musicXml.save).not.toHaveBeenCalled()
  }
})

it.each(['independent', 'overlapping', 'removed'] as const)('checks MusicXML save with %s octave shifts', async shape => {
  const score = createPracticeLoopFixture()
  score.octaveShifts = [
    { id: 'ends-later', type: '8va', startEventId: shape === 'overlapping' ? 'upper-note-0' : 'upper-note-4',
      endEventId: 'upper-note-5' },
    { id: 'ends-earlier', type: '8vb', startEventId: 'upper-note-1', endEventId: 'upper-note-2' }
  ]
  const project = createNativeProject(score)
  const reopened = parseMusicXml(serializeMusicXml(project.score))
  expect(reopened.octaveShifts?.map(span => span.type)).toEqual(['8vb', '8va'])
  expect(serializeMidi(reopened)).toEqual(serializeMidi(project.score))

  window.history.replaceState({}, '', '/?fixture=release-test')
  vi.mocked(window.inC.project.open).mockResolvedValueOnce({
    filePath: '/fixture/octave-order.chromatics', fileName: 'octave-order.chromatics', contents: encodeNativeProject(project)
  })
  vi.mocked(window.inC.musicXml.save).mockResolvedValue({ filePath: '/fixture/octave-order.musicxml', fileName: 'octave-order.musicxml' })
  const { App } = await import('./App')
  render(<App />)
  openStudioWorkspace('파일')
  fireEvent.click(screen.getByRole('button', { name: '프로젝트 열기' }))
  await screen.findByText('octave-order.chromatics을 열었습니다.')
  if (shape === 'removed') {
    vi.mocked(serializeMusicXmlWithReport).mockImplementationOnce(input => ({
      contents: serializeMusicXml({ ...input, octaveShifts: input.octaveShifts?.slice(1) }),
      report: { warnings: [] }
    }))
  }
  fireEvent.click(screen.getByRole('button', { name: 'MusicXML로 저장' }))
  if (shape === 'removed') {
    await screen.findByText(/옥타브 선 정보가 MusicXML에서 달라질 수 있어 파일을 쓰지 않았습니다/)
    expect(window.inC.musicXml.save).not.toHaveBeenCalled()
    expect(playbackMockState.lastScore).toEqual(project.score)
    return
  }
  await waitFor(() => expect(window.inC.musicXml.save).toHaveBeenCalledOnce())
  const saved = parseMusicXml(vi.mocked(window.inC.musicXml.save).mock.calls[0]![0].contents)
  expect(saved.octaveShifts?.map(span => span.type)).toEqual(['8vb', '8va'])
  expect(serializeMidi(saved)).toEqual(serializeMidi(project.score))
})
