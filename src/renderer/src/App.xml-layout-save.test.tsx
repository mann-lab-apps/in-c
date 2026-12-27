// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { serializeMusicXml } from '../../musicxml'
import { createPartSpanResetFixture } from '../../testing/part-span-reset-fixture'
import { decodeNativeProject } from '../../project/schema'
import { registerAppTestHooks, openStudioWorkspace, chooseScoreView, choosePageSetup, playbackMockState } from './App.test-harness'
import { holdNext } from './App.document-intent-harness'

// Resolve the current public surface after workspace/document remounts; never cache old fields.
function fileCommand(name: string) {
  const tools = screen.getByRole('region', { name: '파일 및 선택 도구' })
  return within(tools).getByRole('button', { name })
}

registerAppTestHooks()

it.each([
  { initial: 'part', current: 'part', expectedPart: 'P2' },
  { initial: 'score', current: 'part', expectedPart: 'P2' },
  { initial: 'part', current: 'score', expectedPart: undefined }
] as const)('studio.xml-layout-save reopens in the view chosen during a pending save ($initial to $current)', async ({
  initial, current, expectedPart
}) => {
  const xml = serializeMusicXml(createPartSpanResetFixture().score)
  const file = { filePath: '/fixture/view.musicxml', fileName: 'view.musicxml', contents: xml }
  vi.mocked(window.inC.musicXml.open).mockResolvedValue(file)
  const saved = holdNext(window.inC.musicXml.save)

  const { App } = await import('./App')
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'MusicXML 가져오기' }))
  await waitFor(() => expect(playbackMockState.lastScore?.title).toBe('Independent part structural layout'))
  chooseScoreView('악보 보기', initial)
  if (initial === 'part') chooseScoreView('파트보 선택', 'P1')
  openStudioWorkspace('파일')
  fireEvent.click(fileCommand('MusicXML로 저장'))
  expect(saved.resolve).toBeTypeOf('function')

  chooseScoreView('악보 보기', current)
  if (expectedPart) chooseScoreView('파트보 선택', expectedPart)
  await act(async () => saved.resolve(file))

  openStudioWorkspace('파일')
  fireEvent.click(fileCommand('MusicXML 가져오기'))
  await waitFor(() => expect(window.inC.musicXml.open).toHaveBeenCalledTimes(2))
  openStudioWorkspace('악보')
  const mode = screen.getByRole('combobox', { name: '악보 보기' })
  const part = screen.getByRole('combobox', { name: '파트보 선택' })
  expect(mode).toHaveTextContent(current === 'part' ? '파트보' : '총보')
  if (expectedPart) {
    const selectedPart = playbackMockState.lastScore!.parts.find(candidate => candidate.id === expectedPart)!
    expect(part).toHaveTextContent(selectedPart.name)
  } else {
    expect(part).toBeDisabled()
  }
})

it.each(['recovery cleanup', 'recent list'] as const)(
  'studio.xml-layout-save remembers a view chosen during %s after the file write',
  async stage => {
    const xml = serializeMusicXml(createPartSpanResetFixture().score)
    const file = { filePath: '/fixture/view-after-write.musicxml', fileName: 'view-after-write.musicxml', contents: xml }
    vi.mocked(window.inC.musicXml.open).mockResolvedValue(file)
    vi.mocked(window.inC.musicXml.save).mockResolvedValueOnce(file)

    const { App } = await import('./App')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'MusicXML 가져오기' }))
    await waitFor(() => expect(window.inC.recentMusicXml.add).toHaveBeenCalledOnce())
    chooseScoreView('악보 보기', 'part')
    chooseScoreView('파트보 선택', 'P1')

    const pending = stage === 'recovery cleanup'
      ? { clear: holdNext(window.inC.autosave.clear) }
      : { index: holdNext(window.inC.recentMusicXml.add) }
    openStudioWorkspace('파일')
    fireEvent.click(fileCommand('MusicXML로 저장'))
    await waitFor(() => expect((pending.clear ?? pending.index).resolve).toBeTypeOf('function'))
    chooseScoreView('파트보 선택', 'P2')
    await act(async () => {
      if (pending.clear) pending.clear.resolve()
      else pending.index.resolve([])
    })

    openStudioWorkspace('파일')
    fireEvent.click(fileCommand('MusicXML 가져오기'))
    await waitFor(() => expect(window.inC.recentMusicXml.add).toHaveBeenCalledTimes(3))
    openStudioWorkspace('악보')
    const part = playbackMockState.lastScore!.parts.find(candidate => candidate.id === 'P2')!
    expect(screen.getByRole('combobox', { name: '파트보 선택' })).toHaveTextContent(part.name)
  }
)

