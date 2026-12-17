// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { registerAppTestHooks, openStudioWorkspace, playbackMockState } from './App.test-harness'
import { createPrintHeaderFixture } from '../../testing/print-header-fixture'
import { decodeNativeProject, encodeNativeProject } from '../../project/schema'

describe('backup restore ownership after dialog replacement',()=>{
 registerAppTestHooks()
 it.each(['success','failure'] as const)('keeps the newer same-id restore pending after canceled %s',async outcome=>{
  window.history.replaceState({},'','/?fixture=release-test')
  const stale=createPrintHeaderFixture('short'),fresh=structuredClone(stale);stale.score.title='Canceled backup';fresh.score.title='Current backup'
  vi.mocked(window.inC.project.listBackups).mockResolvedValue([{id:'same-id',fileName:'same.chromatics',title:'Same listed backup',updatedAt:''}])
  let finishA!:(value:{contents:string})=>void,failA!:(error:Error)=>void,finishB!:(value:{contents:string})=>void
  vi.mocked(window.inC.project.readBackup).mockImplementationOnce(()=>new Promise((resolve,reject)=>{finishA=resolve;failA=reject})).mockImplementationOnce(()=>new Promise(resolve=>{finishB=resolve}))
  const {App}=await import('./App');render(<App />)
  fireEvent.keyDown(window,{code:'ArrowUp',key:'ArrowUp',altKey:true,shiftKey:true})
  const baseline=structuredClone(playbackMockState.lastScore),selection=screen.getByTestId('notation-preview').getAttribute('data-selected-event-id')
  openStudioWorkspace('파일');const trigger=screen.getByRole('button',{name:'프로젝트 백업'})
  fireEvent.click(trigger)
  const first=screen.getByRole('dialog',{name:'프로젝트 백업'})
  fireEvent.click(await within(first).findByRole('button',{name:'Same listed backup 복구'}))
  expect(window.inC.project.readBackup).toHaveBeenCalledOnce()
  fireEvent.keyDown(first,{key:'Escape'})
  fireEvent.click(trigger)
  const second=screen.getByRole('dialog',{name:'프로젝트 백업'})
  expect(second).not.toBe(first)
  const restore=await within(second).findByRole('button',{name:'Same listed backup 복구'})
  fireEvent.click(restore);expect(window.inC.project.readBackup).toHaveBeenCalledTimes(2)
  await act(async()=>{if(outcome==='success')finishA({contents:encodeNativeProject(stale)});else failA(new Error('Canceled old backup failure'))})
  expect(second).toBeInTheDocument();expect(restore).toBeDisabled()
  expect(within(second).getByText('복구 파일을 불러오는 중입니다. 닫으면 복구를 취소합니다.')).toBeVisible()
  expect(within(second).queryByRole('alert')).not.toBeInTheDocument()
  expect(playbackMockState.lastScore).toEqual(baseline)
  expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-id',selection)
  expect(document.querySelector('.studio-document')).toHaveTextContent('저장하지 않은 변경')
  fireEvent.click(restore);expect(window.inC.project.readBackup).toHaveBeenCalledTimes(2)
  await act(async()=>finishB({contents:encodeNativeProject(fresh)}))
  expect(screen.queryByRole('dialog',{name:'프로젝트 백업'})).not.toBeInTheDocument()
  expect(playbackMockState.lastScore).toEqual(fresh.score)
  expect(document.querySelector('.studio-document')).toHaveTextContent('저장하지 않은 변경')
  fireEvent.keyDown(window,{code:'KeyZ',ctrlKey:true});expect(playbackMockState.lastScore).toEqual(fresh.score)
  openStudioWorkspace('파일');fireEvent.click(screen.getByRole('button',{name:'프로젝트 저장'}))
  await waitFor(()=>expect(window.inC.project.save).toHaveBeenCalledOnce())
  expect(decodeNativeProject(vi.mocked(window.inC.project.save).mock.calls[0]![0].contents)).toEqual(fresh)
 })

 it.each(['before restore', 'during read'] as const)('returns focus to the part draft %s after closing the backup dialog',async timing=>{
  window.history.replaceState({},'','/?fixture=release-test')
  const source=createPrintHeaderFixture('short')
  const backup=structuredClone(source);backup.score.title='Available backup'
  vi.mocked(window.inC.project.open).mockResolvedValueOnce({filePath:'/fixture/source.chromatics',fileName:'source.chromatics',contents:encodeNativeProject(source)})
  vi.mocked(window.inC.project.listBackups).mockResolvedValue([{id:'backup-id',fileName:'backup.chromatics',title:backup.score.title,updatedAt:''}])
  const backupFile={contents:encodeNativeProject(backup)}
  let finishRead!:(file:typeof backupFile)=>void
  const readBackup=vi.mocked(window.inC.project.readBackup).mockResolvedValue(backupFile)
  if(timing==='during read')readBackup.mockImplementationOnce(()=>new Promise(resolve=>{finishRead=resolve}))
  const {App}=await import('./App');render(<App />)
  openStudioWorkspace('파일');fireEvent.click(screen.getByRole('button',{name:'프로젝트 열기'}))
  await waitFor(()=>expect(playbackMockState.lastScore).toEqual(source.score))
  openStudioWorkspace('악보')
  const label=timing==='before restore'?'현재 파트 이름':'현재 파트 약어'
  const field=screen.getByRole('textbox',{name:label})
  const draft='확정 전 파트 표기'
  const compose=()=>{
   fireEvent.compositionStart(field)
   fireEvent.change(field,{target:{value:draft}})
   fireEvent.blur(field)
   fireEvent.compositionEnd(field)
  }
  if(timing==='before restore')compose()

  const menu=within(screen.getByRole('navigation',{name:'앱 메뉴'}))
  const restore=async()=>{
   const file=menu.getByRole('button',{name:'파일'})
   act(()=>file.focus())
   fireEvent.click(file)
   fireEvent.click(menu.getByRole('menuitem',{name:'프로젝트 백업'}))
   const dialog=screen.getByRole('dialog',{name:'프로젝트 백업'})
   const button=await within(dialog).findByRole('button',{name:'Available backup 복구'})
   act(()=>button.focus())
   fireEvent.click(button)
  }
  await restore()
  if(timing==='during read'){
   expect(readBackup).toHaveBeenCalledOnce()
   compose()
   await act(async()=>finishRead(backupFile))
  }else expect(readBackup).not.toHaveBeenCalled()

  await screen.findByText('미확정 입력을 확정하거나 취소한 뒤 백업을 복구해 주세요.')
  expect(screen.queryByRole('dialog',{name:'프로젝트 백업'})).not.toBeInTheDocument()
  await waitFor(()=>expect(field).toHaveFocus())
  expect(field).toHaveValue(draft)
  expect(playbackMockState.lastScore).toEqual(source.score)
  expect(window.inC.project.save).not.toHaveBeenCalled()
  fireEvent.keyDown(field,{key:'Escape'})
  await restore()
  await waitFor(()=>expect(playbackMockState.lastScore).toEqual(backup.score))
 })
})
