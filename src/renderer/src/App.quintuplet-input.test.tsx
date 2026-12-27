// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import {act,fireEvent,render,screen,within,waitFor} from '@testing-library/react'
import {beforeAll,it,expect,vi} from 'vitest'
import {createScore,createPart,createStaff,createMeasure,createVoice,createFullMeasureRest,validateMeasureRhythm} from '../../score-core'
import {createNativeProject,encodeNativeProject,decodeNativeProject} from '../../project/schema'
import {serializeMusicXml,parseMusicXml} from '../../musicxml'
import {serializeMidi} from './midi/serialize-midi'
import {registerAppTestHooks,playbackMockState,openStudioWorkspace} from './App.test-harness'
registerAppTestHooks()

// jsdom lacks the scrolling API used when the pending input cursor moves.
beforeAll(() => {
  if (typeof Element.prototype.scrollIntoView === 'function') return
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
  return () => { Reflect.deleteProperty(Element.prototype, 'scrollIntoView') }
})

async function setup(beats = 4){
 window.history.replaceState({},'', '/?fixture=release-test')
 const project=createNativeProject(createScore({parts:[createPart({staves:[createStaff({measures:[createMeasure({timeSignature: { beats, beatType: 4 }, voices:[createVoice({events:[createFullMeasureRest({id:'five-target'})]})]})]})]})]}))
 vi.mocked(window.inC.project.open).mockResolvedValueOnce({filePath:'/fixture/five.chromatics',fileName:'five.chromatics',contents:encodeNativeProject(project)})
 const{App}=await import('./App');render(<App/>);openStudioWorkspace('파일');fireEvent.click(screen.getByRole('button',{name:'프로젝트 열기'}));await waitFor(()=>expect(playbackMockState.lastScore).toEqual(project.score))
 fireEvent.click(screen.getByRole('button',{name:'five-target 선택'}));return project
}
function start(){fireEvent.click(screen.getByRole('button',{name:'추가'}));fireEvent.click(screen.getByRole('menuitem',{name:'다섯잇단음표 입력(5:4)'}))}
function key(key:string,code?:string,ctrlKey=false,shiftKey=false){fireEvent.keyDown(window,{key,code,ctrlKey,shiftKey})}
it('starts five sixteenths from the real Add menu, preserves pending score, cancels, then commits once with native/XML/MIDI',async()=>{
 const p=await setup();start();expect(document.querySelector('.editor-status')).toHaveTextContent('다섯잇단음표 0/5');expect(playbackMockState.lastScore).toEqual(p.score)
 key('c','KeyC');key('d','KeyD');expect(playbackMockState.lastScore).toEqual(p.score);expect(document.querySelector('.editor-status')).toHaveTextContent('다섯잇단음표 2/5')
 key('Escape','Escape');expect(playbackMockState.lastScore).toEqual(p.score);expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
 start();for(const letter of ['c','d','e','f','g'])key(letter,'Key'+letter.toUpperCase())
 const changed=structuredClone(playbackMockState.lastScore!),bar=changed.parts[0].staves[0].measures[0]
 expect(bar.voices[0].tuplets?.[0]).toMatchObject({actualNotes:5,normalNotes:4});expect(bar.voices[0].events.filter(e=>e.duration.tuplet)).toHaveLength(5);expect(validateMeasureRhythm(bar).isExact).toBe(true)
 expect(decodeNativeProject(encodeNativeProject({...p,score:changed})).score).toEqual(changed)
 expect(serializeMidi(parseMusicXml(serializeMusicXml(changed)))).toEqual(serializeMidi(changed))
 key('Escape','Escape');expect(screen.getByRole('button',{name:'다섯잇단음표 해제, 단축키 ⌘/Ctrl+3'})).toBeInTheDocument()
 key('3','Digit3',true);expect(playbackMockState.lastScore!.parts[0].staves[0].measures[0].voices[0].tuplets??[]).toEqual([])
 key('z','KeyZ',true);expect(playbackMockState.lastScore).toEqual(changed)
 key('z','KeyZ',true);expect(playbackMockState.lastScore).toEqual(p.score);expect(document.querySelector('.editor-status')).toHaveTextContent('다섯잇단음표 4/5');key('Escape','Escape');key('z','KeyZ',true,true);expect(playbackMockState.lastScore).toEqual(changed)
})
it.each([
  { cancel: 'Escape', beats: 4 },
  { cancel: 'Ctrl+3', beats: 4 },
  { cancel: 'Escape', beats: 1 }
])('dismisses the cancellation when redo restores the quintuplet after $cancel in $beats/4', async ({ cancel, beats }) => {
  const project = await setup(beats)
  const status = document.querySelector('.editor-status')
  const cancelled = '다섯잇단음표 입력을 취소했습니다.'
  start()
  for (const letter of 'cdefg') key(letter, 'Key' + letter.toUpperCase())
  const complete = structuredClone(playbackMockState.lastScore!)
  // Completing the last beat also appends a measure in the same history entry.
  expect(complete.parts[0].staves[0].measures).toHaveLength(beats === 1 ? 2 : 1)
  key('z', 'KeyZ', true)
  expect(status).toHaveTextContent('다섯잇단음표 4/5')
  if (cancel === 'Escape') key('Escape', 'Escape')
  else key('3', 'Digit3', true)
  expect(status).toHaveTextContent(cancelled)
  expect(playbackMockState.lastScore).toEqual(project.score)
  key('z', 'KeyZ', true, true)
  expect(playbackMockState.lastScore).toEqual(complete)
  expect(status).not.toHaveTextContent(cancelled)
  key('z', 'KeyZ', true)
  expect(playbackMockState.lastScore).toEqual(project.score)
  expect(status).not.toHaveTextContent('다섯잇단음표 4/5')
})

