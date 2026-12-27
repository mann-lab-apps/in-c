// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { createBarlineStyleFixture } from '../../testing/barline-style-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSavedProject, importWarningReport } from './App.warning-harness'

registerAppTestHooks()
it.each([['light-light', '이중 마디선'], ['dashed', '대시 마디선']])('explains lost %s outside technical details without altering supported data', async (style, label) => {
  const xml = createBarlineStyleFixture({ style }), supported = parseMusicXml(xml)
  vi.mocked(window.inC.project.save).mockResolvedValue({ filePath: '/fixture/barline.chromatics', fileName: 'barline.chromatics' })
  const report = await importWarningReport('barline.musicxml', xml)
  expect(report.getByText(new RegExp(`^1번째 파트 · 1마디 · 원본의 ${label} 모양은 가져오지 못했습니다`))).toBeVisible()
  expect(report.getByText('part[1].measure[1].barline[1].bar-style')).not.toBeVisible()
  expect(playbackMockState.lastScore).toEqual(supported)
  fireEvent.click(report.getByRole('button', { name: '기술 정보' }))
  expect(report.getByText('part[1].measure[1].barline[1].bar-style')).toBeVisible()
  expect(report.getByText(new RegExp(`Explicit barline style "${style}"`))).toBeVisible()
  await expectSavedProject(supported)
})
