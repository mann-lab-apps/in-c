// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import {act,fireEvent,render,screen} from '@testing-library/react'
import {expect,it,vi} from 'vitest'
import {openStudioWorkspace,playbackMockState,registerAppTestHooks} from './App.test-harness'

registerAppTestHooks()
it.each(['dynamic','harmony']as const)('reveals focused %s ink above the footer without overriding newer manual inspection',async kind=>{
 const frames=new Map<number,FrameRequestCallback>();let serial=0
 const raf=vi.spyOn(window,'requestAnimationFrame').mockImplementation(cb=>{frames.set(++serial,cb);return serial})
 const cancel=vi.spyOn(window,'cancelAnimationFrame').mockImplementation(id=>{frames.delete(id)})
 const scroll=vi.spyOn(window,'scrollBy').mockImplementation(()=>{})
 const flush=()=>act(()=>{const batch=[...frames.values()];frames.clear();batch.forEach(cb=>cb(0))})
 try{
  window.history.replaceState({},'','/?fixture=single-voice-mvp');const {App}=await import('./App');render(<App/>)
  const source=structuredClone(playbackMockState.lastScore),preview=screen.getByTestId('notation-preview'),selection=preview.getAttribute('data-selected-event-id')
  const canvas=screen.getByLabelText('악보 캔버스'),svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),mark=document.createElementNS(svg.namespaceURI,'g')as SVGGElement,ink=document.createElementNS(svg.namespaceURI,'rect')as SVGRectElement
  mark.classList.add(`notation-${kind}-target`);mark.setAttribute('role','button');mark.setAttribute('tabindex','0');mark.setAttribute(`data-${kind}-id`,'mark-owned');mark.append(ink);svg.append(mark);canvas.append(svg)
  // The group may contain extra outline/interaction nodes. Read the existing
  // measured ink rect, as for the other interactive score text families.
  vi.spyOn(mark,'getBoundingClientRect').mockReturnValue(new DOMRect(30,20,200,580))
  vi.spyOn(ink,'getBoundingClientRect').mockReturnValue(new DOMRect(30,620,40,20))
  vi.spyOn(document.querySelector('main > .studio-status')!,'getBoundingClientRect').mockReturnValue(new DOMRect(0,600,960,100))
  mark.scrollIntoView=vi.fn()
  const button=screen.getByRole('button',{name:'악보로 이동'})
  for(const intent of ['normal','zero-wheel','wheel','touch']as const){
   act(()=>button.focus());flush();frames.clear();scroll.mockClear();vi.mocked(mark.scrollIntoView).mockClear()
   act(()=>mark.focus());expect(mark).toHaveFocus()
   if(intent==='zero-wheel')fireEvent.wheel(document.documentElement,{deltaX:0,deltaY:0})
   if(intent==='wheel')fireEvent.wheel(document.documentElement,{deltaY:200})
   if(intent==='touch')fireEvent.touchMove(document.documentElement)
   flush()
   if(intent==='wheel'||intent==='touch'){
    expect(scroll).not.toHaveBeenCalled();expect(mark.scrollIntoView).not.toHaveBeenCalled()
   }else{
    expect(scroll).toHaveBeenCalled();expect(mark.scrollIntoView).toHaveBeenCalled()
   }
   expect(mark).toHaveFocus()
   act(()=>{button.focus();mark.focus()});scroll.mockClear();flush();expect(scroll).toHaveBeenCalled()
  }
  expect(playbackMockState.lastScore).toEqual(source);expect(preview).toHaveAttribute('data-selected-event-id',selection!)
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정');expect(window.inC.project.save).not.toHaveBeenCalled()
  expect(playbackMockState.play).not.toHaveBeenCalled();expect(playbackMockState.playFromEvent).not.toHaveBeenCalled()
 }finally{raf.mockRestore();cancel.mockRestore();scroll.mockRestore()}
})

it('returns focus to the selected staff text and scrolls its own hit rectangle on F6', async () => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const { createScore } = await import('../../score-core')
  const { createNativeProject, encodeNativeProject } = await import('../../project/schema')
  const score = createScore()
  const measureId = score.parts[0].staves[0].measures[0].id
  score.staffTexts = ['first', 'second'].map(id => ({ id, measureId, text: '같은 글자' }))
  vi.mocked(window.inC.project.open).mockResolvedValueOnce({
    fileName: 'text.chromatics',
    filePath: '/fixture/text.chromatics',
    contents: encodeNativeProject(createNativeProject(score))
  })
  const { App } = await import('./App')
  render(<App />)
  openStudioWorkspace('파일')
  fireEvent.click(screen.getByRole('button', { name: '프로젝트 열기' }))
  const marks = await screen.findAllByRole('button', { name: '보표 글자 같은 글자 속성 열기' })
  expect(marks.map(mark => mark.dataset.staffTextId)).toEqual(['first', 'second'])
  fireEvent.click(marks[1])

  // The preview stub uses buttons. Supply the nested SVG hit areas used by the score.
  const hits = marks.map(mark => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    const hit = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    hit.scrollIntoView = vi.fn()
    mark.scrollIntoView = vi.fn()
    svg.append(hit)
    mark.append(svg)
    return hit
  })
  const button = screen.getByRole('button', { name: '악보로 이동' })
  button.scrollIntoView = vi.fn()
  const field = screen.getByRole('textbox', { name: '선택 요약 보표 글자' })
  act(() => field.focus())
  fireEvent.keyDown(field, { key: 'F6', code: 'F6' })
  expect(field).toHaveFocus()
  expect(button.scrollIntoView).not.toHaveBeenCalled()

  // Tab can put focus on a different marking without changing the selection.
  act(() => marks[0].focus())
  expect(marks[0]).toHaveAttribute('aria-pressed', 'false')
  expect(marks[1]).toHaveAttribute('aria-pressed', 'true')
  fireEvent.keyDown(marks[0], { key: 'F6', code: 'F6' })
  expect(button).toHaveFocus()
  fireEvent.keyDown(button, { key: 'F6', code: 'F6' })
  expect(marks[1]).toHaveFocus()
  expect(hits[1].scrollIntoView).toHaveBeenCalledWith({ block: 'center', inline: 'nearest', behavior: 'instant' })
  expect(hits[0].scrollIntoView).not.toHaveBeenCalled()
  for (const mark of marks) expect(mark.scrollIntoView).not.toHaveBeenCalled()
  expect(playbackMockState.lastScore?.staffTexts).toEqual(score.staffTexts)
})
