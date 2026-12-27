// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createStemlessFixture } from '../../testing/stemless-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSavedProject, importWarningReport } from './App.warning-harness'
registerAppTestHooks()
it.each(['quarter', 'half'] as const)('explains lost %s stem hiding in Korean and retains raw diagnostics and supported native data', async value => {
  const xml = createStemlessFixture({ value }), supported = parseMusicXml(xml)
  const report = await importWarningReport('stem.musicxml', xml)
  expect(report.getByText(/^1번째 파트 · 1마디 · 원본의 줄기 숨김 지정은 보존하지 못했습니다/)).toBeVisible()
  expect(report.getByText('part[1].measure[1].note[1].stem')).not.toBeVisible()
  expect(playbackMockState.lastScore).toEqual(supported)
  fireEvent.click(report.getByRole('button', { name: '기술 정보' }))
  expect(report.getByText('part[1].measure[1].note[1].stem')).toBeVisible()
  expect(report.getByText(/Explicit stem hiding/)).toBeVisible()
  await expectSavedProject(supported)
})
