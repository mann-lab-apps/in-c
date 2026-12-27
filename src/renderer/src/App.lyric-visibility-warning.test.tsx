// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createLyricVisibilityFixture, createRepeatedLyricVisibilityFixture } from '../../testing/lyric-visibility-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSaveFromFileTools, importWarningReport } from './App.warning-harness'
registerAppTestHooks()

it.each(['single','repeated','mixed-note'] as const)('explains $kind lyric visibility loss with full technical evidence',async kind=>{
  const xml=kind==='repeated'?createRepeatedLyricVisibilityFixture():createLyricVisibilityFixture(kind==='mixed-note'?'note-hidden':'mixed-verses')
  const report = await importWarningReport('lyrics.musicxml', xml)
  if(kind==='repeated') {
    const disclosure=report.getByRole('button',{name:'마디별 경고 상세 30개'})
    expect(disclosure).toHaveAttribute('aria-expanded','false')
    expect(report.queryByRole('button',{name:'기술 정보'})).not.toBeInTheDocument()
    expect(report.getByText(/가사 숨김 설정은 보존하지 못했습니다/)).toBeVisible()
    fireEvent.click(disclosure)
    expect(report.getAllByRole('button',{name:'기술 정보'})).toHaveLength(30)
  } else {
    expect(report.queryByRole('button',{name:/마디별 경고 상세/})).not.toBeInTheDocument()
    const summaries=report.getAllByText(/가사의 숨김 설정은 보존하지 못했습니다/)
    expect(summaries[0]).toBeVisible()
    expect(report.getAllByRole('button',{name:'기술 정보'})).toHaveLength(kind==='single'?1:3)
    const technical=report.getAllByRole('button',{name:'기술 정보'})[kind==='single'?0:1]
    const path=`part[2].measure[2].note[1].lyric[${kind==='single'?2:1}]`
    expect(report.getByText(path)).not.toBeVisible()
    fireEvent.click(technical);expect(report.getByText(path)).toBeVisible()
    for (const diagnostic of report.getAllByText(/Unrepresented lyric visibility /)) {
      expect(diagnostic).toHaveTextContent('visibilitySource')
    }
  }
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/part\[|Unrepresented/)
  expect(playbackMockState.lastScore).toEqual(parseMusicXml(xml))
  await expectSaveFromFileTools(parseMusicXml(xml))
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음')
})
