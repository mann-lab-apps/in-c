// @vitest-environment jsdom
import {expect,it,vi} from 'vitest'
import {isRestoringNotationFocus, isSameNotationFocus, restoreNotationFocus} from './focus-viewport'

it.each([false,true,undefined])('restores SVG keyboard ownership with viewport permission %s',permission=>{
 const canvas=document.createElement('div'),svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),target=document.createElementNS(svg.namespaceURI,'g')as SVGGElement
 target.setAttribute('tabindex','0');svg.append(target);canvas.append(svg);document.body.append(canvas);canvas.scrollLeft=100
 const scroll=vi.spyOn(window,'scrollBy').mockImplementation(()=>{}),during:boolean[]=[]
 vi.spyOn(target,'getBoundingClientRect').mockReturnValue(new DOMRect(110,500,20,40))
 vi.spyOn(canvas,'getBoundingClientRect').mockReturnValue(new DOMRect(0,0,800,800))
 target.addEventListener('focusin',()=>during.push(isRestoringNotationFocus(document.activeElement)))
 try{
  restoreNotationFocus(target,target,new DOMRect(50,60,20,40),canvas,permission)
  expect(document.activeElement).toBe(target);expect(during).toEqual([true]);expect(isRestoringNotationFocus(target)).toBe(false)
  if(permission===false){expect(scroll).not.toHaveBeenCalled();expect(canvas.scrollLeft).toBe(100)}
  else{expect(scroll).toHaveBeenCalledExactlyOnceWith(0,440);expect(canvas.scrollLeft).toBe(160)}
 }finally{canvas.remove();vi.restoreAllMocks()}
})
it('publishes an explicit selection or edit focus as a new intent rather than a passive redraw',()=>{
 const target=document.createElement('button');document.body.append(target);const observed:boolean[]=[]
 const scroll=vi.spyOn(window,'scrollBy').mockImplementation(()=>{})
 target.addEventListener('focusin',()=>observed.push(isRestoringNotationFocus(document.activeElement)))
 try{
  restoreNotationFocus(target,target,new DOMRect(0,0,0,0),null,true,false)
  expect(document.activeElement).toBe(target);expect(observed).toEqual([false]);expect(isRestoringNotationFocus(target)).toBe(false)
 }finally{target.remove();scroll.mockRestore()}
})

function staffText(id: string) {
  const group = document.createElementNS('http://www.w3.org/2000/svg', 'g')
  group.classList.add('notation-staff-text-target')
  group.setAttribute('tabindex', '0')
  group.dataset.staffTextId = id
  const label = document.createElementNS('http://www.w3.org/2000/svg', 'text')
  label.textContent = '같은 글자'
  const hit = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
  hit.classList.add('notation-staff-text-hit')
  group.append(label, hit)
  return { group, hit }
}

it('distinguishes tab focus from a selected staff text with the same label across redraws', () => {
  const old = staffText('first').group
  const replacement = staffText('first').group
  const selected = staffText('second').group
  selected.setAttribute('aria-pressed', 'true')
  expect(isSameNotationFocus(old, replacement)).toBe(true)
  expect(isSameNotationFocus(old, selected)).toBe(false)
  const system = document.createElementNS('http://www.w3.org/2000/svg', 'g')
  system.classList.add('notation-system-text-target')
  system.dataset.systemTextId = 'first'
  expect(isSameNotationFocus(old, system)).toBe(false)
})

it.each([true, false])('restores SVG focus and follows the staff text hit area only with viewport permission %s', follow => {
  const canvas = document.createElement('div')
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const { group, hit } = staffText('first')
  const selected = staffText('second').group
  selected.setAttribute('aria-pressed', 'true')
  svg.append(selected, group)
  canvas.append(svg)
  document.body.append(canvas)
  canvas.scrollLeft = 80
  const scroll = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
  const restored = vi.fn(() => isRestoringNotationFocus(group))
  group.addEventListener('focusin', restored)
  try {
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600))
    vi.spyOn(group, 'getBoundingClientRect').mockReturnValue(new DOMRect(125, 357, 106, 52))
    vi.spyOn(hit, 'getBoundingClientRect').mockReturnValue(new DOMRect(130, 370, 100, 12))
    restoreNotationFocus(group, group, new DOMRect(110, 320, 100, 12), canvas, follow)
    expect(document.activeElement).toBe(group)
    expect(restored).toHaveReturnedWith(true)
    expect(isRestoringNotationFocus(group)).toBe(false)
    expect(selected.getAttribute('aria-pressed')).toBe('true')
    if (follow) expect(scroll).toHaveBeenCalledWith(0, 50)
    else expect(scroll).not.toHaveBeenCalled()
    expect(canvas.scrollLeft).toBe(follow ? 100 : 80)
  } finally {
    canvas.remove()
    vi.restoreAllMocks()
  }
})
