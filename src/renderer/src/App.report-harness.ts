import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, expect, vi } from 'vitest'
import { createStaffVisibilityFixture } from '../../testing/staff-visibility-fixture'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { clickFileAction, importMusicXmlFixture } from './App.warning-harness'

export function registerReportTestHooks() {
  registerAppTestHooks()
  afterEach(() => document.getSelection()?.removeAllRanges())
}

export function scoreButton(id: string) {
  return within(document.querySelector<HTMLElement>('.score-canvas')!).getByRole('button', { name: id + ' 선택' })
}

export async function openReadingReport(fileName: string) {
  const rerender = await importMusicXmlFixture(fileName, createStaffVisibilityFixture('hidden-second'))
  const report = await screen.findByRole('region', { name: 'MusicXML 경고 상세' })
  return { report, rerender }
}

export async function editReadingReport(fileName: string) {
  const { report } = await openReadingReport(fileName)
  const technical = within(report).getByRole('button', { name: '기술 정보' })
  fireEvent.click(technical)
  const original = structuredClone(playbackMockState.lastScore!)
  fireEvent.keyDown(window, { key: 'ArrowUp', code: 'ArrowUp' })
  const score = structuredClone(playbackMockState.lastScore!)
  expect(score).not.toEqual(original)
  return { report, technical, original, score }
}

export function statusBar() {
  return within(document.querySelector<HTMLElement>('.studio-status')!)
}

export function fileStatus() {
  return statusBar().getByRole('status', { name: '편집 및 파일 상태' })
}

export async function failProjectOpen(message: string) {
  vi.mocked(window.inC.project.open).mockRejectedValueOnce(new Error(message))
  await clickFileAction('프로젝트 열기')
  return statusBar().findByRole('group', { name: '프로젝트 열기 기술 정보' })
}

export async function openReadingDiagnostics() {
  const { report, technical: reportButton, original, score } = await editReadingReport('reading.musicxml')
  const group = await failProjectOpen('Owned Native read failure /fixture/read.chromatics')
  const operationButton = within(group).getByRole('button', { name: '기술 정보' })
  fireEvent.click(operationButton)
  const selected = screen.getByTestId('notation-preview').getAttribute('data-selected-event-id')!
  return { report, reportButton, group, operationButton, original, score, selected }
}

export function expectReadingState(state: Awaited<ReturnType<typeof openReadingDiagnostics>>) {
  expect(playbackMockState.lastScore).toEqual(state.score)
  expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-id', state.selected)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
  expect(document.querySelector('.editor-status')).toHaveTextContent('1회 수정')
  expect(window.inC.project.save).not.toHaveBeenCalled()
}

export function selectTextRange(node: Element) {
  const selection = document.getSelection()!
  const range = document.createRange()
  range.selectNodeContents(node)
  selection.removeAllRanges()
  selection.addRange(range)
  expect(selection.toString()).not.toBe('')
  return selection
}

export function selectTextValue(node: Element) {
  return selectTextRange(node).toString()
}

export function press(target: Element, key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, code: key, ...init, bubbles: true, cancelable: true })
  fireEvent(target, event)
  return event
}
