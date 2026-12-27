import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, vi } from 'vitest'
import { decodeNativeProject, encodeNativeProject, type NativeProject } from '../../project/schema'
import { previewButton } from './App.edit-controls-harness'
import { fixtureWriter } from './App.fixture-output-harness'
import { openPartFixture } from './App.part-output-harness'

export const draftGuidance = 'Enter로 값을 확정하거나 Escape로 취소한 뒤 저장하세요.'

export async function openDraftProject(fileName: string, project: NativeProject, contents = encodeNativeProject(project)) {
  vi.mocked(window.inC.project.save).mockResolvedValue({
    filePath: '/fixture/confirmed.chromatics', fileName: 'confirmed.chromatics'
  })
  await openPartFixture(fileName, contents, project.score)
  return contents
}

export function pressDraftSave(target: Element | Window, modifiers: KeyboardEventInit = { ctrlKey: true }) {
  return act(async () => fireEvent.keyDown(target, { key: 's', code: 'KeyS', ...modifiers }))
}

export async function firstDraftSave() {
  const save = vi.mocked(window.inC.project.save)
  await waitFor(() => expect(save).toHaveBeenCalledOnce())
  return decodeNativeProject(save.mock.calls[0]![0].contents)
}

export function selectSecondText(data: { eventId: string; choiceLabel: string; label: string }) {
  fireEvent.click(previewButton(`${data.eventId} 선택`))
  fireEvent.click(screen.getByRole('combobox', { name: data.choiceLabel }))
  fireEvent.click(screen.getAllByRole('option')[1]!)
  return screen.getByRole('textbox', { name: data.label })
}

export function writeDraftFiles(root: string, folder: string, files: {
  contents: string
  expected: NativeProject
  details: object
  exchange?: { midi: Uint8Array; xml: string }
}) {
  const write = fixtureWriter(root, folder)
  write('source.chromatics', files.contents)
  write('expected.chromatics', encodeNativeProject(files.expected))
  if (files.exchange) {
    write('expected.mid', files.exchange.midi)
    write('expected.musicxml', files.exchange.xml)
  }
  write('expectations.json', JSON.stringify(files.details, null, 2))
}
