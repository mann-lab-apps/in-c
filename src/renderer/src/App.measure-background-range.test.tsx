// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import {
  TICKS_PER_QUARTER as T, createDuration, createMeasure, createNote, createRest, createStaff, createTimePosition
} from '../../score-core'
import { createNativeProject, encodeNativeProject } from '../../project/schema'
import { createMultiMeasureTupletFixture } from '../../testing/multi-measure-tuplet-fixture'
import { createPracticeLoopFixture } from '../../testing/practice-loop-fixture'
import { chooseSelectionFilter, openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'
import { menuButton } from './App.edit-controls-harness'
import { getScoreCanvas } from './App.workspace-harness'

registerAppTestHooks()

const preview = () => screen.getByTestId('notation-preview')
const status = () => document.querySelector('.studio-status__result')
const background = (bar: number, shiftKey = false) => {
  fireEvent.click(within(preview()).getByRole('button', { name: new RegExp('^' + bar + '마디 선택$') }), { shiftKey })
}
const shortcut = (key: string, shiftKey = false) => {
  fireEvent.keyDown(window, { key, code: 'Key' + key.toUpperCase(), ctrlKey: true, shiftKey })
}

const jump = (key: 'ArrowLeft' | 'ArrowRight', modifier: 'ctrlKey' | 'metaKey' = 'ctrlKey') => {
  fireEvent.keyDown(getScoreCanvas(), { key, [modifier]: true, shiftKey: true })
}

const readPasteMenu = (name: string, reason?: string) => {
  fireEvent.click(menuButton('편집'))
  const menu = screen.getByRole('menu', { name: '편집' })
  const item = within(menu).getByRole('menuitem', { name })
  if (reason) {
    expect(item).toHaveAttribute('aria-disabled', 'true')
    expect(item).toHaveAccessibleDescription(reason)
  } else {
    expect(item).toBeEnabled()
    expect(item).not.toHaveAttribute('aria-disabled', 'true')
  }
  fireEvent.keyDown(menu, { key: 'Escape' })
}

async function openScore(score: ReturnType<typeof createMultiMeasureTupletFixture>) {
  vi.mocked(window.inC.project.open).mockResolvedValueOnce({
    filePath: '/fixture/whole.chromatics',
    fileName: 'whole.chromatics',
    contents: encodeNativeProject(createNativeProject(score))
  })

  window.history.replaceState({}, '', '/?fixture=release-test')
  const { App } = await import('./App')
  render(<App />)
  const menu = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
  fireEvent.click(menu.getByRole('button', { name: '파일' }))
  fireEvent.click(menu.getByRole('menuitem', { name: '프로젝트 열기' }))
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(score))
}

