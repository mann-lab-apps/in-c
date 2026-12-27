// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createGraceTimingFixture, createRepeatedGraceTimingFixture } from '../../testing/grace-timing-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectMeasureWarnings, expectSaveFromFileTools, importWarningReport } from './App.warning-harness'
registerAppTestHooks()

it.each(['previous', 'zero'] as const)('explains %s grace timing loss while preserving the projected save payload', async kind => {
  const options = { previous: kind === 'previous' ? '25' : undefined, following: kind === 'zero' ? '0' : undefined, partCount: 2, targetPart: 2, targetMeasure: 2 } as const
  const xml = createGraceTimingFixture(options)
  const expected = parseMusicXml(createGraceTimingFixture({ partCount: 2, targetPart: 2, targetMeasure: 2 }))
  const report = await importWarningReport('grace-timing.musicxml', xml)
  expect(report.getByText(/꾸밈음의 원래 연주 시간 지정은 보존하지 못했습니다/)).toBeVisible()
  expect(report.getByText(/원본 MusicXML을 보관하고/)).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('꾸밈음 연주 시간 지정 손실')
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/part\[|Unrepresented/)
  const path = `part[2].measure[2].note[1].grace.@${kind === 'previous' ? 'steal-time-previous' : 'steal-time-following'}`
  expect(report.getByText(path)).not.toBeVisible()
  fireEvent.click(report.getByRole('button', { name: '기술 정보' }))
  expect(report.getByText(path)).toBeVisible()
  expect(report.getByText(/Unrepresented grace timing /)).toHaveTextContent(kind === 'previous' ? '"stealTimePrevious":"25"' : '"stealTimeFollowing":"0"')
  expect(playbackMockState.lastScore).toEqual(expected)
  await expectSaveFromFileTools(expected)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음')
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})

it.each(['same-family', 'mixed-notehead'] as const)('retains every technical row in a %s grace report', async kind => {
  const repeated = createRepeatedGraceTimingFixture()
  const xml = kind === 'mixed-notehead' ? repeated.replace('<type>half</type>', '<type>half</type><notehead>none</notehead>') : repeated
  const report = await importWarningReport('grace-timings.musicxml', xml)
  expectMeasureWarnings(report, kind)
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/part\[|Unrepresented/)
  expect(playbackMockState.lastScore).toEqual(parseMusicXml(xml))
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})
