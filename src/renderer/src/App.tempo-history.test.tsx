// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'

registerAppTestHooks()

async function openTempoTools() {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const { App } = await import('./App')
  render(<App />)
  openStudioWorkspace('악보')
}

it.each([
  ['checkbox', '앞꾸밈음 발음', 'metaKey'],
  ['checkbox', '악보에 빠르기말 표기', 'ctrlKey'],
  ['slider', /^빠르기 /, 'metaKey']
] as const)('undoes and redoes a committed change at the focused %s %s', async (role, name, modifier) => {
  await openTempoTools()
  const field = screen.getByRole<HTMLInputElement>(role, { name })
  const before = structuredClone(playbackMockState.lastScore!)
  act(() => field.focus())
  if (role === 'slider') fireEvent.change(field, { target: { value: '121' } })
  else fireEvent.click(field)
  const after = structuredClone(playbackMockState.lastScore!)
  expect(after).not.toEqual(before)

  const undo = { key: 'z', code: 'KeyZ', [modifier]: true }
  fireEvent.keyDown(field, { ...undo, isComposing: true })
  expect(playbackMockState.lastScore).toEqual(after)
  expect(fireEvent.keyDown(field, undo)).toBe(false)
  expect(playbackMockState.lastScore).toEqual(before)
  expect(field).toHaveFocus()
  expect(fireEvent.keyDown(field, { ...undo, shiftKey: true })).toBe(false)
  expect(playbackMockState.lastScore).toEqual(after)
  expect(field).toHaveFocus()
})

it('leaves undo to the browser in a pending local tempo field', async () => {
  await openTempoTools()
  fireEvent.click(screen.getByRole('checkbox', { name: '앞꾸밈음 발음' }))
  const local = screen.getByLabelText('위치별 빠르기 BPM')
  act(() => local.focus())
  fireEvent.change(local, { target: { value: '127' } })
  expect(fireEvent.keyDown(local, { key: 'z', code: 'KeyZ', ctrlKey: true })).toBe(true)
  expect(playbackMockState.lastScore!.gracePlayback).toBe(true)
  expect(local).toHaveValue(127)
})

it.each([
  ['checkbox', '앞꾸밈음 발음'],
  ['checkbox', '악보에 빠르기말 표기'],
  ['slider', /^빠르기 /],
  ['combobox', '전역 스윙 재생']
] as const)('returns to the score with F6 from the committed %s %s', async (role, name) => {
  await openTempoTools()
  const field = screen.getByRole(role, { name })
  const canvas = document.querySelector<HTMLElement>('.score-canvas')!
  canvas.scrollIntoView = vi.fn()
  const score = structuredClone(playbackMockState.lastScore!)
  act(() => field.focus())
  for (const guard of [{ isComposing: true }, { keyCode: 229 }, { ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
    fireEvent.keyDown(field, { key: 'F6', code: 'F6', ...guard })
    expect(field).toHaveFocus()
  }
  expect(fireEvent.keyDown(field, { key: 'F6', code: 'F6' })).toBe(false)
  expect(canvas).toHaveFocus()
  expect(playbackMockState.lastScore).toEqual(score)
  expect(playbackMockState.play).not.toHaveBeenCalled()
})

it('keeps F6 local to open choices and pending BPM input', async () => {
  await openTempoTools()
  const combo = screen.getByRole('combobox', { name: '전역 스윙 재생' })
  act(() => combo.focus())
  fireEvent.click(combo)
  expect(combo).toHaveAttribute('aria-expanded', 'true')
  fireEvent.keyDown(combo, { key: 'F6', code: 'F6' })
  expect(combo).toHaveAttribute('aria-expanded', 'true')
  fireEvent.keyDown(combo, { key: 'Escape', code: 'Escape' })
  const local = screen.getByLabelText('위치별 빠르기 BPM')
  act(() => local.focus())
  fireEvent.change(local, { target: { value: '123' } })
  fireEvent.keyDown(local, { key: 'F6', code: 'F6' })
  expect(local).toHaveFocus()
  expect(local).toHaveValue(123)
})
