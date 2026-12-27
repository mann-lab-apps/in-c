// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createXmlUnresolvedReferenceFixture } from '../../testing/xml-unresolved-reference-fixture'
import { parseMusicXml } from '../../musicxml'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSavedProject, importWarningReport } from './App.warning-harness'
registerAppTestHooks()
it.each(['title', 'lyric'] as const)('explains unresolved XML %s references without changing Native or consuming technical-detail Space', async field => {
  const xml = createXmlUnresolvedReferenceFixture('<!ENTITY word "caf&#233;">', '&word; &amp;word;', field)
  const score = parseMusicXml(xml)
  const report = await importWarningReport('reference.musicxml', xml)
  expect(report.getByText(/일부 XML 글자 참조를 해석하지 못해 이름이 남았습니다/)).toBeVisible()
  const path = field === 'title' ? 'score-partwise.work[1].work-title[1]'
    : 'score-partwise.part[1].measure[1].note[1].lyric[1].text[1]'
  expect(report.getByText(path)).not.toBeVisible(); expect(playbackMockState.lastScore).toEqual(score)
  const technical = report.getByRole('button', { name: '기술 정보' })
  fireEvent.keyDown(technical, { key: ' ', code: 'Space' }); expect(playbackMockState.play).not.toHaveBeenCalled()
  fireEvent.click(technical); expect(report.getByText(path)).toBeVisible()
  expect(report.getByText(/Unresolved XML text reference \(name="word", count=1\)/)).toBeVisible()
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
  await expectSavedProject(score)
})
