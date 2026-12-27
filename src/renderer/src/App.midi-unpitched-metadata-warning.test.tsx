// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createMidiUnpitchedMetadataFixture } from '../../testing/midi-unpitched-metadata-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSaveFromFileTools, importMusicXmlFixture, importWarningReport } from './App.warning-harness'
registerAppTestHooks()

it.each(['header', 'secondary', 'direction', 'mixed'] as const)('explains %s source percussion assignment loss without changing score, mixer, history or save', async kind => {
  const mixer = { P1: { muted: false, solo: false, volume: 0.37 }, P2: { muted: true, solo: false, volume: 0.72 } }
  localStorage.setItem('chromatics.part-mixer.v1', JSON.stringify(mixer))
  const f = createMidiUnpitchedMetadataFixture(kind), expected = parseMusicXml(f.baselineXml)
  const report = await importWarningReport('source-percussion.musicxml', f.xml)
  const path = kind === 'direction' ? 'part[2].measure[2].direction[1].sound.midi-instrument[1].midi-unpitched'
    : `part-list.score-part[${kind === 'secondary' ? 2 : 1}].midi-instrument[1].midi-unpitched`
  expect(report.getByText(/원본의 MIDI 타악기 음 번호 지정은 보존하지 못했습니다/)).toBeVisible()
  expect(report.getByText(path)).not.toBeVisible()
  fireEvent.click(within(report.getByText(path).closest('li')!).getByRole('button', { name: /^기술 정보$/ }))
  expect(report.getByText(path)).toBeVisible()
  expect(report.getByText(/Unrepresented MIDI instrument unpitched/)).toHaveTextContent(`value="${f.value}"`)
  expect(playbackMockState.lastScore).toEqual(expected)
  expect(JSON.parse(localStorage.getItem('chromatics.part-mixer.v1')!)).toEqual(mixer)
  expect(screen.getByText(/^0회 수정$/)).toBeVisible()
  await expectSaveFromFileTools(expected)
})

it('does not invent percussion routing loss for an ordinary instrument definition', async () => {
  const f = createMidiUnpitchedMetadataFixture('definition-only')
  await importMusicXmlFixture('source-control.musicxml', f.xml)
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(parseMusicXml(f.xml)))
  expect(screen.queryByRole('region', { name: 'MusicXML 경고 상세' })).not.toBeInTheDocument()
})
