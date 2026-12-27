// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { tempoSaveDraftFixture, tempoSaveDraftKinds } from '../../testing/tempo-save-draft-fixture'
import { serializeMusicXmlWithReport } from '../../musicxml'
import { serializeMidi } from './midi/serialize-midi'
import { openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'
import { draftGuidance, firstDraftSave, openDraftProject, pressDraftSave, writeDraftFiles } from './App.save-draft-harness'

registerAppTestHooks()
it.each(tempoSaveDraftKinds.flatMap(kind => [{ ctrlKey: true }, { metaKey: true, shiftKey: true }].map(modifier => ({ kind, modifier }))))('studio.tempo-save-native $kind with $modifier preserves target identity, neighbor, history and save timing', async ({ kind, modifier }) => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const data = tempoSaveDraftFixture(kind)
  const contents = await openDraftProject('tempo.chromatics', data.project)
  openStudioWorkspace('악보'); const field = screen.getByRole('spinbutton', { name: data.label }); expect(field).toHaveValue(data.value ?? null); field.focus()
  if (kind === 'empty-control') fireEvent.change(field, { target: { value: '90' } })
  fireEvent.change(field, { target: { value: data.draft } }); await pressDraftSave(field, modifier)
  if (data.blocked) {
    expect(window.inC.project.save).not.toHaveBeenCalled(); expect(playbackMockState.lastScore).toEqual(data.project.score)
    expect(field).toHaveFocus(); expect(field).toHaveAccessibleDescription(expect.stringContaining(draftGuidance))
    if (kind === 'clamp-low') {
      fireEvent.keyDown(field, { key: 'Enter' }); fireEvent.blur(field)
      expect(playbackMockState.lastScore).toEqual(data.project.score); expect(field).toHaveValue(0); expect(field).toHaveAttribute('aria-invalid', 'true')
    }
    fireEvent.keyDown(field, { key: data.confirm ? 'Enter' : 'Escape' }); fireEvent.blur(field)
    expect(window.inC.project.save).not.toHaveBeenCalled()
    const confirmed = screen.getByRole('spinbutton', { name: data.label })
    confirmed.focus(); await pressDraftSave(confirmed)
  }
  const saved = await firstDraftSave()
  expect(saved).toEqual(data.expected)
  const exchange = {
    midi: serializeMidi(data.expected.score),
    xml: serializeMusicXmlWithReport(data.expected.score).contents
  }
  expect(serializeMidi(saved.score)).toEqual(exchange.midi)
  expect(serializeMusicXmlWithReport(saved.score).contents).toBe(exchange.xml)
  if (data.changed) {
    fireEvent.blur(field); fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true }); expect(playbackMockState.lastScore).toEqual(data.project.score)
    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: true }); expect(playbackMockState.lastScore).toEqual(data.expected.score)
  }
  if (process.env.DDIRORI_TEMPO_SAVE_QA_DIR && 'ctrlKey' in modifier) {
    const { label, draft, blocked, confirm, changed, value } = data
    writeDraftFiles(process.env.DDIRORI_TEMPO_SAVE_QA_DIR, kind, {
      contents, expected: data.expected, exchange,
      details: { kind, label, draft, blocked, confirm, changed, value }
    })
  }
  expect(playbackMockState.play).not.toHaveBeenCalled(); expect(playbackMockState.playFromEvent).not.toHaveBeenCalled()
}, 15_000)
