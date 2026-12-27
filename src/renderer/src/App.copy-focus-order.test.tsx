// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { serializeMusicXml } from '../../musicxml'
import { focusTestBody, openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'
import { holdNext } from './App.document-intent-harness'
import { exportAction } from './App.workspace-harness'
registerAppTestHooks()

it.each((['newest-first','oldest-first','older-while-pending','latest-already-focused'] as const).flatMap(order=>(['success','cancel','failure'] as const).map(outcome=>({order,outcome}))))('keeps latest connected copy trigger after $order / older PDF $outcome',async({order,outcome})=>{
 window.history.replaceState({},'', '/?fixture=release-test')
 const pdf = holdNext(window.inC.pdf.save)
 const xml = holdNext(window.inC.musicXml.exportCopy)
 const {App}=await import('./App');render(<App/>);fireEvent.keyDown(window,{key:'d',code:'KeyD'})
 const score=structuredClone(playbackMockState.lastScore!),preview=screen.getByTestId('notation-preview'),selected=preview.getAttribute('data-selected-event-id')
 openStudioWorkspace('내보내기')
 const older = exportAction('PDF 변환')
 const latest = exportAction('MusicXML 내보내기')
 act(()=>older.focus());fireEvent.click(older);await waitFor(()=>expect(window.inC.pdf.save).toHaveBeenCalledOnce())
 act(()=>latest.focus());fireEvent.click(latest);await waitFor(()=>expect(window.inC.musicXml.exportCopy).toHaveBeenCalledOnce())
 expect(latest).toBeDisabled();expect(older.isConnected).toBe(true)
 // Chromium blurs the disabled latest button. This adapter models that DOM
 // state only; native OS activation and PDF rendering remain separate gates.
 focusTestBody()
 const settlePdf=()=>outcome==='failure'?pdf.reject(new Error('owned old PDF failure')):pdf.resolve(outcome==='cancel'?null:{fileName:'older.pdf'})
 if(order==='older-while-pending') {
  await act(async()=>settlePdf())
  expect(document.body).toHaveFocus();expect(older).not.toHaveFocus();expect(latest).toBeDisabled()
  await act(async()=>xml.resolve(null))
 } else if(order==='latest-already-focused') {
  await act(async()=>xml.resolve(null));await waitFor(()=>expect(latest).toHaveFocus())
  await act(async()=>settlePdf())
 } else {
  await act(async()=>{if(order==='newest-first'){xml.resolve(null);settlePdf()}else{settlePdf();xml.resolve(null)}})
 }
 await waitFor(()=>expect(latest).toBeEnabled());await waitFor(()=>expect(latest).toHaveFocus())
 expect(older).not.toHaveFocus();expect(older.isConnected).toBe(true)
 expect(vi.mocked(window.inC.musicXml.exportCopy).mock.calls[0][0].contents).toBe(serializeMusicXml(score))
 expect(playbackMockState.lastScore).toEqual(score);expect(preview).toHaveAttribute('data-selected-event-id',selected!)
 expect(document.querySelector('.editor-status')).toHaveTextContent('1회 수정')
 expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
 expect(window.inC.project.save).not.toHaveBeenCalled();expect(window.inC.autosave.clear).not.toHaveBeenCalled()
})
