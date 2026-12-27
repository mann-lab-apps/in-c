// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createPlayTechniqueFixture } from '../../testing/play-technique-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSaveFromFileTools, importMusicXmlFixture, importWarningReport } from './App.warning-harness'
registerAppTestHooks()

it.each(['note-mute', 'direct', 'direction', 'mixed'] as const)('explains %s source techniques without changing notes or local mixer mute', async kind => {
  const mixer = { P1: { muted: false, solo: false, volume: 0.37 }, P2: { muted: true, solo: false, volume: 0.72 } }
  localStorage.setItem('chromatics.part-mixer.v1', JSON.stringify(mixer))
  const fixture = createPlayTechniqueFixture(kind), expected = parseMusicXml(fixture.baselineXml)
  const report = await importWarningReport('source-technique.musicxml', fixture.xml)
  expect(report.getByText(/원본의 재생 연주법 지정은 보존하지 못했습니다/)).toBeVisible()
  expect(report.getByText(/현재 믹서의 음소거와는 다른 설정입니다/)).toBeVisible()
  const prefix = kind === 'direct' ? 'part[1].measure[1].sound[1]' : kind === 'direction'
    ? 'part[2].measure[1].direction[1].sound' : 'part[1].measure[1].note[1]'
  const path = report.getByText(prefix + '.play[1]')
  expect(path).not.toBeVisible()
  fireEvent.click(within(path.closest('li')!).getByRole('button', { name: /^기술 정보$/ }))
  expect(path).toBeVisible()
  expect(report.getByText(/Unrepresented playback technique/)).toHaveTextContent(`owner="${kind === 'note-mute' || kind === 'mixed' ? 'note' : 'sound'}"`)
  expect(playbackMockState.lastScore).toEqual(expected)
  expect(JSON.parse(localStorage.getItem('chromatics.part-mixer.v1')!)).toEqual(mixer)
  expect(screen.getByText(/^0회 수정$/)).toBeVisible()
  await expectSaveFromFileTools(expected)
})

it.each(['empty', 'control'] as const)('does not invent a loss notice for %s playback instructions', async kind => {
  const fixture = createPlayTechniqueFixture(kind)
  await importMusicXmlFixture('control.musicxml', fixture.xml)
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(parseMusicXml(fixture.xml)))
  expect(screen.queryByRole('region', { name: 'MusicXML 경고 상세' })).not.toBeInTheDocument()
})