it('copies two complete measures from their backgrounds and pastes into one voice', async () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  const measures = score.parts[0].staves[0].measures
  await openScore(score)

  background(2)
  background(1, true)
  const sourceIds = measures.slice(0, 2).flatMap(bar => bar.voices[0].events.map(event => event.id))
  expect(preview()).toHaveAttribute('data-selected-event-ids', sourceIds.join(','))
  shortcut('c')
  expect(status()).toHaveTextContent('14개 이벤트를 복사했습니다.')

  const pasteLabel = '선택 범위에 붙여넣기 · 2마디 교체 · 슬러 1개 추가 · 헤어핀 1개 추가'
  background(3)
  readPasteMenu(pasteLabel)
  background(4, true)
  readPasteMenu(pasteLabel)
  const targetIds = measures.slice(2).flatMap(bar => bar.voices[0].events.map(event => event.id))
  expect(preview()).toHaveAttribute('data-selected-event-ids', targetIds.join(','))
  shortcut('v')
  const pasted = structuredClone(playbackMockState.lastScore!)
  const result = pasted.parts[0].staves[0].measures
  expect(result.slice(0, 2)).toEqual(measures.slice(0, 2))
  expect(result.slice(2).map(bar => bar.voices[0].events.length)).toEqual([7, 7])
  expect(result.slice(2).map(bar => bar.voices[1])).toEqual(measures.slice(2).map(bar => bar.voices[1]))
  expect(pasted.slurs).toHaveLength(2)
  expect(pasted.hairpins).toHaveLength(2)
  const pastedIds = result.slice(2).flatMap(bar => bar.voices[0].events.map(event => event.id))
  expect(preview()).toHaveAttribute('data-selected-event-ids', pastedIds.join(','))
  shortcut('v')
  expect(status()).toHaveTextContent('같은 슬러 1개를 재사용했습니다.')
  expect(status()).toHaveTextContent('같은 헤어핀 1개를 재사용했습니다.')
  const repeated = structuredClone(playbackMockState.lastScore!)
  const repeatedIds = repeated.parts[0].staves[0].measures.slice(2)
    .flatMap(bar => bar.voices[0].events.map(event => event.id))
  expect(preview()).toHaveAttribute('data-selected-event-ids', repeatedIds.join(','))
  shortcut('c')
  expect(status()).toHaveTextContent('14개 이벤트를 복사했습니다.')
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(pasted)
  expect(preview()).toHaveAttribute('data-selected-event-ids', pastedIds.join(','))
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(score)
  expect(preview()).toHaveAttribute('data-selected-event-ids', targetIds.join(','))
  shortcut('z', true)
  expect(playbackMockState.lastScore).toEqual(pasted)
  expect(preview()).toHaveAttribute('data-selected-event-ids', pastedIds.join(','))
  shortcut('z', true)
  expect(playbackMockState.lastScore).toEqual(repeated)
  expect(preview()).toHaveAttribute('data-selected-event-ids', repeatedIds.join(','))
  jump('ArrowLeft')
  expect(preview()).toHaveAttribute('data-selected-measure-id', 'target-a')
  jump('ArrowRight')
  expect(preview()).toHaveAttribute('data-selected-event-ids', repeatedIds.join(','))
})

it('keeps a second-voice range when Shift clicking another staff or crossing a missing voice', async () => {
  const score = createMultiMeasureTupletFixture()
  const part = score.parts[0]
  part.staves[0].measures[2].voices.pop()
  part.staves.push(createStaff({ id: 'second-staff', measures: [
    createMeasure({ id: 'other-a', number: 1, timeSignature: { beats: 3, beatType: 4 } }),
    createMeasure({ id: 'other-b', number: 2 }),
    createMeasure({ id: 'other-c', number: 3, timeSignature: { beats: 3, beatType: 4 } }),
    createMeasure({ id: 'other-d', number: 4 })
  ] }))
  await openScore(score)

  const canvas = within(preview())
  fireEvent.click(canvas.getByRole('button', { name: 'peer-source-a 선택' }))
  background(2, true)
  expect(preview()).toHaveAttribute('data-selected-event-ids', 'peer-source-a,peer-source-b')
  fireEvent.click(canvas.getByRole('button', { name: /보표 2 · 2마디 선택$/ }), { shiftKey: true })
  expect(preview()).toHaveAttribute('data-selected-event-ids', 'peer-source-a,peer-source-b')
  expect(status()).toHaveTextContent('같은 보표·성부에서 이어진 마디 배경을 선택해 주세요.')
  background(4, true)
  jump('ArrowRight')
  expect(preview()).toHaveAttribute('data-selected-event-ids', 'peer-source-a,peer-source-b')
  expect(playbackMockState.lastScore).toEqual(score)
  shortcut('c')
  expect(status()).toHaveTextContent('2개 이벤트를 복사했습니다.')
})

it('explains the required measure count, incompatible lengths and filtered targets before retrying', async () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  await openScore(score)
  background(1)
  background(2, true)
  shortcut('c')

  const blocked = (reason: string) => {
    readPasteMenu('선택 범위에 붙여넣기', reason)
    shortcut('v')
    expect(status()).toHaveTextContent(reason)
    expect(playbackMockState.lastScore).toEqual(score)
  }

  background(2)
  background(4, true)
  blocked('같은 보표·성부에서 복사한 2마디와 마디별 길이가 같은 범위를 선택해 주세요.')
  background(3, true)
  blocked('대상 범위의 1번째 마디 길이가 복사한 마디와 다릅니다. 마디별 길이가 같은 범위를 선택해 주세요.')

  background(3)
  background(4, true)
  openStudioWorkspace('파일')
  chooseSelectionFilter('선택 필터', 'notes')
  blocked('선택 필터가 대상 마디의 일부 음표·쉼표를 제외합니다. 선택 필터를 ‘전체’로 바꿔 다시 붙여넣어 주세요.')
  chooseSelectionFilter('선택 필터', 'notes-and-rests')
  readPasteMenu('선택 범위에 붙여넣기 · 2마디 교체 · 슬러 1개 추가 · 헤어핀 1개 추가')
  shortcut('v')
  expect(status()).toHaveTextContent('14개 이벤트를 붙여넣었습니다.')
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(score)
})

