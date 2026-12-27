// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createMidiBankFixture } from '../../testing/midi-bank-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSaveFromFileTools, importMusicXmlFixture, importWarningReport } from './App.warning-harness'
registerAppTestHooks()

it.each(['initial-min', 'direction', 'with-program'] as const)('explains %s bank loss without changing the imported score, local mixer or history', async kind => {
  const mixer = { P1: { muted: false, solo: false, volume: 0.37 }, P2: { muted: true, solo: false, volume: 0.72 } }
  localStorage.setItem('chromatics.part-mixer.v1', JSON.stringify(mixer))
  const fixture = createMidiBankFixture(kind), expected = parseMusicXml(fixture.baselineXml)
  const report = await importWarningReport('bank.musicxml', fixture.xml)
  expect(report.getByText(/원본의 MIDI 뱅크 지정은 보존하지 못했습니다/)).toBeVisible()
  const path = kind === 'direction' ? 'part[2].measure[2].direction[1].sound.midi-instrument[1].midi-bank' : 'part-list.score-part[1].midi-instrument[1].midi-bank'
  expect(report.getByText(path)).not.toBeVisible()
  const bankRow = within(report.getByText(path).closest('li')!)
  fireEvent.click(bankRow.getByRole('button', { name: /^기술 정보$/ }))
  expect(report.getByText(path)).toBeVisible()
  expect(report.getByText(/Unrepresented MIDI instrument bank.*value=/)).toBeVisible()
  expect(playbackMockState.lastScore).toEqual(expected)
  expect(JSON.parse(localStorage.getItem('chromatics.part-mixer.v1')!)).toEqual(mixer)
  expect(screen.getByText(/^0회 수정$/)).toBeVisible()
  await expectSaveFromFileTools(expected)
})

it('keeps an ordinary instrument definition warning-free', async () => {
  const fixture = createMidiBankFixture('definition-only')
  await importMusicXmlFixture('bank-control.musicxml', fixture.xml)
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(parseMusicXml(fixture.xml)))
  expect(screen.queryByRole('region', { name: 'MusicXML 경고 상세' })).not.toBeInTheDocument()
})
