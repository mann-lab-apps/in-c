import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, vi } from 'vitest'
import { parseMusicXml } from '../../musicxml'
import { decodeNativeProject } from '../../project/schema'
import type { Score } from '../../score-core'
import { openStudioWorkspace, playbackMockState } from './App.test-harness'

const warningRegion = { name: 'MusicXML 경고 상세' }

export function fileAction(name: string) {
  const tools = document.querySelector<HTMLElement>('[role="group"][aria-label="파일 작업"]')!
  return within(tools).getByRole('button', { name })
}

// Flush the settled preload mock before querying the updated accessibility tree.
export async function clickFileAction(name: string) {
  await act(async () => { fireEvent.click(fileAction(name)) })
}

export async function importMusicXmlFixture(fileName: string, contents: string) {
  window.history.replaceState({}, '', '/?fixture=release-test')
  vi.mocked(window.inC.musicXml.open).mockResolvedValueOnce({
    fileName, filePath: `/fixture/${fileName}`, contents
  })
  const { App } = await import('./App')
  const view = render(<App />)
  openStudioWorkspace('파일')
  await clickFileAction('MusicXML 가져오기')
  return () => view.rerender(<App />)
}

export async function expectCleanImport(xml: string) {
  const expected = parseMusicXml(xml)
  await importMusicXmlFixture('control.musicxml', xml)
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(expected))
  expect(screen.queryByRole('region', warningRegion)).not.toBeInTheDocument()
  expect(document.querySelector('.studio-document')).toHaveTextContent('변경 없음')
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
}

export async function saveFromFileTools() {
  fireEvent.click(fileAction('프로젝트 저장'))
  await waitFor(() => expect(window.inC.project.save).toHaveBeenCalledOnce())
  const [{ contents }] = vi.mocked(window.inC.project.save).mock.calls[0]
  return { contents, project: decodeNativeProject(contents) }
}

export async function expectSaveFromFileTools(expected: Score) {
  const { contents, project } = await saveFromFileTools()
  expect(project.score).toEqual(expected)
  return contents
}

export async function expectSavedProject(expected: Score, reopenAs?: string) {
  openStudioWorkspace('파일')
  const contents = await expectSaveFromFileTools(expected)
  if (!reopenAs) return

  await reopenProject(contents, reopenAs, expected)
}

export async function reopenProject(contents: string, reopenAs: string, expected: Score) {
  vi.mocked(window.inC.project.open).mockResolvedValueOnce({
    fileName: reopenAs, filePath: `/fixture/${reopenAs}`, contents
  })
  fireEvent.click(fileAction('프로젝트 열기'))
  await waitFor(() => expect(document.querySelector('.studio-status__result')).toHaveTextContent(
    `${reopenAs}을 열었습니다.`
  ))
  expect(playbackMockState.lastScore).toEqual(expected)
}

export async function importWarningReport(fileName: string, contents: string) {
  await importMusicXmlFixture(fileName, contents)
  return within(await screen.findByRole('region', warningRegion))
}

// These fixtures have 30 warnings of one kind, optionally followed by an unrelated warning.
export function expectMeasureWarnings(
  report: Awaited<ReturnType<typeof importWarningReport>>,
  kind: 'same-family' | 'mixed-notehead' | 'mixed-technical',
  messages: { summary?: RegExp; mixed?: RegExp } = {}
) {
  const technical = { name: '기술 정보' }
  if (kind === 'same-family') {
    const toggle = report.getByRole('button', { name: '마디별 경고 상세 30개' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(report.queryByRole('button', technical)).not.toBeInTheDocument()
    if (messages.summary) expect(report.getByText(messages.summary)).toBeVisible()
    fireEvent.click(toggle)
    expect(report.getAllByRole('button', technical)).toHaveLength(30)
  } else {
    expect(report.queryByRole('button', { name: /마디별 경고 상세/ })).not.toBeInTheDocument()
    expect(report.getAllByRole('button', technical)).toHaveLength(31)
    if (messages.mixed) expect(report.getByText(messages.mixed)).toBeVisible()
  }
}

// Some tests use the score from a separate loss-free control as their reference.
export async function openWarningReport(fileName: string, contents: string, score = parseMusicXml(contents)) {
  const report = await importWarningReport(fileName, contents)
  expect(playbackMockState.lastScore).toEqual(score)

  function revealDetails(message: HTMLElement, path: string | RegExp) {
    const item = within(message.closest('li')!)
    expect(item.getByText(path)).not.toBeVisible()
    const technical = item.getByRole('button', { name: '기술 정보' })
    fireEvent.keyDown(technical, { key: ' ', code: 'Space' })
    fireEvent.keyDown(technical, { key: 'Enter', code: 'Enter' })
    expect(playbackMockState.play).not.toHaveBeenCalled()
    fireEvent.click(technical)
    expect(item.getByText(path)).toBeVisible()
    return item
  }

  async function expectUnchangedProject(reopenAs?: string) {
    expect(playbackMockState.lastScore).toEqual(score)
    expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
    await expectSavedProject(score, reopenAs)
  }

  return { report, revealDetails, expectUnchangedProject, score }
}
