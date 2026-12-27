// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, waitFor, within } from '@testing-library/react'
import { expect,it,vi } from 'vitest'
import { createLyricElisionFixture,lyricElisionCases } from '../../testing/lyric-elision-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSaveFromFileTools, importWarningReport } from './App.warning-harness'
registerAppTestHooks()
it.each(['single','mixed'] as const)('explains %s explicit lyric symbol loss with its original source and unchanged save/history',async kind=>{
 const example=lyricElisionCases.find(c=>c.id==='undertie')!,source=createLyricElisionFixture(example),xml=kind==='mixed'?source.replace('<type>whole</type>','<type>whole</type><notehead>none</notehead>'):source
 const report = await importWarningReport('elision.musicxml', xml)
 expect(report.getByText(/가사 음절 사이의 연결 기호는 보존하지 못했습니다/)).toBeVisible()
 const path='part[2].measure[2].note[1].lyric[1].elision[1]',raw=report.getByText(path),row=raw.closest('li');if(!row)throw Error('Source owner missing')
 expect(raw).not.toBeVisible();fireEvent.click(within(row).getByRole('button',{name:'기술 정보'}));expect(raw).toBeVisible();expect(within(row).getByText(/Unrepresented lyric elision /)).toHaveTextContent('"value":"‿"')
 expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/Unrepresented|part\[/)
 expect(playbackMockState.lastScore).toEqual(parseMusicXml(xml));expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
 vi.mocked(window.inC.project.save).mockResolvedValueOnce({filePath:'/fixture/elision.chromatics',fileName:'elision.chromatics'})
 await expectSaveFromFileTools(parseMusicXml(xml))
 await waitFor(()=>expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음'))
})
