// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { StudioCommandSearch } from './StudioCommandSearch'
beforeEach(()=>{Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value(this:HTMLDialogElement){this.setAttribute('open','')}});Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value(this:HTMLDialogElement){this.removeAttribute('open')}})})
afterEach(()=>cleanup())
it('finds grouped commands, skips disabled results and leaves native button activation single',async()=>{
  const onRun=vi.fn(),onClose=vi.fn()
  render(<StudioCommandSearch theme="light" onRun={onRun} onClose={onClose} menus={[{id:'file',label:'파일',commands:[
    {id:'save',label:'저장',disabled:true,onSelect:vi.fn()}, {id:'open',label:'열기',onSelect:vi.fn()},
    {id:'view',label:'보기',checked:true,onSelect:vi.fn()}
  ]}]}/>)
  const input=screen.getByRole('searchbox',{name:'명령 찾기'})
  await waitFor(()=>expect(input).toHaveFocus())
  fireEvent.keyDown(input,{key:'ArrowDown'});expect(screen.getByRole('button',{name:'파일 · 열기'})).toHaveFocus()
  fireEvent.keyDown(document.activeElement!,{key:'End'});expect(screen.getByRole('button',{name:'파일 · 보기'})).toHaveFocus()
  expect(document.activeElement).toHaveAttribute('aria-pressed','true')
  fireEvent.click(document.activeElement!);expect(onRun).toHaveBeenCalledExactlyOnceWith('file:view')
  fireEvent.change(input,{target:{value:'파일 저장'}})
  expect(screen.getByRole('button',{name:'파일 · 저장'})).toBeDisabled()
  fireEvent.keyDown(input,{key:'Enter'});expect(onRun).toHaveBeenCalledTimes(1)
  fireEvent.change(input,{target:{value:'없는 명령'}});expect(screen.getByText('일치하는 명령이 없습니다.')).toBeInTheDocument()
  fireEvent.keyDown(input,{key:'Enter'});expect(onRun).toHaveBeenCalledTimes(1)
})
it('makes the reason for a disabled result available without running the command', async () => {
  const onRun = vi.fn()
  const reason = '잇단음표 그룹을 유지하기 위해 선택한 쉼표를 지울 수 없습니다.'
  render(<StudioCommandSearch theme="light" onRun={onRun} onClose={vi.fn()} menus={[{
    id: 'edit', label: '편집', commands: [
      { id: 'clear', label: '선택 범위 지우기', disabled: true, disabledReason: reason, onSelect: vi.fn() }
    ]
  }]} />)
  const input = screen.getByRole('searchbox', { name: '명령 찾기' })
  await waitFor(() => expect(input).toHaveFocus())
  fireEvent.change(input, { target: { value: '지우기' } })
  const command = screen.getByRole('button', { name: '편집 · 선택 범위 지우기' })
  expect(screen.getByText(reason)).toBeVisible()
  expect(command).toHaveAccessibleDescription(reason)
  expect(command).toHaveAttribute('aria-disabled', 'true')
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(onRun).not.toHaveBeenCalled()
  fireEvent.keyDown(input, { key: 'ArrowDown' })
  expect(command).toHaveFocus()
  fireEvent.click(command)
  expect(onRun).not.toHaveBeenCalled()
})
it('finds a clipboard command by its regular search term when the label describes the operation', async () => {
  const onRun = vi.fn()
  const label = '복사한 표현 텍스트 1개 추가 · 음표·쉼표 위치'
  render(<StudioCommandSearch theme="light" onRun={onRun} onClose={vi.fn()} menus={[{
    id: 'edit', label: '편집', commands: [
      { id: 'paste', label, searchTerms: ['붙여넣기'], onSelect: vi.fn() }
    ]
  }]} />)
  const search = screen.getByRole('searchbox', { name: '명령 찾기' })
  await waitFor(() => expect(search).toHaveFocus())
  fireEvent.change(search, { target: { value: '붙여넣기 표현' } })
  expect(screen.getByRole('button', { name: `편집 · ${label}` })).toBeEnabled()
  fireEvent.keyDown(search, { key: 'Enter' })
  expect(onRun).toHaveBeenCalledExactlyOnceWith('edit:paste')
})

