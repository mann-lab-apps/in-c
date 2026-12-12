// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { registerAppTestHooks, openStudioWorkspace, playbackMockState } from './App.test-harness'
import { createPartSpanResetFixture } from '../../testing/part-span-reset-fixture'
import { decodeNativeProject, encodeNativeProject } from '../../project/schema'
import { serializeMusicXml } from '../../musicxml'
registerAppTestHooks()

async function setup() {
  window.history.replaceState({}, '', '/')
  const recovered=createPartSpanResetFixture(); recovered.score.title='Chosen recovery'
  vi.mocked(window.inC.autosave.read).mockResolvedValue({score:recovered.score,project:recovered,metadata:{title:recovered.score.title,updatedAt:'2026-11-09T00:00:00Z',version:'test'}})
  return recovered
}
async function save(expected: ReturnType<typeof createPartSpanResetFixture>) {
  openStudioWorkspace('파일'); fireEvent.click(screen.getByRole('button',{name:'프로젝트 저장'}))
  await waitFor(()=>expect(window.inC.project.save).toHaveBeenCalledOnce())
  expect(decodeNativeProject(vi.mocked(window.inC.project.save).mock.calls[0]![0].contents)).toEqual(expected)
}
it.each((['native','xml'] as const).flatMap(format=>(['success','failure'] as const).map(outcome=>({format,outcome}))))('recovery owns busy state and a later Native read before stale $format $outcome',async({format,outcome})=>{
  const recovered=await setup(),older=structuredClone(recovered),fresh=structuredClone(recovered);older.score.title='Obsolete recent document';fresh.score.title='Later explicit document'
  const entry={filePath:'/owned/older.'+(format==='native'?'chromatics':'musicxml'),fileName:'older.'+(format==='native'?'chromatics':'musicxml'),openedAt:'2026-11-09',...(format==='native'?{format:'native' as const}:{})}
  vi.mocked(window.inC.recentMusicXml.list).mockResolvedValue([entry])
  let finishOld!:(value:{filePath:string;fileName:string;contents:string})=>void,failOld!:(error:Error)=>void,finishNew!:(value:{filePath:string;fileName:string;contents:string})=>void
  vi.mocked(window.inC.recentMusicXml.open).mockImplementationOnce(()=>new Promise((resolve,reject)=>{finishOld=resolve;failOld=reject}))
  vi.mocked(window.inC.project.open).mockImplementationOnce(()=>new Promise(resolve=>{finishNew=resolve}))
  const {App}=await import('./App');render(<App />)
  const recovery=await screen.findByRole('button',{name:'복구본 열기'});await waitFor(()=>expect(recovery).toBeEnabled())
  fireEvent.click(await screen.findByRole('button',{name:new RegExp(entry.fileName.replaceAll('.','\\.'))}))
  expect(window.inC.recentMusicXml.open).toHaveBeenCalledOnce()
  fireEvent.click(recovery);expect(playbackMockState.lastScore).toEqual(recovered.score)
  openStudioWorkspace('파일');const open=screen.getByRole('button',{name:'프로젝트 열기'})
  expect(open).toBeEnabled();expect(screen.getByRole('button',{name:'MusicXML 가져오기'})).toBeEnabled()
  fireEvent.click(open);expect(window.inC.project.open).toHaveBeenCalledOnce();expect(open).toBeDisabled()
  await act(async()=>{if(outcome==='success')finishOld({...entry,contents:format==='native'?encodeNativeProject(older):serializeMusicXml(older.score)});else failOld(Error('Obsolete recent failure'))})
  expect(open).toBeDisabled();expect(playbackMockState.lastScore).toEqual(recovered.score)
  expect(screen.queryByText('Obsolete recent failure')).not.toBeInTheDocument()
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
  await act(async()=>finishNew({filePath:'/owned/current.chromatics',fileName:'current.chromatics',contents:encodeNativeProject(fresh)}))
  expect(playbackMockState.lastScore).toEqual(fresh.score);expect(open).toBeEnabled()
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음')
  await save(fresh)
})
it('ordinary recovery keeps Native geometry and opens controls without a pending read',async()=>{
  const recovered=await setup();const {App}=await import('./App');render(<App />)
  fireEvent.click(await screen.findByRole('button',{name:'복구본 열기'}))
  expect(playbackMockState.lastScore).toEqual(recovered.score)
  openStudioWorkspace('파일');expect(screen.getByRole('button',{name:'프로젝트 열기'})).toBeEnabled();expect(screen.getByRole('button',{name:'MusicXML 가져오기'})).toBeEnabled()
  await save(recovered)
})

