// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { parseMusicXml } from '../../musicxml'
import type { Score } from '../../score-core'
import { createWordsItalicFixture } from '../../testing/words-italic-fixture'
import { createWordsPositionFixture } from '../../testing/words-position-fixture'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectCleanImport, expectSavedProject, openWarningReport } from './App.warning-harness'

registerAppTestHooks()

function editTitleAndCheckHistory(score: Score, title: string) {
  const selection = screen.getByTestId('notation-preview').getAttribute('data-selected-event-address')
  const titleArea = within(document.querySelector<HTMLElement>('.score-title')!)
  fireEvent.click(titleArea.getByRole('button', { name: '악보 제목 수정' }))
  const input = titleArea.getByLabelText('악보 제목')
  fireEvent.change(input, { target: { value: title } })
  fireEvent.keyDown(input, { key: 'Enter' })
  const changed = { ...score, title }
  expect(playbackMockState.lastScore).toEqual(changed)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(score)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
  expect(playbackMockState.lastScore).toEqual(changed)
  expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-address', selection!)
  return changed
}

it.each(['staff-mid', 'system-mid'] as const)('retains edit history and Native content for %s', async kind => {
  const { xml, plain, path, scope } = createWordsPositionFixture(kind)
  const { report, revealDetails, score } = await openWarningReport('words-position.musicxml', xml, parseMusicXml(plain))
  const label = scope === 'system' ? '시스템' : '보표'
  const message = report.getByText(new RegExp(`^1번째 파트 · 7마디 · ${label} 글자의 마디 안 위치는 보존하지 못했습니다`))
  expect(message).toBeVisible()
  const status = document.querySelector('.studio-status__result')
  expect(status).toHaveTextContent('경고 상세에서 보표·시스템 글자의 위치 손실을 확인해 주세요.')
  expect(status).not.toHaveTextContent(/Unrepresented|part\[/)
  const item = revealDetails(message, path)
  expect(item.getByText(/position=2 quarter-beats/)).toBeVisible()
  fireEvent.keyDown(item.getByRole('button', { name: '기술 정보' }), { key: ' ', code: 'Space' })
  expect(playbackMockState.play).not.toHaveBeenCalled()
  expect(playbackMockState.lastScore).toEqual(score)
  await expectSavedProject(editTitleAndCheckHistory(score, '위치 안내 확인'))
  expect(document.querySelector('.editor-status')).toHaveTextContent('1회 수정')
})

it('does not warn when a negative relative offset returns the text to measure start', async () => {
  await expectCleanImport(createWordsPositionFixture('staff-cancel-control').xml)
})

it.each(['staff', 'system', 'tempo', 'rhythm'] as const)('retains %s meaning after losing italic styling', async kind => {
  const { report, revealDetails, score } = await openWarningReport(`${kind}-italic.musicxml`, createWordsItalicFixture(kind))
  if (kind === 'rhythm') expect(score.rhythmFeel).toBeDefined()
  const message = report.getByText(/글자의 명시적 기울임 서식은 보존하지 못했습니다/)
  expect(message).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('글자의 기울임 서식 손실')
  const owner = kind === 'staff' ? 'part[2].measure[2]' : 'part[1].measure[1]'
  const raw = report.getByText(/^Unrepresented words font-style /)
  expect(raw).not.toBeVisible()
  revealDetails(message, `${owner}.direction[1].direction-type[1].words.@font-style`)
  expect(raw).toBeVisible()
  expect(playbackMockState.lastScore).toEqual(score)
  const edited = editTitleAndCheckHistory(score, `Current ${kind} title`)
  await expectSavedProject(edited, `reopened-${kind}.chromatics`)
})
