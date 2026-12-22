// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { deactivateWindow } from './test-window-focus'

registerAppTestHooks()

function openFromScore() {
  fireEvent.click(screen.getByRole('button', { name: '파일' }))
  fireEvent.click(screen.getByRole('menuitem', { name: '새 악보 만들기' }))
  return within(screen.getByRole('dialog', { name: '새 악보 만들기' }))
}

const save = { key: 's', code: 'KeyS', metaKey: true }

it.each([
  { modifier: 'Cmd', metaKey: true, shiftKey: false },
  { modifier: 'Ctrl', metaKey: false, shiftKey: false },
  { modifier: 'Cmd+Shift', metaKey: true, shiftKey: true },
  { modifier: 'Ctrl+Shift', metaKey: false, shiftKey: true },
])('explains $modifier+S without saving the underlying score or confirming the new tempo', async ({ metaKey, shiftKey }) => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const { App } = await import('./App')
  render(<App />)
  const score = playbackMockState.lastScore
  const wizard = openFromScore()
  const tempo = wizard.getByRole('spinbutton', { name: '빠르기' })
  act(() => tempo.focus())
  const original = (tempo as HTMLInputElement).value
  fireEvent.change(tempo, { target: { value: '95' } })
  deactivateWindow(tempo)
  for (const repeat of [false, true]) {
    expect(fireEvent.keyDown(tempo, { ...save, metaKey, ctrlKey: !metaKey, shiftKey, repeat })).toBe(false)
    expect(wizard.getByRole('alert')).toHaveTextContent('기존 악보를 저장하려면')
  }
  expect(tempo).toHaveFocus()
  expect(tempo).toHaveValue(95)
  expect(window.inC.project.save).not.toHaveBeenCalled()
  expect(window.inC.musicXml.save).not.toHaveBeenCalled()
  fireEvent.keyDown(tempo, { key: 'Escape' })
  expect(tempo).toHaveValue(Number(original))
  fireEvent.click(wizard.getByRole('button', { name: '취소' }))
  expect(playbackMockState.lastScore).toBe(score)
  expect(openFromScore().queryByRole('alert')).not.toBeInTheDocument()
})

it('keeps field validation separate and gives creation guidance from the start screen', async () => {
  const { App } = await import('./App')
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: '새 악보 만들기' }))
  const dialog = within(screen.getByRole('dialog', { name: '새 악보 만들기' }))
  const count = dialog.getByRole('spinbutton', { name: '마디 수' })
  fireEvent.change(count, { target: { value: '65' } })
  fireEvent.submit(dialog.getByRole('form'))
  expect(count).toHaveAttribute('aria-invalid', 'true')
  expect(fireEvent.keyDown(count, save)).toBe(false)
  expect(dialog.getByText(/새 악보는 만든 뒤/)).toHaveAttribute('role', 'alert')
  expect(dialog.queryByText(/기존 악보/)).not.toBeInTheDocument()
  expect(count).toHaveFocus()
  expect(count).toHaveValue(65)
  expect(count).toHaveAttribute('aria-invalid', 'true')
  fireEvent.change(count, { target: { value: '7' } })
  expect(dialog.queryByText(/새 악보는 만든 뒤/)).not.toBeInTheDocument()
})

it('leaves composition and alternate bindings alone and handles save on the dialog close button', async () => {
  const { App } = await import('./App')
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: '새 악보 만들기' }))
  const dialog = within(screen.getByRole('dialog', { name: '새 악보 만들기' }))
  const title = dialog.getByRole('textbox', { name: '제목' })
  fireEvent.compositionStart(title)
  fireEvent.keyDown(title, save)
  fireEvent.compositionEnd(title)
  for (const extra of [{ altKey: true }, { isComposing: true }, { keyCode: 229 }, { key: 'Process' }]) {
    fireEvent.keyDown(title, { ...save, ...extra })
  }
  expect(dialog.queryByRole('alert')).not.toBeInTheDocument()
  const close = dialog.getByRole('button', { name: '닫기' })
  expect(fireEvent.keyDown(close, save)).toBe(false)
  expect(dialog.getByRole('alert')).toHaveTextContent('새 악보는 만든 뒤')
  expect(window.inC.project.save).not.toHaveBeenCalled()
})

