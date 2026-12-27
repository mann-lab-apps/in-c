// @vitest-environment jsdom
import { act, fireEvent, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { createPartSpanResetFixture } from '../../testing/part-span-reset-fixture'
import { encodeNativeProject, decodeNativeProject } from '../../project/schema'
import { serializeMusicXml } from '../../musicxml'
import { fixtureWriter } from './App.fixture-output-harness'
import { openPartFixture } from './App.part-output-harness'
import { fileAction } from './App.warning-harness'
import { playbackMockState, registerAppTestHooks, openStudioWorkspace } from './App.test-harness'
import { holdNext } from './App.document-intent-harness'

registerAppTestHooks()

function partTitle() {
  return within(document.querySelector<HTMLElement>('[aria-label="파트보 제목"]')!)
}

function editTitle(value: string) {
  fireEvent.click(partTitle().getByRole('button', { name: '파트보 제목 수정' }))
  const field = partTitle().getByRole('textbox', { name: '파트보 제목 입력' })
  fireEvent.change(field, { target: { value } })
  fireEvent.keyDown(field, { key: 'Enter' })
  fireEvent.blur(field)
}

it.each((['native','xml'] as const).flatMap(format => (['refuse','accept','cancel','error'] as const).map(outcome => [format,outcome] as const)))('studio.part-layout-open-race %s %s after saved-then-edited part metadata reuses the dirty count', async (format,outcome) => {
  window.history.replaceState({}, '', '/?fixture=demo')
  const source = createPartSpanResetFixture(), replacement = structuredClone(source)
  replacement.score.title = 'Older pending response'
  const out = process.env.DDIRORI_PART_OPEN_RACE_QA_DIR
  const contents = encodeNativeProject(source)
  if (out && format === 'native' && outcome === 'refuse') {
    const write = fixtureWriter(out)
    write('source.chromatics', contents)
    write('incoming.chromatics', encodeNativeProject(replacement))
    write('incoming.musicxml', serializeMusicXml(replacement.score))
  }
  vi.mocked(window.inC.project.save).mockResolvedValue({ filePath: '/fixture/current.chromatics', fileName: 'current.chromatics' })
  await openPartFixture('current.chromatics', contents, source.score)
  editTitle('Initial dirty title')
  expect(document.querySelector('.studio-document')).toHaveTextContent('저장하지 않은 변경')
  const read = holdNext(format === 'native' ? window.inC.project.open : window.inC.musicXml.open)
  openStudioWorkspace('파일')
  fireEvent.click(fileAction(format === 'native' ? '프로젝트 열기' : 'MusicXML 가져오기'))
  expect(read.resolve).toBeTypeOf('function')
  editTitle('Saved intermediate title')
  openStudioWorkspace('파일'); fireEvent.click(fileAction('프로젝트 저장'))
  await waitFor(()=>expect(document.querySelector('.studio-document')).toHaveTextContent('변경 없음'))
  const persisted = decodeNativeProject(vi.mocked(window.inC.project.save).mock.calls[0][0].contents)
  expect(persisted.partLayouts.find(p=>p.partId==='P2')!.title).toBe('Saved intermediate title')
  editTitle('Latest unsaved title')
  expect(document.querySelector('.studio-document')).toHaveTextContent('저장하지 않은 변경')
  const confirm = vi.mocked(window.confirm);confirm.mockClear();confirm.mockReturnValue(outcome==='accept')
  await act(async()=>{if(outcome==='error')read.reject(new Error('Owned pending read failure'));else read.resolve(outcome==='cancel'?null:{filePath:format==='native'?'/fixture/old.chromatics':'/fixture/old.musicxml',fileName:format==='native'?'old.chromatics':'old.musicxml',contents:format==='native'?encodeNativeProject(replacement):serializeMusicXml(replacement.score)})})
  if(outcome==='accept'||outcome==='refuse')expect(confirm).toHaveBeenCalledWith(format==='native'?'파일 선택 중 편집한 내용을 버리고 프로젝트를 열까요?':'파일 선택 중 편집한 내용을 버리고 MusicXML을 가져올까요?')
  else expect(confirm).not.toHaveBeenCalled()
  if(outcome==='accept') { expect(playbackMockState.lastScore!.title).toBe('Older pending response');expect(document.querySelector('.studio-document')).toHaveTextContent('변경 없음');return }
  expect(playbackMockState.lastScore).toEqual(source.score)
  expect(partTitle().getByRole('button', { name: '파트보 제목 수정' })).toHaveTextContent('Latest unsaved title')
  expect(document.querySelector('.studio-document')).toHaveTextContent('저장하지 않은 변경')
  fireEvent.keyDown(window,{key:'z',code:'KeyZ',ctrlKey:true})
  expect(partTitle().getByRole('button', { name: '파트보 제목 수정' })).toHaveTextContent('Saved intermediate title')
})
