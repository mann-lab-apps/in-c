// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createNoteVisibilityFixture, createRepeatedNoteVisibilityFixture } from '../../testing/note-visibility-fixture'
import { parseMusicXml } from '../../musicxml'
import { serializeMidi } from './midi/serialize-midi'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectMeasureWarnings, expectSaveFromFileTools, importWarningReport } from './App.warning-harness'
registerAppTestHooks()
it.each(['main','rest'] as const)('explains $owner note visibility loss and preserves exact score/native output',async owner=>{
 const xml=createNoteVisibilityFixture({owner,partCount:2,targetPart:2,targetMeasure:2}),score=parseMusicXml(xml)
 const report = await importWarningReport('hidden.musicxml', xml)
 expect(report.getByText(/음표·쉼표의 숨김 설정은 보존하지 못했습니다/)).toBeVisible()
 expect(report.getByText(/원본 MusicXML을 보관하고/)).toBeVisible()
 expect(document.querySelector('.studio-status__result')).toHaveTextContent('음표·쉼표 숨김 설정 손실')
 expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/part\[|Unrepresented/)
 const path='part[2].measure[2].note[1].@print-object';expect(report.getByText(path)).not.toBeVisible()
 fireEvent.click(report.getByRole('button',{name:'기술 정보'}));expect(report.getByText(path)).toBeVisible()
 expect(report.getByText(/Unrepresented note visibility /)).toHaveTextContent('"printObject":"no"')
 expect(playbackMockState.lastScore).toEqual(score);expect(serializeMidi(playbackMockState.lastScore!)).toEqual(serializeMidi(score))
 await expectSaveFromFileTools(score)
 expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음');expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})

it.each(['same-family','mixed-notehead'] as const)('keeps repeated hidden-note report density scoped to %s',async kind=>{
 const repeated=createRepeatedNoteVisibilityFixture(30),xml=kind==='mixed-notehead'?repeated.replace('<type>whole</type>','<type>whole</type><notehead>none</notehead>'):repeated
 const report = await importWarningReport('many-hidden.musicxml', xml)
 expectMeasureWarnings(report, kind, {
    summary: /원본의 음표·쉼표 숨김 설정은 보존하지 못했습니다/,
    mixed: /특수 모양·채움·괄호 지정은 보존하지 못했습니다/
  })
 expect(playbackMockState.lastScore).toEqual(parseMusicXml(xml));expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})
