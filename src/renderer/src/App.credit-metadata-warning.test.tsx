// @vitest-environment jsdom
import { fireEvent } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createCreatorMetadataFixture } from '../../testing/creator-metadata-fixture'
import { createCreditContentFixture } from '../../testing/credit-content-fixture'
import { createCreditImageFixture } from '../../testing/credit-image-fixture'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { openWarningReport } from './App.warning-harness'

registerAppTestHooks()

it.each(['page2', 'symbol'] as const)('identifies the original page for %s without a score address', async kind => {
  const { report, revealDetails, expectUnchangedProject } = await openWarningReport(
    'credit.musicxml', createCreditContentFixture(kind))
  const message = report.getByText(/^원본 2쪽의 추가 글자·음악 기호는 현재 악보에 보존하지 못했습니다/)
  expect(message).toBeVisible()
  expect(report.queryByText(/번째 파트|[0-9]마디/)).not.toBeInTheDocument()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('페이지 글자·기호 손실')
  const raw = report.getByText(/Unrepresented credit content /)
  expect(raw).not.toBeVisible()
  const field = kind === 'symbol' ? 'credit-symbol' : 'credit-words'
  revealDetails(message, `credit[1].${field}[1]`)
  expect(raw).toBeVisible()
  await expectUnchangedProject()
})

it.each(['single', 'pages'] as const)('explains %s images without exposing the source URI', async kind => {
  const { report, revealDetails, expectUnchangedProject } = await openWarningReport(
    'credit-image.musicxml', createCreditImageFixture(kind))
  const message = report.getByText(/^원본 1쪽의 이미지 데이터/)
  expect(message).toBeVisible()
  expect(report.queryByText(/번째 파트|\d마디/)).not.toBeInTheDocument()
  expect(report.queryByText(/studio-qa\.invalid|fixture=private/)).not.toBeInTheDocument()
  const item = revealDetails(message, 'credit[1].credit-image[1]')
  expect(item.getByText(/Unrepresented credit image /)).toBeVisible()
  await expectUnchangedProject()
})

it('preserves the composer and identifies unsupported metadata without a page or score address', async () => {
  const { report, revealDetails, expectUnchangedProject } = await openWarningReport(
    'creators.musicxml', createCreatorMetadataFixture('mixed'))
  const message = report.getByText(/^원본의 일부 저자 이름·역할은 현재 악보에 보존하지 못했습니다/)
  expect(message).toBeVisible()
  expect(report.queryByText(/번째 파트|[0-9]마디|[0-9]쪽/)).not.toBeInTheDocument()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('저자 정보 손실')
  const raw = report.getByText(/Unrepresented creator metadata /)
  expect(raw).not.toBeVisible()
  revealDetails(message, 'identification.creator[2]')
  expect(raw).toBeVisible()
  await expectUnchangedProject()
  expect(playbackMockState.lastScore?.composer).toBe('검증 작곡가')
})

const groups = [
  {
    heading: '페이지별', path: 'credit[30].credit-words[1]', raw: /Unrepresented credit content /,
    repeated: () => openWarningReport('many.musicxml', createCreditContentFixture('many')),
    mixed: () => openWarningReport('mixed.musicxml', createCreditContentFixture('mixed'))
  },
  {
    heading: '저자별', path: 'identification.creator[30]', raw: /Unrepresented creator metadata /,
    repeated: () => openWarningReport('creators.musicxml', createCreatorMetadataFixture('many')),
    mixed: () => openWarningReport('creators.musicxml', createCreatorMetadataFixture('manyRights'))
  }
]

it.each(groups)('keeps all 30 entries under $heading with technical text closed', async group => {
  const { report } = await group.repeated()
  const toggle = report.getByRole('button', { name: `${group.heading} 경고 상세 30개` })
  expect(report.queryByRole('button', { name: group.heading === '저자별' ? /페이지별|마디별/ : /저자별|마디별/ })).toBeNull()
  expect(report.getAllByText(group.raw)).toHaveLength(30)
  expect(report.getByText(group.path)).not.toBeVisible()
  fireEvent.click(toggle)
  expect(report.getByText(group.path)).not.toBeVisible()
  expect(report.getAllByRole('button', { name: '기술 정보' })).toHaveLength(30)
})

it.each(groups)('leaves mixed rights warnings visible outside the $heading summary', async group => {
  const { report } = await group.mixed()
  expect(report.queryByRole('button', { name: new RegExp(group.heading + ' 경고 상세') })).not.toBeInTheDocument()
  expect(report.getAllByRole('button', { name: '기술 정보' })).toHaveLength(31)
  expect(report.getByText(/원본 저작권 고지/)).toBeVisible()
})
