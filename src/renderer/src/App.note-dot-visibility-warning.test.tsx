// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createNoteDotVisibilityFixture, createRepeatedNoteDotVisibilityFixture } from '../../testing/note-dot-visibility-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectMeasureWarnings, expectSaveFromFileTools, importWarningReport } from './App.warning-harness'
registerAppTestHooks()

it.each(['main', 'rest'] as const)('explains %s augmentation-dot display loss without changing rhythm or save payload', async owner => {
  const xml = createNoteDotVisibilityFixture({ owner, partCount: 2, targetPart: 2, targetMeasure: 2 })
  const report = await importWarningReport('dots.musicxml', xml)
  expect(report.getByText(/음가 점의 숨김 설정은 보존하지 못했습니다/)).toBeVisible()
  expect(report.getByText(/원본 MusicXML을 보관하고/)).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('음가 점 숨김 설정 손실')
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/part\[|Unrepresented/)
  const path = 'part[2].measure[2].note[1].@print-dot'
  expect(report.getByText(path)).not.toBeVisible()
  fireEvent.click(report.getByRole('button', { name: '기술 정보' }))
  expect(report.getByText(path)).toBeVisible()
  expect(report.getByText(/Unrepresented note dot visibility /)).toHaveTextContent('"printDot":"no"')
  expect(playbackMockState.lastScore).toEqual(parseMusicXml(xml))
  await expectSaveFromFileTools(parseMusicXml(xml))
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음')
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})

it.each(['same-family', 'mixed-notehead'] as const)('retains every source diagnostic in a %s dot report', async kind => {
  const repeated = createRepeatedNoteDotVisibilityFixture()
  const xml = kind === 'mixed-notehead' ? repeated.replace('<type>half</type><dot/>', '<type>half</type><dot/><notehead>none</notehead>') : repeated
  const report = await importWarningReport('many-dots.musicxml', xml)
  expectMeasureWarnings(report, kind)
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/part\[|Unrepresented/)
  expect(playbackMockState.lastScore).toEqual(parseMusicXml(xml))
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})
