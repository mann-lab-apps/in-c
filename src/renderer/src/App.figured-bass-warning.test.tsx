// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import {createFiguredBassFixture} from '../../testing/figured-bass-fixture'
import {parseMusicXml} from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSavedProject, importWarningReport } from './App.warning-harness'
registerAppTestHooks()
it.each(['stacked','extend'] as const)('explains %s data loss in Korean, preserves original diagnostics and normalized native',async kind=>{
 const xml=createFiguredBassFixture(kind),score=parseMusicXml(xml)
 const report = await importWarningReport('figured-bass.musicxml', xml)
 expect(report.getByText(/^2번째 파트 · 2마디 · 원본 숫자저음/)).toBeVisible()
 const path='part[2].measure[2].figured-bass[1]'
 expect(report.getByText(path)).not.toBeVisible()
 expect(playbackMockState.lastScore).toEqual(score)
 const technical=report.getAllByRole('button',{name:'기술 정보'})[0];fireEvent.keyDown(technical,{key:' ',code:'Space'});expect(playbackMockState.play).not.toHaveBeenCalled();fireEvent.click(technical);expect(report.getByText(path)).toBeVisible();expect(report.getAllByText(/Unrepresented figured-bass /)[0]).toBeVisible();expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
 await expectSavedProject(score)
})
