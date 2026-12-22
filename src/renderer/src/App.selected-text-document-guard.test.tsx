// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { selectedTextSaveDraftFixture, textSaveFamilies, type TextSaveFamily } from '../../testing/selected-text-save-draft-fixture'
import { encodeNativeProject, decodeNativeProject } from '../../project/schema'
import { openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'

registerAppTestHooks()
const guidance = 'Enter로 값을 확정하거나 Escape로 취소한 뒤 저장하세요.'
async function setup(family: TextSaveFamily) {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const data = selectedTextSaveDraftFixture(family, 'change')
  vi.mocked(window.inC.project.open).mockResolvedValueOnce({ filePath: '/fixture/text.chromatics', fileName: 'text.chromatics', contents: encodeNativeProject(data.project) })
  vi.mocked(window.inC.project.save).mockResolvedValue({ filePath: '/fixture/confirmed.chromatics', fileName: 'confirmed.chromatics' })
  const { App } = await import('./App'); render(<App />); openStudioWorkspace('파일'); fireEvent.click(screen.getByRole('button', { name: '프로젝트 열기' }))
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(data.project.score))
  fireEvent.click(screen.getByRole('button', { name: `${data.eventId} 선택` })); fireEvent.click(screen.getByRole('combobox', { name: data.choiceLabel })); fireEvent.click(screen.getAllByRole('option')[1]!)
  const field = screen.getByRole('textbox', { name: data.label })
  return { data, field }
}
function leaveDraft(field: HTMLElement, value: string, end = true) {
  field.focus(); fireEvent.compositionStart(field); fireEvent.change(field, { target: { value } }); act(() => field.blur())
  const outside = screen.getByRole('button', { name: '악보로 이동' }); outside.focus()
  if (end) fireEvent.compositionEnd(field)
  return outside
}
it.each(textSaveFamilies)('studio.selected-text-document-guard keeps pending %s outside its own keyboard target', async family => {
  const { data, field } = await setup(family), outside = leaveDraft(field, data.draft)
  if (family === 'systemTexts') { openStudioWorkspace('파일'); fireEvent.click(screen.getByRole('button', { name: '프로젝트 저장' })) }
  else await act(async () => fireEvent.keyDown(outside, { key: 's', code: 'KeyS', metaKey: true }))
  expect(window.inC.project.save).not.toHaveBeenCalled(); expect(playbackMockState.lastScore).toEqual(data.project.score)
  await waitFor(() => { expect(field).toHaveFocus(); expect(field).toBeVisible(); expect(field).toHaveAccessibleDescription(expect.stringContaining(guidance)) })
  expect(field).toHaveValue(data.draft)
  fireEvent.keyDown(field, { key: 'Enter' }); fireEvent.blur(field)
  expect(window.inC.project.save).not.toHaveBeenCalled()
  await act(async () => fireEvent.keyDown(window, { key: 's', code: 'KeyS', ctrlKey: true })); await waitFor(() => expect(window.inC.project.save).toHaveBeenCalledOnce())
  expect(decodeNativeProject(vi.mocked(window.inC.project.save).mock.calls[0]![0].contents)).toEqual(data.expected)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true }); expect(playbackMockState.lastScore).toEqual(data.project.score)
})
it.each(['equal', 'different-id'] as const)('studio.selected-text-document-guard permits %s and never applies the previous second-object draft', async kind => {
  const { data, field } = await setup('systemTexts'), outside = leaveDraft(field, kind === 'equal' ? `  ${data.value}  ` : '이전 초안')
  if (kind === 'different-id') {
    fireEvent.click(screen.getByRole('combobox', { name: data.choiceLabel })); fireEvent.click(screen.getAllByRole('option')[0]!); fireEvent.blur(field)
  }
  await act(async () => fireEvent.keyDown(outside, { key: 's', code: 'KeyS', ctrlKey: true })); await waitFor(() => expect(window.inC.project.save).toHaveBeenCalledOnce())
  expect(decodeNativeProject(vi.mocked(window.inC.project.save).mock.calls[0]![0].contents)).toEqual(data.project)
  expect(screen.queryByText(text => text.includes(guidance))).not.toBeInTheDocument()
})
it('studio.selected-text-document-guard does not end composition by forcing focus and requires a fresh request after Escape', async () => {
  const { data, field } = await setup('systemTexts'), outside = leaveDraft(field, data.draft, false)
  await act(async () => fireEvent.keyDown(outside, { key: 's', code: 'KeyS', ctrlKey: true }))
  expect(window.inC.project.save).not.toHaveBeenCalled(); expect(outside).toHaveFocus(); expect(field).not.toHaveAccessibleDescription(expect.stringContaining(guidance))
  fireEvent.compositionEnd(field); await act(async () => fireEvent.keyDown(outside, { key: 's', code: 'KeyS', ctrlKey: true }))
  await waitFor(() => expect(field).toHaveFocus()); fireEvent.keyDown(field, { key: 'Escape' }); fireEvent.blur(field)
  expect(window.inC.project.save).not.toHaveBeenCalled(); expect(playbackMockState.lastScore).toEqual(data.project.score)
  await act(async () => fireEvent.keyDown(window, { key: 's', code: 'KeyS', ctrlKey: true })); await waitFor(() => expect(window.inC.project.save).toHaveBeenCalledOnce())
  expect(decodeNativeProject(vi.mocked(window.inC.project.save).mock.calls[0]![0].contents)).toEqual(data.project)
})

