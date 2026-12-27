// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { repeatSaveDraftFixture, repeatSaveDraftKinds } from '../../testing/repeat-save-draft-fixture'
import { openNotationSettings, playbackMockState, registerAppTestHooks } from './App.test-harness'
import { previewButton } from './App.edit-controls-harness'
import { draftGuidance, firstDraftSave, openDraftProject, pressDraftSave, writeDraftFiles } from './App.save-draft-harness'

registerAppTestHooks()
it.each(repeatSaveDraftKinds.flatMap(kind => [{ ctrlKey: true }, { metaKey: true, shiftKey: true }].map(modifier => ({ kind, modifier }))))('studio.repeat-save-native $kind with $modifier preserves repeat scope, one history command and exact saved snapshot', async ({ kind, modifier }) => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const data = repeatSaveDraftFixture(kind)
  const contents = await openDraftProject('repeat.chromatics', data.project); fireEvent.click(previewButton('1마디 선택')); openNotationSettings('repeat')
  const field = screen.getByRole('spinbutton', { name: data.label }); expect(field).toBeEnabled(); expect(field).toHaveValue(2); field.focus()
  if (kind === 'same') fireEvent.change(field, { target: { value: '3' } })
  fireEvent.change(field, { target: { value: data.draft } }); await pressDraftSave(field, modifier)
  if (data.blocked) {
    expect(window.inC.project.save).not.toHaveBeenCalled(); expect(playbackMockState.lastScore).toEqual(data.project.score); expect(field).toHaveFocus(); expect(field).toHaveAccessibleDescription(expect.stringContaining(draftGuidance))
    fireEvent.keyDown(field, { key: data.confirm ? 'Enter' : 'Escape' }); fireEvent.blur(field); expect(window.inC.project.save).not.toHaveBeenCalled()
    const confirmed = screen.getByRole('spinbutton', { name: data.label }); confirmed.focus(); await pressDraftSave(confirmed)
  }
  expect(await firstDraftSave()).toEqual(data.expected)
  if (data.changed) {
    fireEvent.blur(screen.getByRole('spinbutton', { name: data.label })); fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true }); expect(playbackMockState.lastScore).toEqual(data.project.score)
    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: true }); expect(playbackMockState.lastScore).toEqual(data.expected.score)
  }
  if (process.env.DDIRORI_REPEAT_SAVE_QA_DIR && 'ctrlKey' in modifier) {
    const { label, draft, blocked, confirm, changed, confirmedCount, measureId } = data
    writeDraftFiles(process.env.DDIRORI_REPEAT_SAVE_QA_DIR, kind, {
      contents, expected: data.expected,
      details: { kind, label, draft, blocked, confirm, changed, confirmedCount, measureId }
    })
  }
  expect(playbackMockState.play).not.toHaveBeenCalled(); expect(playbackMockState.playFromEvent).not.toHaveBeenCalled()
}, 15_000)