it.each(['박자표', '조표', '악보 구성', '새 악보 박자표 분모', '못갖춘마디 음가'])(
  'keeps the save notice while browsing %s and clears it on a changed selection', async name => {
    window.history.replaceState({}, '', '/?fixture=release-test')
    const { App } = await import('./App')
    render(<App />)
    const wizard = openFromScore()
    if (name === '새 악보 박자표 분모') {
      fireEvent.click(wizard.getByRole('combobox', { name: '박자표' }))
      fireEvent.click(wizard.getByRole('option', { name: '사용자 지정' }))
    }
    if (name === '못갖춘마디 음가') {
      fireEvent.click(wizard.getByRole('checkbox', { name: '첫 마디를 못갖춘마디로 만들기' }))
    }
    const picker = wizard.getByRole('combobox', { name })
    const original = picker.textContent
    act(() => picker.focus())
    fireEvent.click(picker)
    fireEvent.keyDown(picker, { key: 'Home' })
    if (wizard.getAllByRole('option')[0].textContent === original) {
      fireEvent.keyDown(picker, { key: 'ArrowDown' })
    }
    const active = document.getElementById(picker.getAttribute('aria-activedescendant')!)!
    expect(active.textContent).not.toBe(original)
    fireEvent.keyDown(picker, { ...save, shiftKey: true })
    expect(picker).toHaveFocus()
    expect(picker).toHaveAttribute('aria-activedescendant', active.id)
    expect(picker.textContent).toBe(original)
    fireEvent.keyDown(picker, { key: 'Escape' })
    expect(wizard.queryByRole('listbox')).not.toBeInTheDocument()
    expect(picker.textContent).toBe(original)
    expect(wizard.getByRole('alert')).toHaveTextContent('저장하지 않았습니다')
    fireEvent.click(picker)
    fireEvent.click(wizard.getByRole('option', { name: active.textContent! }))
    expect(picker.textContent).toBe(active.textContent)
    expect(wizard.queryByRole('alert')).not.toBeInTheDocument()
    fireEvent.keyDown(picker, save)
    expect(wizard.getByRole('alert')).toHaveTextContent('저장하지 않았습니다')
    expect(window.inC.project.save).not.toHaveBeenCalled()
    expect(window.inC.musicXml.save).not.toHaveBeenCalled()
  }
)

it('clears the start-screen save notice when choosing a different template', async () => {
  const { App } = await import('./App')
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: '새 악보 만들기' }))
  const wizard = within(screen.getByRole('dialog', { name: '새 악보 만들기' }))
  const preset = wizard.getByRole('combobox', { name: '악보 구성' })
  fireEvent.keyDown(preset, save)
  expect(wizard.getByRole('alert')).toHaveTextContent('새 악보는 만든 뒤')
  fireEvent.click(wizard.getByRole('button', { name: '피아노 grand staff 템플릿' }))
  expect(preset).toHaveTextContent('피아노 grand staff')
  expect(wizard.queryByRole('alert')).not.toBeInTheDocument()
})

it.each(['Tab', 'Shift+Tab', 'Enter', 'click'])('commits a custom meter with %s without competing with Tab navigation', async action => {
  const { App } = await import('./App')
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: '새 악보 만들기' }))
  const wizard = within(screen.getByRole('dialog', { name: '새 악보 만들기' }))
  const meter = wizard.getByRole('combobox', { name: '박자표' })
  act(() => meter.focus())
  fireEvent.keyDown(meter, { key: 'End' })
  fireEvent.keyDown(meter, save)
  const tab = action.endsWith('Tab')
  if (action === 'click') {
    fireEvent.click(wizard.getByRole('option', { name: '사용자 지정' }))
  } else {
    fireEvent.keyDown(meter, { key: tab ? 'Tab' : 'Enter', shiftKey: action === 'Shift+Tab' })
  }
  const numerator = wizard.getByRole('spinbutton', { name: '새 악보 박자표 분자' })
  expect(numerator).toHaveValue(4)
  expect(wizard.queryByRole('alert')).not.toBeInTheDocument()
  // jsdom does not perform native Tab traversal. Its starting point must still be the picker.
  expect(tab ? meter : numerator).toHaveFocus()
})