it('points to the selected duration when the first target measure itself has the right meter', async () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  const firstTarget = score.parts[0].staves[0].measures[2]
  firstTarget.voices[0].events = [
    createNote({ id: 'target-a-head', pitch: { step: 'D', octave: 4 } }),
    createRest({ id: 'target-a-short', position: createTimePosition(T), duration: createDuration('half') })
  ]
  await openScore(score)
  background(1)
  background(2, true)
  shortcut('c')

  const canvas = within(preview())
  fireEvent.click(canvas.getByRole('button', { name: 'target-a-short 선택' }))
  fireEvent.click(canvas.getByRole('button', { name: 'target-b-full-measure-rest 선택' }), { shiftKey: true })
  const reason = '대상 범위의 1번째 마디에서 선택한 길이가 복사한 길이와 다릅니다. 마디별로 같은 길이를 선택해 주세요.'
  readPasteMenu('선택 범위에 붙여넣기', reason)
  shortcut('v')
  expect(status()).toHaveTextContent(reason)
  expect(playbackMockState.lastScore).toEqual(score)
})

it('extends and shrinks whole measures from a background with either command modifier', async () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  const bars = score.parts[0].staves[0].measures
  await openScore(score)
  const ids = (start: number, end: number) => bars.slice(start, end)
    .flatMap(bar => bar.voices[0].events.map(event => event.id)).join(',')
  background(2)
  jump('ArrowRight')
  expect(preview()).toHaveAttribute('data-selected-event-ids', ids(1, 3))
  jump('ArrowRight', 'metaKey')
  expect(preview()).toHaveAttribute('data-selected-event-ids', ids(1, 4))
  jump('ArrowRight')
  expect(preview()).toHaveAttribute('data-selected-event-ids', ids(1, 4))
  jump('ArrowLeft', 'metaKey')
  expect(preview()).toHaveAttribute('data-selected-event-ids', ids(1, 3))
  jump('ArrowLeft')
  expect(preview()).toHaveAttribute('data-selected-measure-id', 'source-b')
  jump('ArrowLeft')
  expect(preview()).toHaveAttribute('data-selected-event-ids', ids(0, 2))
  expect(preview()).toHaveAttribute('data-selected-event-id', 'inner-0')
  jump('ArrowLeft', 'metaKey')
  expect(preview()).toHaveAttribute('data-selected-event-ids', ids(0, 2))
  jump('ArrowRight')
  expect(preview()).toHaveAttribute('data-selected-measure-id', 'source-b')
  expect(playbackMockState.lastScore).toEqual(score)
  shortcut('z')
  expect(preview()).toHaveAttribute('data-selected-measure-id', 'source-b')
})

