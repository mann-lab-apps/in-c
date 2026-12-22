// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { deactivateWindow } from './test-window-focus'
import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { StudioSelectedProperties } from './StudioSelectedProperties'
import { StudioApplicationMenu } from './StudioApplicationMenu'
import { createDocumentDraftRegistry, DocumentDraftContext } from './editor/document-drafts'

afterEach(cleanup)
// jsdom has no top layer; the actual chooser/geometry is covered in Electron.
beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'showPopover', { configurable: true, value(this: HTMLElement) { this.style.display = 'block' } })
  Object.defineProperty(HTMLElement.prototype, 'hidePopover', { configurable: true, value() {} })
})
const guidance = 'Enter로 값을 확정하거나 Escape로 취소한 뒤 저장하세요.'
const modifiers = [{ ctrlKey: true }, { metaKey: true }, { ctrlKey: true, shiftKey: true }, { metaKey: true, shiftKey: true }]
const base = { theme: 'light' as const, kind: 'event', identity: 'first-note', rows: [], enabled: true, inputActive: false, measureScope: '첫 마디', locationScope: '첫 위치', dynamics: [], onDynamic: () => {}, technical: '' }
it.each(['change', 'remove', 'cancel', 'equal'].flatMap(action => modifiers.map(modifier => ({ action, modifier }))))('studio.selected-text-save-draft $action with $modifier keeps scope/help, confirmation and the second ID', ({ action, modifier }) => {
  const commit = vi.fn(), save = vi.fn(), draft = action === 'remove' ? '' : action === 'equal' ? '  원본  ' : '새 표기'
  function Host() {
    const [objects, setObjects] = useState([{ id: 'first', text: '이웃' }, { id: 'second', text: '원본' }])
    return <div onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.code === 'KeyS') save() }}>
      <StudioSelectedProperties {...base} fields={[{ label: '보표 글자', help: '마디 전체에 적용합니다.', objectId: 'second', objects, scope: 'measure', update: (text, id) => {
        commit(text, id); setObjects(items => text.trim() ? items.map(item => item.id === id ? { ...item, text: text.trim() } : item) : items.filter(item => item.id !== id))
      } }]}/>
    </div>
  }
  render(<Host />)
  const field = screen.getByRole('textbox', { name: '선택 요약 보표 글자' }); field.focus(); fireEvent.change(field, { target: { value: draft } })
  fireEvent.keyDown(field, { key: 's', code: 'KeyS', ...modifier }); expect(commit).not.toHaveBeenCalled(); expect(field).toHaveFocus()
  expect(field).toHaveAccessibleDescription(expect.stringContaining('마디 전체에 적용합니다.'))
  if (action !== 'equal') {
    expect(save).not.toHaveBeenCalled(); expect(field).toHaveAccessibleDescription(expect.stringContaining(guidance))

    deactivateWindow(field)
    expect(commit).not.toHaveBeenCalled()
    expect(field).toHaveValue(draft)
    expect(field).toHaveAccessibleDescription(expect.stringContaining(guidance))

    fireEvent.keyDown(field, { key: action === 'cancel' ? 'Escape' : 'Enter' }); fireEvent.blur(field)
    expect(commit).toHaveBeenCalledTimes(action === 'cancel' ? 0 : 1)
    if (action !== 'cancel') expect(commit).toHaveBeenCalledWith(draft, 'second')
    const confirmed = screen.getByRole('textbox', { name: '선택 요약 보표 글자' }); expect(confirmed).not.toHaveAccessibleDescription(expect.stringContaining(guidance))
    expect(save).not.toHaveBeenCalled(); confirmed.focus(); fireEvent.keyDown(confirmed, { key: 's', code: 'KeyS', ...modifier })
  }
  expect(save).toHaveBeenCalledOnce()
})
it('studio.selected-text-save-draft drops IME draft and guidance when choosing an equal-text neighbor ID', () => {
  const commit = vi.fn(), save = vi.fn()
  render(<div onKeyDown={save}><StudioSelectedProperties {...base} fields={[{ label: '보표 글자', scope: 'measure', objectId: 'second', objects: [{ id: 'first', text: '같음' }, { id: 'second', text: '같음' }], update: commit }]}/></div>)
  const field = screen.getByRole('textbox', { name: '선택 요약 보표 글자' }); field.focus(); fireEvent.change(field, { target: { value: '다른 초안' } })
  fireEvent.compositionStart(field); fireEvent.keyDown(field, { key: 's', code: 'KeyS', ctrlKey: true }); fireEvent.keyDown(field, { key: 'Enter', isComposing: true, keyCode: 229 }); fireEvent.blur(field)
  expect(commit).not.toHaveBeenCalled(); expect(save).not.toHaveBeenCalled(); expect(field).not.toHaveAccessibleDescription(expect.stringContaining(guidance))
  fireEvent.compositionEnd(field); field.focus(); fireEvent.keyDown(field, { key: 's', code: 'KeyS', ctrlKey: true }); expect(field).toHaveAccessibleDescription(expect.stringContaining(guidance))
  fireEvent.click(screen.getByRole('combobox', { name: '보표 글자 대상' })); fireEvent.click(screen.getAllByRole('option')[0]!)
  fireEvent.blur(field)
  const next = screen.getByRole('textbox', { name: '선택 요약 보표 글자' }); expect(next).toHaveValue('같음'); expect(next).not.toHaveAccessibleDescription(expect.stringContaining(guidance)); expect(commit).not.toHaveBeenCalled()
})

