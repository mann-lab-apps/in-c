// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { partLabelSaveDraftFixture } from '../../testing/part-label-save-draft-fixture'
import { encodeNativeProject } from '../../project/schema'
import { chooseStaffTarget, openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'
import { fileAction } from './App.warning-harness'
import { draftGuidance, firstDraftSave, openDraftProject, pressDraftSave } from './App.save-draft-harness'

registerAppTestHooks()

const partLabels = () => within(document.querySelector<HTMLElement>('.studio-part-labels')!)

async function setup() {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const source = partLabelSaveDraftFixture('name-change').project
  await openDraftProject('part.chromatics', source); openStudioWorkspace('악보')
  return source
}
function leaveComposingDraft(draft = '조합 이름') {
  const name = partLabels().getByRole('textbox', { name: '현재 파트 이름' })
  name.focus(); fireEvent.compositionStart(name); fireEvent.change(name, { target: { value: draft } }); act(() => name.blur())
  partLabels().getByRole('textbox', { name: '현재 파트 약어' }).focus(); fireEvent.compositionEnd(name)
  return name
}
it.each(['ctrl', 'meta-save-as', 'file-button', 'xml-menu'] as const)('studio.composition-blur-save %s guides the pending owner before any IO and requires a fresh save', async channel => {
  const source = await setup(), name = leaveComposingDraft()
  expect(playbackMockState.lastScore).toEqual(source.score)
  if (channel === 'file-button') { openStudioWorkspace('파일'); fireEvent.click(fileAction('프로젝트 저장')) }
  else if (channel === 'xml-menu') {
    const menus = within(screen.getByRole('navigation', { name: '앱 메뉴' })); fireEvent.click(menus.getByRole('button', { name: '파일' })); fireEvent.click(menus.getByRole('menuitem', { name: 'MusicXML로 저장' }))
  } else await pressDraftSave(document.activeElement!, channel === 'ctrl' ? { ctrlKey: true } : { metaKey: true, shiftKey: true })
  expect(window.inC.project.save).not.toHaveBeenCalled(); expect(window.inC.musicXml.save).not.toHaveBeenCalled()
  await waitFor(() => { expect(name).toHaveFocus(); expect(name).toBeVisible(); expect(name).toHaveAccessibleDescription(draftGuidance) })
  expect(name).toHaveValue('조합 이름'); expect(playbackMockState.lastScore).toEqual(source.score)
  fireEvent.keyDown(name, { key: 'Enter', code: 'Enter' }); fireEvent.blur(name)
  expect(window.inC.project.save).not.toHaveBeenCalled(); expect(window.inC.musicXml.save).not.toHaveBeenCalled()
  await pressDraftSave(window)
  const saved = await firstDraftSave()
  const expected = structuredClone(source); expected.score.parts[0]!.name = '조합 이름'
  expect(saved).toEqual(expected)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true }); expect(playbackMockState.lastScore).toEqual(source.score)
  const menus = within(screen.getByRole('navigation', { name: '앱 메뉴' })); fireEvent.click(menus.getByRole('button', { name: '편집' })); expect(menus.getByRole('menuitem', { name: '실행 취소' })).toBeDisabled()
  expect(playbackMockState.play).not.toHaveBeenCalled(); expect(playbackMockState.playFromEvent).not.toHaveBeenCalled()
})
it.each(['equal', 'normal-blur', 'different-part', 'different-document'] as const)('studio.composition-blur-save can save %s after resolving the applicable draft', async kind => {
  const source = await setup(), expected = structuredClone(source)
  if (kind === 'normal-blur') {
    const name = partLabels().getByRole('textbox', { name: '현재 파트 이름' }); name.focus(); fireEvent.change(name, { target: { value: '확정 이름' } }); act(() => name.blur()); expected.score.parts[0]!.name = '확정 이름'
  } else {
    const old = leaveComposingDraft(kind === 'equal' ? `  ${source.score.parts[0]!.name}  ` : '이전 초안')
    if (kind === 'different-part') {
      chooseStaffTarget('mixed-part:mixed-staff'); openStudioWorkspace('악보'); fireEvent.blur(old)
    } else if (kind === 'different-document') {
      expected.score.title = 'Replacement document'
      vi.mocked(window.inC.project.open).mockResolvedValueOnce({ filePath: '/fixture/replacement.chromatics', fileName: 'replacement.chromatics', contents: encodeNativeProject(expected) })
      openStudioWorkspace('파일')
      fireEvent.click(fileAction('프로젝트 열기'))
      await screen.findByText('미확정 입력을 확정하거나 취소한 뒤 악보를 열어 주세요.')
      expect(window.inC.project.open).toHaveBeenCalledOnce()
      await waitFor(() => expect(old).toHaveFocus())
      expect(old).toHaveValue('이전 초안')
      expect(playbackMockState.lastScore).toEqual(source.score)

      fireEvent.keyDown(old, { key: 'Escape', code: 'Escape' })
      openStudioWorkspace('파일')
      fireEvent.click(fileAction('프로젝트 열기'))
      await waitFor(() => expect(playbackMockState.lastScore).toEqual(expected.score))
      fireEvent.blur(old)
    }
  }
  await pressDraftSave(document.activeElement!)
  expect(await firstDraftSave()).toEqual(expected)
  expect(screen.queryByText(draftGuidance)).not.toBeInTheDocument()
})
it('studio.composition-blur-save waits for composition without moving focus, then Escape cancels only the pending draft', async () => {
  const source = await setup(), name = partLabels().getByRole('textbox', { name: '현재 파트 이름' })
  name.focus(); fireEvent.compositionStart(name); fireEvent.change(name, { target: { value: '아직 조합' } }); act(() => name.blur())
  const abbreviation = partLabels().getByRole('textbox', { name: '현재 파트 약어' }); abbreviation.focus()
  await pressDraftSave(abbreviation)
  expect(window.inC.project.save).not.toHaveBeenCalled(); expect(abbreviation).toHaveFocus(); expect(screen.queryByText(draftGuidance)).not.toBeInTheDocument()
  fireEvent.compositionEnd(name); await pressDraftSave(abbreviation)
  await waitFor(() => expect(name).toHaveFocus()); expect(name).toHaveAccessibleDescription(draftGuidance)
  fireEvent.keyDown(name, { key: 'Escape' }); fireEvent.blur(name)
  expect(window.inC.project.save).not.toHaveBeenCalled(); expect(playbackMockState.lastScore).toEqual(source.score)
  await pressDraftSave(window)
  expect(await firstDraftSave()).toEqual(source)
})
it('studio.composition-blur-save confirms two remaining drafts separately without an automatic save or extra history', async () => {
  const source = await setup(), name = leaveComposingDraft('첫 이름'), abbreviation = partLabels().getByRole('textbox', { name: '현재 파트 약어' })
  fireEvent.compositionStart(abbreviation); fireEvent.change(abbreviation, { target: { value: '약어' } }); act(() => abbreviation.blur()); fireEvent.compositionEnd(abbreviation)
  await pressDraftSave(window)
  expect(window.inC.project.save).not.toHaveBeenCalled(); await waitFor(() => expect(abbreviation).toHaveFocus()); expect(abbreviation).toHaveAccessibleDescription(draftGuidance)
  fireEvent.keyDown(abbreviation, { key: 'Enter' }); fireEvent.blur(abbreviation)
  await pressDraftSave(window)
  expect(window.inC.project.save).not.toHaveBeenCalled(); await waitFor(() => expect(name).toHaveFocus()); expect(name).toHaveAccessibleDescription(draftGuidance)
  fireEvent.keyDown(name, { key: 'Enter' }); fireEvent.blur(name)
  expect(window.inC.project.save).not.toHaveBeenCalled()
  await pressDraftSave(window)
  const saved = await firstDraftSave()
  const expected = structuredClone(source); expected.score.parts[0]!.name = '첫 이름'; expected.score.parts[0]!.abbreviation = '약어'
  expect(saved).toEqual(expected)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true }); expected.score.parts[0]!.name = source.score.parts[0]!.name; expect(playbackMockState.lastScore).toEqual(expected.score)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true }); expect(playbackMockState.lastScore).toEqual(source.score)
})
