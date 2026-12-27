// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import { focusTestBody, playbackMockState } from './App.test-harness'
import { expectReadingState, openReadingDiagnostics, press, registerReportTestHooks, scoreButton, selectTextValue } from './App.report-harness'

registerReportTestHooks()

const navigationKeys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End']
it.each(navigationKeys)('leaves selected file-result %s navigation to its browser owner', async key => {
 const s = await openReadingDiagnostics()
 for (const modifiers of [{}, {ctrlKey:true}, {metaKey:true}, {altKey:true}, {shiftKey:true}]) {
  focusTestBody()
  const text = selectTextValue(document.querySelector('.studio-status__result')!)
  const status = document.querySelector('.editor-status')!.textContent
  expect(press(document.body, key, modifiers).defaultPrevented).toBe(false)
  expectReadingState(s)
  expect(document.getSelection()!.toString()).toBe(text)
  expect(document.querySelector('.editor-status')).toHaveTextContent(status!)
 }
})
it.each(['ArrowUp', 'ArrowDown'])('retains explicit score %s with a lingering diagnostic Range and one undo', async key => {
 const s = await openReadingDiagnostics(), destination = scoreButton(s.selected)
 act(()=>destination.focus())
 selectTextValue(document.querySelector('.studio-status__result')!)
 expect(press(destination, key).defaultPrevented).toBe(true)
 expect(playbackMockState.lastScore).not.toEqual(s.score)
 expect(document.querySelector('.editor-status')).toHaveTextContent('2회 수정')
 fireEvent.keyDown(window, {key:'z', code:'KeyZ', ctrlKey:true})
 expect(playbackMockState.lastScore).toEqual(s.score)
})
it.each(['ArrowUp', 'ArrowDown'])('retains body %s when diagnostic text selection has collapsed', async key => {
 const s = await openReadingDiagnostics()
 focusTestBody()
 selectTextValue(document.querySelector('.studio-status__result')!)
 document.getSelection()!.collapseToStart()
 expect(press(document.body, key).defaultPrevented).toBe(true)
 expect(playbackMockState.lastScore).not.toEqual(s.score)
 fireEvent.keyDown(window, {key:'z', code:'KeyZ', ctrlKey:true})
 expect(playbackMockState.lastScore).toEqual(s.score)
})
