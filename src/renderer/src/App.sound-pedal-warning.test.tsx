// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createSoundPedalFixture as fixture, type SoundPedalSource } from '../../testing/sound-pedal-fixture'
import { parseMusicXml } from '../../musicxml'
import { serializeMidi } from './midi/serialize-midi'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSavedProject, importMusicXmlFixture, importWarningReport } from './App.warning-harness'
registerAppTestHooks()

it.each(['direction', 'measure'] as SoundPedalSource[])('explains unrepresented %s sound pedals while preserving supported damper data and document edits', async source => {
  const xml = fixture({ 'soft-pedal': 'yes', 'sostenuto-pedal': '37.5', 'damper-pedal': '75' }, source), score = parseMusicXml(xml)
  const report = await importWarningReport('sound-pedals.musicxml', xml)
  expect(report.getAllByText(/소프트·소스테누토 페달 재생 지시는 보존하지 못했습니다/)).toHaveLength(2)
  expect(report.getAllByText(/지원하는 댐퍼 페달 재생은 유지됩니다/)[0]).toBeVisible()
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/part\[|Unrepresented/)
  const path = `part[2].measure[7].${source === 'measure' ? 'sound[1]' : 'direction[1].sound'}.@soft-pedal`
  expect(report.getByText(path)).not.toBeVisible()
  fireEvent.click(report.getAllByRole('button', { name: '기술 정보' })[0]);expect(report.getByText(path)).toBeVisible()
  expect(report.getByText(/Unrepresented sound pedal soft-pedal "yes"/)).toBeVisible()
  const selection = screen.getByTestId('notation-preview').getAttribute('data-selected-event-address')
  expect(playbackMockState.lastScore).toEqual(score)
  expect(serializeMidi(playbackMockState.lastScore!)).toEqual(serializeMidi(score))
  fireEvent.click(screen.getByRole('button', { name: '악보 제목 수정' }));fireEvent.change(screen.getByLabelText('악보 제목'), { target: { value: '페달 지시 확인' } });fireEvent.keyDown(screen.getByLabelText('악보 제목'), { key: 'Enter' })
  const changed = { ...score, title: '페달 지시 확인' }
  expect(playbackMockState.lastScore).toEqual(changed);expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
  expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-address', selection!)
  fireEvent.keyDown(window, { code: 'KeyZ', ctrlKey: true });expect(playbackMockState.lastScore).toEqual(score)
  fireEvent.keyDown(window, { code: 'KeyZ', ctrlKey: true, shiftKey: true });expect(playbackMockState.lastScore).toEqual(changed)
  await expectSavedProject(changed)
  expect(document.querySelector('.editor-status')).toHaveTextContent('1회 수정')
})
it.each(['direction', 'measure'] as SoundPedalSource[])('does not invent a new pedal warning for supported damper-only %s', async source => {
  const xml = fixture({ 'damper-pedal': '75' }, source)
  await importMusicXmlFixture('damper.musicxml', xml)
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(parseMusicXml(xml)))
  expect(screen.queryByRole('region', { name: 'MusicXML 경고 상세' })).not.toBeInTheDocument()
})
