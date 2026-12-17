// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import {act,fireEvent,render,screen,waitFor,within} from '@testing-library/react'
import {expect,it,vi} from 'vitest'
import {createPracticeLoopFixture} from '../../testing/practice-loop-fixture'
import {createNativeProject,encodeNativeProject,decodeNativeProject} from '../../project/schema'
import * as nativeSchema from '../../project/schema'
import {openStudioWorkspace,playbackMockState,registerAppTestHooks} from './App.test-harness'
registerAppTestHooks()
const fileTools = () => within(document.querySelector<HTMLElement>('section[aria-label="파일 및 선택 도구"]')!)
const exportTools = () => within(document.querySelector<HTMLElement>('section[aria-label="내보내기 작업"]')!)
const scorePreview = () => within(screen.getByTestId('notation-preview'))
const conflict='Native project changed on disk. Reopen it or save to another file.'
const recovery='파일 → 프로젝트 다른 이름으로 저장'
const openedRevision='opened-native-revision'
async function setup(){
 window.history.replaceState({},'','/?fixture=release-test')
 const project=createNativeProject(createPracticeLoopFixture()),filePath='/fixture/current.chromatics'
 vi.mocked(window.inC.project.open).mockResolvedValueOnce({fileName:'current.chromatics',filePath,contents:encodeNativeProject(project),revision:openedRevision})
 const {App}=await import('./App');render(<App/>);openStudioWorkspace('파일');fireEvent.click(fileTools().getByRole('button',{name:'프로젝트 열기'}))
 await waitFor(()=>expect(playbackMockState.lastScore).toEqual(project.score))
 const first=project.score.parts[0].staves[0].measures[0].voices[0].events[0]
 fireEvent.click(scorePreview().getByRole('button',{name:first.id+' 선택'}));fireEvent.keyDown(window,{key:'ArrowUp',code:'ArrowUp'})
 const dirty=structuredClone(playbackMockState.lastScore!);expect(dirty).not.toEqual(project.score)
 const selected=screen.getByTestId('notation-preview').getAttribute('data-selected-event-id')
 openStudioWorkspace('파일')
 return{project,filePath,dirty,selected}
}
async function failed(diagnostic:string, summary='프로젝트 저장을 마무리하지 못했습니다.'){
 fireEvent.click(fileTools().getByRole('button',{name:'프로젝트 저장'}))
 const status=screen.getByRole('status',{name:'편집 및 파일 상태'})
 await waitFor(()=>expect(status).toHaveTextContent(summary))
 expect(status).not.toHaveTextContent(diagnostic)
 const group=screen.getByRole('group',{name:'프로젝트 저장 기술 정보'}),button=within(group).getByRole('button',{name:'기술 정보'})
 expect(button).toHaveAttribute('aria-expanded','false');fireEvent.click(button);expect(within(group).getByText(diagnostic)).toBeVisible()
 return status
}
it.each([
 conflict,
 `Error invoking remote method 'project:save': Error: ${conflict}`,
 `Error invoking remote method 'project:save': Error: ${conflict} Invalid Chromatics project JSON. Original file was not modified.`
])('guides an unwritten disk conflict to safe Save As while preserving the exact project and undo: %s',async diagnostic=>{
 const s=await setup();vi.mocked(window.inC.project.save).mockRejectedValueOnce(new Error(diagnostic))
 const status=await failed(diagnostic)
 expect(status).toHaveTextContent('파일이 앱 밖에서 변경되어 덮어쓰지 않았습니다.')
 expect(status).toHaveTextContent(recovery)
 expect(status).toHaveTextContent('편집 내용은 유지됩니다.')
 expect(playbackMockState.lastScore).toEqual(s.dirty);expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-id',s.selected!)
 expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경');expect(status).toHaveTextContent('1회 수정')
 const first=vi.mocked(window.inC.project.save).mock.calls[0][0];expect(first.filePath).toBe(s.filePath);expect(decodeNativeProject(first.contents).score).toEqual(s.dirty)
 expect(first.expectedRevision).toBe(openedRevision)
 fireEvent.keyDown(window,{key:'z',ctrlKey:true});expect(playbackMockState.lastScore).toEqual(s.project.score)
 fireEvent.keyDown(window,{key:'z',ctrlKey:true,shiftKey:true});expect(playbackMockState.lastScore).toEqual(s.dirty)
 vi.mocked(window.inC.project.save).mockResolvedValueOnce({filePath:'/fixture/recovered.chromatics',fileName:'recovered.chromatics'})
 fireEvent.click(fileTools().getByRole('button',{name:'프로젝트 다른 이름으로 저장'}))
 await waitFor(()=>expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음'))
 const second=vi.mocked(window.inC.project.save).mock.calls[1][0];expect(second.filePath).toBeUndefined();expect(decodeNativeProject(second.contents).score).toEqual(s.dirty)
 expect(second.expectedRevision).toBe(openedRevision)
 expect(second.revisionPath).toBe(s.filePath)
 expect(screen.queryByRole('group',{name:'프로젝트 저장 기술 정보'})).not.toBeInTheDocument()
})
it.each(['recent','cleanup']as const)('uses the written revision even when the %s step fails after the file write',async stage=>{
 const s=await setup(), writtenRevision='written-native-revision'
 vi.mocked(window.inC.project.save).mockResolvedValueOnce({
  filePath:s.filePath,fileName:'current.chromatics',revision:writtenRevision,
  recent:stage==='recent'?{error:conflict}:{files:[]}
 })
 if(stage!=='recent')vi.mocked(window.inC.autosave.clear).mockRejectedValueOnce(new Error(conflict))
 const summary=stage==='recent'?'최근 악보 목록을 갱신하지 못했습니다.':'자동저장 복구 정보를 갱신하지 못했습니다.'
 const status=await failed(conflict,`프로젝트 파일은 저장했습니다. ${summary}`)
 expect(status).not.toHaveTextContent('덮어쓰지 않았습니다');expect(status).not.toHaveTextContent(recovery)
 expect(status).toHaveTextContent('기술 정보를 확인한 뒤 다시 시도해 주세요.')
 expect(playbackMockState.lastScore).toEqual(s.dirty);expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
 vi.mocked(window.inC.project.save).mockResolvedValueOnce(null)
 const save=fileTools().getByRole('button',{name:'프로젝트 저장'})
 await waitFor(()=>expect(save).toBeEnabled())
 fireEvent.click(save)
 await waitFor(()=>expect(window.inC.project.save).toHaveBeenCalledTimes(2))
 expect(vi.mocked(window.inC.project.save).mock.calls[1][0].expectedRevision).toBe(writtenRevision)
})
it.each([`Not a project-save conflict: ${conflict}`,`Error invoking remote method 'recent:add': Error: ${conflict}`])('keeps the generic recovery for an unrelated diagnostic: %s',async diagnostic=>{
 await setup();vi.mocked(window.inC.project.save).mockRejectedValueOnce(new Error(diagnostic))
 const status=await failed(diagnostic);expect(status).not.toHaveTextContent('덮어쓰지 않았습니다');expect(status).not.toHaveTextContent(recovery)
 expect(status).toHaveTextContent('기술 정보를 확인한 뒤 다시 시도해 주세요.')
})

it('explains the Native size limit before writing and preserves editing and recovery', async () => {
  const state = await setup()
  const clearCount = vi.mocked(window.inC.autosave.clear).mock.calls.length
  const encode = vi.spyOn(nativeSchema, 'encodeNativeProject').mockImplementationOnce(() => {
    throw new Error(nativeSchema.NATIVE_PROJECT_SIZE_LIMIT_ERROR)
  })
  try {
    const status = await failed(nativeSchema.NATIVE_PROJECT_SIZE_LIMIT_ERROR, '프로젝트 파일은 최대 16 MiB까지 저장할 수 있습니다.')
    expect(status).toHaveTextContent('편집 내용은 유지됩니다.')
    expect(status).toHaveTextContent('MusicXML 내보내기')
    expect(window.inC.project.save).not.toHaveBeenCalled()
    expect(window.inC.autosave.clear).toHaveBeenCalledTimes(clearCount)
    expect(playbackMockState.lastScore).toEqual(state.dirty)
    expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-id', state.selected!)
    expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    expect(playbackMockState.lastScore).toEqual(state.project.score)
  } finally {
    encode.mockRestore()
  }
})

it.each(['success', 'failure'] as const)('keeps the later Native size warning after an earlier MusicXML copy %s', async outcome => {
  const state = await setup()
  let resolveCopy!: (result: {filePath: string; fileName: string}) => void
  let rejectCopy!: (error: Error) => void
  vi.mocked(window.inC.musicXml.exportCopy).mockImplementationOnce(() => new Promise((resolve, reject) => {
    resolveCopy = resolve
    rejectCopy = reject
  }))
  openStudioWorkspace('내보내기')
  fireEvent.click(exportTools().getByRole('button', {name: 'MusicXML 내보내기'}))
  await waitFor(() => expect(window.inC.musicXml.exportCopy).toHaveBeenCalledOnce())

  fireEvent.keyDown(window, {key: 'ArrowDown', code: 'ArrowDown'})
  const edited = structuredClone(playbackMockState.lastScore!)
  expect(edited).not.toEqual(state.dirty)
  openStudioWorkspace('파일')
  const clearCount = vi.mocked(window.inC.autosave.clear).mock.calls.length
  const encode = vi.spyOn(nativeSchema, 'encodeNativeProject').mockImplementationOnce(() => {
    throw new Error(nativeSchema.NATIVE_PROJECT_SIZE_LIMIT_ERROR)
  })
  try {
    fireEvent.click(fileTools().getByRole('button', {name: '프로젝트 다른 이름으로 저장'}))
    const status = screen.getByRole('status', {name: '편집 및 파일 상태'})
    const limit = '프로젝트 파일은 최대 16 MiB까지 저장할 수 있습니다.'
    await waitFor(() => expect(status).toHaveTextContent(limit))

    await act(async () => {
      if (outcome === 'success') resolveCopy({filePath: '/fixture/first-copy.mxl', fileName: 'first-copy.mxl'})
      else rejectCopy(new Error('Earlier MusicXML copy failed'))
    })

    expect(status).toHaveTextContent(limit)
    expect(screen.getByRole('group', {name: '프로젝트 저장 기술 정보'})).toBeInTheDocument()
    expect(window.inC.project.save).not.toHaveBeenCalled()
    expect(window.inC.autosave.clear).toHaveBeenCalledTimes(clearCount)
    expect(playbackMockState.lastScore).toEqual(edited)
    expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-id', state.selected!)
  } finally {
    encode.mockRestore()
  }
})

it('keeps newer copy feedback while committing an earlier Native save revision', async () => {
  const state = await setup()
  let finishSave!: (result: {filePath: string; fileName: string; revision: string}) => void
  const save = vi.mocked(window.inC.project.save)
  save.mockImplementationOnce(() => new Promise(resolve => { finishSave = resolve }))
  fireEvent.click(fileTools().getByRole('button', {name: '프로젝트 저장'}))
  await waitFor(() => expect(save).toHaveBeenCalledOnce())

  vi.mocked(window.inC.musicXml.exportCopy).mockResolvedValueOnce({filePath: '/fixture/newer.mxl', fileName: 'newer.mxl'})
  openStudioWorkspace('내보내기')
  fireEvent.click(exportTools().getByRole('button', {name: 'MusicXML 내보내기'}))
  const status = screen.getByRole('status', {name: '편집 및 파일 상태'})
  await waitFor(() => expect(status).toHaveTextContent('newer.mxl로 MusicXML을 내보냈습니다.'))

  await act(async () => {
    finishSave({filePath: state.filePath, fileName: 'current.chromatics', revision: 'committed-revision'})
  })
  expect(status).toHaveTextContent('newer.mxl로 MusicXML을 내보냈습니다.')
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음')

  save.mockResolvedValueOnce(null)
  openStudioWorkspace('파일')
  fireEvent.click(fileTools().getByRole('button', {name: '프로젝트 저장'}))
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2))
  expect(save.mock.calls[1][0]).toMatchObject({filePath: state.filePath, expectedRevision: 'committed-revision'})
})

