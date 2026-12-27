// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createCueNoteFixture, createRepeatedCueNoteFixture } from '../../testing/cue-note-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectMeasureWarnings, expectSaveFromFileTools, importWarningReport } from './App.warning-harness'
registerAppTestHooks()

it.each(['main', 'chord'] as const)('explains %s cue-kind loss without claiming a mute feature or changing save payload', async owner => {
  const xml = createCueNoteFixture({ owner, size: owner === 'main' ? 'full' : undefined, partCount: 2, targetPart: 2, targetMeasure: 2 })
  const expected = parseMusicXml(xml.replaceAll('<cue/>', ''))
  const report = await importWarningReport('cue.musicxml', xml)
  expect(report.getByText(/큐 표기 구분은 보존하지 못했습니다/)).toBeVisible()
  expect(report.getByText(/원본 MusicXML을 보관하고/)).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('큐 표기 구분 손실')
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/part\[|Unrepresented/)
  const path = `part[2].measure[2].note[${owner === 'chord' ? 2 : 1}].cue`
  expect(report.getByText(path)).not.toBeVisible()
  fireEvent.click(report.getByRole('button', { name: '기술 정보' }))
  expect(report.getByText(path)).toBeVisible()
  const diagnostic = report.getByText(/Unrepresented cue note kind /)
  expect(diagnostic).toHaveTextContent('"cue":true')
  if (owner === 'main') expect(diagnostic).toHaveTextContent('"typeSize":"full"')
  else expect(diagnostic).toHaveTextContent('"chord":true')
  expect(playbackMockState.lastScore).toEqual(expected)
  await expectSaveFromFileTools(expected)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음')
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})

it.each(['same-family', 'mixed-notehead'] as const)('retains every technical row in a %s cue report', async kind => {
  const repeated = createRepeatedCueNoteFixture()
  const xml = kind === 'mixed-notehead' ? repeated.replace('<type>half</type>', '<type>half</type><notehead>none</notehead>') : repeated
  const report = await importWarningReport('many-cues.musicxml', xml)
  expectMeasureWarnings(report, kind)
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/part\[|Unrepresented/)
  expect(playbackMockState.lastScore).toEqual(parseMusicXml(xml.replaceAll('<cue/>', '')))
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})
