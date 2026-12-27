// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import{createMultipleRestFixture}from'../../testing/multiple-rest-fixture'
import{parseMusicXml}from'../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSavedProject, importWarningReport } from './App.warning-harness'
registerAppTestHooks()
it.each([{count:4,symbols:'no'},{count:4,symbols:'yes'}]as const)('explains actual rest grouping loss in Korean and preserves original diagnostics %j',async options=>{
 const xml=createMultipleRestFixture(options),supported=parseMusicXml(xml)
 const report = await importWarningReport('multiple-rest.musicxml', xml)
 expect(report.getByText(/^2번째 파트 · 2마디 · 원본의 쉼표 묶음/)).toBeVisible();expect(report.getByText('part[2].measure[2].attributes[1].measure-style[1].multiple-rest')).not.toBeVisible();expect(playbackMockState.lastScore).toEqual(supported)
 fireEvent.click(report.getByRole('button',{name:'기술 정보'}));expect(report.getByText('part[2].measure[2].attributes[1].measure-style[1].multiple-rest')).toBeVisible();expect(report.getByText(/Unrepresented multimeasure rest grouping/)).toBeVisible()
 expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
 await expectSavedProject(supported)
})