it('selects the current second-voice measure from the menu and search before keyboard copying and pasting', async () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  const original = score.parts[0].staves[0].measures
  await openScore(score)

  const canvas = getScoreCanvas()
  fireEvent.click(within(preview()).getByRole('button', { name: 'peer-source-a 선택' }))
  const menus = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
  fireEvent.click(menus.getByRole('button', { name: '편집' }))
  const current = menus.getByRole('menuitem', { name: '현재 마디 선택' })
  expect(current).toBeEnabled()
  fireEvent.click(current)
  expect(preview()).toHaveAttribute('data-selected-measure-id', 'source-a')
  expect(canvas).toHaveFocus()
  expect(playbackMockState.lastScore).toEqual(score)
  jump('ArrowRight')
  expect(preview()).toHaveAttribute('data-selected-event-ids', 'peer-source-a,peer-source-b')
  shortcut('c')
  expect(status()).toHaveTextContent('2개 이벤트를 복사했습니다.')
  fireEvent.keyDown(canvas, { key: 'ArrowRight' })
  expect(preview()).toHaveAttribute('data-selected-event-id', 'peer-target-a')

  fireEvent.click(menus.getByRole('button', { name: '도구' }))
  fireEvent.click(menus.getByRole('menuitem', { name: '명령 검색' }))
  const dialog = within(screen.getByRole('dialog', { name: '명령 검색' }))
  const query = dialog.getByRole('searchbox', { name: '명령 찾기' })
  fireEvent.change(query, { target: { value: '현재 마디 선택' } })
  expect(dialog.getByRole('button', { name: '편집 · 현재 마디 선택' })).toBeEnabled()
  fireEvent.keyDown(query, { key: 'Enter' })
  await waitFor(() => expect(preview()).toHaveAttribute('data-selected-measure-id', 'target-a'))
  expect(canvas).toHaveFocus()
  expect(playbackMockState.lastScore).toEqual(score)
  jump('ArrowRight')
  expect(preview()).toHaveAttribute('data-selected-event-ids', 'peer-target-a,peer-target-b')
  shortcut('v')
  const pasted = playbackMockState.lastScore!.parts[0].staves[0].measures
  expect(pasted.slice(0, 2)).toEqual(original.slice(0, 2))
  expect(pasted.map(bar => bar.voices[0])).toEqual(original.map(bar => bar.voices[0]))
  expect(pasted.slice(2).map(bar => bar.voices[1].events[0].id)).not.toEqual(['peer-target-a', 'peer-target-b'])
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(score)
})

it('keeps the score’s lower staff when selecting a measure with the same number as the upper staff', async () => {
  const score = createPracticeLoopFixture()
  await openScore(score)
  fireEvent.click(within(preview()).getByRole('button', { name: 'lower-note-1 선택' }))
  const menus = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
  fireEvent.click(menus.getByRole('button', { name: '편집' }))
  fireEvent.click(menus.getByRole('menuitem', { name: '현재 마디 선택' }))
  expect(preview()).toHaveAttribute('data-selected-measure-id', 'lower-bar-0')
  jump('ArrowRight')
  expect(preview()).toHaveAttribute('data-selected-event-ids', Array.from({ length: 8 }, (_, i) => 'lower-note-' + i).join(','))
  shortcut('c')
  expect(status()).toHaveTextContent('8개 이벤트를 복사했습니다.')
  expect(playbackMockState.lastScore).toEqual(score)
})

it('leaves a composing chord draft intact when selecting the current measure', async () => {
  const score = createPracticeLoopFixture()
  await openScore(score)
  fireEvent.click(within(preview()).getByRole('button', { name: 'upper-note-1 선택' }))
  openStudioWorkspace('음표')
  const field = screen.getByRole('textbox', { name: '선택 요약 코드' })
  field.focus()
  fireEvent.compositionStart(field)
  fireEvent.change(field, { target: { value: 'C7' } })

  const menus = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
  const selectMeasure = () => {
    fireEvent.click(menus.getByRole('button', { name: '편집' }))
    fireEvent.click(menus.getByRole('menuitem', { name: '현재 마디 선택' }))
  }
  selectMeasure()
  expect(preview()).toHaveAttribute('data-selected-event-id', 'upper-note-1')
  expect(field).toHaveValue('C7')
  expect(status()).toHaveTextContent('미확정 입력을 확정하거나 취소한 뒤 현재 마디를 선택하세요.')
  expect(playbackMockState.lastScore).toEqual(score)

  fireEvent.compositionEnd(field)
  fireEvent.keyDown(field, { key: 'Escape' })
  selectMeasure()
  expect(preview()).toHaveAttribute('data-selected-measure-id', 'upper-bar-0')
  expect(playbackMockState.lastScore).toEqual(score)
})

