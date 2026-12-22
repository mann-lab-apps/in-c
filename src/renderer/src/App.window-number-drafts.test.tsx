// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { deactivateWindow } from './test-window-focus'

registerAppTestHooks()

async function wizard() {
  const { App } = await import('./App')
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: '새 악보 만들기' }))
  const dialog = within(screen.getByRole('dialog', { name: '새 악보 만들기' }))
  return {
    tempo: dialog.getByRole('spinbutton', { name: '빠르기' }),
    count: dialog.getByRole('spinbutton', { name: '마디 수' }),
  }
}

it('restores the last confirmed wizard tempo, even after switching windows twice', async () => {
  const { tempo, count } = await wizard()
  const original = playbackMockState.lastScore
  act(() => tempo.focus())
  fireEvent.change(tempo, { target: { value: '85' } })
  deactivateWindow(tempo)
  expect(tempo).toHaveValue(85)
  fireEvent.keyDown(tempo, { key: 'Escape' })
  expect(tempo).toHaveValue(120)

  fireEvent.change(tempo, { target: { value: '86' } })
  act(() => count.focus())
  act(() => tempo.focus())
  fireEvent.change(tempo, { target: { value: '98' } })
  deactivateWindow(tempo)
  deactivateWindow(tempo)
  fireEvent.keyDown(tempo, { key: 'Escape' })
  expect(tempo).toHaveValue(86)
  expect(playbackMockState.lastScore).toBe(original)
})

it.each(['tempo', 'count'] as const)('validates a partial %s on field exit but not window deactivation', async key => {
  const fields = await wizard()
  const field = fields[key]
  const partial = key === 'tempo' ? 12 : 65
  act(() => field.focus())
  fireEvent.change(field, { target: { value: String(partial) } })
  deactivateWindow(field)
  expect(field).toHaveValue(partial)
  expect(field).not.toHaveAttribute('aria-invalid', 'true')
  act(() => field.blur())
  expect(field).toHaveAttribute('aria-invalid', 'true')
  fireEvent.change(field, { target: { value: '48' } })
  expect(field).not.toHaveAttribute('aria-invalid', 'true')
})

it.each([
  ['count', 'submit', '6', '65'],
  ['count', 'blur', '6', '65'],
  ['tempo', 'submit', '95', '951'],
  ['tempo', 'blur', '95', '951'],
] as const)('rechecks a rejected %s on every digit after %s', async (key, trigger, prefix, value) => {
  const field = (await wizard())[key]
  const original = playbackMockState.lastScore
  const edit = (text: string) => fireEvent.change(field, { target: { value: text } })
  act(() => field.focus())
  edit(value)
  expect(field).not.toHaveAttribute('aria-invalid', 'true')
  if (trigger === 'submit') fireEvent.submit(screen.getByRole('form'))
  else act(() => field.blur())
  expect(field).toHaveAttribute('aria-invalid', 'true')
  act(() => field.focus())
  fireEvent.keyDown(field, { key: 's', code: 'KeyS', metaKey: true })
  expect(screen.getByText(/새 악보는 만든 뒤 저장/)).toBeVisible()
  edit(prefix)
  expect(field).not.toHaveAttribute('aria-invalid', 'true')
  expect(screen.queryByText(/새 악보는 만든 뒤 저장/)).not.toBeInTheDocument()
  edit(value)
  expect(field).toHaveAttribute('aria-invalid', 'true')
  expect(field).toHaveFocus()
  deactivateWindow(field)
  expect(field).toHaveValue(Number(value))
  expect(field).toHaveAttribute('aria-invalid', 'true')
  edit(prefix)
  expect(field).not.toHaveAttribute('aria-invalid', 'true')
  expect(playbackMockState.lastScore).toBe(original)
})

it('resets rejected field validation when starting a fresh wizard', async () => {
  const { count, tempo } = await wizard()
  for (const field of [count, tempo]) {
    fireEvent.change(field, { target: { value: '999' } })
    fireEvent.blur(field)
    expect(field).toHaveAttribute('aria-invalid', 'true')
  }
  fireEvent.click(screen.getByRole('button', { name: '취소' }))
  fireEvent.click(screen.getByRole('button', { name: '새 악보 만들기' }))
  for (const name of ['마디 수', '빠르기']) {
    const field = screen.getByRole('spinbutton', { name })
    fireEvent.change(field, { target: { value: '999' } })
    expect(field).not.toHaveAttribute('aria-invalid', 'true')
  }
})

it.each(['tempo', 'count'] as const)('starts fresh after correcting and leaving a rejected %s', async key => {
  const field = (await wizard())[key]
  act(() => field.focus())
  fireEvent.change(field, { target: { value: '999' } })
  fireEvent.submit(screen.getByRole('form'))
  expect(field).toHaveAttribute('aria-invalid', 'true')
  fireEvent.change(field, { target: { value: '48' } })
  deactivateWindow(field)
  fireEvent.change(field, { target: { value: '489' } })
  expect(field).toHaveAttribute('aria-invalid', 'true')
  fireEvent.change(field, { target: { value: '48' } })
  act(() => field.blur())
  act(() => field.focus())
  fireEvent.change(field, { target: { value: '' } })
  expect(field).not.toHaveAttribute('aria-invalid', 'true')
  fireEvent.submit(screen.getByRole('form'))
  expect(field).toHaveAttribute('aria-invalid', 'true')
  if (key === 'tempo') {
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(field).toHaveValue(48)
    expect(field).toHaveFocus()
    fireEvent.change(field, { target: { value: '4' } })
    expect(field).not.toHaveAttribute('aria-invalid', 'true')
  }
})

it.each(['팔레트', '속성'] as const)('retains a partial %s width until focus moves inside the app', async name => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const key = 'chromatics.dock-widths.v1'
  const widths = { palette: 207, properties: 360 }
  localStorage.setItem(key, JSON.stringify(widths))
  const { App } = await import('./App')
  render(<App />)
  const score = playbackMockState.lastScore
  fireEvent.click(screen.getByRole('button', { name: `${name} 도크 설정` }))
  const width = screen.getByRole('spinbutton', { name: `${name} 도크 폭` })
  fireEvent.change(width, { target: { value: '2' } })
  deactivateWindow(width)
  expect(width).toHaveValue(2)
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual(widths)
  fireEvent.change(width, { target: { value: '247' } })
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual({ ...widths, [name === '팔레트' ? 'palette' : 'properties']: 247 })
  fireEvent.change(width, { target: { value: '' } })
  deactivateWindow(width)
  expect(width).toHaveValue(null)
  act(() => width.blur())
  expect(width).toHaveValue(247)
  expect(playbackMockState.lastScore).toBe(score)
})
