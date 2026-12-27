// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { geometrySaveDraftFixture, geometrySaveDraftKinds } from '../../testing/geometry-save-draft-fixture'
import { serializeMusicXmlWithReport } from '../../musicxml'
import { serializeMidi } from './midi/serialize-midi'
import { chooseSpanReference, playbackMockState, registerAppTestHooks } from './App.test-harness'
import { draftGuidance, firstDraftSave, openDraftProject, pressDraftSave, writeDraftFiles } from './App.save-draft-harness'
import { savePartRevision } from './App.part-output-harness'
registerAppTestHooks()
it.each(geometrySaveDraftKinds.flatMap(kind => [{ ctrlKey: true }, { metaKey: true, shiftKey: true }].map(modifier => ({ kind, modifier }))))('studio.geometry-save-native $kind with $modifier preserves geometry/history and musical exchange', async ({ kind, modifier }) => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const data = geometrySaveDraftFixture(kind), initial = structuredClone(data.project), originalMidi = serializeMidi(initial.score), originalXml = serializeMusicXmlWithReport(initial.score).contents
  const contents = await openDraftProject('geometry.chromatics', initial)
  chooseSpanReference('hairpin:geometry-save-span'); fireEvent.click(screen.getByText('배치 · 형상'))
  const field = screen.getByRole('spinbutton', { name: data.label }); field.focus()
  if (kind === 'same-auto') fireEvent.change(field, { target: { value: '2.25' } })
  fireEvent.change(field, { target: { value: data.draft } }); await pressDraftSave(field, modifier)
  if (data.blocked) {
    expect(window.inC.project.save).not.toHaveBeenCalled(); expect(field).toHaveFocus(); expect(field).toHaveAccessibleDescription(draftGuidance)
    expect(playbackMockState.lastScore).toEqual(initial.score); expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음')
    fireEvent.keyDown(field, { key: data.confirm ? 'Enter' : 'Escape', code: data.confirm ? 'Enter' : 'Escape' }); fireEvent.blur(field)
    expect(screen.queryByText(draftGuidance)).not.toBeInTheDocument()
    field.focus(); await pressDraftSave(field)
  }
  const saved = await firstDraftSave(), expected = structuredClone(initial)
  if (data.next) expected.score.hairpins![0].engraving = data.next
  else delete expected.score.hairpins![0].engraving
  expect(saved).toEqual(expected); expect(serializeMidi(saved.score)).toEqual(originalMidi); expect(serializeMusicXmlWithReport(saved.score).contents).toBe(originalXml)
  fireEvent.blur(field)
  if (data.blocked && data.confirm) {
    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
    expect(await savePartRevision(2)).toEqual(initial)
  }
  const root = process.env.DDIRORI_GEOMETRY_SAVE_QA_DIR
  if (root && 'ctrlKey' in modifier) {
    const { field, label, draft, blocked, confirm, initial, next } = data
    writeDraftFiles(root, kind, {
      contents, expected, details: { kind, field, label, draft, blocked, confirm, initial, next },
      exchange: { midi: originalMidi, xml: originalXml }
    })
  }
  expect(playbackMockState.play).not.toHaveBeenCalled(); expect(playbackMockState.playFromEvent).not.toHaveBeenCalled()
}, 15_000)