it('moves two measures through keyboard cut and paste and restores both score and selection separately', async () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  const bars = (view: typeof score) => view.parts[0].staves[0].measures
  const eventIds = (view: typeof score, start: number, end: number) => bars(view).slice(start, end)
    .flatMap(bar => bar.voices[0].events.map(event => event.id)).join(',')
  await openScore(score)

  const menus = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
  const currentMeasure = () => {
    fireEvent.click(menus.getByRole('button', { name: '편집' }))
    fireEvent.click(menus.getByRole('menuitem', { name: '현재 마디 선택' }))
  }
  const canvas = getScoreCanvas()
  const move = (key: 'ArrowRight' | 'ArrowLeft') => fireEvent.keyDown(canvas, { key, ctrlKey: true })

  currentMeasure()
  expect(preview()).toHaveAttribute('data-selected-measure-id', 'source-a')
  jump('ArrowRight')
  expect(preview()).toHaveAttribute('data-selected-event-ids', eventIds(score, 0, 2))
  shortcut('x')
  const cut = structuredClone(playbackMockState.lastScore!)
  expect(status()).toHaveTextContent('14개 이벤트를 잘라냈습니다.')
  expect(status()).toHaveTextContent('슬러 1개를 클립보드에 담았습니다.')
  expect(status()).toHaveTextContent('헤어핀 1개를 클립보드에 담았습니다.')
  for (const bar of bars(cut).slice(0, 2)) {
    expect(bar.voices[0].events).toMatchObject([{ type: 'rest', fullMeasure: true }])
    expect(bar.voices[0].tuplets).toBeUndefined()
  }
  expect(cut.slurs).toEqual([])
  expect(cut.hairpins).toEqual([])
  expect(bars(cut).slice(2)).toEqual(bars(score).slice(2))
  expect(bars(cut).map(bar => bar.voices[1])).toEqual(bars(score).map(bar => bar.voices[1]))
  expect(preview()).toHaveAttribute('data-selected-event-id', 'inner-0')

  move('ArrowRight')
  move('ArrowRight')
  expect(preview()).toHaveAttribute('data-selected-event-id', 'target-a-full-measure-rest')
  currentMeasure()
  jump('ArrowRight')
  expect(preview()).toHaveAttribute('data-selected-event-ids', eventIds(score, 2, 4))
  shortcut('v')
  const pasted = structuredClone(playbackMockState.lastScore!)
  expect(status()).toHaveTextContent('14개 이벤트를 붙여넣었습니다.')
  expect(bars(pasted).slice(0, 2)).toEqual(bars(cut).slice(0, 2))
  expect(bars(pasted).map(bar => bar.voices[1])).toEqual(bars(score).map(bar => bar.voices[1]))
  expect(pasted.slurs).toHaveLength(1)
  expect(pasted.hairpins).toHaveLength(1)
  expect(preview()).toHaveAttribute('data-selected-event-ids', eventIds(pasted, 2, 4))

  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(cut)
  expect(preview()).toHaveAttribute('data-selected-event-ids', eventIds(cut, 2, 4))
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(score)
  expect(preview()).toHaveAttribute('data-selected-event-ids', eventIds(score, 0, 2))
  shortcut('z', true)
  expect(playbackMockState.lastScore).toEqual(cut)
  expect(preview()).toHaveAttribute('data-selected-event-ids', eventIds(cut, 2, 4))
  shortcut('z', true)
  expect(playbackMockState.lastScore).toEqual(pasted)
  expect(preview()).toHaveAttribute('data-selected-event-ids', eventIds(pasted, 2, 4))
})

it('keeps the prior two-measure clipboard after a filtered cut is refused', async () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  await openScore(score)
  const menus = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
  const currentMeasure = () => {
    fireEvent.click(menus.getByRole('button', { name: '편집' }))
    fireEvent.click(menus.getByRole('menuitem', { name: '현재 마디 선택' }))
  }
  currentMeasure()
  jump('ArrowRight')
  const beforeIds = preview().getAttribute('data-selected-event-ids')
  shortcut('c')
  expect(status()).toHaveTextContent('14개 이벤트를 복사했습니다.')
  openStudioWorkspace('파일')
  chooseSelectionFilter('선택 필터', 'notes')
  shortcut('x')
  expect(status()).toHaveTextContent('선택 필터가 여러 마디의 일부 음표·쉼표를 제외합니다.')
  expect(playbackMockState.lastScore).toEqual(score)
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
  chooseSelectionFilter('선택 필터', 'notes-and-rests')
  expect(preview()).toHaveAttribute('data-selected-event-ids', beforeIds)
  fireEvent.click(within(preview()).getByRole('button', { name: 'target-a-full-measure-rest 선택' }))
  currentMeasure()
  jump('ArrowRight')
  shortcut('v')
  expect(status()).toHaveTextContent('14개 이벤트를 붙여넣었습니다.')
  const pasted = playbackMockState.lastScore!
  expect(pasted.slurs).toHaveLength(2)
  expect(pasted.hairpins).toHaveLength(2)
  expect(pasted.parts[0].staves[0].measures.slice(0, 2)).toEqual(score.parts[0].staves[0].measures.slice(0, 2))
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(score)
})

