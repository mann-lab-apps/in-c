// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../../project/schema'
import { parseMusicXml } from '../../musicxml/parse'
import { makeMeasureRestDurationXml } from '../../testing/measure-rest-duration-fixture'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSavedProject, importWarningReport } from './App.warning-harness'
registerAppTestHooks()
it.each([8,20])('explains the %i-unit full-rest normalization in Korean and retains the raw source diagnostic',async units=>{
  const xml=makeMeasureRestDurationXml(units),expected=decodeNativeProject(encodeNativeProject(createNativeProject(parseMusicXml(xml)))).score
  const report = await importWarningReport('rest-duration.musicxml', xml)
  expect(report.getByText(/원본 온마디 쉼표의 길이는 현재 마디 길이로 표시·재생됩니다/)).toBeVisible()
  expect(report.getByText('part[1].measure[1].note[2].duration')).not.toBeVisible()
  expect(JSON.parse(JSON.stringify(playbackMockState.lastScore))).toEqual(expected)
  fireEvent.click(report.getByRole('button',{name:'기술 정보'}))
  expect(report.getByText('part[1].measure[1].note[2].duration')).toBeVisible();expect(report.getByText(/Full-measure rest duration/)).toBeVisible()
  await expectSavedProject(expected)
})
