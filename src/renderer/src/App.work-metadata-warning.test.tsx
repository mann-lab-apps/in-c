// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { parseMusicXmlWithReport } from '../../musicxml'
import { createWorkMovementFixture } from '../../testing/work-movement-fixture'
import { createWorkOpusFixture } from '../../testing/work-opus-fixture'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectCleanImport, openWarningReport } from './App.warning-harness'
import { serializeMidi } from './midi/serialize-midi'

registerAppTestHooks()

it.each(['all', 'mixed'] as const)('keeps work and movement fields at their document paths for %s', async kind => {
  const expected = parseMusicXmlWithReport(createWorkMovementFixture(kind, true)).score
  const { report, revealDetails, expectUnchangedProject } = await openWarningReport(
    'work.musicxml', createWorkMovementFixture(kind), expected)
  const fields = [
    ['작품번호', 'work.work-number'],
    ['악장번호', 'movement-number'],
    ['별도 악장 제목', 'movement-title']
  ]
  for (const [label, path] of fields) {
    const body = report.getByText(new RegExp(`원본 ${label}.*보존하지 못했습니다`))
    expect(body).toBeVisible()
    expect(body).not.toHaveTextContent(/번째 파트|\d마디|\d쪽/)
    expect(revealDetails(body, path).getByText(/Unrepresented work or movement metadata /)).toBeVisible()
  }
  expect(report.getAllByRole('listitem')).toHaveLength(kind === 'mixed' ? 6 : 3)
  if (kind === 'all') {
    expect(document.querySelector('.studio-status__result')).toHaveTextContent('작품·악장 정보 손실')
  } else {
    expect(report.getByText(/저작권 고지/)).toBeVisible()
    expect(report.getByText(/저자 이름·역할/)).toBeVisible()
    expect(report.getByText(/추가 글자·음악 기호/)).toBeVisible()
  }
  await expectUnchangedProject()
  expect(document.querySelector('.studio-document')).toHaveTextContent('변경 없음')
})

it.each(['sameTitle', 'movementOnly', 'emptyNumbers'] as const)('shows no spurious %s title warning', async kind => {
  await expectCleanImport(createWorkMovementFixture(kind))
})

it.each(['relative', 'attributes', 'empty', 'mixed'] as const)('explains %s opus links without following them', async kind => {
  const expected = parseMusicXmlWithReport(createWorkOpusFixture(kind, true)).score
  const { report, revealDetails, expectUnchangedProject } = await openWarningReport(
    'opus.musicxml', createWorkOpusFixture(kind), expected)
  const body = report.getByText(/원본의 작품 모음 연결 정보는.*보존하지 못했습니다/)
  expect(body).toBeVisible()
  expect(body).not.toHaveTextContent(/번째 파트|\d마디|\d쪽/)
  const row = revealDetails(body, 'work.opus')
  expect(row.getByText(/Unrepresented work or movement metadata /)).toBeVisible()
  expect(row.queryByRole('link', { name: /collection\.opus/ })).not.toBeInTheDocument()
  expect(report.getAllByRole('listitem')).toHaveLength(kind === 'mixed' ? 7 : 1)
  expect(playbackMockState.playFromEvent).not.toHaveBeenCalled()
  expect(serializeMidi(playbackMockState.lastScore!)).toEqual(serializeMidi(expected))
  await expectUnchangedProject()
})

it('shows no collection warning for a document without an opus', async () => {
  await expectCleanImport(createWorkOpusFixture('absent'))
})
