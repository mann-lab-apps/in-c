// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createGraceAppearanceFixture, createRepeatedGraceAppearanceFixture } from '../../testing/grace-appearance-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectMeasureWarnings, expectSaveFromFileTools, importWarningReport } from './App.warning-harness'
registerAppTestHooks()

it.each(['quarter', 'dotted'] as const)('explains %s grace appearance loss while preserving the projected save payload', async kind => {
  const options = { type: kind === 'quarter' ? 'quarter' : 'eighth', dots: kind === 'quarter' ? 0 : 1, partCount: 2, targetPart: 2, targetMeasure: 2 } as const
  const xml = createGraceAppearanceFixture(options)
  const expected = parseMusicXml(createGraceAppearanceFixture({ ...options, type: 'eighth', dots: 0 }))
  const report = await importWarningReport('grace-style.musicxml', xml)
  expect(report.getByText(/꾸밈음의 원래 기보 음가·점 표기는 보존하지 못했습니다/)).toBeVisible()
  expect(report.getByText(/원본 MusicXML을 보관하고/)).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('꾸밈음 기보 음가·점 손실')
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/part\[|Unrepresented/)
  const path = `part[2].measure[2].note[1].${kind === 'quarter' ? 'type' : 'dot[1]'}`
  expect(report.getByText(path)).not.toBeVisible()
  fireEvent.click(report.getByRole('button', { name: '기술 정보' }))
  expect(report.getByText(path)).toBeVisible()
  expect(report.getByText(/Unrepresented grace appearance /)).toHaveTextContent(`"dots":${options.dots}`)
  expect(playbackMockState.lastScore).toEqual(expected)
  await expectSaveFromFileTools(expected)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음')
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})

it.each(['same-family', 'mixed-notehead'] as const)('retains every technical row in a %s grace report', async kind => {
  const repeated = createRepeatedGraceAppearanceFixture()
  const xml = kind === 'mixed-notehead' ? repeated.replace('<type>half</type>', '<type>half</type><notehead>none</notehead>') : repeated
  const report = await importWarningReport('grace-styles.musicxml', xml)
  expectMeasureWarnings(report, kind)
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/part\[|Unrepresented/)
  expect(playbackMockState.lastScore).toEqual(parseMusicXml(xml))
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})
