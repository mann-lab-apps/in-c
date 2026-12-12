// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { serializeMusicXml } from '../../musicxml'
import { createNativeProject, encodeNativeProject } from '../../project/schema'
import { createClipboardDocumentsFixture, createClipboardRestDocumentsFixture } from '../../testing/clipboard-documents-fixture'
import { createPracticeLoopFixture } from '../../testing/practice-loop-fixture'
import { openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'

registerAppTestHooks()

const status = () => document.querySelector('.studio-status__result')
const blocked = '구간 기호의 연결 위치를 보호하기 위해 붙여넣을 수 없습니다.'
const key = (letter: string, shiftKey = false) =>
  fireEvent.keyDown(window, { key: letter, code: 'Key' + letter.toUpperCase(), ctrlKey: true, shiftKey })

function select(id: string, shiftKey = false) {
  const canvas = within(screen.getByTestId('notation-preview'))
  fireEvent.click(canvas.getByRole('button', { name: id + ' 선택' }), { shiftKey })
}
function selectPhrase() {
  select('inner-0')
  select('b-4', true)
}
function openProject(command = '프로젝트 열기') {
  const menu = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
  const opener = menu.getByRole('button', { name: '파일' })
  if (opener.getAttribute('aria-expanded') !== 'true') fireEvent.click(opener)
  fireEvent.click(menu.getByRole('menuitem', { name: command }))
}

it('pastes between two files with shared score and event IDs and keeps both destination spans', async () => {
  const { source, destination } = createClipboardDocumentsFixture()
  const file = (score: typeof source, name: string) => ({
    filePath: '/fixture/' + name, fileName: name, contents: encodeNativeProject(createNativeProject(score))
  })
  window.history.replaceState({}, '', '/?fixture=release-test')
  vi.mocked(window.inC.project.open)
    .mockResolvedValueOnce(file(source, 'source.chromatics'))
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(file(destination, 'destination.chromatics'))
  const { App } = await import('./App')
  render(<App />)
  openProject()
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(source))
  selectPhrase()
  key('c')
  expect(status()).toHaveTextContent('12개 이벤트를 복사했습니다.')
  key('v')
  expect(status()).toHaveTextContent(blocked)
  openProject()
  await act(async () => {})
  expect(window.inC.project.open).toHaveBeenCalledTimes(2)
  expect(playbackMockState.lastScore).toEqual(source)
  key('v')
  expect(status()).toHaveTextContent(blocked)

  openProject()
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(destination))
  selectPhrase()
  key('v')
  expect(status()).toHaveTextContent('기존 슬러 1개의 연결을 유지했습니다.')
  expect(status()).toHaveTextContent('기존 헤어핀 1개의 연결을 유지했습니다.')
  const pasted = structuredClone(playbackMockState.lastScore!)
  expect(pasted.slurs).toHaveLength(2)
  expect(pasted.hairpins).toHaveLength(2)
  expect(pasted.slurs![0]).toMatchObject({ id: destination.slurs![0].id, number: 3, engraving: { offsetY: -2 } })
  expect(pasted.hairpins![0]).toMatchObject({ id: destination.hairpins![0].id, engraving: { offsetY: 2 } })
  key('z')
  expect(playbackMockState.lastScore).toEqual(destination)
  key('z', true)
  expect(playbackMockState.lastScore).toEqual(pasted)

  const anchor = pasted.slurs![0]
  select(anchor.startEventId)
  select(anchor.endEventId, true)
  key('c')
  key('v')
  expect(status()).toHaveTextContent(blocked)
  expect(playbackMockState.lastScore).toEqual(pasted)
})

it('reuses a shared-ID destination hairpin when pasting a full-measure rest across files', async () => {
  const { source, destination } = createClipboardRestDocumentsFixture()
  vi.mocked(window.inC.project.open)
    .mockResolvedValueOnce({ filePath: '/fixture/rest-a.chromatics', fileName: 'rest-a.chromatics',
      contents: encodeNativeProject(createNativeProject(source)) })
    .mockResolvedValueOnce({ filePath: '/fixture/rest-b.chromatics', fileName: 'rest-b.chromatics',
      contents: encodeNativeProject(createNativeProject(destination)) })
  window.history.replaceState({}, '', '/?fixture=release-test')
  const { App } = await import('./App')
  render(<App />)
  openProject()
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(source))
  select('source-rest')
  key('c')
  openProject()
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(destination))
  select('source-rest')
  key('v')
  expect(status()).toHaveTextContent('같은 헤어핀 1개를 재사용했습니다.')
  const pasted = playbackMockState.lastScore!
  const rest = pasted.parts[0].staves[0].measures[1].voices[0].events[0]
  expect(rest.id).not.toBe('source-rest')
  expect(rest).toMatchObject({ type: 'rest', fullMeasure: true })
  expect(pasted.hairpins).toEqual([{ ...destination.hairpins![0], startEventId: rest.id, endEventId: rest.id }])
})

it.each([
  ['Native', 'before opening'],
  ['Native', 'while reading'],
  ['MusicXML', 'before opening'],
  ['MusicXML', 'while reading']
] as const)('protects a chord draft for %s replacement %s', async (format, timing) => {
  const source = createPracticeLoopFixture()
  const destination = { ...source, title: 'Next project' }
  const file = (score: typeof source, name: string) => ({
    filePath: '/fixture/' + name, fileName: name, contents: encodeNativeProject(createNativeProject(score))
  })
  const nativeOpen = vi.mocked(window.inC.project.open)
  nativeOpen.mockResolvedValueOnce(file(source, 'source.chromatics'))
  window.history.replaceState({}, '', '/?fixture=release-test')
  const { App } = await import('./App')
  render(<App />)
  openProject()
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(source))
  select('upper-note-1')

  const native = format === 'Native'
  const command = native ? '프로젝트 열기' : 'MusicXML 가져오기'
  const open = native ? nativeOpen : vi.mocked(window.inC.musicXml.open)
  const previousCalls = open.mock.calls.length
  const nextFile = native ? file(destination, 'destination.chromatics') : {
    filePath: '/fixture/destination.musicxml', fileName: 'destination.musicxml', contents: serializeMusicXml(destination)
  }
  let finishRead: (value: typeof nextFile) => void = () => { throw new Error('Read was not started') }
  if (timing === 'while reading') {
    open.mockReturnValueOnce(new Promise(resolve => { finishRead = resolve }))
    openProject(command)
    await waitFor(() => expect(open).toHaveBeenCalledTimes(previousCalls + 1))
  } else {
    open.mockResolvedValueOnce(nextFile)
  }

  openStudioWorkspace('음표')
  const field = screen.getByRole('textbox', { name: '선택 요약 코드' })
  field.focus()
  fireEvent.compositionStart(field)
  fireEvent.change(field, { target: { value: 'C7' } })
  if (timing === 'before opening') {
    openProject(command)
    expect(open).toHaveBeenCalledTimes(previousCalls)
  } else {
    await act(async () => finishRead(nextFile))
  }
  expect(playbackMockState.lastScore).toEqual(source)
  expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-id', 'upper-note-1')
  expect(field).toHaveValue('C7')
  expect(status()).toHaveTextContent('미확정 입력을 확정하거나 취소한 뒤')

  fireEvent.compositionEnd(field)
  fireEvent.keyDown(field, { key: 'Escape' })
  if (timing === 'while reading') open.mockResolvedValueOnce(nextFile)
  openProject(command)
  await waitFor(() => expect(playbackMockState.lastScore?.title).toBe(destination.title))
})
