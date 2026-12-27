// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createNotationContainerFixture as fixture } from '../../testing/notation-container-fixture'
import { parseMusicXml } from '../../musicxml'
import { serializeMidi } from './midi/serialize-midi'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectMeasureWarnings, expectSaveFromFileTools, importWarningReport } from './App.warning-harness'
registerAppTestHooks()

it.each(['footnote', 'reference'] as const)('explains lost notation editorial %s in Korean and keeps technical source and Native unchanged', async kind => {
  const xml = fixture([(kind === 'reference' ? '<level reference="yes">Reference only</level>' : '<footnote font-style="italic">편집자 주석</footnote>') + '<fermata/>'])
  const score = parseMusicXml(xml)
  const report = await importWarningReport('editorial.musicxml', xml)
  expect(report.getByText(kind === 'reference' ? /참고용 편집층 지정은 보존하지 못했습니다/ : /편집자 주석·편집층 정보를 보존하지 못했습니다/)).toBeVisible()
  expect(report.getByText(/원본 MusicXML을 보관하고/)).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent(kind === 'reference' ? '참고용 편집층 지정 손실' : '편집자 주석·편집층 정보 손실')
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/part\[|Unrepresented/)
  const path = `part[1].measure[1].note[1].notations.${kind === 'reference' ? 'level' : 'footnote'}`
  expect(report.getByText(path)).not.toBeVisible()
  fireEvent.click(report.getByRole('button', { name: '기술 정보' }))
  expect(report.getByText(path)).toBeVisible()
  expect(report.getByText(/Unrepresented notation editorial /)).toHaveTextContent(kind === 'reference' ? '"@_reference":"yes"' : '"@_font-style":"italic"')
  expect(playbackMockState.lastScore).toEqual(score)
  expect(serializeMidi(playbackMockState.lastScore!)).toEqual(serializeMidi(score))
  await expectSaveFromFileTools(score)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음')
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})

it.each(['same-family', 'mixed-technical'] as const)('groups repeated editorial losses without hiding a different warning family: %s', async kind => {
  const source = fixture(['<footnote>편집자 주석</footnote><fermata/>']), measure = source.match(/<measure number="1">[\s\S]*?<\/measure>/)![0]
  const repeated = source.replace(measure, Array.from({ length: 30 }, (_, i) => measure.replace('number="1"', `number="${i + 1}"`)).join(''))
  const xml = kind === 'mixed-technical' ? repeated.replace('</notations>', '<technical><fingering>2</fingering></technical></notations>') : repeated
  const report = await importWarningReport('editorials.musicxml', xml)
  expectMeasureWarnings(report, kind, {
    summary: /원본의 편집자 주석·편집층 정보는 보존하지 못했습니다/,
    mixed: /연주 기법 표기를 가져오지 못했습니다/
  })
  expect(playbackMockState.lastScore).toEqual(parseMusicXml(xml))
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})
