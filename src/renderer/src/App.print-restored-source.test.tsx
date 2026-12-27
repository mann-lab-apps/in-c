// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMidiChannelFixture } from '../../testing/midi-channel-fixture'
import { createNativeProject } from '../../project/schema'
import { openCopySource } from './App.copy-source-harness'
import { holdNext } from './App.document-intent-harness'
import { changePartsDuringCopy } from './App.structure-source-harness'
import { expectSaveFromFileTools } from './App.warning-harness'
import { exportAction } from './App.workspace-harness'
import { openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'

const state = vi.hoisted(() => ({ raster: vi.fn() }))
vi.mock('./image-export/raster', () => ({ rasterizePngPages: state.raster }))

function holdPrint(format: 'PDF' | 'PNG', stem: string) {
  const fileName = stem + '.' + format.toLowerCase()
  const pending = format === 'PDF'
    ? { pdf: holdNext(window.inC.pdf.save) }
    : { png: holdNext(window.inC.png.save) }
  function finish() {
    if (pending.pdf) pending.pdf.resolve({ fileName })
    else pending.png.resolve({ fileName, filePath: '/scores/' + fileName, pageCount: 1, kind: 'file' })
  }

  return async function start() {
    openStudioWorkspace('내보내기')
    fireEvent.click(exportAction(format === 'PDF' ? 'PDF 변환' : 'PNG 내보내기'))
    await waitFor(() => expect((pending.pdf ?? pending.png).resolve).toBeDefined())
    expect(format === 'PDF' ? window.inC.pdf.save : window.inC.png.save).toHaveBeenCalledOnce()
    const snapshot = document.querySelector(format === 'PDF' ? '.studio-pdf-snapshot' : '.studio-image-snapshot')!
    expect(snapshot).toBeInTheDocument()
    return { snapshot, finish }
  }
}

describe('Restored print source completion', () => {
 registerAppTestHooks()
 beforeEach(() => state.raster.mockReset().mockResolvedValue({ pages: [{ pageNumber: 1, bytes: new Uint8Array([137,80,78,71]) }], totalPages: 1 }))
 for (const format of ['PDF', 'PNG'] as const) {
  it.each(['deleted', 'undo-restored'] as const)(`export.print-restored-source ${format} %s keeps current content and reports only omitted changes`, async action => {
   window.history.replaceState({}, '', '/?fixture=release-test')
   const project = createNativeProject(createMidiChannelFixture(2).score)
   const startPrint = holdPrint(format, 'source-copy')
   await openCopySource('print-source.chromatics', project)
   const source = structuredClone(playbackMockState.lastScore!)
   const { snapshot, finish } = await startPrint()
   expect(source.parts).toHaveLength(2)
   const current = await changePartsDuringCopy(source, action)
   expect(snapshot).toBeInTheDocument()
   expect(snapshot.querySelector('.metadata-display--title')).toHaveTextContent(source.title!)
   const dirty = document.querySelector('.studio-document__state')!.textContent
   const selected = document.querySelector('.score-canvas [data-testid="notation-preview"]')!
   expect(selected).toBeInTheDocument()
   const selection = selected.getAttribute('data-selected-event-address')
   await act(async () => finish())
   const status = document.querySelector('.studio-status__result')!
   await waitFor(() => expect(status).toHaveTextContent(`source-copy.${format.toLowerCase()}`))
   const omitted = format === 'PDF' ? '출력 시작 이후의 수정 내용은 포함되지 않았습니다.' : '출력 시작 이후의 수정이나 보기 변경은 포함되지 않았습니다.'
   if (action === 'deleted') expect(status).toHaveTextContent(omitted)
   else expect(status).not.toHaveTextContent(omitted)
   expect(playbackMockState.lastScore).toEqual(current)
   expect(document.querySelector('.studio-document__state')).toHaveTextContent(dirty!)
   expect(document.querySelector('.score-canvas [data-testid="notation-preview"]')).toHaveAttribute('data-selected-event-address', selection!)
   openStudioWorkspace('파일')
   await expectSaveFromFileTools(current)
  })
 }

 for (const format of ['PDF', 'PNG'] as const) {
  it.each(['pending', 'canceled', 'confirmed'] as const)(`print completion includes the appropriate ${format} notices for a %s draft`, async action => {
   window.history.replaceState({}, '', '/?fixture=release-test')
   const { App } = await import('./App')
   render(<App />)
   const before = structuredClone(playbackMockState.lastScore!)
   const startPrint = holdPrint(format, 'first')
   const { snapshot, finish } = await startPrint()
   expect(snapshot.querySelector('.metadata-display--title')).toHaveTextContent(before.title!)
   const metadata = within(document.querySelector<HTMLElement>('.studio-metadata-actions')!)
   fireEvent.click(metadata.getByRole('button', { name: '악보 정보' }))
   fireEvent.click(metadata.getByRole('button', { name: '악보 제목 편집' }))
   const field = screen.getByRole<HTMLInputElement>('textbox', { name: '악보 제목' })
   act(() => field.focus())
   fireEvent.change(field, { target: { value: 'Draft print title' } })
   if (action !== 'pending') fireEvent.keyDown(field, { key: action === 'confirmed' ? 'Enter' : 'Escape' })

   await act(async () => finish())
   const footer = document.querySelector('.studio-status__result')!
   const messages = [footer]
   if (format === 'PNG') messages.push(screen.getByRole('region', { name: '내보내기 작업' }))
   for (const item of messages) {
    expect(item).toHaveTextContent(`first.${format.toLowerCase()}`)
    if (action === 'pending') {
     expect(item).toHaveTextContent('입력 중인 미확정 값은 포함되지 않았습니다.')
     expect(item).toHaveTextContent('다시 출력하세요.')
    } else {
     expect(item).not.toHaveTextContent('입력 중인 미확정 값은 포함되지 않았습니다.')
    }
    if (action === 'confirmed') {
     expect(item).toHaveTextContent('출력 시작 이후의 수정')
    } else {
     expect(item).not.toHaveTextContent('출력 시작 이후의 수정')
    }
   }
   if (action === 'pending') {
    expect(field).toHaveFocus()
    expect(field).toHaveValue('Draft print title')
   }
   expect(playbackMockState.lastScore!.title).toBe(action === 'confirmed' ? 'Draft print title' : before.title)
   expect(window.inC.autosave.clear).not.toHaveBeenCalled()
  })
 }

})