it.each([
  ['playback', ' ', 'Space', '재생해'],
  ['paste', 'v', 'KeyV', '붙여넣어'],
  ['cut', 'x', 'KeyX', '선택 모드에서 잘라내'],
  ['copy', 'c', 'KeyC', '온마디 쉼표를 복사해']
] as const)('clears the blocked %s notice when redo restores the same quintuplet', async (_, letter, code, action) => {
  const project = await setup()
  start()
  for (const member of 'cdefg') key(member, 'Key' + member.toUpperCase())
  const completed = structuredClone(playbackMockState.lastScore!)
  const status = document.querySelector('.editor-status')
  key('z', 'KeyZ', true)
  key(letter, code, code !== 'Space')
  const warning = `다섯잇단음표 입력을 완료하거나 취소한 뒤 ${action} 주세요.`
  expect(status).toHaveTextContent('다섯잇단음표 4/5')
  expect(status).toHaveTextContent(warning)
  expect(playbackMockState.play).not.toHaveBeenCalled()
  expect(playbackMockState.playFromEvent).not.toHaveBeenCalled()
  expect(playbackMockState.lastScore).toEqual(project.score)
  key('z', 'KeyZ', true, true)
  expect(playbackMockState.lastScore).toEqual(completed)
  expect(status).not.toHaveTextContent(warning)
})

it.each(['Delete', 'Backspace'])('clears the blocked %s notice when the rest becomes a quintuplet again', async code => {
  const project = await setup()
  start()
  for (const member of 'cdefg') key(member, 'Key' + member.toUpperCase())
  const completed = structuredClone(playbackMockState.lastScore!)
  const status = document.querySelector('.editor-status')
  key('z', 'KeyZ', true)
  const preview = structuredClone(playbackMockState.lastPreviewScore)
  key(code, code)
  const reason = '선택한 음표 또는 쉼표를 이 위치에서는 지울 수 없습니다.'
  expect(status).toHaveTextContent(reason)
  expect(status).toHaveTextContent('다섯잇단음표 4/5')
  expect(playbackMockState.lastScore).toEqual(project.score)
  expect(playbackMockState.lastPreviewScore).toEqual(preview)
  key('z', 'KeyZ', true, true)
  expect(playbackMockState.lastScore).toEqual(completed)
  expect(status).not.toHaveTextContent(reason)
})

