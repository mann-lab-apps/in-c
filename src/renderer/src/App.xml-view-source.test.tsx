// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { describe, expect, it, vi } from 'vitest'
import { createMidiWarningScore, midiWarningRestOracle } from '../../testing/midi-warning-fixture'
import { parseMusicXml } from '../../musicxml'
import { createNativeProject } from '../../project/schema'
import { serializeMidi } from './midi/serialize-midi'
import { openCopySource, requestCopy } from './App.copy-source-harness'
import { holdNext } from './App.document-intent-harness'
import { registerAppTestHooks } from './App.test-harness'
import { finishViewCopy, viewScenarios, writeViewFixtures } from './App.view-source-harness'

describe('MusicXML immutable view source', () => {
  registerAppTestHooks()
  it.each((['structure', 'expanded'] as const).flatMap(mode => viewScenarios.map(scenario => ({ mode, scenario }))))(
    'export.xml-view-source $mode $scenario preserves the copied scope and current document', async ({ mode, scenario }) => {
      window.history.replaceState({}, '', '/?fixture=release-test')
      const initial = createNativeProject(midiWarningRestOracle(createMidiWarningScore('percussion')))
      const first = initial.score.parts[0]!.id
      const second = initial.score.parts[1]!.id
      initial.view = scenario.startsWith('score-') ? { mode: 'score' } : { mode: 'part', partId: first }
      const pending = holdNext(window.inC.musicXml.exportCopy)
      const source = await openCopySource('view-source.chromatics', initial)
      await requestCopy(mode)
      const request = vi.mocked(window.inC.musicXml.exportCopy).mock.calls[0][0]
      const contents = request.contents
      const exported = parseMusicXml(contents)
      const expectedPartIds = initial.view.mode === 'part' ? [first] : initial.score.parts.map(p => p.id)
      expect(exported.parts.map(p => p.id)).toEqual(expectedPartIds)
      const copiedMidi = serializeMidi(exported)
      const fileName = 'original-view.musicxml'
      const saved = await finishViewCopy(initial, scenario, [first, second], fileName,
        () => pending.resolve({ filePath: '/scores/' + fileName, fileName }),
        () => {
          expect(request.contents).toBe(contents)
          expect(serializeMidi(parseMusicXml(request.contents))).toEqual(copiedMidi)
        }
      )
      const root = process.env.DDIRORI_XML_VIEW_QA_DIR
      if (root) writeViewFixtures(root, source, saved, expectedPartIds, copiedMidi, { mode, contents })
    }, 15_000
  )
})
