// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createNoteInstrumentFixture } from '../../testing/note-instrument-fixture'
import { parseMusicXmlWithReport, serializeMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { importWarningReport, saveFromFileTools } from './App.warning-harness'
registerAppTestHooks()

it.each(['secondary','multiple'] as const)('explains %s note instrument loss in Korean while preserving the document',async kind=>{
  const {xml,baselineXml}=createNoteInstrumentFixture(kind),expected=parseMusicXmlWithReport(baselineXml).score
  const report = await importWarningReport('instruments.musicxml', xml)
  if(kind==='multiple') {
    const group=report.getByRole('button',{name:'악기 지정별 경고 상세 2개'})
    expect(group).toHaveAttribute('aria-expanded','false')
    fireEvent.click(group)
  } else expect(report.queryByRole('button',{name:/악기 지정별 경고 상세/})).not.toBeInTheDocument()
  const rows=report.getAllByRole('listitem')
  expect(rows).toHaveLength(kind==='multiple'?2:1)
  for(const row of rows) expect(within(row).getByText(/음표별 악기 지정은 보존하지 못했습니다/)).toBeVisible()
  const technicalButtons=report.getAllByRole('button',{name:'기술 정보'})
  expect(technicalButtons).toHaveLength(kind==='multiple'?2:1)
  for(const [index,button] of technicalButtons.entries()){
    const path=`part[2].measure[1].note[1].instrument[${index+1}]`
    expect(report.getByText(path)).not.toBeVisible()
    fireEvent.keyDown(button,{key:' ',code:'Space'});expect(playbackMockState.play).not.toHaveBeenCalled()
    fireEvent.click(button);expect(report.getByText(path)).toBeVisible()
    expect(report.getByText(new RegExp(`Unrepresented note instrument.*P2-I${index+1}`))).toBeVisible()
  }
  expect(playbackMockState.lastScore).toEqual(expected)
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
  const { project: saved } = await saveFromFileTools()
  expect(saved.score).toEqual(expected);expect(serializeMusicXml(saved.score)).toBe(serializeMusicXml(expected))
  expect(document.querySelector('.studio-document')).toHaveTextContent('변경 없음')
})
