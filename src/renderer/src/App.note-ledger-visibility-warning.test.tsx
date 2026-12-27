// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createNoteLedgerVisibilityFixture, createRepeatedNoteLedgerVisibilityFixture } from '../../testing/note-ledger-visibility-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectMeasureWarnings, expectSaveFromFileTools, importWarningReport } from './App.warning-harness'

registerAppTestHooks()

it('explains ledger loss in Korean while preserving technical evidence and the saved projected score', async () => {
  const xml = createNoteLedgerVisibilityFixture({ partCount: 2, targetPart: 2, targetMeasure: 2 })
  const report = await importWarningReport('ledger.musicxml', xml)
  expect(report.getByText(/음표의 덧줄 숨김 설정은 보존하지 못했습니다/)).toBeVisible()
  expect(report.getByText(/원본 MusicXML을 보관하고/)).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('덧줄 숨김 설정 손실')
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/part\[|Unrepresented/)
  const path = 'part[2].measure[2].note[1].@print-leger'
  expect(report.getByText(path)).not.toBeVisible()
  fireEvent.click(report.getByRole('button', { name: '기술 정보' }))
  expect(report.getByText(path)).toBeVisible()
  expect(report.getByText(/Unrepresented note ledger visibility /)).toHaveTextContent('"printLeger":"no"')
  expect(playbackMockState.lastScore).toEqual(parseMusicXml(xml))
  await expectSaveFromFileTools(parseMusicXml(xml))
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음')
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})

it.each(['same-family', 'mixed-notehead'] as const)('keeps all ledger technical rows in a $kind report', async kind => {
  const repeated = createRepeatedNoteLedgerVisibilityFixture()
  const xml = kind === 'mixed-notehead' ? repeated.replace('<type>whole</type>', '<type>whole</type><notehead>none</notehead>') : repeated
  const report = await importWarningReport('ledgers.musicxml', xml)
  expectMeasureWarnings(report, kind, {
    mixed: /특수 모양·채움·괄호 지정은 보존하지 못했습니다/
  })
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/part\[|Unrepresented/)
  expect(playbackMockState.lastScore).toEqual(parseMusicXml(xml))
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})
