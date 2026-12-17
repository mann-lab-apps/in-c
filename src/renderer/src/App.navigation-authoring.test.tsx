// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { createMeasure, createNote, createPart, createScore, createStaff, createVoice, type Score } from '../../score-core'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../../project/schema'
import { chooseScoreView, openNotationSettings, openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'
import { App } from './App'
import { createPlaybackTimeline } from './playback/timeline'
import { serializeMidi } from './midi/serialize-midi'

registerAppTestHooks()

const segnoMark = { type: 'segno', label: 'segno', symbol: true } as const
const fineMark = { type: 'fine', display: { words: 'Fine' } } as const
const dsAlFineMark = { type: 'dalsegno', label: 'segno', display: { words: 'D.S. al Fine' } } as const

function fixture(aligned = true) {
  return createScore({ title: '반복 이동의 원본', parts: ['primary', 'secondary'].map((id, partIndex) => createPart({
    id, name: id, staves: [createStaff({ id: `${id}-staff`, measures:
      Array.from({ length: 6 }, (_, index) => createMeasure({
        id: `${id}-bar-${index+1}`, number: index+1,
        timeSignature: { beats: !aligned && partIndex === 1 && index === 2 ? 3 : 4, beatType: 4 },
        voices: [createVoice({ events: [createNote({
          id: `${id}-note-${index+1}`, pitch: { step: 'C', octave: partIndex+4 },
          duration: !aligned && partIndex === 1 && index === 2
            ? { value: 'half', dots: 1 } : { value: 'whole', dots: 0 }
        })] })]
      }))
    })]
  })) })
}

async function openScore(score: Score) {
  window.history.replaceState({}, '', '/?fixture=release-test')
  vi.mocked(window.inC.project.open).mockResolvedValueOnce({
    contents: encodeNativeProject(createNativeProject(score)),
    fileName: 'navigation.chromatics', filePath: '/fixture/navigation.chromatics'
  })
  render(<App />)
  openStudioWorkspace('파일')
  const fileTools = within(screen.getByRole('group', { name: '파일 작업' }))
  fireEvent.click(fileTools.getByRole('button', { name: '프로젝트 열기' }))
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(score))
}

function conflictingReturnRepeats() {
  const score = fixture()
  for (const [index, part] of score.parts.entries()) {
    const measures = part.staves[0].measures
    measures[1].repeat = { start: true }
    measures[2].repeat = { end: true, times: 2, afterJump: index === 0 }
  }
  score.parts[0].staves[0].measures[3].navigation = [fineMark]
  score.parts[0].staves[0].measures[5].navigation = [{ type: 'dacapo', display: { words: 'D.C. al Fine' } }]
  return score
}

it('explains conflicting return repeats before writing a structured MusicXML copy', async () => {
  const score = conflictingReturnRepeats()
  await openScore(score)
  openStudioWorkspace('내보내기')
  fireEvent.click(screen.getByRole('button', { name: 'MusicXML 내보내기' }))
  const status = within(screen.getByRole('status', { name: '편집 및 파일 상태' }))
  await status.findByText(/보표별 점프 뒤 도돌이표 지시가 서로 다릅니다/)
  expect(window.inC.musicXml.exportCopy).not.toHaveBeenCalled()
  expect(playbackMockState.lastScore).toEqual(score)
})

it('explains the unsupported return through alternate endings before writing structured MusicXML', async () => {
  const score = conflictingReturnRepeats()
  for (const part of score.parts) {
    const measures = part.staves[0].measures
    measures[2].repeat = { end: true, times: 2, afterJump: true }
    measures[2].volta = { number: 1, start: true, end: true }
    measures[3].volta = { number: 2, start: true, end: true }
  }
  await openScore(score)
  openStudioWorkspace('내보내기')
  fireEvent.click(screen.getByRole('button', { name: 'MusicXML 내보내기' }))
  const status = within(screen.getByRole('status', { name: '편집 및 파일 상태' }))
  await status.findByText(/점프와 볼타가 결합된 경로를 확정할 수 없습니다/)
  expect(window.inC.musicXml.exportCopy).not.toHaveBeenCalled()
  expect(playbackMockState.lastScore).toEqual(score)
})

