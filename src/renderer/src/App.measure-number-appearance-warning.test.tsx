// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import {createMeasureNumberAppearanceFixture} from '../../testing/measure-number-appearance-fixture'
import {parseMusicXml} from '../../musicxml'
import {playbackMockState,registerAppTestHooks,openStudioWorkspace} from './App.test-harness'
import { importWarningReport, saveFromFileTools } from './App.warning-harness'
registerAppTestHooks()
it.each(['text','none']as const)('explains %s display loss without renumbering the score or creating an undo',async kind=>{
 const xml=createMeasureNumberAppearanceFixture(kind),score=parseMusicXml(xml)
 const report = await importWarningReport('number-appearance.musicxml', xml)
 expect(report.getByText(kind==='text'?/^2번째 파트 · 2마디 · 원본 마디 번호 문구는/:/^2번째 파트 · 2마디 · 원본 마디 번호 표시설정은/)).toBeVisible()
 expect(playbackMockState.lastScore).toEqual(score)
 const path=kind==='text'?'part[2].measure[2].@text':'part[2].measure[2].print[1].measure-numbering[1]';expect(report.getByText(path)).not.toBeVisible();const technical=report.getByRole('button',{name:'기술 정보'});fireEvent.keyDown(technical,{key:' ',code:'Space'});expect(playbackMockState.play).not.toHaveBeenCalled();fireEvent.click(technical);expect(report.getByText(path)).toBeVisible();expect(report.getAllByText(/Unrepresented measure number/)[0]).toBeVisible();expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
 openStudioWorkspace('파일')
 const { project } = await saveFromFileTools()
 expect(project.score).toEqual(score);expect(project.score.parts[1].staves[0].measures.map((b:{number:number})=>b.number)).toEqual([1,2,3])
})
