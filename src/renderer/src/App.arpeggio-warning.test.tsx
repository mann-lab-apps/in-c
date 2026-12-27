// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import{createArpeggioFixture}from'../../testing/arpeggio-fixture'
import{parseMusicXml}from'../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSavedProject, importWarningReport } from './App.warning-harness'
registerAppTestHooks()
it.each(['arpeggiate-down','glissando']as const)('explains additional notation loss in Korean and preserves original diagnostics %j',async kind=>{
 const xml=createArpeggioFixture(kind),supported=parseMusicXml(xml)
 const report = await importWarningReport('arpeggio.musicxml', xml)
 expect(report.getAllByText(/^2번째 파트 · 2마디 · 원본 아르페지오·글리산도/)[0]).toBeVisible();expect(report.getByText(`part[2].measure[2].note[1].notations[1].${kind==='arpeggiate-down'?'arpeggiate':'glissando'}[1]`)).not.toBeVisible();expect(playbackMockState.lastScore).toEqual(supported)
 expect(report.getAllByRole('button',{name:'기술 정보'})).toHaveLength(kind==='arpeggiate-down'?3:2);fireEvent.click(report.getAllByRole('button',{name:'기술 정보'})[0]);expect(report.getByText(`part[2].measure[2].note[1].notations[1].${kind==='arpeggiate-down'?'arpeggiate':'glissando'}[1]`)).toBeVisible();expect(report.getAllByText(/Unrepresented additional notation/)[0]).toBeVisible()
 expect(document.querySelector('.studio-status__result')).toHaveTextContent('경고 상세에서 보존되지 않은 추가 기호를 확인해 주세요.')
 expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
 await expectSavedProject(supported)
})

it('keeps unrelated notehead loss visible when additional notation warnings are mixed', async () => {
 const xml=createArpeggioFixture('glissando').replace('<type>quarter</type>','<type>quarter</type><notehead>diamond</notehead>')
 const report = await importWarningReport('mixed.musicxml', xml)
 expect(report.getAllByRole('button',{name:'기술 정보'})).toHaveLength(3)
 expect(document.querySelector('.studio-status__result')).toHaveTextContent('음표 머리의');expect(document.querySelector('.studio-status__result')).toHaveTextContent('원본 아르페지오·글리산도')
 expect(document.querySelector('.studio-status__result')).not.toHaveTextContent('경고 상세에서 보존되지 않은 추가 기호를 확인해 주세요.')
 expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})