it.each(['native', 'import', 'recent', 'wizard', 'backup'] as const)(
  'keeps the pending startup recovery when a %s replacement is declined',
  async (kind) => {
    const recovered = await setup()
    const replacement = createPartSpanResetFixture()
    replacement.score.title = 'Another score'
    const native = { filePath: '/fixture/next.chromatics', fileName: 'next.chromatics',
      contents: encodeNativeProject(replacement) }
    const xml = { filePath: '/fixture/next.musicxml', fileName: 'next.musicxml',
      contents: serializeMusicXml(replacement.score), openedAt: '2026-11-09' }
    vi.mocked(window.inC.project.open).mockResolvedValue(native)
    vi.mocked(window.inC.musicXml.open).mockResolvedValue(xml)
    vi.mocked(window.inC.recentMusicXml.list).mockResolvedValue([xml])
    vi.mocked(window.inC.recentMusicXml.open).mockResolvedValue(xml)
    vi.mocked(window.inC.project.listBackups).mockResolvedValue([
      { id: 'next.chromatics', fileName: 'next.chromatics', title: 'Another score', updatedAt: '' }
    ])
    vi.mocked(window.inC.project.readBackup).mockResolvedValue({ contents: native.contents })
    vi.mocked(window.confirm).mockReturnValue(false)
    const { App } = await import('./App')
    render(<App />)
    const recoveryButton = await screen.findByRole('button', { name: '복구본 열기' })
    if (kind === 'wizard') {
      fireEvent.click(screen.getByRole('button', { name: '새 악보 만들기' }))
      fireEvent.click(screen.getByRole('button', { name: '만들기' }))
    } else if (kind === 'backup') {
      fireEvent.click(screen.getByRole('button', { name: '프로젝트 백업' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Another score 복구' }))
    } else {
      const action = kind === 'native' ? '프로젝트 열기' : kind === 'import' ? 'MusicXML 가져오기' : /next\.musicxml/
      fireEvent.click(await screen.findByRole('button', { name: action }))
    }

    await waitFor(() => expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('자동저장 복구본')))
    expect(recoveryButton).toBeInTheDocument()
    expect(window.inC.autosave.write).not.toHaveBeenCalled()
    expect(window.inC.autosave.clear).not.toHaveBeenCalled()
    if (kind === 'wizard') fireEvent.click(screen.getByRole('button', { name: '취소' }))
    if (kind === 'backup') fireEvent.click(screen.getByRole('button', { name: '닫기' }))
    fireEvent.click(recoveryButton)
    expect(playbackMockState.lastScore).toEqual(recovered.score)
  }
)

it('does not apply a wizard submission that was canceled while startup recovery was loading', async () => {
  const recovered = await setup()
  let finish!: (snapshot: Awaited<ReturnType<typeof window.inC.autosave.read>>) => void
  vi.mocked(window.inC.autosave.read).mockReturnValue(new Promise(resolve => { finish = resolve }))
  const { App } = await import('./App')
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: '새 악보 만들기' }))
  fireEvent.click(screen.getByRole('button', { name: '만들기' }))
  fireEvent.click(screen.getByRole('button', { name: '취소' }))
  await act(async () => finish({ score: recovered.score, project: recovered,
    metadata: { title: recovered.score.title, updatedAt: '2026-11-09T00:00:00Z', version: 'test' } }))
  expect(window.confirm).not.toHaveBeenCalled()
  expect(window.inC.autosave.write).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: '복구본 열기' })).toBeVisible()
})

it('reports a completed Native write and leaves a later recovery edit pending when recent bookkeeping fails', async () => {
  const recovered = await setup()
  const file = { filePath: '/owned/recovered.chromatics', fileName: 'recovered.chromatics' }
  let finishSave!: (value: typeof file) => void
  vi.mocked(window.inC.project.save).mockImplementationOnce(() => new Promise(resolve => { finishSave = resolve }))
  vi.mocked(window.inC.recentMusicXml.add).mockRejectedValueOnce(new Error('Recent index unavailable'))

  const { App } = await import('./App')
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: '복구본 열기' }))
  openStudioWorkspace('파일')
  fireEvent.click(screen.getByRole('button', { name: '프로젝트 저장' }))
  await waitFor(() => expect(window.inC.project.save).toHaveBeenCalledOnce())
  const [{ contents }] = vi.mocked(window.inC.project.save).mock.calls[0]
  expect(decodeNativeProject(contents).score).toEqual(recovered.score)

  fireEvent.keyDown(window, { key: 'ArrowUp', code: 'ArrowUp' })
  expect(playbackMockState.lastScore).not.toEqual(recovered.score)
  await act(async () => finishSave(file))
  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
  await waitFor(() => expect(status).toHaveTextContent('프로젝트 파일은 저장했습니다. 최근 악보 목록을 갱신하지 못했습니다.'))
  expect(status).toHaveTextContent('저장 중 변경사항은 아직 저장되지 않았습니다.')
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
  expect(window.inC.autosave.clear).not.toHaveBeenCalled()
})
