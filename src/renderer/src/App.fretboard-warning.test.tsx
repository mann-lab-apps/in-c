// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import {createFretboardFixture} from '../../testing/fretboard-fixture'
import {parseMusicXml} from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSavedProject, importWarningReport } from './App.warning-harness'
registerAppTestHooks()
it.each(['basic','multiple'] as const)('explains %s frame loss in Korean without changing chord/native or consuming technical-detail Space',async kind=>{
 const xml=createFretboardFixture(kind),score=parseMusicXml(xml)
 const report = await importWarningReport('fretboard.musicxml', xml)
 expect(report.getAllByText(/원본 코드 심벌의 프렛보드 그림/)).toHaveLength(kind==='multiple'?3:1)
 const path=kind==='multiple'?'part[1].measure[3].harmony[1].frame':'part[2].measure[2].harmony[1].frame';expect(report.getByText(path)).not.toBeVisible();expect(playbackMockState.lastScore).toEqual(score)
 const technical=report.getAllByRole('button',{name:'기술 정보'})[0];fireEvent.keyDown(technical,{key:' ',code:'Space'});expect(playbackMockState.play).not.toHaveBeenCalled();fireEvent.click(technical);expect(report.getByText(path)).toBeVisible();expect(report.getAllByText(/Unrepresented fretboard diagram /)[0]).toBeVisible();expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
 await expectSavedProject(score)
})
