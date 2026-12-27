// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { selectedTextSaveDraftFixture, textSaveCases } from '../../testing/selected-text-save-draft-fixture'
import { encodeNativeProject } from '../../project/schema'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { openPartFixture } from './App.part-output-harness'
import { previewButton } from './App.edit-controls-harness'
import { draftGuidance, firstDraftSave, openDraftProject, pressDraftSave, selectSecondText, writeDraftFiles } from './App.save-draft-harness'

registerAppTestHooks()
it.each(textSaveCases)('studio.selected-text-save-native $family $action keeps the second object identity, history and save timing', async ({ family, action }) => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const data = selectedTextSaveDraftFixture(family, action)
  const contents = await openDraftProject('text.chromatics', data.project)
  const field = selectSecondText(data); expect(field).toHaveValue(data.value); field.focus(); fireEvent.change(field, { target: { value: data.draft } })
  const modifier = action === 'remove' ? { metaKey: true, shiftKey: true } : { ctrlKey: true }
  await pressDraftSave(field, modifier)
  if (data.blocked) {
    expect(window.inC.project.save).not.toHaveBeenCalled(); expect(playbackMockState.lastScore).toEqual(data.project.score); expect(field).toHaveFocus()
    expect(field).toHaveAccessibleDescription(expect.stringContaining(draftGuidance))
    fireEvent.keyDown(field, { key: data.confirm ? 'Enter' : 'Escape' }); fireEvent.blur(field)
    expect(window.inC.project.save).not.toHaveBeenCalled()
    const confirmed = screen.getByRole('textbox', { name: data.label }); confirmed.focus(); await pressDraftSave(confirmed)
  }
  expect(await firstDraftSave()).toEqual(data.expected)
  if (data.changed) {
    fireEvent.blur(screen.getByRole('textbox', { name: data.label })); fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true }); expect(playbackMockState.lastScore).toEqual(data.project.score)
    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: true }); expect(playbackMockState.lastScore).toEqual(data.expected.score)
  }
  if (process.env.DDIRORI_TEXT_SAVE_QA_DIR) {
    const { label, choiceLabel, eventId, draft, blocked, confirm, changed, value } = data
    writeDraftFiles(process.env.DDIRORI_TEXT_SAVE_QA_DIR, data.kind, {
      contents, expected: data.expected,
      details: { kind: data.kind, label, choiceLabel, eventId, draft, blocked, confirm, changed, value }
    })
  }
  expect(playbackMockState.play).not.toHaveBeenCalled(); expect(playbackMockState.playFromEvent).not.toHaveBeenCalled()
}, 15_000)

it.each([
  { key: 'Enter', route: 'pointer' },
  { key: 'Escape', route: 'pointer' },
  { key: 'Enter', route: 'keyboard' },
  { key: 'Enter', route: 'measure command' },
])('keeps a draft deferred to the File menu during $route selection, then allows selection after $key', async ({ key, route }) => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const data = selectedTextSaveDraftFixture('staffTexts', 'change')
  await openPartFixture('text.chromatics', encodeNativeProject(data.project), data.project.score)
  const field = selectSecondText(data)
  act(() => field.focus())
  fireEvent.compositionStart(field)
  fireEvent.change(field, { target: { value: data.draft } })
  fireEvent.compositionEnd(field)
  const menu = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
  act(() => menu.getByRole('button', { name: '파일' }).focus())
  const selectNext = () => {
    if (route === 'keyboard') fireEvent.keyDown(window, { key: 'ArrowRight' })
    else if (route === 'measure command') {
      fireEvent.click(menu.getByRole('button', { name: '편집' }))
      fireEvent.click(menu.getByRole('menuitem', { name: '현재 마디 선택' }))
    } else fireEvent.click(previewButton('supported-note-2 선택'))
  }
  selectNext()
  await waitFor(() => expect(field).toHaveFocus())
  expect(field).toHaveValue(data.draft)
  expect(field).toHaveAccessibleDescription(/Enter로 값을 확정하거나 Escape로 취소한 뒤 악보를 선택하세요/)
  expect(document.querySelector('.editor-status')).toHaveTextContent('text.chromatics을 열었습니다.')
  expect(playbackMockState.lastScore).toEqual(data.project.score)

  fireEvent.keyDown(field, { key })
  selectNext()
  const nextField = screen.getByRole('textbox', { name: data.label })
  if (route === 'measure command') {
    const measureId = data.project.score.parts[0]!.staves[0]!.measures[0]!.id
    expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-measure-id', measureId)
  } else expect(nextField).toHaveValue('다음 마디')
  expect(nextField).not.toHaveAccessibleDescription(/악보를 선택하세요/)
  expect(document.querySelector('.editor-status')).toHaveTextContent('text.chromatics을 열었습니다.')
  expect(playbackMockState.lastScore).toEqual(key === 'Enter' ? data.expected.score : data.project.score)
}, 15_000)