it.each(['success', 'cancel', 'failure'] as const)('studio.xml-layout-save keeps newer part page preferences through %s', async outcome => {
  window.history.replaceState({}, '', '/?fixture=demo')
  const xml = serializeMusicXml(createPartSpanResetFixture().score)
  const path = '/fixture/layout.musicxml'
  vi.mocked(window.inC.musicXml.open).mockResolvedValueOnce({ filePath: path, fileName: 'layout.musicxml', contents: xml })
  const { App } = await import('./App')
  render(<App />)
  openStudioWorkspace('파일')
  fireEvent.click(fileCommand('MusicXML 가져오기'))
  await waitFor(() => expect(playbackMockState.lastScore?.title).toBe('Independent part structural layout'))
  openStudioWorkspace('악보')
  chooseScoreView('악보 보기', 'part')
  chooseScoreView('파트보 선택', 'P2')
  openStudioWorkspace('내보내기')
  choosePageSetup('PDF 설정 프리셋', '컴팩트 파트보')
  const score = structuredClone(playbackMockState.lastScore)
  const saved = holdNext(window.inC.musicXml.save)
  openStudioWorkspace('파일')
  fireEvent.click(fileCommand('MusicXML로 저장'))
  expect(saved.resolve).toBeTypeOf('function')
  openStudioWorkspace('내보내기')
  choosePageSetup('PDF 용지', 'Letter')
  const latest = window.localStorage.getItem('chromatics.part-page-setup.v1')
  expect(latest).toContain('"pageSize":"letter"')
  vi.mocked(window.inC.autosave.clear).mockClear()
  await act(async () => {
    if (outcome === 'failure') saved.reject(new Error('Owned layout save failure'))
    else saved.resolve(outcome === 'cancel' ? null : { filePath: path, fileName: 'layout.musicxml' })
  })
  expect(window.localStorage.getItem('chromatics.part-page-setup.v1')).toBe(latest)
  expect(document.querySelector('.studio-document')).toHaveTextContent('저장하지 않은 변경')
  if (outcome === 'success') expect(screen.getByRole('status', {name: '편집 및 파일 상태'})).toHaveTextContent('저장 중 추가한 변경사항은 아직 저장되지 않았습니다.')
  if (outcome === 'failure') expect(screen.getByRole('status', {name: '편집 및 파일 상태'})).toHaveTextContent('MusicXML 저장을 마무리하지 못했습니다.')
  expect(window.inC.autosave.clear).not.toHaveBeenCalled()
  expect(playbackMockState.lastScore).toEqual(score)
  vi.mocked(window.inC.project.save).mockResolvedValue({filePath:'/fixture/layout.chromatics', fileName:'layout.chromatics'})
  openStudioWorkspace('파일')
  fireEvent.click(fileCommand('프로젝트 저장'))
  await waitFor(() => expect(window.inC.project.save).toHaveBeenCalledOnce())
  const project = decodeNativeProject(vi.mocked(window.inC.project.save).mock.calls[0][0].contents)
  expect(project.partLayouts.find(p => p.partId === 'P2')?.layout.pageSetup?.pageSize).toBe('letter')
  fireEvent.keyDown(window, {key:'z', code:'KeyZ', ctrlKey:true})
  fireEvent.click(fileCommand('프로젝트 저장'))
  await waitFor(() => expect(window.inC.project.save).toHaveBeenCalledTimes(2))
  expect(decodeNativeProject(vi.mocked(window.inC.project.save).mock.calls[1][0].contents).partLayouts.find(p => p.partId === 'P2')?.layout.pageSetup?.pageSize).toBe('a4')
})

it('studio.xml-layout-save restores a portable recovery snapshot when the first part edit arrives during cleanup', async () => {
  window.history.replaceState({}, '', '/?fixture=demo')
  vi.mocked(window.inC.musicXml.open).mockResolvedValueOnce({filePath:'/fixture/cleanup.musicxml', fileName:'cleanup.musicxml', contents:serializeMusicXml(createPartSpanResetFixture().score)})
  vi.mocked(window.inC.musicXml.save).mockResolvedValueOnce({filePath:'/fixture/cleanup.musicxml', fileName:'cleanup.musicxml'})
  const cleanup = holdNext(window.inC.autosave.clear)
  const {App} = await import('./App'); render(<App />)
  openStudioWorkspace('파일');fireEvent.click(fileCommand('MusicXML 가져오기'))
  await waitFor(() => expect(playbackMockState.lastScore?.title).toBe('Independent part structural layout'))
  openStudioWorkspace('악보');chooseScoreView('악보 보기','part');chooseScoreView('파트보 선택','P2')
  openStudioWorkspace('파일');fireEvent.click(fileCommand('MusicXML로 저장'))
  await waitFor(() => expect(cleanup.resolve).toBeTypeOf('function'))
  openStudioWorkspace('내보내기');choosePageSetup('PDF 용지','Letter')
  await act(async () => cleanup.resolve())
  expect(document.querySelector('.studio-document')).toHaveTextContent('저장하지 않은 변경')
  expect(screen.getByRole('status',{name:'편집 및 파일 상태'})).toHaveTextContent('저장 중 추가한 변경사항은 아직 저장되지 않았습니다.')
  const recovery = vi.mocked(window.inC.autosave.write).mock.calls.at(-1)![0]
  expect(recovery.project?.partLayouts.find(p => p.partId === 'P2')?.layout.pageSetup?.pageSize).toBe('letter')
})
