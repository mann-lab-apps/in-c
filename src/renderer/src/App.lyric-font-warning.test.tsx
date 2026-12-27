// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { createLyricFontFixture, createRepeatedLyricFontFixture } from '../../testing/lyric-font-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSaveFromFileTools, importWarningReport } from './App.warning-harness'
registerAppTestHooks()
it.each(['single','repeated','mixed'] as const)('explains %s lyric emphasis loss without changing its words/history',async kind=>{
 const source=createLyricFontFixture('italic'),xml=kind==='repeated'?createRepeatedLyricFontFixture():kind==='mixed'?source.replace('<type>whole</type>','<type>whole</type><notehead>none</notehead>'):source
 const report = await importWarningReport('lyric-font.musicxml', xml)
 if(kind==='repeated') {
  const toggle=report.getByRole('button',{name:'마디별 경고 상세 30개'})
  expect(toggle).toHaveAttribute('aria-expanded','false');expect(report.queryByRole('button',{name:'기술 정보'})).not.toBeInTheDocument()
  expect(report.getByText(/가사 글자의 굵게·기울임 지정은 보존하지 못했습니다/)).toBeVisible()
  fireEvent.click(toggle);expect(report.getAllByRole('button',{name:'기술 정보'})).toHaveLength(30)
 }else {
  expect(report.queryByRole('button',{name:/마디별 경고 상세/})).not.toBeInTheDocument()
  expect(report.getByText(/가사 글자의 기울임 지정은 보존하지 못했습니다/)).toBeVisible()
  expect(report.getAllByRole('button',{name:'기술 정보'})).toHaveLength(kind==='mixed'?2:1)
  const path='part[2].measure[2].note[1].lyric[1].text[1].@font-style'
  expect(report.getByText(path)).not.toBeVisible()
  const row=report.getByText(path).closest('li');if(!row)throw Error('Expected warning owner row')
  fireEvent.click(within(row).getByRole('button',{name:'기술 정보'}));expect(report.getByText(path)).toBeVisible()
  expect(report.getByText(/Unrepresented lyric font-style /)).toHaveTextContent('"value":"italic"')
 }
 expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/part\[|Unrepresented/)
 expect(playbackMockState.lastScore).toEqual(parseMusicXml(xml));expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
 vi.mocked(window.inC.project.save).mockResolvedValueOnce({filePath:'/fixture/font.chromatics',fileName:'font.chromatics'})
 await expectSaveFromFileTools(parseMusicXml(xml))
 await waitFor(()=>expect(window.inC.recentMusicXml.add).toHaveBeenCalledWith(expect.objectContaining({filePath:'/fixture/font.chromatics',format:'native'})))
 expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음')
})