const historyCases = ['closed picker', 'file shortcut', 'edit menu', 'command search'].flatMap(route =>
  ['undo', 'redo'].map(direction => ({ route, direction })),
)

async function openEqualStaffTexts() {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const { project, label, choiceLabel } = selectedTextSaveDraftFixture('staffTexts', 'change')
  const marks = project.score.staffTexts!
  marks[0]!.text = marks[1]!.text
  vi.mocked(window.inC.project.open).mockResolvedValueOnce({
    filePath: '/fixture/text.chromatics', fileName: 'text.chromatics', contents: encodeNativeProject(project),
  })
  const { App } = await import('./App')
  render(<App />)
  openStudioWorkspace('파일')
  fireEvent.click(screen.getByRole('button', { name: '프로젝트 열기' }))
  const mark = (index: number) => document.querySelector<HTMLButtonElement>(
    `.notation-staff-text-target[data-staff-text-id="${marks[index]!.id}"]`,
  )!
  await waitFor(() => expect(mark(0)).toBeInTheDocument())
  const input = () => screen.getByRole('textbox', { name: label })
  const picker = () => screen.getByRole('combobox', { name: choiceLabel })
  fireEvent.click(mark(0))
  const first = input()
  fireEvent.change(first, { target: { value: '첫째 확정' } })
  fireEvent.keyDown(first, { key: 'Enter' })
  const edited = structuredClone(playbackMockState.lastScore!)
  expect(edited.staffTexts![0]!.text).toBe('첫째 확정')
  return { mark, input, picker, project, edited }
}

