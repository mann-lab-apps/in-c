// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, it } from 'vitest'
import { geometrySaveDraftFixture, geometrySaveDraftKinds } from '../../testing/geometry-save-draft-fixture'
import { tempoSaveDraftFixture, tempoSaveDraftKinds } from '../../testing/tempo-save-draft-fixture'
import { createPartSpanResetFixture } from '../../testing/part-span-reset-fixture'
import { encodeNativeProject } from '../../project/schema'
import { chooseSpanReference, openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'
import { workspaceButton } from './App.edit-controls-harness'
import { draftGuidance, firstDraftSave, openDraftProject, pressDraftSave, writeDraftFiles } from './App.save-draft-harness'
import { savePartRevision } from './App.part-output-harness'
registerAppTestHooks()
const cases = [
  ...geometrySaveDraftKinds.map(kind => ({ family: 'geometry' as const, ...geometrySaveDraftFixture(kind) })),
  ...tempoSaveDraftKinds.map(kind => ({ family: 'tempo' as const, ...tempoSaveDraftFixture(kind) })),
  ...['change', 'invalid', 'empty', 'equal'].map(kind => {
    const project = createPartSpanResetFixture(), expected = structuredClone(project), value = project.partLayouts.find(p => p.partId === 'P2')!.layout.pageSetup!.pageMarginMm!
    if (kind === 'change') expected.partLayouts.find(p => p.partId === 'P2')!.layout.pageSetup!.pageMarginMm = 17
    return { family: 'page' as const, kind, project, expected, label: 'PDF 여백 mm', draft: kind === 'change' ? '17' : kind === 'invalid' ? '31' : kind === 'empty' ? '' : `${value}.0`, blocked: kind !== 'equal', confirm: kind === 'change', value }
  })
]
it.each(cases)('studio.numeric-document-guard $family $kind retains composition-blurred draft ownership and exact semantics', async data => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const source = structuredClone(data.project), expected = structuredClone('expected' in data ? data.expected : data.project)
  if (data.family === 'geometry') { if (data.next) expected.score.hairpins![0]!.engraving = data.next; else delete expected.score.hairpins![0]!.engraving }
  const contents = encodeNativeProject(source)
  const root = process.env.DDIRORI_NUMERIC_DRAFT_QA_DIR
  if (root) {
    const { family, kind, label, draft, confirm, blocked } = data
    writeDraftFiles(root, `${data.family}-${data.kind}`, {
      contents, expected, details: { family, kind, label, draft, confirm, blocked }
    })
  }
  await openDraftProject('numeric.chromatics', source, contents)
  if (data.family === 'geometry') { chooseSpanReference('hairpin:geometry-save-span'); fireEvent.click(screen.getByText('배치 · 형상')) }
  else openStudioWorkspace(data.family === 'tempo' ? '악보' : '내보내기')
  const input = screen.getByRole('spinbutton', { name: data.label }); input.focus(); fireEvent.compositionStart(input)
  // Ensure automatic/empty controls have a real edited draft before restoring
  // their semantically unchanged representation.
  if (data.kind === 'same-auto' || data.kind === 'empty-control') fireEvent.change(input, { target: { value: '2.25' } })
  fireEvent.change(input, { target: { value: data.draft } }); act(() => input.blur())
  const other = workspaceButton('악보로 이동'); other.focus()
  if (data.blocked) {
    await pressDraftSave(other)
    expect(window.inC.project.save).not.toHaveBeenCalled(); expect(other).toHaveFocus(); expect(input).not.toHaveAccessibleDescription(expect.stringContaining(draftGuidance))
  }
  fireEvent.compositionEnd(input)
  await pressDraftSave(other, { metaKey: true, shiftKey: true })
  if (data.blocked) {
    expect(window.inC.project.save).not.toHaveBeenCalled(); expect(playbackMockState.lastScore).toEqual(source.score)
    await waitFor(() => expect(input).toHaveFocus()); expect(input).toHaveAccessibleDescription(expect.stringContaining(draftGuidance)); expect(input).toHaveValue(data.draft === '' ? null : Number(data.draft))
    fireEvent.keyDown(input, { key: data.confirm ? 'Enter' : 'Escape' }); fireEvent.blur(input)
    expect(window.inC.project.save).not.toHaveBeenCalled()
    await pressDraftSave(window)
  }
  expect(await firstDraftSave()).toEqual(expected)
  if (data.blocked && data.confirm) {
    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true }); expect(playbackMockState.lastScore).toEqual(source.score)
    expect(await savePartRevision(2)).toEqual(source)
  }
  expect(playbackMockState.play).not.toHaveBeenCalled(); expect(playbackMockState.playFromEvent).not.toHaveBeenCalled()
})
