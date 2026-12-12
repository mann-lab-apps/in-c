// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { parseMusicXml } from '../../musicxml'
import { createNativeProject, encodeNativeProject } from '../../project/schema'
import { createScore, createNote, createRest, TICKS_PER_QUARTER as q } from '../../score-core'
import { createPlaybackTimeline } from './playback/timeline'
import { chooseScoreView, openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'

registerAppTestHooks()

async function openNestedTripletProject({ tremolo = false, secondPart = false } = {}) {
  const score = createScore()
  const voice = score.parts[0].staves[0].measures[0].voices[0]
  const outer = { actualNotes: 3, normalNotes: 2 }
  const inner = { actualNotes: 9, normalNotes: 4 }
  const children = [0, 1, 2].map(index => createRest({
    id: 'inside-' + index, position: { tick: (3 + index) * q / 9 },
    duration: { value: '16th', dots: 0, tuplet: inner }
  }))
  voice.events = [
    createRest({ id: 'entry-rest', position: { tick: 0 }, duration: { value: 'eighth', dots: 0, tuplet: outer } }),
    ...children,
    createRest({ id: 'outer-tail', position: { tick: 2*q/3 }, duration: { value: 'eighth', dots: 0, tuplet: outer } }),
    createRest({ id: 'measure-tail', position: { tick: q }, duration: { value: 'half', dots: 1 } })
  ]
  voice.tuplets = [
    { id: 'outer', ...outer, eventIds: voice.events.slice(0, -1).map(event => event.id) },
    { id: 'inner', parentId: 'outer', ...outer, eventIds: children.map(event => event.id) }
  ]
  if (tremolo) {
    voice.events[0] = createNote({
      id: 'entry-rest', position: { tick: 0 }, duration: { value: 'eighth', dots: 0, tuplet: outer },
      pitch: { step: 'C', octave: 4 }, tremolo: { type: 'single', marks: 1 }
    })
  }
  if (secondPart) {
    const regular = createScore().parts[0]
    regular.id = 'regular-part'
    regular.name = 'Regular part'
    for (const staff of regular.staves) {
      staff.id = `regular-${staff.id}`
      for (const measure of staff.measures) {
        measure.id = `regular-${measure.id}`
        for (const voice of measure.voices) {
          voice.id = `regular-${voice.id}`
          for (const event of voice.events) event.id = `regular-${event.id}`
        }
      }
    }
    score.parts.push(regular)
  }
  vi.mocked(window.inC.project.open).mockResolvedValueOnce({
    filePath: '/fixture/entry.chromatics', fileName: 'entry.chromatics',
    contents: encodeNativeProject(createNativeProject(score))
  })
  window.history.replaceState({}, '', '/?fixture=release-test')
  const { App } = await import('./App')
  render(<App />)
  openStudioWorkspace('파일')
  fireEvent.click(screen.getByRole('button', { name: '프로젝트 열기' }))
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(score))
  return score
}

it('restores the original outer rest without bringing the nested draft back after undo', async () => {
  const score = await openNestedTripletProject()
  fireEvent.click(screen.getByRole('button', { name: 'entry-rest 선택' }))
  const press = (key: string, code: string, ctrlKey = false, shiftKey = false) =>
    fireEvent.keyDown(window, { key, code, ctrlKey, shiftKey })
  const cancelButton = { name: '셋잇단음표 입력 취소, 단축키 ⌘/Ctrl+3 또는 Esc' }
  const quarterButton = within(screen.getByRole('group', { name: '음가' }))
    .getByRole('button', { name: '4분음표, 단축키 5' })
  expect(quarterButton).toBeEnabled()
  press('3', 'Digit3', true)
  expect(screen.getByRole('button', cancelButton)).toBeEnabled()
  expect(quarterButton).toBeDisabled()
  press('a', 'KeyA')
  press('Escape', 'Escape')
  expect(quarterButton).toBeEnabled()
  expect(playbackMockState.lastScore).toEqual(score)
  press('3', 'Digit3', true)
  press('a', 'KeyA')
  press('r', 'KeyR')
  expect(playbackMockState.lastScore).toEqual(score)
  press('c', 'KeyC')
  expect(quarterButton).toBeEnabled()
  const authored = playbackMockState.lastScore
  expect(authored?.parts[0].staves[0].measures[0].voices[0].tuplets).toHaveLength(3)
  press('Escape', 'Escape')
  press('z', 'KeyZ', true)
  expect(playbackMockState.lastScore).toEqual(score)
  expect(screen.queryByRole('button', cancelButton)).toBeNull()
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
  press('z', 'KeyZ', true, true)
  expect(playbackMockState.lastScore).toEqual(authored)
  expect(screen.queryByRole('button', cancelButton)).toBeNull()
})