it.each(['선택 음표·쉼표 잘라내기', '선택 범위에 붙여넣기'])('preserves an unfinished chord during menu %s', async label => {
  const score = createPracticeLoopFixture()
  await openScore(score)
  const notation = within(preview())
  fireEvent.click(notation.getByRole('button', { name: 'lower-note-1 선택' }))
  shortcut('c')
  fireEvent.click(notation.getByRole('button', { name: 'upper-note-1 선택' }))
  openStudioWorkspace('음표')
  const field = screen.getByRole('textbox', { name: '선택 요약 코드' })
  field.focus()
  fireEvent.compositionStart(field)
  fireEvent.change(field, { target: { value: 'C7' } })

  const menus = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
  const run = () => {
    fireEvent.click(menus.getByRole('button', { name: '편집' }))
    fireEvent.click(menus.getByRole('menuitem', { name: label }))
  }
  run()
  expect(playbackMockState.lastScore).toEqual(score)
  expect(preview()).toHaveAttribute('data-selected-event-id', 'upper-note-1')
  expect(field).toHaveValue('C7')
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
  expect(status()).toHaveTextContent('미확정 입력을 확정하거나 취소한 뒤 다시 시도해 주세요.')

  fireEvent.compositionEnd(field)
  fireEvent.keyDown(field, { key: 'Escape' })
  if (label === '선택 음표·쉼표 잘라내기') {
    shortcut('v')
    expect(playbackMockState.lastScore!.parts[0].staves[0].measures[0].voices[0].events[1])
      .toMatchObject({ type: 'note', pitch: { step: 'E' } })
    shortcut('z')
    expect(playbackMockState.lastScore).toEqual(score)
  }
  run()
  expect(playbackMockState.lastScore).not.toEqual(score)
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(score)
})

it('protects a tie entering a keyboard-selected measure run and keeps the previous clipboard', async () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  await openScore(score)
  const menus = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
  const currentMeasure = () => {
    fireEvent.click(menus.getByRole('button', { name: '편집' }))
    fireEvent.click(menus.getByRole('menuitem', { name: '현재 마디 선택' }))
  }
  currentMeasure()
  jump('ArrowRight')
  shortcut('c')
  expect(status()).toHaveTextContent('14개 이벤트를 복사했습니다.')

  fireEvent.click(within(preview()).getByRole('button', { name: 'tie-to 선택' }))
  currentMeasure()
  jump('ArrowRight')
  const selected = preview().getAttribute('data-selected-event-ids')
  fireEvent.click(menus.getByRole('button', { name: '편집' }))
  const cut = menus.getByRole('menuitem', { name: '선택 음표·쉼표 잘라내기' })
  const reason = '타이로 이어진 음을 모두 선택해 주세요.'
  expect(cut).toHaveAttribute('aria-disabled', 'true')
  expect(cut).toHaveAccessibleDescription(expect.stringContaining(reason))
  fireEvent.keyDown(screen.getByRole('menu', { name: '편집' }), { key: 'Escape' })
  shortcut('x')
  expect(status()).toHaveTextContent(reason)
  expect(preview()).toHaveAttribute('data-selected-event-ids', selected)
  expect(playbackMockState.lastScore).toEqual(score)

  fireEvent.click(within(preview()).getByRole('button', { name: 'target-a-full-measure-rest 선택' }))
  currentMeasure()
  jump('ArrowRight')
  shortcut('v')
  expect(status()).toHaveTextContent('14개 이벤트를 붙여넣었습니다.')
  expect(playbackMockState.lastScore!.parts[0].staves[0].measures.slice(0, 2)).toEqual(score.parts[0].staves[0].measures.slice(0, 2))
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(score)
})
