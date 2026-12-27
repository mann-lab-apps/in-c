// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createMeasureRepeatFixture, measureRepeatCases } from '../../testing/measure-repeat-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSavedProject, importWarningReport } from './App.warning-harness'

registerAppTestHooks()
it.each(measureRepeatCases)('explains lost measure-repeat notation in Korean with technical details on demand: $id', async spec => {
  const xml = createMeasureRepeatFixture(spec), supported = parseMusicXml(xml)
  const report = await importWarningReport('measure-repeat.musicxml', xml)
  expect(report.getAllByText(/원본의 마디 반복 기호는 보존하지 못했습니다/)).toHaveLength(spec.stop === undefined ? 1 : 2)
  expect(report.getAllByText(/원본 MusicXML을 보관하고/)[0]).toBeVisible()
  const path = `part[1].measure[${spec.start}].attributes[1].measure-style[1].measure-repeat[1]`
  expect(report.getByText(path)).not.toBeVisible()
  expect(document.querySelector('.editor-status')).toHaveTextContent('경고 상세에서 마디 반복 기호 손실을 확인해 주세요.')
  expect(document.querySelector('.editor-status')).not.toHaveTextContent('Unrepresented')
  fireEvent.click(report.getAllByRole('button', { name: '기술 정보' })[0])
  expect(report.getByText(path)).toBeVisible()
  expect(report.getAllByText(/Unrepresented measure repeat/)[0]).toBeVisible()
  expect(playbackMockState.lastScore).toEqual(supported)
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
  await expectSavedProject(supported)
})
