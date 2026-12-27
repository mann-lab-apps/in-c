// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { partLabelSaveDraftFixture, partLabelSaveDraftKinds } from '../../testing/part-label-save-draft-fixture'
import { openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'
import { draftGuidance, firstDraftSave, openDraftProject, pressDraftSave, writeDraftFiles } from './App.save-draft-harness'

registerAppTestHooks()
it.each(partLabelSaveDraftKinds.flatMap(kind => [{ ctrlKey: true }, { metaKey: true, shiftKey: true }].map(modifier => ({ kind, modifier }))))('studio.part-label-save-native $kind with $modifier keeps names, neighbor, undo and save timing', async ({ kind, modifier }) => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const data = partLabelSaveDraftFixture(kind)
  const contents = await openDraftProject('part.chromatics', data.project)
  openStudioWorkspace('악보'); const field = screen.getByRole('textbox', { name: data.label }); expect(field).toHaveValue(data.value); field.focus(); fireEvent.change(field, { target: { value: data.draft } })
  await pressDraftSave(field, modifier)
  if (data.blocked) {
    expect(window.inC.project.save).not.toHaveBeenCalled(); expect(playbackMockState.lastScore).toEqual(data.project.score); expect(field).toHaveFocus()
    expect(field).toHaveAccessibleDescription(draftGuidance)
    fireEvent.keyDown(field, { key: data.confirm ? 'Enter' : 'Escape' }); fireEvent.blur(field)
    expect(window.inC.project.save).not.toHaveBeenCalled()
    const confirmed = screen.getByRole('textbox', { name: data.label }); confirmed.focus(); await pressDraftSave(confirmed)
  }
  expect(await firstDraftSave()).toEqual(data.expected)
  if (data.changed) {
    fireEvent.blur(field); fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true }); expect(playbackMockState.lastScore).toEqual(data.project.score)
    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: true }); expect(playbackMockState.lastScore).toEqual(data.expected.score)
  }
  if (process.env.DDIRORI_PART_LABEL_SAVE_QA_DIR && 'ctrlKey' in modifier) {
    const { label, draft, blocked, confirm, changed, value } = data
    writeDraftFiles(process.env.DDIRORI_PART_LABEL_SAVE_QA_DIR, kind, {
      contents, expected: data.expected,
      details: { kind, label, draft, blocked, confirm, changed, value }
    })
  }
  expect(playbackMockState.play).not.toHaveBeenCalled(); expect(playbackMockState.playFromEvent).not.toHaveBeenCalled()
}, 15_000)
