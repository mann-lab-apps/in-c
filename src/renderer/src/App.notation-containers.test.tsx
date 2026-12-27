// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createNotationContainerFixture } from '../../testing/notation-container-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSavedProject, importWarningReport } from './App.warning-harness'

registerAppTestHooks()
it('keeps staccato through split-container import/save and exposes later technical loss without starting playback', async () => {
  const xml = createNotationContainerFixture()
  const supported = parseMusicXml(createNotationContainerFixture(['<articulations><staccato/></articulations>']))
  const report = await importWarningReport('containers.musicxml', xml)
  expect(report.getByText(/1번째 파트 · 1마디 · 연주 기법 표기를 가져오지 못했습니다/)).toBeVisible()
  const path = report.getByText('part[1].measure[1].note[1].notations[2].technical')
  expect(path).not.toBeVisible()
  const disclosure = report.getByRole('button', { name: '기술 정보' })
  fireEvent.click(disclosure)
  expect(path).toBeVisible()
  expect(report.getByText('technical playing instructions are not imported yet.')).toBeVisible()
  fireEvent.keyDown(disclosure, { key: ' ', code: 'Space' })
  fireEvent.keyDown(disclosure, { key: 'Enter', code: 'Enter' })
  expect(playbackMockState.play).not.toHaveBeenCalled()
  expect(playbackMockState.playFromEvent).not.toHaveBeenCalled()
  expect(playbackMockState.lastScore).toEqual(supported)
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
  await expectSavedProject(supported)
})
