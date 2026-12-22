// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { parseMusicXml } from '../../musicxml'
import { createCreditImageFixture } from '../../testing/credit-image-fixture'
import { createNativeProject, encodeNativeProject } from '../../project/schema'
import { tempoSaveDraftFixture } from '../../testing/tempo-save-draft-fixture'
import { openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'

registerAppTestHooks()

const field = () => screen.getByRole<HTMLInputElement>('spinbutton', { name: '위치별 빠르기 BPM' })
const point = () => screen.getByRole('combobox', { name: '편집할 빠르기 위치' })
const grace = () => screen.getByRole('checkbox', { name: '앞꾸밈음 발음' })
const history = (el: HTMLElement, redo = false) =>
  fireEvent.keyDown(el, { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: redo })

async function setup() {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const { App } = await import('./App')
  render(<App />)
  openStudioWorkspace('악보')
  const canvas = document.querySelector<HTMLElement>('.score-canvas')!
  canvas.scrollIntoView = vi.fn()
  fireEvent.click(grace())
  const initial = structuredClone(playbackMockState.lastScore!)
  const input = field()
  act(() => input.focus())
  fireEvent.change(input, { target: { value: '127' } })
  act(() => input.blur())
  const committed = structuredClone(playbackMockState.lastScore!)
  expect(committed.tempoEvents?.[0]?.bpm).toBe(127)
  return { initial, committed, canvas }
}

it.each(['picker', 'checkbox', 'redo'])('protects the pending BPM when %s history would replace it', async source => {
  const { initial, committed } = await setup()
  if (source === 'redo') history(grace())
  const input = field()
  act(() => input.focus())
  fireEvent.change(input, { target: { value: '999' } })
  const origin = source === 'picker' ? point() : grace()
  act(() => origin.focus())
  expect(input).toHaveAttribute('aria-invalid', 'true')
  history(origin, source === 'redo')
  expect(field()).toBe(input)
  expect(input).toHaveValue(999)
  expect(playbackMockState.lastScore).toEqual(source === 'redo' ? initial : committed)
  await waitFor(() => expect(input).toHaveFocus())
  expect(input).toHaveAccessibleDescription(/실행 취소 또는 다시 실행/)
  fireEvent.keyDown(input, { key: 'Escape' })
  history(grace(), source === 'redo')
  expect(playbackMockState.lastScore).toEqual(source === 'redo' ? committed : initial)
})

it('keeps the draft and allows independent grace history at the same position', async () => {
  await setup()
  fireEvent.click(grace())
  const input = field()
  act(() => input.focus())
  fireEvent.change(input, { target: { value: '999' } })
  act(() => grace().focus())
  history(grace())
  expect(field()).toHaveValue(999)
  expect(playbackMockState.lastScore?.gracePlayback).toBe(true)
})

async function openMarked(project = tempoSaveDraftFixture('change').project) {
  vi.mocked(window.inC.project.open).mockResolvedValueOnce({
    fileName: 'tempo.chromatics', filePath: '/test/tempo.chromatics', contents: encodeNativeProject(project)
  })
  window.history.replaceState({}, '', '/?fixture=release-test')
  const { App } = await import('./App')
  render(<App />)
  openStudioWorkspace('파일')
  fireEvent.click(screen.getByRole('button', { name: '프로젝트 열기' }))
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(project.score))
  openStudioWorkspace('악보')
  return project.score
}

