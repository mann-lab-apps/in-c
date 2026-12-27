// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createMidiWarningScore, midiWarningRestOracle } from '../../testing/midi-warning-fixture'
import { createNativeProject } from '../../project/schema'
import { openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'
import { draftGuidance, firstDraftSave, openDraftProject, pressDraftSave } from './App.save-draft-harness'
import { savePartRevision } from './App.part-output-harness'

registerAppTestHooks()
it.each([{ ctrlKey: true }, { metaKey: true }, { ctrlKey: true, shiftKey: true }, { metaKey: true, shiftKey: true }].flatMap(modifier => [17, 31].map(draft => ({ modifier, draft }))))('studio.save-number-draft preserves model and history through $modifier draft $draft', async ({ modifier, draft }) => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const project = createNativeProject(midiWarningRestOracle(createMidiWarningScore('percussion')))
  const first = project.score.parts[0]!.id
  project.view = { mode: 'part', partId: first }
  project.partLayouts = [{ partId: first, title: 'Part draft guard', layout: { pageSetup: { pageSize: 'a4', orientation: 'portrait', pageMarginMm: 8, staffSizePercent: 100, systemSpacingPercent: 100 } } }]
  await openDraftProject('draft.chromatics', project)
  const scoreReference = playbackMockState.lastScore
  openStudioWorkspace('내보내기'); const field = screen.getByRole('spinbutton', { name: 'PDF 여백 mm' })
  const selection = screen.getByTestId('notation-preview').getAttribute('data-selected-event-address')
  field.focus(); fireEvent.change(field, { target: { value: String(draft) } })
  await act(async () => { for (let n = 0; n < 2; n++) fireEvent.keyDown(field, { key: 's', code: 'KeyS', ...modifier }) })
  expect(window.inC.project.save).not.toHaveBeenCalled(); expect(window.inC.musicXml.save).not.toHaveBeenCalled()
  expect(field).toHaveValue(draft); expect(field).toHaveFocus(); expect(field).toHaveAccessibleDescription(draftGuidance)
  expect(playbackMockState.lastScore).toBe(scoreReference)
  expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-address', selection!)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음')
  fireEvent.keyDown(field, { key: draft === 17 ? 'Enter' : 'Escape', code: draft === 17 ? 'Enter' : 'Escape' }); fireEvent.blur(field)
  expect(screen.queryByText(draftGuidance)).not.toBeInTheDocument()
  field.focus(); await pressDraftSave(field)
  const saved = await firstDraftSave()
  const expected = structuredClone(project); expected.partLayouts[0]!.layout.pageSetup!.pageMarginMm = draft === 17 ? 17 : 8
  expect(saved).toEqual(expected); expect(playbackMockState.lastScore).toBe(scoreReference)
  fireEvent.blur(field)
  if (draft === 17) {
    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
    expect(await savePartRevision(2)).toEqual(project)
  }
  expect(playbackMockState.play).not.toHaveBeenCalled(); expect(playbackMockState.playFromEvent).not.toHaveBeenCalled()
}, 15_000)