it.each(['score', 'part'] as const)('reports the unperformed return jump when exporting %s MIDI', async view => {
  const score = conflictingReturnRepeats()
  await openScore(score)
  const expected = structuredClone(score)
  for (const part of expected.parts) {
    for (const measure of part.staves[0].measures) delete measure.navigation
  }
  if (view === 'part') {
    openStudioWorkspace('악보')
    chooseScoreView('악보 보기', 'part')
    chooseScoreView('파트보 선택', 'secondary')
    expected.parts = [expected.parts[1]]
  }
  vi.mocked(window.inC.midi.save).mockResolvedValueOnce({ fileName: 'jump.mid' })
  openStudioWorkspace('내보내기')
  fireEvent.click(screen.getByRole('button', { name: 'MIDI 내보내기' }))
  await waitFor(() => expect(window.inC.midi.save).toHaveBeenCalledOnce())
  expect(vi.mocked(window.inC.midi.save).mock.calls[0][0].contents).toEqual(Array.from(serializeMidi(expected)))
  const report = within(await screen.findByRole('region', { name: 'MIDI 경고 상세' }))
  expect(report.getByText(/일반 도돌이표를 적용한 연주/)).toHaveTextContent('보표별 점프 뒤 도돌이표 지시가 서로 다릅니다')
  expect(playbackMockState.lastScore).toEqual(score)
})

it('explains why an unaligned score cannot preserve its return jump across exports', async () => {
  const score = conflictingReturnRepeats()
  const first = score.parts[0].staves[0].measures[2]
  const second = score.parts[1].staves[0].measures[2]
  second.repeat = { ...first.repeat }
  second.timeSignature = { beats: 3, beatType: 4 }
  second.voices[0].events[0].duration = { value: 'half', dots: 1 }
  await openScore(score)
  openStudioWorkspace('내보내기')
  const status = within(screen.getByRole('status', { name: '편집 및 파일 상태' }))
  fireEvent.click(screen.getByRole('button', { name: 'MusicXML 내보내기' }))
  await status.findByText(/보표의 마디 수나 길이가 달라 재생 이동 지시를 적용할 수 없습니다/)
  expect(window.inC.musicXml.exportCopy).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '반복 펼치기 MusicXML 내보내기' }))
  await status.findByText(/반복을 펼칠 수 없습니다.*프로젝트로 원본을 보관/)
  expect(window.inC.musicXml.exportCopy).not.toHaveBeenCalled()
  vi.mocked(window.inC.midi.save).mockResolvedValueOnce({ fileName: 'unaligned.mid' })
  fireEvent.click(screen.getByRole('button', { name: 'MIDI 내보내기' }))
  const report = within(await screen.findByRole('region', { name: 'MIDI 경고 상세' }))
  expect(report.getByText(/일반 도돌이표를 적용한 연주/)).toHaveTextContent('보표의 마디 수나 길이가 달라 재생 이동 지시를 적용할 수 없습니다')
  expect(playbackMockState.lastScore).toEqual(score)
})

function openEditor(bar: number) {
  const score = within(screen.getByTestId('notation-preview'))
  fireEvent.click(score.getByRole('button', { name: `primary-note-${bar} 선택` }))
  openNotationSettings('repeat')
  const region = within(screen.getByRole('region', { name: '반복과 볼타' }))
  fireEvent.click(region.getByText('반복 이동', { selector: 'summary' }))
  return within(region.getByRole('group', { name: '이동 표지 편집' }))
}

function select(scope: ReturnType<typeof within>, field: string, option: string | RegExp) {
  fireEvent.click(scope.getByRole('combobox', { name: field }))
  fireEvent.click(within(scope.getByRole('listbox', { name: field })).getByRole('option', { name: option }))
}

it.each([
  { bar: 2, kind: '세뇨', mark: segnoMark },
  { bar: 4, kind: 'Fine', mark: fineMark }
])('authors the $kind destination through the navigation editor', async ({ bar, kind, mark }) => {
  const original = fixture()
  await openScore(original)
  const editor = openEditor(bar)
  select(editor, '이동 표지 종류', kind)
  fireEvent.click(editor.getByRole('button', { name: '이동 표지 적용' }))

  const authored = playbackMockState.lastScore!
  expect(authored.parts[0].staves[0].measures[bar - 1].navigation).toEqual([mark])
  expect(authored.parts[1]).toEqual(original.parts[1])
  expect(playbackMockState.play).not.toHaveBeenCalled()
})