it.each([false, true])('shows only the effective tempo for aligned parts and restores the previous mark (reverse=%s)', async reverse => {
  const project = createNativeProject(parseMusicXml(createCreditImageFixture('control')))
  const [first, second] = project.score.parts.map(part => part.staves[0].measures[0])
  second.number = 17
  const firstMark = { id: 'first', measureId: first.id, tick: 0, bpm: 96, beatUnit: 'quarter' as const }
  const secondMark = { id: 'second', measureId: second.id, tick: 0, bpm: 132, beatUnit: 'quarter' as const, transparent: true }
  const [prior, active] = reverse ? [secondMark, firstMark] : [firstMark, secondMark]
  project.score.tempoEvents = [prior, active]
  await openMarked(project)
  fireEvent.click(point())
  const options = screen.getAllByRole('option', { name: /BPM/ })
  expect(options).toHaveLength(1)
  expect(options[0]).toHaveTextContent(`Flute ${reverse ? 1 : 2}`)
  expect(options[0]).toHaveTextContent(`${active.bpm} BPM`)
  fireEvent.click(options[0])
  await waitFor(() => expect(field()).toHaveFocus())
  expect(field()).toHaveValue(active.bpm)
  expect(field()).toHaveAttribute('aria-description', expect.stringContaining(reverse ? '· 1마디 ·' : '· 17마디 ·'))
  fireEvent.change(field(), { target: { value: '' } })
  fireEvent.keyDown(field(), { key: 'Enter' })
  expect(playbackMockState.lastScore?.tempoEvents).toEqual([prior])
  expect(field()).toHaveValue(prior.bpm)
  expect(field()).toHaveAttribute('aria-description', expect.stringContaining(reverse ? '· 17마디 ·' : '· 1마디 ·'))
  expect(point()).toHaveTextContent(`${prior.bpm} BPM`)
  history(point())
  expect(playbackMockState.lastScore?.tempoEvents).toEqual([prior, active])
  expect(field()).toHaveValue(active.bpm)
  expect(field()).toHaveAttribute('aria-description', expect.stringContaining(reverse ? '· 1마디 ·' : '· 17마디 ·'))
  expect(point()).toHaveTextContent(`${active.bpm} BPM`)
})

it('lists tempo points in score order even when measure numbers decrease', async () => {
  const { project } = tempoSaveDraftFixture('change')
  for (const part of project.score.parts) {
    part.staves[0].measures[0].number = 7
  }
  project.score.tempoEvents!.reverse()
  await openMarked(project)
  fireEvent.click(point())
  const options = screen.getAllByRole('option', { name: /BPM/ })
  expect(options).toHaveLength(2)
  expect(options[0]).toHaveTextContent(/7마디.*96 BPM/)
  expect(options[1]).toHaveTextContent(/2마디.*88 BPM/)
  fireEvent.click(options[0])
  expect(field()).toHaveValue(96)
})

it('does not revive a previous tempo point when returning to a note', async () => {
  const score = await openMarked()
  const select = (index: number) => {
    const event = score.parts[0].staves[0].measures[index].voices[0].events[0]
    fireEvent.click(screen.getByRole('button', { name: `${event.id} 선택` }))
  }
  select(0)
  openStudioWorkspace('악보')
  expect(field()).toHaveValue(96)
  fireEvent.click(point())
  fireEvent.click(screen.getByRole('option', { name: /88 BPM/ }))
  expect(field()).toHaveValue(88)
  select(1)
  select(0)
  openStudioWorkspace('악보')
  expect(field()).toHaveValue(96)
  expect(playbackMockState.lastScore).toEqual(score)
})

it('keeps a pending BPM when unrelated history moves to another event', async () => {
  const score = await openMarked()
  fireEvent.click(grace())
  const changed = structuredClone(playbackMockState.lastScore!)
  const event = score.parts[0]!.staves[0]!.measures[1]!.voices[0]!.events[0]!
  fireEvent.click(screen.getByRole('button', { name: `${event.id} 선택` }))
  openStudioWorkspace('악보')
  const input = field()
  expect(input).toHaveValue(88)
  act(() => input.focus())
  fireEvent.change(input, { target: { value: '999' } })
  act(() => point().focus())
  history(point())
  expect(field()).toHaveValue(999)
  expect(playbackMockState.lastScore).toEqual(changed)
  await waitFor(() => expect(input).toHaveFocus())
})

it('protects an invalid BPM before moving to a different point and allows retry after Escape', async () => {
  const score = await openMarked()
  const input = field()
  expect(input).toHaveValue(96)
  act(() => input.focus())
  fireEvent.change(input, { target: { value: '999' } })
  const chooseNeighbor = () => {
    act(() => point().focus())
    fireEvent.click(point())
    fireEvent.click(screen.getByRole('option', { name: /88 BPM/ }))
  }
  chooseNeighbor()
  expect(field()).toBe(input)
  expect(input).toHaveValue(999)
  await waitFor(() => expect(input).toHaveFocus())
  expect(input).toHaveAccessibleDescription(/빠르기 위치/)
  fireEvent.keyDown(input, { key: 'Escape' })
  chooseNeighbor()
  expect(field()).toHaveValue(88)
  expect(playbackMockState.lastScore).toEqual(score)
})

const f6 = { key: 'F6', code: 'F6' }

