// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import {createRightsFixture} from '../../testing/rights-fixture'
import {parseMusicXml} from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSavedProject, importWarningReport } from './App.warning-harness'
registerAppTestHooks()
it.each(['root-single','credit-multi']as const)('explains lost %s notices in Korean with local technical disclosure and unchanged native score',async kind=>{
 const xml=createRightsFixture(kind),expected=parseMusicXml(createRightsFixture('control'))
 const report = await importWarningReport('rights.musicxml', xml)
 expect(report.getAllByText(/^원본 저작권 고지/)[0]).toBeVisible()
 expect(report.queryByText(/번째 파트|\d마디/)).not.toBeInTheDocument()
 expect(playbackMockState.lastScore).toEqual(expected)
 const path=kind==='root-single'?'identification.rights[1]':'credit[3].credit-words[1]';expect(report.getByText(path)).not.toBeVisible();const technical=report.getAllByRole('button',{name:'기술 정보'})[0];fireEvent.keyDown(technical,{key:' ',code:'Space'});expect(playbackMockState.play).not.toHaveBeenCalled();fireEvent.click(technical);expect(report.getByText(path)).toBeVisible();expect(report.getAllByText(/Unrepresented rights notice /)[0]).toBeVisible();expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
 await expectSavedProject(expected)
})