function dsAlFineDestinations() {
  const score = fixture()
  const measures = score.parts[0].staves[0].measures
  measures[1].navigation = [segnoMark]
  measures[3].navigation = [fineMark]
  return score
}

it('authors and saves a D.S. al Fine jump to the existing destinations', async () => {
  const original = dsAlFineDestinations()
  await openScore(original)
  const ds = openEditor(6)
  select(ds, '이동 표지 종류', 'D.S.')
  fireEvent.change(ds.getByRole('textbox', { name: '악보 문구' }), { target: { value: 'D.S. al Fine' } })
  fireEvent.click(ds.getByRole('button', { name: '이동 표지 적용' }))
  const authored = structuredClone(playbackMockState.lastScore!)
  const measures = authored.parts[0].staves[0].measures
  expect(measures[1].navigation).toEqual([segnoMark])
  expect(measures[3].navigation).toEqual([fineMark])
  expect(measures[5].navigation).toEqual([dsAlFineMark])
  expect(authored.parts[1]).toEqual(original.parts[1])
  expect(createPlaybackTimeline(authored).totalBeats).toBe(36)
  openStudioWorkspace('파일')
  const fileTools = within(screen.getByRole('group', { name: '파일 작업' }))
  fireEvent.click(fileTools.getByRole('button', { name: '프로젝트 저장' }))
  await waitFor(() => expect(window.inC.project.save).toHaveBeenCalledOnce())
  expect(decodeNativeProject(vi.mocked(window.inC.project.save).mock.calls[0][0].contents).score).toEqual(authored)
  expect(playbackMockState.play).not.toHaveBeenCalled()
})

it('removes and restores the Segno of a D.S. al Fine route with exact undo', async () => {
  const authored = dsAlFineDestinations()
  const measures = authored.parts[0].staves[0].measures
  measures[5].navigation = [dsAlFineMark]
  expect(createPlaybackTimeline(authored).totalBeats).toBe(36)
  await openScore(authored)
  const marker = openEditor(2)
  select(marker, '편집할 이동 표지', /세뇨/)
  fireEvent.click(marker.getByRole('button', { name: '이동 표지 삭제' }))
  expect(marker.getByText(/돌아갈 세뇨가 없거나/)).toBeVisible()
  expect(playbackMockState.lastScore?.parts[0].staves[0].measures[1].navigation).toBeUndefined()
  expect(createPlaybackTimeline(playbackMockState.lastScore!).totalBeats).toBe(24)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(authored)
  expect(playbackMockState.play).not.toHaveBeenCalled()
})

it('edits the original staff of an imported jump without losing its pass restriction or repeat data', async () => {
  const source = fixture()
  const [upper, lower] = source.parts.map(part => part.staves[0])
  upper.measures[1].repeat = { start: true }
  upper.measures[2].repeat = { end: true, times: 2, afterJump: false }
  upper.measures[1].navigation = [{ type: 'segno', label: 'return', symbol: true }]
  lower.measures[2].navigation = [{ type: 'dalsegno', label: 'return', passes: [2], display: { words: 'D.S.' } }]
  await openScore(source)
  const editor = openEditor(3)
  select(editor, '편집할 이동 표지', /D\.S\..*secondary/)
  fireEvent.change(editor.getByRole('textbox', { name: '악보 문구' }), { target: { value: 'D.S. subito' } })
  fireEvent.click(editor.getByRole('button', { name: '이동 표지 적용' }))
  const actual = playbackMockState.lastScore!
  expect(actual.parts[0]).toEqual(source.parts[0])
  expect(actual.parts[1].staves[0].measures[2].navigation).toEqual([
    { type: 'dalsegno', label: 'return', passes: [2], display: { words: 'D.S. subito' } }
  ])
  expect(createPlaybackTimeline(actual)).toEqual(createPlaybackTimeline(source))
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(source)
})

