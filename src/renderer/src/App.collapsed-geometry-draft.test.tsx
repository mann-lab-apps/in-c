// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, it } from 'vitest'
import { geometrySaveDraftFixture } from '../../testing/geometry-save-draft-fixture'
import { chooseSpanReference, playbackMockState, registerAppTestHooks } from './App.test-harness'
import { draftGuidance, firstDraftSave, openDraftProject, pressDraftSave } from './App.save-draft-harness'
import { spanPropertyButton } from './App.edit-controls-harness'
registerAppTestHooks()
it.each([
  { kind: 'auto-to-zero' as const, confirm: true }, { kind: 'auto-to-zero' as const, confirm: false },
  { kind: 'zero-to-auto' as const, confirm: true }, { kind: 'zero-to-auto' as const, confirm: false },
  { kind: 'same-zero' as const, confirm: false }
])('studio.collapsed-geometry-draft $kind confirm=$confirm reveals only a genuinely pending field before saving', async ({ kind, confirm }) => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const data = geometrySaveDraftFixture(kind), source = data.project
  await openDraftProject('geometry.chromatics', source)
  chooseSpanReference('hairpin:geometry-save-span'); const disclosure = spanPropertyButton('배치 · 형상'); fireEvent.click(disclosure)
  const input = screen.getByRole('spinbutton', { name: data.label }); input.focus(); fireEvent.compositionStart(input); fireEvent.change(input, { target: { value: data.draft } }); act(() => input.blur()); disclosure.focus(); fireEvent.click(disclosure)
  expect(disclosure).toHaveAttribute('aria-expanded', 'false'); expect(input).not.toBeVisible()
  if (data.blocked) {
    await pressDraftSave(disclosure)
    expect(window.inC.project.save).not.toHaveBeenCalled(); expect(disclosure).toHaveFocus(); expect(disclosure).toHaveAttribute('aria-expanded', 'false')
  }
  fireEvent.compositionEnd(input)
  await pressDraftSave(disclosure, { metaKey: true })
  if (data.blocked) {
    expect(window.inC.project.save).not.toHaveBeenCalled()
    await waitFor(() => expect(disclosure).toHaveAttribute('aria-expanded', 'true'))
    expect(input).toBeVisible(); await waitFor(() => expect(input).toHaveFocus()); expect(input).toHaveAccessibleDescription(draftGuidance)
    fireEvent.keyDown(input, { key: confirm ? 'Enter' : 'Escape' }); fireEvent.blur(input); expect(window.inC.project.save).not.toHaveBeenCalled()
    await pressDraftSave(window)
  } else expect(disclosure).toHaveAttribute('aria-expanded', 'false')
  const expected = structuredClone(source); expected.score.hairpins![0]!.engraving = confirm ? data.next : data.initial
  expect(await firstDraftSave()).toEqual(expected)
  if (data.blocked && confirm) { fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true }); expect(playbackMockState.lastScore).toEqual(source.score) }
})