it('does not activate a weaker paste match when the searched copy command is unavailable', async () => {
  const onRun = vi.fn()
  const copyLabel = '선택 마디 셈여림 복사'
  const pasteLabel = '마디 셈여림 교체 · 복사한 표기 붙여넣기'
  render(<StudioCommandSearch theme="light" onRun={onRun} onClose={vi.fn()} menus={[{
    id: 'edit', label: '편집', commands: [
      { id: 'copy', label: copyLabel, disabled: true, disabledReason: '선택한 마디에 필터와 일치하는 표기가 없습니다.', onSelect: vi.fn() },
      { id: 'paste', label: pasteLabel, onSelect: vi.fn() }
    ]
  }]} />)
  const search = screen.getByRole('searchbox', { name: '명령 찾기' })
  await waitFor(() => expect(search).toHaveFocus())
  fireEvent.change(search, { target: { value: '셈여림 복사' } })
  const copy = screen.getByRole('button', { name: `편집 · ${copyLabel}` })
  const paste = screen.getByRole('button', { name: `편집 · ${pasteLabel}` })
  expect(copy).toHaveAttribute('aria-disabled', 'true')
  expect(paste).toBeEnabled()
  fireEvent.keyDown(search, { key: 'Enter' })
  expect(onRun).not.toHaveBeenCalled()
  expect(search).toHaveFocus()
  fireEvent.keyDown(search, { key: 'ArrowDown' })
  expect(copy).toHaveFocus()
  fireEvent.keyDown(copy, { key: 'ArrowDown' })
  expect(paste).toHaveFocus()
  fireEvent.click(paste)
  expect(onRun).toHaveBeenCalledExactlyOnceWith('edit:paste')
})

it('suppresses Enter/Escape throughout a composition session, including missing native flags',()=>{
  const onRun=vi.fn(),onClose=vi.fn()
  render(<StudioCommandSearch theme="dark" onRun={onRun} onClose={onClose} menus={[{id:'edit',label:'편집',commands:[{id:'undo',label:'실행 취소',onSelect:vi.fn()}]}]}/>)
  const input=screen.getByRole('searchbox',{name:'명령 찾기'})
  fireEvent.compositionStart(input)
  for(const key of ['Enter','Escape'])fireEvent.keyDown(input,{key})
  expect(onRun).not.toHaveBeenCalled();expect(onClose).not.toHaveBeenCalled()
  fireEvent.compositionEnd(input);fireEvent.keyDown(input,{key:'Enter'})
  expect(onRun).toHaveBeenCalledExactlyOnceWith('edit:undo')
})


it.each(['initial', 'first-result'] as const)('keeps %s keyboard destination while initial focus is queued', target => {
  const frames = new Map<number, FrameRequestCallback>(); let next = 0
  const request = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => { frames.set(++next, callback); return next })
  const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id) })
  // Chromium showModal focuses the first close button before the parent's
  // initial-focus effect. Match that browser contract rather than timing sleeps.
  const modal = vi.spyOn(HTMLDialogElement.prototype, 'showModal').mockImplementation(function(this: HTMLDialogElement) {
    this.setAttribute('open', ''); this.querySelector<HTMLButtonElement>('button')?.focus()
  })
  try {
    const onRun = vi.fn(), onClose = vi.fn()
    render(<StudioCommandSearch theme="light" onRun={onRun} onClose={onClose} menus={[{id:'file',label:'파일',commands:[
      {id:'save',label:'저장',disabled:true,onSelect:vi.fn()}, {id:'open',label:'열기',onSelect:vi.fn()}
    ]}]} />)
    const input = screen.getByRole('searchbox', { name: '명령 찾기' })
    const close = screen.getByRole('button', { name: '닫기' })
    expect(close).toHaveFocus()
    if (target === 'first-result') fireEvent.keyDown(close, { key: 'ArrowDown' })
    const destination = target === 'initial' ? input : screen.getByRole('button', { name: '파일 · 열기' })
    if (target === 'first-result') expect(destination).toHaveFocus()
    act(() => { const callbacks = [...frames.values()]; frames.clear(); for (const callback of callbacks) callback(performance.now()) })
    expect(destination).toHaveFocus()
    expect(onRun).not.toHaveBeenCalled(); expect(onClose).not.toHaveBeenCalled()
  } finally { request.mockRestore(); cancel.mockRestore(); modal.mockRestore() }
})