it('disables insertion into unaligned staffs without altering their original notes', async () => {
  const source = fixture(false)
  await openScore(source)
  const editor = openEditor(3)
  expect(editor.getByText(/보표의 마디 길이.*일치/)).toBeVisible()
  expect(editor.getByRole('button', { name: '이동 표지 적용' })).toBeDisabled()
  expect(playbackMockState.lastScore).toEqual(source)
})

it('authors both jumps of D.C. al Coda and emits distinct intact and expanded MusicXML', async () => {
  const original = fixture()
  await openScore(original)
  const coda = openEditor(4)
  select(coda, '이동 표지 종류', '코다')
  fireEvent.click(coda.getByRole('button', { name: '이동 표지 적용' }))
  const toCoda = openEditor(2)
  select(toCoda, '이동 표지 종류', 'To Coda')
  fireEvent.click(toCoda.getByRole('button', { name: '이동 표지 적용' }))
  const dc = openEditor(6)
  select(dc, '이동 표지 종류', 'D.C.')
  fireEvent.change(dc.getByRole('textbox', { name: '악보 문구' }), { target: { value: 'D.C. al Coda' } })
  fireEvent.click(dc.getByRole('button', { name: '이동 표지 적용' }))
  const score = playbackMockState.lastScore!
  expect(createPlaybackTimeline(score).totalBeats).toBe(44)
  openStudioWorkspace('내보내기')
  const exportCopy = vi.mocked(window.inC.musicXml.exportCopy)
  exportCopy.mockResolvedValue({ filePath: '/fixture/coda.musicxml', fileName: 'coda.musicxml' })
  fireEvent.click(screen.getByRole('button', { name: 'MusicXML 내보내기' }))
  await waitFor(() => expect(exportCopy.mock.calls.length, document.querySelector('.studio-status__result')?.textContent).toBe(1))
  const originalXml = exportCopy.mock.calls[0][0].contents
  expect(originalXml).toMatch(/<sound tocoda="coda"\/>/)
  expect(originalXml).toMatch(/<sound dacapo="yes"\/>/)
  expect(originalXml).toMatch(/<symbol>coda<\/symbol>/)
  const warning = /재생 이동 표지는 다른 악보 앱에서 다르게 재생될 수 있습니다/
  const report = within(await screen.findByRole('region', { name: 'MusicXML 경고 상세' }))
  expect(report.getByText(warning)).toHaveTextContent('6마디')
  expect(report.getByText(warning)).toHaveTextContent('반복 펼치기 MusicXML 사본')
  fireEvent.click(screen.getByRole('button', { name: '반복 펼치기 MusicXML 내보내기' }))
  await waitFor(() => expect(exportCopy).toHaveBeenCalledTimes(2))
  const { parseMusicXml } = await import('../../musicxml')
  const expanded = parseMusicXml(exportCopy.mock.calls[1][0].contents)
  expect(expanded.parts[0].staves[0].measures).toHaveLength(11)
  expect(expanded.parts[0].staves[0].measures.every(measure => !measure.navigation)).toBe(true)
  await waitFor(() => expect(screen.queryByText(warning)).not.toBeInTheDocument())
  expect(playbackMockState.lastScore).toEqual(score)
})

it.each(['save', 'part'] as const)('reports return-jump compatibility for structured MusicXML %s', async action => {
  const score = fixture()
  const [upper, lower] = score.parts.map(part => part.staves[0].measures)
  upper[1].navigation = [segnoMark]
  upper[2].navigation = [{ type: 'tocoda', label: 'coda' }]
  lower[4].navigation = [{ type: 'dalsegno', label: 'segno' }]
  lower[5].navigation = [{ type: 'coda', label: 'coda' }]
  await openScore(score)
  const written = { filePath: '/fixture/coda.musicxml', fileName: 'coda.musicxml' }
  const write = vi.mocked(action === 'save' ? window.inC.musicXml.save : window.inC.musicXml.exportCopy)
  write.mockResolvedValueOnce(written)
  if (action === 'part') {
    openStudioWorkspace('악보')
    chooseScoreView('악보 보기', 'part')
    chooseScoreView('파트보 선택', 'secondary')
    openStudioWorkspace('내보내기')
    fireEvent.click(screen.getByRole('button', { name: 'MusicXML 내보내기' }))
  } else {
    openStudioWorkspace('파일')
    fireEvent.click(screen.getByRole('button', { name: 'MusicXML로 저장' }))
  }
  const report = within(await screen.findByRole('region', { name: 'MusicXML 경고 상세' }))
  expect(report.getByText(/재생 이동 표지는 다른 악보 앱에서 다르게 재생될 수 있습니다/)).toHaveTextContent('5마디')
  expect(write.mock.calls[0][0].contents).toContain('dalsegno="segno"')
  expect(playbackMockState.lastScore).toEqual(score)
})