it('returns to the score from the closed tempo point picker only', async () => {
  const { canvas, committed } = await setup()
  const picker = point()
  act(() => picker.focus())
  for (const guard of [{ isComposing: true }, { keyCode: 229 }, { ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
    fireEvent.keyDown(picker, { ...f6, ...guard })
    expect(picker).toHaveFocus()
  }
  fireEvent.click(picker)
  fireEvent.keyDown(picker, f6)
  expect(picker).toHaveAttribute('aria-expanded', 'true')
  fireEvent.keyDown(picker, { key: 'Escape' })
  act(() => field().focus())
  fireEvent.keyDown(field(), f6)
  expect(field()).toHaveFocus()
  act(() => picker.focus())
  fireEvent.keyDown(picker, f6)
  expect(canvas).toHaveFocus()
  expect(playbackMockState.lastScore).toEqual(committed)
})

it.each([false, true])('returns to the score after removing the last tempo point (redo %s)', async redo => {
  const { canvas, initial, committed } = await setup()
  act(() => point().focus())
  history(point())
  const region = screen.getByRole('region', { name: '위치별 빠르기' })
  expect(region).toHaveFocus()
  expect(playbackMockState.lastScore).toEqual(initial)
  if (redo) {
    history(region, true)
    expect(point()).toHaveFocus()
  }
  fireEvent.keyDown(document.activeElement!, f6)
  expect(canvas).toHaveFocus()
  expect(playbackMockState.lastScore).toEqual(redo ? committed : initial)
})

it('returns to the unconfirmed local BPM on F6 from its picker', async () => {
  const { committed } = await setup()
  const input = field()
  act(() => input.focus())
  fireEvent.change(input, { target: { value: '999' } })
  act(() => point().focus())
  fireEvent.keyDown(point(), f6)
  await waitFor(() => expect(input).toHaveFocus())
  expect(input).toHaveValue(999)
  expect(input).toHaveAccessibleDescription(/악보를 선택/)
  expect(playbackMockState.lastScore).toEqual(committed)
})

it.each(['Enter', 'Escape'])('supports F6 after ending local input with %s', async key => {
  const { canvas } = await setup()
  const input = field()
  act(() => input.focus())
  fireEvent.change(input, { target: { value: '135' } })
  fireEvent.keyDown(input, { key })
  expect(field()).toHaveValue(key === 'Enter' ? 135 : 127)
  expect(screen.getByRole('region', { name: '위치별 빠르기' })).toHaveFocus()
  fireEvent.keyDown(document.activeElement!, f6)
  expect(canvas).toHaveFocus()
})

it('does not edit or play the score before explicit F6 from the tempo region', async () => {
  const { canvas, committed } = await setup()
  const input = field()
  act(() => input.focus())
  fireEvent.keyDown(input, { key: 'Escape' })
  const region = screen.getByRole('region', { name: '위치별 빠르기' })
  fireEvent.keyDown(region, { key: 'ArrowDown', code: 'ArrowDown' })
  expect(playbackMockState.lastScore).toEqual(committed)
  const preview = screen.getByTestId('notation-preview')
  const selected = preview.getAttribute('data-selected-event-id')
  fireEvent.keyDown(region, { key: 'ArrowRight', code: 'ArrowRight' })
  expect(preview).toHaveAttribute('data-selected-event-id', selected!)
  fireEvent.keyDown(region, { key: ' ', code: 'Space' })
  expect(playbackMockState.play).not.toHaveBeenCalled()
  expect(region).toHaveFocus()
  fireEvent.keyDown(region, f6)
  expect(canvas).toHaveFocus()
  fireEvent.keyDown(canvas, { key: 'ArrowDown', code: 'ArrowDown' })
  expect(playbackMockState.lastScore).not.toEqual(committed)
})

it.each(['135', ''])('keeps the reverse Tab destination when committing "%s" replaces the picker', async value => {
  const { canvas } = await setup()
  const input = field()
  act(() => input.focus())
  fireEvent.change(input, { target: { value } })
  // Reproduce the blur to the previous picker while it is being replaced.
  const destination = point()
  act(() => destination.focus())
  expect(field()).toHaveValue(value ? Number(value) : null)
  const target = value ? point() : screen.getByRole('region', { name: '위치별 빠르기' })
  expect(target).toHaveFocus()
  fireEvent.keyDown(target, f6)
  expect(canvas).toHaveFocus()
})
