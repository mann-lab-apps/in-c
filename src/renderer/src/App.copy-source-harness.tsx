import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, vi } from 'vitest'
import { parseMusicXml } from '../../musicxml'
import { createNativeProject, encodeNativeProject, type NativeProject } from '../../project/schema'
import { createMidiWarningScore, midiWarningRestOracle } from '../../testing/midi-warning-fixture'
import { fixtureWriter } from './App.fixture-output-harness'
import { holdNext } from './App.document-intent-harness'
import { openStudioWorkspace, playbackMockState } from './App.test-harness'
import { openPartFixture, savePartRevision } from './App.part-output-harness'
import { exportAction } from './App.workspace-harness'
import { serializeMidi } from './midi/serialize-midi'

const exportLabels = {
  structure: 'MusicXML 내보내기',
  expanded: '반복 펼치기 MusicXML 내보내기',
  midi: 'MIDI 내보내기'
}
type Channel = keyof typeof exportLabels
// MusicXML covers every layout variation. MIDI is the unchanged-output control.
export function partCopyCases<T extends string>(scenarios: readonly [T, ...T[]]) {
  return [
    ...(['structure', 'expanded'] as const).flatMap(channel =>
      scenarios.map(scenario => ({ channel, scenario }))),
    { channel: 'midi' as const, scenario: scenarios[0] }
  ]
}

type PartExpectations = { shouldWarn: boolean } & (
  | { originalXmlTitle: string; expectedTitle: string | undefined }
  | { expectedMargin: number }
  | { breakKind: 'system' | 'page' }
)

export async function openCopySource(fileName: string, project: NativeProject) {
  const contents = encodeNativeProject(project)
  await openPartFixture(fileName, contents, project.score, '/scores')
  return contents
}

export async function requestCopy(channel: Channel) {
  openStudioWorkspace('내보내기')
  fireEvent.click(exportAction(exportLabels[channel]))
  const send = channel === 'midi' ? window.inC.midi.save : window.inC.musicXml.exportCopy
  await waitFor(() => expect(send).toHaveBeenCalledOnce())
}

async function saveCurrentProject() {
  const revision = vi.mocked(window.inC.project.save).mock.calls.length + 1
  const saved = await savePartRevision(revision)
  await waitFor(() => expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음'))
  return saved
}

export async function checkLayoutHistory(initial: NativeProject, saved: NativeProject) {
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  const undone = await saveCurrentProject()
  expect(undone.partLayouts).toEqual(initial.partLayouts)
  expect(undone.score).toEqual(initial.score)
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
  fireEvent.keyDown(window, { key: 'y', code: 'KeyY', ctrlKey: true })
  const redone = await saveCurrentProject()
  expect(redone.partLayouts).toEqual(saved.partLayouts)
  expect(redone.score).toEqual(initial.score)
}

// The export stays pending while the caller edits the selected or neighboring part.
export async function startPartCopy(channel: Channel, setup: 'page' | 'title' | 'fallback') {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const initial = createNativeProject(midiWarningRestOracle(createMidiWarningScore('percussion')))
  const first = initial.score.parts[0]!.id
  const second = initial.score.parts[1]!.id
  const pageSetup = {
    pageSize: 'a4' as const, orientation: 'portrait' as const,
    pageMarginMm: 8, staffSizePercent: 100, systemSpacingPercent: 100
  }
  initial.view = { mode: 'part', partId: first }
  initial.partLayouts = [
    { partId: first, title: setup === 'fallback' ? undefined : 'Original selected title',
      layout: setup === 'page' ? { pageSetup } : {} },
    { partId: second, title: 'Neighbor selected title',
      layout: setup === 'page' ? { pageSetup: { ...pageSetup, pageMarginMm: 11 } } : {} }
  ]
  const originalXmlTitle = initial.partLayouts[0]!.title ?? initial.score.title
  vi.mocked(window.inC.project.save).mockResolvedValue({ filePath: '/scores/current.chromatics', fileName: 'current.chromatics' })
  const midiSave = vi.mocked(window.inC.midi.save)
  const xmlCopy = vi.mocked(window.inC.musicXml.exportCopy)
  const pending = channel === 'midi' ? holdNext(midiSave) : holdNext(xmlCopy)
  const source = await openCopySource('part-source.chromatics', initial)
  const scoreReference = playbackMockState.lastScore
  const expectedMidi = channel === 'midi' ? serializeMidi(structuredClone(playbackMockState.lastPreviewScore!)) : undefined
  await requestCopy(channel)
  let copy: string | number[]
  if (expectedMidi) {
    copy = [...midiSave.mock.calls[0][0].contents]
    expect(copy).toEqual(Array.from(expectedMidi))
  } else {
    copy = xmlCopy.mock.calls[0][0].contents
    const exported = parseMusicXml(copy)
    if (setup === 'page') expect(exported.layout?.pageSetup?.pageMarginMm).toBe(8)
    else expect(exported.title).toBe(originalXmlTitle)
    expect(exported.parts.map(p => p.id)).toEqual([first])
  }

  async function finishAndSave(shouldWarn: boolean) {
    expect(playbackMockState.lastScore).toBe(scoreReference)
    const dirty = document.querySelector('.studio-document__state')!.textContent
    const selection = screen.getByTestId('notation-preview').getAttribute('data-selected-event-address')
    const fileName = channel === 'midi' ? 'original-part.mid' : 'original-part.musicxml'
    await act(async () => pending.resolve({ filePath: '/scores/' + fileName, fileName }))
    await waitFor(() => expect(document.querySelector('.studio-status__result')).toHaveTextContent(fileName))
    const result = document.querySelector('.studio-status__result')
    const excludedEdits = '내보내기 시작 이후의 수정 내용은 포함되지 않았습니다.'
    if (shouldWarn) expect(result).toHaveTextContent(excludedEdits)
    else expect(result).not.toHaveTextContent(excludedEdits)
    expect(result).not.toHaveTextContent('보기 변경')
    expect(document.querySelector('.studio-document__state')).toHaveTextContent(dirty!)
    expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-address', selection!)
    expect(playbackMockState.lastScore).toBe(scoreReference)
    if (typeof copy === 'string') expect(xmlCopy.mock.calls[0][0].contents).toBe(copy)
    else expect(midiSave.mock.calls[0][0].contents).toEqual(copy)
    const saved = await saveCurrentProject()
    expect(saved.score).toEqual(initial.score)
    expect(saved.view).toEqual(initial.view)
    return saved
  }

  function writeFixtures(root: string | undefined, saved: NativeProject, scenario: string, details: PartExpectations) {
    if (!root) return
    const write = fixtureWriter(root, channel + '-' + scenario)
    write('source.chromatics', source)
    write('expected-native.chromatics', encodeNativeProject(saved))
    if (typeof copy === 'string') write('expected.musicxml', copy)
    else write('expected.mid', new Uint8Array(copy))
    write('expectations.json', JSON.stringify({ channel, scenario, first, second, ...details }, null, 2))
  }

  return { first, second, initial, originalXmlTitle, finishAndSave, writeFixtures }
}
