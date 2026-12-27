// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { focusTestBody, playbackMockState } from './App.test-harness'
import { expectReadingState, openReadingDiagnostics, press, registerReportTestHooks, scoreButton, selectTextValue } from './App.report-harness'

registerReportTestHooks()

const appMenu = () => within(document.querySelector<HTMLElement>('nav[aria-label="앱 메뉴"]')!)
const shortcutSettings = () => within(document.querySelector<HTMLElement>('.studio-shortcut-settings')!)

const readingCases=(['report','primary','operation']as const).flatMap(surface=>['Delete','Backspace'].map(key=>({surface,key})))
it.each(readingCases)('keeps $key with selected $surface text instead of deleting the score',async({surface,key})=>{
 const s=await openReadingDiagnostics();const target=surface==='primary'?document.body:surface==='report'?s.reportButton:s.operationButton
 if(target===document.body)focusTestBody();else act(()=>(target as HTMLElement).focus())
 const node=surface==='primary'?document.querySelector('.studio-status__result')!:surface==='report'?s.report.querySelector('code')!:within(s.group).getByText('Owned Native read failure /fixture/read.chromatics');const text=selectTextValue(node),status=document.querySelector('.editor-status')!.textContent
 expect(press(target,key).defaultPrevented).toBe(false);expectReadingState(s);expect(document.getSelection()!.toString()).toBe(text);expect(document.querySelector('.editor-status')).toHaveTextContent(status!)
})
it.each(['Delete','Backspace'])('retains %s on an explicit score destination despite a lingering report Range',async key=>{
 const s=await openReadingDiagnostics(),destination=scoreButton(s.selected);act(()=>destination.focus());selectTextValue(s.report.querySelector('code')!)
 expect(press(destination,key).defaultPrevented).toBe(true);expect(playbackMockState.lastScore).not.toEqual(s.score);expect(document.querySelector('.editor-status')).toHaveTextContent('2회 수정')
 fireEvent.keyDown(window,{key:'z',code:'KeyZ',ctrlKey:true});expect(playbackMockState.lastScore).toEqual(s.score)
})
it.each(['Delete','Backspace'])('retains %s when the reading selection has collapsed',async key=>{
 const s=await openReadingDiagnostics();focusTestBody();selectTextValue(s.report.querySelector('code')!);document.getSelection()!.collapseToStart()
 expect(press(document.body,key).defaultPrevented).toBe(true);expect(playbackMockState.lastScore).not.toEqual(s.score)
 fireEvent.keyDown(window,{key:'z',code:'KeyZ',ctrlKey:true});expect(playbackMockState.lastScore).toEqual(s.score)
})
it('honors a configured delete key in the reader and the explicit score context',async()=>{
 const s=await openReadingDiagnostics();fireEvent.click(appMenu().getByRole('button',{name:'편집'}));fireEvent.click(screen.getByRole('menuitem',{name:'단축키 설정…'}))
 fireEvent.click(shortcutSettings().getByRole('combobox',{name:'단축키 명령'}));fireEvent.click(screen.getByRole('option',{name:'삭제'}));fireEvent.keyDown(screen.getByRole('textbox',{name:'새 단축키'}),{key:'D',code:'KeyD',ctrlKey:true,shiftKey:true});fireEvent.click(shortcutSettings().getByRole('button',{name:'단축키 적용'}));fireEvent.click(shortcutSettings().getByRole('button',{name:'설정 창 닫기'}))
 act(()=>s.operationButton.focus());selectTextValue(within(s.group).getByText('Owned Native read failure /fixture/read.chromatics'));expect(press(s.operationButton,'D',{code:'KeyD',ctrlKey:true,shiftKey:true}).defaultPrevented).toBe(false);expectReadingState(s)
 const destination=scoreButton(s.selected);act(()=>destination.focus());selectTextValue(s.report.querySelector('code')!);expect(press(destination,'D',{code:'KeyD',ctrlKey:true,shiftKey:true}).defaultPrevented).toBe(true);expect(playbackMockState.lastScore).not.toEqual(s.score);fireEvent.keyDown(window,{key:'z',ctrlKey:true});expect(playbackMockState.lastScore).toEqual(s.score)
})
it('retains document Save and history while diagnostic text is selected',async()=>{
 const s=await openReadingDiagnostics();act(()=>s.operationButton.focus());selectTextValue(within(s.group).getByText('Owned Native read failure /fixture/read.chromatics'))
 expect(press(s.operationButton,'s',{code:'KeyS',ctrlKey:true}).defaultPrevented).toBe(true);await waitFor(()=>expect(window.inC.musicXml.save).toHaveBeenCalledOnce());expect(playbackMockState.lastScore).toEqual(s.score)
 focusTestBody();selectTextValue(document.querySelector('.studio-status__result')!);expect(press(document.body,'z',{code:'KeyZ',ctrlKey:true}).defaultPrevented).toBe(true);expect(playbackMockState.lastScore).toEqual(s.original);expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})