it('keeps the draft when leaving for the picker, then commits once when focus leaves the field after canceling', () => {
  const update = vi.fn()
  render(<><StudioSelectedProperties {...base} fields={[{
    label: '보표 글자', scope: 'measure', objectId: 'second',
    objects: [{ id: 'first', text: '같음' }, { id: 'second', text: '같음' }], update,
  }]}/><button>다른 작업</button></>)
  const input = screen.getByRole('textbox', { name: '선택 요약 보표 글자' })
  act(() => input.focus())
  fireEvent.change(input, { target: { value: '이전 글자 초안' } })
  const picker = screen.getByRole('combobox', { name: '보표 글자 대상' })
  act(() => picker.focus())
  fireEvent.keyDown(picker, { key: 'Enter' })
  fireEvent.keyDown(picker, { key: 'Escape' })
  expect(update).not.toHaveBeenCalled()
  expect(input).toHaveValue('이전 글자 초안')

  act(() => screen.getByRole('button', { name: '다른 작업' }).focus())
  expect(update).toHaveBeenCalledOnce()
  expect(update).toHaveBeenCalledWith('이전 글자 초안', 'second')
})

it.each([
  { id: 'file', label: '파일' },
  { id: 'tools', label: '도구' },
])('keeps the picker draft pending in the $id command menu', ({ id, label }) => {
  const update = vi.fn()
  const write = vi.fn()
  const registry = createDocumentDraftRegistry()
  render(<DocumentDraftContext.Provider value={registry}>
    <StudioApplicationMenu theme="light" menus={[{
      id, label, commands: [{
        id: 'save', label: '프로젝트 저장',
        onSelect: () => {
          const pending = registry.findPending()
          if (!pending) {
            write()
            return
          }
          pending.onBlocked()
          pending.input.focus()
        },
      }],
    }]}/>
    <StudioSelectedProperties {...base} fields={[{
      label: '보표 글자', scope: 'measure', objectId: 'second',
      objects: [{ id: 'first', text: '같음' }, { id: 'second', text: '같음' }], update,
    }]}/>
  </DocumentDraftContext.Provider>)
  const input = screen.getByRole('textbox', { name: '선택 요약 보표 글자' })
  act(() => input.focus())
  fireEvent.compositionStart(input)
  fireEvent.change(input, { target: { value: '미확정 초안' } })
  fireEvent.compositionEnd(input)
  const picker = screen.getByRole('combobox', { name: '보표 글자 대상' })
  act(() => picker.focus())
  fireEvent.keyDown(picker, { key: 'Enter' })
  fireEvent.keyDown(picker, { key: 'Escape' })
  const commandMenu = screen.getByRole('button', { name: label })
  act(() => commandMenu.focus())
  fireEvent.click(commandMenu)
  fireEvent.click(screen.getByRole('menuitem', { name: '프로젝트 저장' }))
  expect(update).not.toHaveBeenCalled()
  expect(write).not.toHaveBeenCalled()
  expect(input).toHaveFocus()
  expect(input).toHaveValue('미확정 초안')
  expect(input).toHaveAccessibleDescription(expect.stringContaining(guidance))
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(update).toHaveBeenCalledExactlyOnceWith('미확정 초안', 'second')
})

it.each(['escape', 'reselect', 'switch'] as const)(
  'keeps an equal-label draft tied to its object through keyboard picker action %s',
  action => {
    const update = vi.fn()
    const onSelectObject = vi.fn()
    render(<StudioSelectedProperties {...base} fields={[{
      label: '보표 글자', scope: 'measure', objectId: 'second', update, onSelectObject,
      objects: [{ id: 'first', text: '같음' }, { id: 'second', text: '같음' }],
    }]}/>)
    const input = () => screen.getByRole('textbox', { name: '선택 요약 보표 글자' })
    const picker = screen.getByRole('combobox', { name: '보표 글자 대상' })
    const origin = input()
    act(() => origin.focus())
    fireEvent.compositionStart(origin)
    fireEvent.change(origin, { target: { value: '둘째 초안' } })
    fireEvent.compositionEnd(origin)
    fireEvent.keyDown(origin, { key: 's', code: 'KeyS', metaKey: true })
    expect(origin).toHaveAccessibleDescription(expect.stringContaining(guidance))

    act(() => picker.focus())
    fireEvent.keyDown(picker, { key: 'Enter' })
    fireEvent.keyDown(picker, { key: 'Home' })
    const [first, second] = screen.getAllByRole('option')
    expect(picker).toHaveAttribute('aria-activedescendant', first!.id)
    expect(second).toHaveAttribute('aria-selected', 'true')
    expect(origin).toHaveValue('둘째 초안')
    if (action === 'reselect') fireEvent.keyDown(picker, { key: 'End' })
    fireEvent.keyDown(picker, { key: action === 'escape' ? 'Escape' : 'Enter' })
    expect(picker).toHaveAttribute('aria-expanded', 'false')
    expect(update).not.toHaveBeenCalled()

    const target = input()
    if (action === 'switch') {
      expect(onSelectObject).toHaveBeenCalledExactlyOnceWith('first')
      expect(target).toHaveValue('같음')
      expect(target).not.toHaveAccessibleDescription(expect.stringContaining(guidance))
      fireEvent.change(target, { target: { value: '첫째 편집' } })
    } else {
      expect(onSelectObject).not.toHaveBeenCalled()
      expect(target).toHaveValue('둘째 초안')
      expect(target).toHaveAccessibleDescription(expect.stringContaining(guidance))
    }
    act(() => target.focus())
    fireEvent.keyDown(target, { key: 'Enter' })
    expect(update).toHaveBeenCalledExactlyOnceWith(
      action === 'switch' ? '첫째 편집' : '둘째 초안', action === 'switch' ? 'first' : 'second',
    )
  },
)