it.each(historyCases)('protects the staff text draft on $route $direction and allows a clean retry', async ({ route, direction }) => {
  const { mark, input, picker, project, edited } = await openEqualStaffTexts()
  const redo = direction === 'redo'
  if (redo) fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })

  fireEvent.click(mark(1))
  const second = input()
  act(() => second.focus())
  fireEvent.change(second, { target: { value: '둘째 미확정' } })
  const historyKey = { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: redo }
  if (route === 'closed picker') {
    const choice = picker()
    act(() => choice.focus())
    fireEvent.keyDown(choice, { key: 'Enter' })
    fireEvent.keyDown(choice, { key: 'Home' })
    fireEvent.keyDown(choice, { key: 'Escape' })
    expect(choice).toHaveAttribute('aria-expanded', 'false')
    fireEvent.keyDown(choice, historyKey)
  } else {
    const menu = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
    const name = redo ? '다시 실행' : '실행 취소'
    const trigger = menu.getByRole('button', { name: route === 'command search' ? '도구' : '파일' })
    act(() => trigger.focus())
    expect(second).toHaveValue('둘째 미확정')
    if (route === 'file shortcut') {
      fireEvent.keyDown(trigger, historyKey)
    } else if (route === 'edit menu') {
      fireEvent.click(menu.getByRole('button', { name: '편집' }))
      fireEvent.click(menu.getByRole('menuitem', { name }))
    } else {
      fireEvent.click(trigger)
      fireEvent.click(menu.getByRole('menuitem', { name: '명령 검색' }))
      const search = screen.getByRole('searchbox', { name: '명령 찾기' })
      fireEvent.change(search, { target: { value: name } })
      fireEvent.keyDown(search, { key: 'Enter' })
    }
  }
  await waitFor(() => expect(input()).toHaveFocus())
  expect(playbackMockState.lastScore).toEqual(redo ? project.score : edited)
  expect(mark(1)).toHaveAttribute('aria-pressed', 'true')
  expect(second).toHaveValue('둘째 미확정')
  expect(second).toHaveFocus()
  expect(second).toHaveAccessibleDescription(/실행 취소 또는 다시 실행을 시도하세요/)

  fireEvent.keyDown(second, { key: 'Escape' })
  act(() => picker().focus())
  fireEvent.keyDown(picker(), historyKey)
  expect(playbackMockState.lastScore).toEqual(redo ? edited : project.score)
  expect(window.inC.project.save).not.toHaveBeenCalled()
})

it.each(['Delete', 'Backspace', 'edit menu', 'command search', 'file tools'])(
  'protects the staff text draft from deletion via %s until cancellation',
  async route => {
    const { mark, input, edited } = await openEqualStaffTexts()
    fireEvent.click(mark(1))
    const field = input()
    act(() => field.focus())
    fireEvent.change(field, { target: { value: '둘째 초안' } })
    const menu = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
    const trigger = menu.getByRole('button', { name: route === 'command search' ? '도구' : '파일' })
    act(() => trigger.focus())
    const name = '선택 보표 글자 지우기'
    if (route === 'command search') {
      fireEvent.click(trigger)
      fireEvent.click(menu.getByRole('menuitem', { name: '명령 검색' }))
      const search = screen.getByRole('searchbox', { name: '명령 찾기' })
      fireEvent.change(search, { target: { value: name } })
      fireEvent.keyDown(search, { key: 'Enter' })
    } else if (route === 'edit menu') {
      fireEvent.click(menu.getByRole('button', { name: '편집' }))
      fireEvent.click(menu.getByRole('menuitem', { name }))
    } else if (route === 'file tools') {
      openStudioWorkspace('파일')
      fireEvent.click(screen.getByRole('button', { name }))
    } else {
      // Plain deletion keys belong to a focused menu trigger. The score owns them after focus returns.
      fireEvent.keyDown(trigger, { key: route, code: route })
      expect(trigger).toHaveFocus()
      expect(field).toHaveValue('둘째 초안')
      act(() => mark(1).focus())
      fireEvent.keyDown(mark(1), { key: route, code: route })
    }
    await waitFor(() => {
      expect(playbackMockState.lastScore).toEqual(edited)
      expect(field).toHaveFocus()
    })
    expect(field).toHaveValue('둘째 초안')
    expect(field).toHaveAccessibleDescription(/선택한 표기를 지우세요/)
    expect(mark(1)).toHaveAttribute('aria-pressed', 'true')

    fireEvent.keyDown(field, { key: 'Escape' })
    fireEvent.keyDown(window, { key: 'Delete', code: 'Delete' })
    expect(playbackMockState.lastScore?.staffTexts).toEqual(edited.staffTexts!.filter((_, i) => i !== 1))
    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
    await waitFor(() => expect(playbackMockState.lastScore).toEqual(edited))
    expect(mark(1)).toHaveAttribute('aria-pressed', 'true')
    expect(input()).toHaveValue(edited.staffTexts![1]!.text)
  },
)