it('clears only the blocked MusicXML export guidance after redo completes the group', async () => {
  const project = await setup()
  start()
  for (const letter of 'cdefg') key(letter, 'Key' + letter.toUpperCase())
  const complete = structuredClone(playbackMockState.lastScore!)
  const status = document.querySelector('.editor-status')
  expect(status).toHaveTextContent('다섯잇단음표 입력을 완료했습니다.')
  key('z', 'KeyZ', true)
  expect(status).toHaveTextContent('다섯잇단음표 4/5')
  expect(status).not.toHaveTextContent('입력을 완료했습니다.')
  expect(playbackMockState.lastScore).toEqual(project.score)

  const menu = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
  fireEvent.click(menu.getByRole('button', { name: '파일' }))
  fireEvent.click(menu.getByRole('menuitem', { name: '내보내기 설정' }))
  const copy = screen.getByRole('button', { name: 'MusicXML 내보내기' })
  const exportCopy = vi.mocked(window.inC.musicXml.exportCopy)
  fireEvent.click(copy)
  const blocked = '다섯잇단음표 입력을 완료하거나 취소한 뒤 내보내 주세요.'
  await waitFor(() => expect(status).toHaveTextContent(blocked))
  expect(exportCopy).not.toHaveBeenCalled()
  key('z', 'KeyZ', true, true)
  expect(playbackMockState.lastScore).toEqual(complete)
  expect(status).not.toHaveTextContent(blocked)

  exportCopy.mockResolvedValueOnce({ fileName: 'redo.mxl', filePath: '/fixture/redo.mxl' })
  fireEvent.click(copy)
  await waitFor(() => expect(status).toHaveTextContent('redo.mxl'))
  expect(exportCopy).toHaveBeenCalledOnce()
  const exported = parseMusicXml(exportCopy.mock.calls[0]![0].contents)
  expect(exported.parts[0].staves[0].measures[0].voices[0].tuplets?.[0]).toMatchObject({ actualNotes: 5, normalNotes: 4 })
})

it.each(['pdf','midi'] as const)('keeps the initial five-input copy notice after Escape during %s disk save',async format=>{
 const p=await setup();start();key('c','KeyC')
 let finish!:(value:{filePath:string;fileName:string})=>void
 const callback=()=>new Promise<{filePath:string;fileName:string}>(resolve=>{finish=resolve})
 if(format==='pdf')vi.mocked(window.inC.pdf.save).mockImplementationOnce(callback);else vi.mocked(window.inC.midi.save).mockImplementationOnce(callback)
 openStudioWorkspace('내보내기');const b=screen.getByRole('button',{name:format==='pdf'?'PDF 변환':'MIDI 내보내기'});await waitFor(()=>expect(b).toBeEnabled());fireEvent.click(b)
 await waitFor(()=>expect(format==='pdf'?window.inC.pdf.save:window.inC.midi.save).toHaveBeenCalledOnce());key('Escape','Escape')
 await act(async()=>finish({filePath:'/fixture/five-copy.'+format,fileName:'five-copy.'+format}))
 await waitFor(()=>expect(document.querySelector('.studio-status__result')).toHaveTextContent('미완성 다섯잇단음표 입력은 포함되지 않았습니다.'))
 expect(document.querySelector('.studio-status__result')).not.toHaveTextContent('미완성 셋잇단음표');expect(playbackMockState.lastScore).toEqual(p.score)
})
it('blocks project save while five-input is pending without calling the bridge',async()=>{
 const p=await setup();start();key('c','KeyC');key('s','KeyS',true)
 await waitFor(()=>expect(document.querySelector('.studio-status__result')).toHaveTextContent('다섯잇단음표 입력을 완료하거나 취소'))
 expect(window.inC.project.save).not.toHaveBeenCalled();expect(playbackMockState.lastScore).toEqual(p.score)
})
it('keeps Ctrl/Cmd+3 as cancellation of pending input and prevents nested five input',async()=>{
 const p=await setup();start();key('c','KeyC')
 fireEvent.click(screen.getByRole('button',{name:'추가'}));expect(screen.getByRole('menuitem',{name:'다섯잇단음표 입력(5:4)'})).toBeDisabled();fireEvent.click(screen.getByRole('button',{name:'추가'}))
 key('3','Digit3',true);expect(playbackMockState.lastScore).toEqual(p.score);expect(document.querySelector('.editor-status')).toHaveTextContent('다섯잇단음표 입력을 취소했습니다.')
})
it('returns native keyboard input from the Add menu to the actual score surface',async()=>{
 const p=await setup();start()
 expect(document.activeElement?.closest('.score-canvas')).not.toBeNull()
 fireEvent.keyDown(document.activeElement!,{key:'c',code:'KeyC'})
 expect(document.querySelector('.editor-status')).toHaveTextContent('다섯잇단음표 1/5');expect(playbackMockState.lastScore).toEqual(p.score)
})