it('keeps the newer copy result after a delayed MusicXML save fails', async () => {
  await setup()
  let rejectSave!: (error: Error) => void
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockImplementationOnce(() => new Promise((_, reject) => { rejectSave = reject }))
  fireEvent.click(fileTools().getByRole('button', {name: 'MusicXML로 저장'}))
  await waitFor(() => expect(save).toHaveBeenCalledOnce())

  vi.mocked(window.inC.musicXml.exportCopy).mockResolvedValueOnce({filePath: '/fixture/newer.mxl', fileName: 'newer.mxl'})
  openStudioWorkspace('내보내기')
  fireEvent.click(exportTools().getByRole('button', {name: 'MusicXML 내보내기'}))
  const status = screen.getByRole('status', {name: '편집 및 파일 상태'})
  await waitFor(() => expect(status).toHaveTextContent('newer.mxl로 MusicXML을 내보냈습니다.'))

  await act(async () => { rejectSave(new Error('Earlier MusicXML save failed')) })
  expect(status).toHaveTextContent('newer.mxl로 MusicXML을 내보냈습니다.')
  expect(screen.queryByRole('group', {name: 'MusicXML 저장 기술 정보'})).not.toBeInTheDocument()
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
})

it('shows a completed MusicXML copy when the later Native picker is cancelled', async () => {
  await setup()
  let finishCopy!: (result: {filePath: string; fileName: string}) => void
  vi.mocked(window.inC.musicXml.exportCopy).mockImplementationOnce(() => new Promise(resolve => { finishCopy = resolve }))
  openStudioWorkspace('내보내기')
  fireEvent.click(exportTools().getByRole('button', {name: 'MusicXML 내보내기'}))
  await waitFor(() => expect(window.inC.musicXml.exportCopy).toHaveBeenCalledOnce())

  const save = vi.mocked(window.inC.project.save)
  save.mockResolvedValueOnce(null)
  openStudioWorkspace('파일')
  fireEvent.click(fileTools().getByRole('button', {name: '프로젝트 다른 이름으로 저장'}))
  await waitFor(() => expect(save).toHaveBeenCalledOnce())

  await act(async () => { finishCopy({filePath: '/fixture/saved-copy.mxl', fileName: 'saved-copy.mxl'}) })
  expect(screen.getByRole('status', {name: '편집 및 파일 상태'})).toHaveTextContent('saved-copy.mxl로 MusicXML을 내보냈습니다.')
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
})