const structureCases = [
  { action: '마디 삭제', setup: undefined },
  { action: '마디 추가', setup: undefined },
  { action: '보표 추가', setup: undefined },
  { action: '보표 삭제', setup: '보표 추가' },
  { action: '파트 추가', setup: undefined },
  { action: '파트 삭제', setup: '파트 추가' },
  { action: '파트 아래로 이동', setup: '파트 추가' },
]

it.each(structureCases)('protects deferred staff text during measure or part changes via $action', async ({ action, setup }) => {
  const { mark, input } = await openEqualStaffTexts()
  const clickAction = (name: string) => {
    openStudioWorkspace('악보')
    const button = screen.getByRole('button', { name })
    expect(button).toBeEnabled()
    fireEvent.click(button)
  }
  if (setup) clickAction(setup)
  const before = structuredClone(playbackMockState.lastScore!)
  fireEvent.click(mark(1))
  const field = input()
  act(() => field.focus())
  fireEvent.change(field, { target: { value: '둘째 초안' } })
  const menu = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
  act(() => menu.getByRole('button', { name: '파일' }).focus())
  clickAction(action)
  expect(playbackMockState.lastScore).toEqual(before)
  expect(mark(1)).toHaveAttribute('aria-pressed', 'true')
  await waitFor(() => expect(field).toHaveFocus())
  expect(field).toHaveValue('둘째 초안')
  expect(field).toHaveAccessibleDescription(/악보 구조를 변경하세요/)

  fireEvent.keyDown(field, { key: 'Escape' })
  clickAction(action)
  const after = playbackMockState.lastScore!
  const delta = action.endsWith('추가') ? 1 : -1
  if (action.startsWith('마디')) {
    expect(after.parts[0]!.staves[0]!.measures).toHaveLength(before.parts[0]!.staves[0]!.measures.length + delta)
  } else if (action.startsWith('보표')) {
    expect(after.parts[0]!.staves).toHaveLength(before.parts[0]!.staves.length + delta)
  } else if (action.endsWith('이동')) {
    expect(after.parts[1]!.id).toBe(before.parts[0]!.id)
  } else {
    expect(after.parts).toHaveLength(before.parts.length + delta)
  }
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(before))
  expect(mark(1)).toHaveAttribute('aria-pressed', 'true')
})

it.each([
  { draft: '', key: 'Escape' },
  { draft: '둘째 초안', key: 'Enter' },
])('keeps a blocked draft through window deactivation until $key', async ({ draft, key }) => {
  const { mark, input } = await openEqualStaffTexts()
  const before = structuredClone(playbackMockState.lastScore!)
  fireEvent.click(mark(1))
  const field = input()
  act(() => field.focus())
  fireEvent.change(field, { target: { value: draft } })
  const menu = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
  act(() => menu.getByRole('button', { name: '파일' }).focus())
  openStudioWorkspace('악보')
  fireEvent.click(screen.getByRole('button', { name: '마디 삭제' }))
  await waitFor(() => expect(field).toHaveFocus())

  // Chromium retains the active element when its window loses focus.
  const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
  try {
    fireEvent.focusOut(field, { relatedTarget: null })
  } finally {
    focus.mockRestore()
  }
  expect(playbackMockState.lastScore).toEqual(before)
  expect(mark(1)).toHaveAttribute('aria-pressed', 'true')
  expect(field).toHaveValue(draft)
  expect(field).toHaveAccessibleDescription(/악보 구조를 변경하세요/)

  fireEvent.keyDown(field, { key })
  if (key === 'Enter') before.staffTexts![1]!.text = draft
  expect(playbackMockState.lastScore).toEqual(before)
})
