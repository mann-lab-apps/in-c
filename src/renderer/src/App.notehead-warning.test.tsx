// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import{createNoteheadFixture}from'../../testing/notehead-fixture'
import{parseMusicXml}from'../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSavedProject, importWarningReport } from './App.warning-harness'
registerAppTestHooks()
it.each([{head:'diamond',value:'whole'},{head:'normal',value:'quarter',filled:'no'}]as const)('explains actual notehead loss in Korean and preserves original diagnostics %j',async options=>{
 const xml=createNoteheadFixture({...options,partCount:2,targetPart:2,targetMeasure:2}),supported=parseMusicXml(xml)
 const report = await importWarningReport('notehead.musicxml', xml)
 expect(report.getByText(/^2번째 파트 · 2마디 · 원본 음표 머리의/)).toBeVisible();expect(report.getByText('part[2].measure[2].note[1].notehead')).not.toBeVisible();expect(playbackMockState.lastScore).toEqual(supported)
 fireEvent.click(report.getByRole('button',{name:'기술 정보'}));expect(report.getByText('part[2].measure[2].note[1].notehead')).toBeVisible();expect(report.getByText(/Explicit notehead appearance/)).toBeVisible()
 expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
 await expectSavedProject(supported)
})
