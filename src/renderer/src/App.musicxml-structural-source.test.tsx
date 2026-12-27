// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createMidiChannelFixture } from '../../testing/midi-channel-fixture'
import { serializeMusicXml, parseMusicXml } from '../../musicxml'
import { expandScoreRepeatsForMusicXml } from '../../musicxml/expand-repeats'
import { createNativeProject } from '../../project/schema'
import { serializeMidi } from './midi/serialize-midi'
import { openCopySource, requestCopy } from './App.copy-source-harness'
import { holdNext } from './App.document-intent-harness'
import { fixtureWriter } from './App.fixture-output-harness'
import { changePartsDuringCopy } from './App.structure-source-harness'
import { saveFromFileTools } from './App.warning-harness'
import { openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'

describe('MusicXML structural source restoration', () => {
 registerAppTestHooks()
 for (const mode of ['structure', 'expanded'] as const) {
  it.each(['deleted', 'undo-restored'] as const)(`export.musicxml-structural-source ${mode} %s preserves its source and reports only omitted content`, async action => {
   window.history.replaceState({}, '', '/?fixture=release-test')
   const project = createNativeProject(createMidiChannelFixture(2).score)
   const pending = holdNext(window.inC.musicXml.exportCopy)
   const contents = await openCopySource('xml-source.chromatics', project)
   const source = structuredClone(playbackMockState.lastScore!)
   const copy = mode === 'expanded' ? expandScoreRepeatsForMusicXml(source) : source
   const expectedXml = serializeMusicXml(copy)
   const expectedMidi = serializeMidi(copy)
   const root = process.env.DDIRORI_MUSICXML_STRUCTURAL_QA_DIR
   if (root) {
    const write = fixtureWriter(root, mode)
    write('source.chromatics', contents)
    write('expected.musicxml', expectedXml)
    write('expected.mid', expectedMidi)
   }
   await requestCopy(mode)
   expect(vi.mocked(window.inC.musicXml.exportCopy).mock.calls[0][0].contents).toBe(expectedXml)
   expect(source.parts).toHaveLength(2)
   const current = await changePartsDuringCopy(source, action)
   const dirty = document.querySelector('.studio-document__state')!.textContent
   const selection = screen.getByTestId('notation-preview').getAttribute('data-selected-event-address')
   await act(async () => pending.resolve({ filePath: '/scores/source-copy.musicxml', fileName: 'source-copy.musicxml' }))
   const status = document.querySelector('.studio-status__result')!
   await waitFor(() => expect(status).toHaveTextContent('source-copy.musicxml로 MusicXML을 내보냈습니다.'))
   if (action === 'deleted') expect(status).toHaveTextContent('내보내기 시작 이후의 수정 내용은 포함되지 않았습니다.')
   else expect(status).not.toHaveTextContent('수정 내용은 포함되지 않았습니다.')
   expect(document.querySelector('.studio-document__state')).toHaveTextContent(dirty!)
   expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-address', selection!)
   expect(playbackMockState.lastScore).toEqual(current)
   expect(vi.mocked(window.inC.musicXml.exportCopy).mock.calls[0][0].contents).toBe(expectedXml)
   expect(serializeMidi(parseMusicXml(expectedXml))).toEqual(expectedMidi)
   openStudioWorkspace('파일')
   const { project: saved } = await saveFromFileTools()
   expect(saved.score).toEqual(current)
  })
 }
})
