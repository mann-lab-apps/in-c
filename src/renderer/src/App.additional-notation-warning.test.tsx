// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createAdditionalNotationFixture } from '../../testing/additional-notation-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSaveFromFileTools, importMusicXmlFixture, importWarningReport } from './App.warning-harness'
registerAppTestHooks()

it.each(['accidental', 'other-text', 'other-glyph'] as const)('explains %s loss without changing music, selection history, mixer or Native', async kind => {
  const f = createAdditionalNotationFixture(kind), expected = parseMusicXml(f.controlXml)
  const mixer = { P1: { muted: false, solo: false, volume: 0.37 }, P2: { muted: true, solo: false, volume: 0.72 } }
  localStorage.setItem('chromatics.part-mixer.v1', JSON.stringify(mixer))
  const report = await importWarningReport('additional.musicxml', f.xml)
  const path = 'part[1].measure[1].note[1].notations[1].' + (kind === 'accidental' ? 'accidental-mark' : 'other-notation') + '[1]'
  expect(report.getByText(kind === 'accidental' ? /독립 임시표는 현재 악보에 보존하지 못했습니다/ : /사용자 확장 표기는 현재 악보에 보존하지 못했습니다/)).toBeVisible()
  expect(report.getByText(path)).not.toBeVisible()
  fireEvent.click(within(report.getByText(path).closest('li')!).getByRole('button', { name: /^기술 정보$/ }))
  expect(report.getByText(path)).toBeVisible()
  expect(report.getByText(/Unrepresented additional notation/)).toBeVisible()
  if (kind === 'other-glyph') expect(report.getByText(/Unrepresented additional notation/)).toHaveTextContent('wiggleSawtoothWide')
  expect(playbackMockState.lastScore).toEqual(expected)
  expect(JSON.parse(localStorage.getItem('chromatics.part-mixer.v1')!)).toEqual(mixer)
  expect(screen.getByText(/^0회 수정$/)).toBeVisible()
  await expectSaveFromFileTools(expected)
})
it('keeps ordinary supported music free of invented additional-mark warnings', async () => {
  const f = createAdditionalNotationFixture('control')
  await importMusicXmlFixture('control.musicxml', f.xml)
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(parseMusicXml(f.xml)))
  expect(screen.queryByRole('region', { name: 'MusicXML 경고 상세' })).not.toBeInTheDocument()
})
