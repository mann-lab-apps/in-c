// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react'
import {beforeEach,expect,it,vi} from 'vitest'
import {createPracticeLoopFixture} from '../../testing/practice-loop-fixture'
import {createNativeProject,decodeNativeProject,encodeNativeProject} from '../../project/schema'
import {registerAppTestHooks,playbackMockState,openStudioWorkspace} from './App.test-harness'
registerAppTestHooks()
beforeEach(()=>Object.defineProperty(Element.prototype,'scrollIntoView',{configurable:true,value:vi.fn()}))
const playbackControls=()=>within(document.querySelector<HTMLElement>('section[aria-label="재생 컨트롤"]')!)
const noteButton=(id:string)=>within(screen.getByTestId('notation-preview')).getByRole('button',{name:`${id} 선택`})
async function setup(kind:'normal'|'repeat'|'boundary'='normal'){
 window.history.replaceState({},'','/?fixture=release-test')
 const score=createPracticeLoopFixture()
 if(kind==='repeat')score.parts[1].staves[0].measures[0].repeat={start:true}
 if(kind==='boundary'){const notes=score.parts[1].staves[0].measures[0].voices[0].events;if(notes[0].type==='note')notes[0].ties={start:true};if(notes[1].type==='note')notes[1].ties={stop:true}}
 const project=decodeNativeProject(encodeNativeProject(createNativeProject(score)))
 vi.mocked(window.inC.project.open).mockResolvedValueOnce({filePath:'/fixture/practice.chromatics',fileName:'practice.chromatics',contents:encodeNativeProject(project)})
 const {App}=await import('./App');const view=render(<App/>)
 const menu=within(document.querySelector<HTMLElement>('nav[aria-label="앱 메뉴"]')!)
 fireEvent.click(menu.getByRole('button',{name:'파일'}));fireEvent.click(menu.getByRole('menuitem',{name:'프로젝트 열기'}));await waitFor(()=>expect(playbackMockState.lastScore).toEqual(project.score))
 fireEvent.click(noteButton('upper-note-1'));fireEvent.click(noteButton('upper-note-6'),{shiftKey:true})
 return {project,view}
}
it('configures only session rehearsal and preserves selection, score, dirty, undo and native payload',async()=>{
 const {project}=await setup();const controls=playbackControls();const toggle=controls.getByRole('button',{name:'연습 루프'});expect(toggle).toHaveAttribute('aria-pressed','false')
 fireEvent.click(toggle);expect(toggle).toHaveAttribute('aria-pressed','true');expect(playbackMockState.lastPracticeLoop).toMatchObject({startBeat:1,endBeat:7});expect(controls.getByLabelText('연습 구간')).toHaveTextContent('총보')
 expect(playbackMockState.lastScore).toEqual(project.score);expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
 openStudioWorkspace('파일')
 const fileTools=within(document.querySelector<HTMLElement>('section[aria-label="파일 및 선택 도구"]')!)
 fireEvent.click(fileTools.getByRole('button',{name:'프로젝트 저장'}));await waitFor(()=>expect(window.inC.project.save).toHaveBeenCalledOnce());expect(decodeNativeProject(vi.mocked(window.inC.project.save).mock.calls[0][0].contents).score).toEqual(project.score)
})
it('retains the configured range after another selection and releases it explicitly without history',async()=>{
 await setup();const toggle=playbackControls().getByRole('button',{name:'연습 루프'})
 fireEvent.click(toggle);fireEvent.click(noteButton('upper-note-10'));expect(playbackMockState.lastPracticeLoop).toMatchObject({startBeat:1,endBeat:7})
 fireEvent.keyDown(toggle,{key:' ',code:'Space'});expect(playbackMockState.play).not.toHaveBeenCalled()
 fireEvent.click(toggle);expect(playbackMockState.lastPracticeLoop).toBeUndefined();expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})
it.each(['repeat','boundary']as const)('explains unsupported %s while leaving ordinary Play available',async kind=>{
 const {project}=await setup(kind);const controls=playbackControls();expect(controls.getByRole('button',{name:'연습 루프'})).toBeDisabled();expect(controls.getByLabelText('연습 루프 적용 안내')).toHaveTextContent(kind==='repeat'?'반복':'타이');expect(controls.getByRole('button',{name:'재생'})).toBeEnabled();expect(playbackMockState.lastScore).toEqual(project.score)
})
it('clears old anchors after a real musical edit and does not resurrect them on undo',async()=>{
 const {project}=await setup();fireEvent.click(playbackControls().getByRole('button',{name:'연습 루프'}));fireEvent.click(noteButton('upper-note-2'));fireEvent.keyDown(window,{key:'ArrowUp',code:'ArrowUp'})
 expect(playbackMockState.lastScore).not.toEqual(project.score);expect(playbackMockState.lastPracticeLoop).toBeUndefined();fireEvent.keyDown(window,{key:'z',code:'KeyZ',ctrlKey:true});expect(playbackMockState.lastScore).toEqual(project.score);expect(playbackMockState.lastPracticeLoop).toBeUndefined()
})
it('does not persist the rehearsal range across remount',async()=>{
 const {view}=await setup();fireEvent.click(playbackControls().getByRole('button',{name:'연습 루프'}));view.unmount();await setup();expect(playbackControls().getByRole('button',{name:'연습 루프'})).toHaveAttribute('aria-pressed','false');expect(playbackMockState.lastPracticeLoop).toBeUndefined()
})

it('disables rewind only at a stopped loop start, including a nonzero start', async () => {
  const { view } = await setup()
  const { App } = await import('./App')
  const controls = playbackControls()
  const loop = controls.getByRole('button', { name: '연습 루프' })
  const rewind = controls.getByRole('button', { name: '처음으로' })
  fireEvent.click(loop)
  expect(playbackMockState.lastPracticeLoop?.startBeat).toBe(1)
  expect(rewind).toBeEnabled()
  fireEvent.click(rewind)
  expect(playbackMockState.jumpToStart).toHaveBeenCalledOnce()
  playbackMockState.value.positionBeat = 1
  view.rerender(<App />)
  expect.soft(rewind).toBeDisabled()
  playbackMockState.value.status = 'paused'
  view.rerender(<App />)
  expect(rewind).toBeEnabled()
  playbackMockState.value.status = 'stopped'
  fireEvent.click(loop)
  expect(rewind).toBeEnabled()
})
