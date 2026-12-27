// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createAccidentalAppearanceFixture, createRepeatedAccidentalAppearanceFixture } from '../../testing/accidental-appearance-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectMeasureWarnings, expectSaveFromFileTools, importWarningReport } from './App.warning-harness'
registerAppTestHooks()

it.each(['parentheses', 'cue-size', 'mismatched-pitch'] as const)('explains %s accidental appearance loss while preserving the projected save payload', async kind => {
  const options = { style: kind === 'mismatched-pitch' ? 'plain' : kind, partCount: 2, targetPart: 2, targetMeasure: 2 } as const
  const source = createAccidentalAppearanceFixture(options)
  const xml = kind === 'mismatched-pitch' ? source.replace('<accidental>natural</accidental>', '<accidental>sharp</accidental>') : source
  const control = createAccidentalAppearanceFixture({ ...options, style: 'plain' })
  const expected = parseMusicXml(kind === 'mismatched-pitch' ? control.replace('<accidental>natural</accidental>', '') : control)
  const report = await importWarningReport('accidental-style.musicxml', xml)
  if (kind === 'mismatched-pitch') {
    expect(report.getByText(/임시표 기호와 음높이 값이 다릅니다. 음높이 값에 따라 가져왔습니다/)).toBeVisible()
  } else {
    expect(report.getByText(/임시표의 원래 기호나 괄호·크기·주의·편집 지정 일부를 보존하지 못했습니다/)).toBeVisible()
    expect(report.getByText(/원본 MusicXML을 보관하고/)).toBeVisible()
  }
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('임시표 표시 지정 손실')
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/part\[|Unrepresented/)
  const path = 'part[2].measure[2].note[1].accidental'
  expect(report.getByText(path)).not.toBeVisible()
  fireEvent.click(report.getByRole('button', { name: '기술 정보' }))
  expect(report.getByText(path)).toBeVisible()
  const diagnostic = { parentheses: '"parentheses":"yes"', 'cue-size': '"size":"cue"', 'mismatched-pitch': '"pitchAlter":null' }
  expect(report.getByText(/Unrepresented accidental appearance /)).toHaveTextContent(diagnostic[kind])
  expect(playbackMockState.lastScore).toEqual(expected)
  await expectSaveFromFileTools(expected)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음')
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})

it.each(['same-family', 'mixed-notehead'] as const)('retains every technical row in a %s accidental report', async kind => {
  const repeated = createRepeatedAccidentalAppearanceFixture()
  const xml = kind === 'mixed-notehead' ? repeated.replace('</accidental>', '</accidental><notehead>none</notehead>') : repeated
  const report = await importWarningReport('accidental-styles.musicxml', xml)
  expectMeasureWarnings(report, kind)
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/part\[|Unrepresented/)
  expect(playbackMockState.lastScore).toEqual(parseMusicXml(xml))
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})
