// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createNotePerformanceFixture } from '../../testing/note-performance-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSavedProject, importMusicXmlFixture, importWarningReport } from './App.warning-harness'
registerAppTestHooks()
it.each(['independent', 'secondary'] as const)('explains performance source ownership while preserving music and Native for %s', async kind => {
  const { xml, plain, owner } = createNotePerformanceFixture(kind), score = parseMusicXml(plain)
  const report = await importWarningReport('performance.musicxml', xml)
  expect(report.getByText(new RegExp(`^${owner}번째 파트 · 7마디 · 음표의 연주 시작 시점 조정은 보존하지 못했습니다`))).toBeVisible()
  if (kind === 'independent') expect(report.getByText(/^1번째 파트 · 7마디 · 음표의 연주 종료 시점 조정은 보존하지 못했습니다/)).toBeVisible()
  const attribute = kind === 'independent' ? 'release' : 'attack'
  const path = `part[${owner}].measure[7].note[2].@${attribute}`
  const item = report.getAllByRole('listitem').find(n => n.textContent?.includes(path))!
  expect(within(item).getByText(path)).not.toBeVisible()
  const technical = within(item).getByRole('button', { name: '기술 정보' });fireEvent.click(technical)
  expect(within(item).getByText(path)).toBeVisible();expect(within(item).getByText(new RegExp(kind === 'independent' ? 'release="-1"' : 'attack="1"'))).toBeVisible()
  fireEvent.keyDown(technical, { key: ' ', code: 'Space' });expect(playbackMockState.play).not.toHaveBeenCalled()
  expect(playbackMockState.lastScore).toEqual(score)
  await expectSavedProject(score)
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})
it.each(['explicit-zero', 'control'] as const)('keeps %s free of a semantic timing-loss notice', async kind => {
  const { xml } = createNotePerformanceFixture(kind)
  await importMusicXmlFixture('control.musicxml', xml)
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(parseMusicXml(xml)))
  expect(screen.queryByRole('region', { name: 'MusicXML 경고 상세' })).not.toBeInTheDocument()
})