it.each([
  {format: 'PDF', button: 'PDF 변환', extension: 'pdf', fail: false},
  {format: 'PDF', button: 'PDF 변환', extension: 'pdf', fail: true},
  {format: 'MIDI', button: 'MIDI 내보내기', extension: 'mid', fail: false},
  {format: 'MIDI', button: 'MIDI 내보내기', extension: 'mid', fail: true},
])('keeps the Native disk conflict after an older binary $format response with failure $fail', async ({format, button, extension, fail}) => {
  const state = await setup()
  let complete!: (result: {filePath: string; fileName: string}) => void
  let reject!: (error: Error) => void
  const output = vi.mocked(format === 'PDF' ? window.inC.pdf.save : window.inC.midi.save)
  output.mockImplementationOnce(() => new Promise((resolve, fail) => {
    complete = resolve
    reject = fail
  }))
  openStudioWorkspace('내보내기')
  fireEvent.click(exportTools().getByRole('button', {name: button}))
  await waitFor(() => expect(output).toHaveBeenCalledOnce())

  const save = vi.mocked(window.inC.project.save)
  save.mockRejectedValueOnce(new Error(conflict))
  openStudioWorkspace('파일')
  fireEvent.click(fileTools().getByRole('button', {name: '프로젝트 저장'}))
  const notice = '파일이 앱 밖에서 변경되어 덮어쓰지 않았습니다.'
  const status = screen.getByRole('status', {name: '편집 및 파일 상태'})
  await waitFor(() => expect(status).toHaveTextContent(notice))

  const fileName = `earlier.${extension}`
  await act(async () => {
    if (fail) reject(new Error('Earlier binary export failed'))
    else complete({filePath: '/fixture/' + fileName, fileName})
  })
  expect(status).toHaveTextContent(notice)
  expect(screen.getByRole('group', {name: '프로젝트 저장 기술 정보'})).toBeInTheDocument()
  expect(playbackMockState.lastScore).toEqual(state.dirty)
  if (format === 'PDF' && !fail) expect(screen.getByRole('region', {name: 'PDF 출력 결과'})).toHaveTextContent(fileName)
  expect(window.inC.autosave.clear).not.toHaveBeenCalled()
  expect(save).toHaveBeenCalledOnce()
})