it('blocks save for a composed draft, cancels a label draft and never applies it to another measure', async () => {
  const source = fixture()
  await openScore(source)
  const editor = openEditor(2)
  const label = editor.getByRole('textbox', { name: '연결 이름' })
  label.focus()
  fireEvent.change(label, { target: { value: 'custom label' } })
  fireEvent.keyDown(label, { key: 's', code: 'KeyS', ctrlKey: true })
  expect(window.inC.project.save).not.toHaveBeenCalled()
  expect(editor.getByRole('status')).toBeVisible()
  fireEvent.keyDown(label, { key: 'Escape', code: 'Escape' })
  expect(label).toHaveValue('segno')
  fireEvent.change(label, { target: { value: 'unapplied label' } })
  const summary = screen.getByText('반복 이동', { selector: 'summary' })
  fireEvent.click(summary)
  expect(editor.queryByRole('textbox', { name: '연결 이름' })).not.toBeInTheDocument()
  fireEvent.click(summary)
  const reopened = within(screen.getByRole('group', { name: '이동 표지 편집' }))
  const freshLabel = reopened.getByRole('textbox', { name: '연결 이름' })
  expect(freshLabel).toHaveValue('segno')
  fireEvent.compositionStart(freshLabel)
  fireEvent.change(freshLabel, { target: { value: '임시' } })
  expect(reopened.getByRole('button', { name: '이동 표지 적용' })).toBeDisabled()
  fireEvent.keyDown(freshLabel, { key: 'Enter', isComposing: true, keyCode: 229 })
  expect(playbackMockState.lastScore).toEqual(source)
  const next = openEditor(3)
  expect(next.getByRole('textbox', { name: '연결 이름' })).toHaveValue('segno')
  fireEvent.click(next.getByRole('button', { name: '이동 표지 적용' }))
  expect(playbackMockState.lastScore?.parts[0].staves[0].measures[1].navigation).toBeUndefined()
  expect(playbackMockState.lastScore?.parts[0].staves[0].measures[2].navigation).toEqual([
    { type: 'segno', label: 'segno', symbol: true }
  ])
  expect(playbackMockState.play).not.toHaveBeenCalled()
})

it('retains the shared route and post-jump repeat while deleting its secondary owner', async () => {
  const source = fixture()
  const [upper, lower] = source.parts.map(part => part.staves[0])
  upper.measures[1].repeat = { start: true }
  upper.measures[2].repeat = { end: true }
  upper.measures[5].navigation = [{ type: 'dalsegno', label: 'return', display: { words: 'D.S. al Fine' } }]
  lower.measures[1].navigation = [{ type: 'segno', label: 'return', symbol: true }]
  lower.measures[2].repeat = { end: true, afterJump: true }
  lower.measures[3].navigation = [{ type: 'fine', display: { words: 'Fine' } }]

  const originalTimeline = createPlaybackTimeline(source)
  expect(originalTimeline.totalBeats).toBe(52)
  await openScore(source)
  fireEvent.click(screen.getByRole('button', { name: 'secondary-note-1 선택' }))
  openStudioWorkspace('악보')
  fireEvent.click(screen.getByRole('button', { name: '파트 삭제' }))
  const remaining = playbackMockState.lastScore!
  expect(remaining.parts.map(part => part.id)).toEqual(['primary'])
  const bars = remaining.parts[0].staves[0].measures
  expect(bars[1].navigation).toEqual(lower.measures[1].navigation)
  expect(bars[3].navigation).toEqual(lower.measures[3].navigation)
  expect(bars[2].repeat).toEqual({ end: true, afterJump: true })
  expect(createPlaybackTimeline(remaining).events).toEqual(originalTimeline.events.filter(event => event.partId === 'primary'))
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(source)
})