it('reports the external nested-tuplet import limit on MusicXML save and copy', async () => {
  const score = await openNestedTripletProject()
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce({ filePath: '/fixture/nested.musicxml', fileName: 'nested.musicxml' })
  fireEvent.click(screen.getByRole('button', { name: 'MusicXML로 저장' }))
  const report = within(await screen.findByRole('region', { name: 'MusicXML 경고 상세' }))
  expect(document.querySelector('.editor-status')).toHaveTextContent('중첩 잇단음표의 교환 안내는 경고 상세를 확인하세요.')
  expect(document.querySelector('.editor-status')).not.toHaveTextContent('Studio 프로젝트(.chromatics)로 보관')
  expect(report.getByText(/1번째 파트 · 1번째 보표 · 1마디 · .*다른 앱/)).toBeVisible()
  expect(report.getByText(/Studio 프로젝트\(\.chromatics\)로 보관/)).toBeVisible()
  expect(report.getByText(/MuseScore 4\.7\.5/)).not.toBeVisible()
  fireEvent.click(report.getByRole('button', { name: '기술 정보' }))
  expect(report.getByText(/MuseScore 4\.7\.5/)).toBeVisible()
  const savedXml = save.mock.calls[0][0].contents
  expect(parseMusicXml(savedXml).parts[0].staves[0].measures[0].voices[0].tuplets).toHaveLength(2)

  const exportCopy = vi.mocked(window.inC.musicXml.exportCopy)
  exportCopy.mockResolvedValueOnce({ filePath: '/fixture/copy.mxl', fileName: 'copy.mxl' })
  openStudioWorkspace('내보내기')
  fireEvent.click(screen.getByRole('button', { name: 'MusicXML 내보내기' }))
  await waitFor(() => expect(exportCopy).toHaveBeenCalledOnce())
  expect(exportCopy.mock.calls[0][0].contents).toBe(savedXml)
  const copyReport = within(await screen.findByRole('region', { name: 'MusicXML 경고 상세' }))
  expect(copyReport.getByText('copy.mxl')).toBeVisible()
  expect(copyReport.getByText(/1번째 파트 · 1번째 보표 · 1마디 · .*다른 앱/)).toBeVisible()
  expect(playbackMockState.lastScore).toEqual(score)
})

it('exports an explicitly selected timing copy while keeping the edited score and normal export intact', async () => {
  const score = await openNestedTripletProject()
  const exported = vi.mocked(window.inC.musicXml.exportCopy)
  exported.mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ filePath: '/fixture/timing.musicxml', fileName: 'timing.musicxml' })
    .mockResolvedValueOnce({ filePath: '/fixture/structure.musicxml', fileName: 'structure.musicxml' })
  fireEvent.click(screen.getByRole('button', { name: '파일' }))
  fireEvent.click(screen.getByRole('menuitem', { name: '재생 길이 사본 설정' }))
  const timing = await screen.findByRole('button', { name: 'MusicXML 재생 길이 사본' })
  await waitFor(() => expect(timing).toHaveFocus())
  expect(exported).not.toHaveBeenCalled()
  expect(timing).toHaveAccessibleDescription(/중첩 괄호는 한 겹으로 바뀝니다/)
  fireEvent.click(timing)
  await waitFor(() => expect(timing).toBeEnabled())
  expect(exported).toHaveBeenCalledOnce()
  expect(playbackMockState.lastScore).toEqual(score)
  fireEvent.click(timing)
  await screen.findByText(/중첩 괄호를 한 겹으로 바꾼 재생 길이 사본입니다/)
  const request = exported.mock.calls[1][0]
  expect(request.suggestedName).toMatch(/-재생길이\.musicxml$/)
  const flattened = parseMusicXml(request.contents)
  expect(flattened.parts[0].staves[0].measures[0].voices[0].tuplets).toMatchObject([
    { actualNotes: 9, normalNotes: 4 }
  ])
  const beatRows = (value: typeof score) => createPlaybackTimeline(value).events
    .map(event => [event.startBeat, event.durationBeats])
  expect(beatRows(flattened)).toEqual(beatRows(score))
  expect(screen.queryByRole('region', { name: 'MusicXML 경고 상세' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'MusicXML 내보내기' }))
  await waitFor(() => expect(exported).toHaveBeenCalledTimes(3))
  const ordinary = parseMusicXml(exported.mock.calls[2][0].contents)
  expect(ordinary.parts[0].staves[0].measures[0].voices[0].tuplets).toHaveLength(2)
  expect(playbackMockState.lastScore).toEqual(score)
  expect(window.inC.musicXml.save).not.toHaveBeenCalled()
})

it('keeps the current score and skips the save picker if a single tremolo would play differently', async () => {
  const score = await openNestedTripletProject({ tremolo: true })
  openStudioWorkspace('내보내기')
  fireEvent.click(screen.getByRole('button', { name: 'MusicXML 재생 길이 사본' }))
  await screen.findByText(/트레몰로의 재생이 달라져 재생 길이 사본을 만들 수 없습니다/)
  expect(window.inC.musicXml.exportCopy).not.toHaveBeenCalled()
  expect(playbackMockState.lastScore).toEqual(score)
})

it('offers a timing copy only for a selected part containing nested tuplets', async () => {
  const score = await openNestedTripletProject({ secondPart: true })
  chooseScoreView('악보 보기', 'part')
  chooseScoreView('파트보 선택', 'regular-part')
  openStudioWorkspace('내보내기')
  const action = { name: 'MusicXML 재생 길이 사본' }
  expect(screen.queryByRole('button', action)).toBeNull()

  chooseScoreView('파트보 선택', score.parts[0].id)
  openStudioWorkspace('내보내기')
  const exported = vi.mocked(window.inC.musicXml.exportCopy)
  exported.mockResolvedValueOnce({ filePath: '/fixture/selected.mxl', fileName: 'selected.mxl' })
  fireEvent.click(screen.getByRole('button', action))
  await waitFor(() => expect(exported).toHaveBeenCalledOnce())
  const copy = parseMusicXml(exported.mock.calls[0][0].contents)
  expect(copy.parts.map(part => part.id)).toEqual([score.parts[0].id])
  expect(copy.parts[0].staves[0].measures[0].voices[0].tuplets).toHaveLength(1)
  expect(playbackMockState.lastScore).toEqual(score)
})
