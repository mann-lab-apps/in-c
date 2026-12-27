// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { serializeMusicXml } from '../../musicxml'
import { focusTestBody, playbackMockState } from './App.test-harness'
import { failProjectOpen, openReadingReport, press, registerReportTestHooks, scoreButton, selectTextValue } from './App.report-harness'

registerReportTestHooks()

async function setup(status: 'stopped' | 'paused' | 'playing' = 'stopped') {
  const { report, rerender } = await openReadingReport('reading.musicxml')
  fireEvent.keyDown(window, { key: 'ArrowUp', code: 'ArrowUp' })
  await failProjectOpen('Owned file read failure')
  playbackMockState.value.status = status
  rerender()
  playbackMockState.play.mockClear(); playbackMockState.playFromEvent.mockClear(); playbackMockState.pause.mockClear()
  return { report, score: structuredClone(playbackMockState.lastScore!),
    selection: screen.getByTestId('notation-preview').getAttribute('data-selected-event-address'),
    selected: screen.getByTestId('notation-preview').getAttribute('data-selected-event-id')!,
    dirty: document.querySelector('.studio-document__state')!.textContent,
    history: [...document.querySelector('.editor-status')!.children].find(n => /^\d+회 수정$/.test(n.textContent!))!.textContent }
}
function space(target: Element, init: KeyboardEventInit = {}) {
  return press(target, ' ', { code: 'Space', ...init })
}
function unchanged(s: Awaited<ReturnType<typeof setup>>) {
  expect(playbackMockState.lastScore).toEqual(s.score)
  expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-address', s.selection!)
  expect(document.querySelector('.studio-document__state')!.textContent).toBe(s.dirty)
  expect(document.querySelector('.editor-status')).toHaveTextContent(s.history!)
  expect(playbackMockState.play).not.toHaveBeenCalled()
  expect(playbackMockState.playFromEvent).not.toHaveBeenCalled()
  expect(playbackMockState.pause).not.toHaveBeenCalled()
}

it.each((['primary', 'report'] as const).flatMap(surface => (['stopped', 'paused', 'playing'] as const).map(status => ({ surface, status }))))(
  'keeps selected $surface text Space with the reader while transport is $status', async ({ surface, status }) => {
    const s = await setup(status)
    focusTestBody()
    const text = selectTextValue(surface === 'primary' ? document.querySelector('.studio-status__result')! : s.report.querySelector('li > :is(p,span)')!)
    expect(space(document.body).defaultPrevented).toBe(false)
    unchanged(s)
    expect(document.getSelection()!.toString()).toBe(text)
    expect(window.inC.musicXml.save).not.toHaveBeenCalled()
    expect(window.inC.project.save).not.toHaveBeenCalled()
  }
)
it.each(['collapsed', 'score-focus', 'hidden'] as const)('keeps ordinary Space playback for %s', async scenario => {
  const s = await setup()
  focusTestBody()
  const text = document.querySelector('.studio-status__result')! as HTMLElement
  let target: Element = document.body
  if (scenario === 'score-focus') { target = scoreButton(s.selected); act(() => (target as HTMLElement).focus()) }
  selectTextValue(text)
  if (scenario === 'collapsed') document.getSelection()!.collapseToStart()
  if (scenario === 'hidden') text.hidden = true
  try {
    expect(space(target).defaultPrevented).toBe(true)
    expect(playbackMockState.play.mock.calls.length + playbackMockState.playFromEvent.mock.calls.length).toBe(1)
    expect(playbackMockState.pause).not.toHaveBeenCalled()
    expect(playbackMockState.lastScore).toEqual(s.score)
  } finally { text.hidden = false }
})
it.each([{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { shiftKey: true }, { isComposing: true }, { keyCode: 229 }])(
  'keeps modified/IME Space with its existing owner: %j', async init => {
    const s = await setup(); focusTestBody(); selectTextValue(document.querySelector('.studio-status__result')!)
    expect(space(document.body, init).defaultPrevented).toBe(false)
    unchanged(s)
  }
)
it('keeps technical disclosure activation local and retains document save/undo/redo', async () => {
  const s = await setup(), technical = within(s.report).getByRole('button', { name: '기술 정보' })
  fireEvent.click(technical); act(() => technical.focus()); selectTextValue(s.report.querySelector('code')!)
  expect(space(technical).defaultPrevented).toBe(false); unchanged(s)
  focusTestBody(); selectTextValue(document.querySelector('.studio-status__result')!)
  const save = new KeyboardEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true, bubbles: true, cancelable: true })
  fireEvent(document.body, save); expect(save.defaultPrevented).toBe(true)
  await waitFor(() => expect(window.inC.musicXml.save).toHaveBeenCalledOnce())
  expect(vi.mocked(window.inC.musicXml.save).mock.calls[0]![0].contents).toBe(serializeMusicXml(s.score))
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
  expect(playbackMockState.lastScore).not.toEqual(s.score)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
  expect(playbackMockState.lastScore).toEqual(s.score)
  expect(document.querySelector('.editor-status')).toHaveTextContent('1회 수정')
})

it('includes the approved reading exception in the actual bundled shortcut source', async () => {
  const { studioShortcutMarkdown } = await import('./studio-shortcuts')
  const markdown = studioShortcutMarkdown()
  expect(markdown).toContain('표시된 오류·경고 안내 글자를 선택해 읽는 동안에는 Space로 재생하거나 일시정지하지 않습니다.')
  expect(markdown).toContain('글자 선택을 해제하거나 악보로 돌아오면 기존 Space 동작을 사용합니다.')
})
