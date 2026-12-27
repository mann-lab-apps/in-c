// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import {createDynamicPositionFixture,dynamicPositionCases} from '../../testing/dynamic-position-fixture'
import {parseMusicXml} from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSavedProject, importMusicXmlFixture } from './App.warning-harness'
registerAppTestHooks()
it.each(dynamicPositionCases)('explains $id dynamic scope loss without changing the measure model or save history',async c=>{
 const xml=createDynamicPositionFixture(c.id),score=parseMusicXml(createDynamicPositionFixture())
 await importMusicXmlFixture('dynamic-position.musicxml', xml)
 await waitFor(()=>expect(playbackMockState.lastScore).toEqual(score))
 if(c.tick!==0||c.voice!==undefined){
  const report=within(await screen.findByRole('region',{name:'MusicXML 경고 상세'}))
  expect(report.getByText(/셈여림의 마디 안 위치·성부 지정은 보존하지 못했습니다/)).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('셈여림 적용 범위')
  const path='part[1].measure[1].direction[1].direction-type[1].dynamics';expect(report.getByText(path)).not.toBeVisible()
  const technical=report.getByRole('button',{name:'기술 정보'});fireEvent.keyDown(technical,{key:' ',code:'Space'});expect(playbackMockState.play).not.toHaveBeenCalled()
  fireEvent.click(technical);expect(report.getByText(path)).toBeVisible();expect(report.getByText(/Unrepresented dynamic scope /)).toBeVisible()
 }else expect(screen.queryByRole('region',{name:'MusicXML 경고 상세'})).not.toBeInTheDocument()
 expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
 await expectSavedProject(score)
})
