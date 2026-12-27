// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { createStaffLineFixture } from '../../testing/staff-line-fixture'
import { createStaffSizeFixture } from '../../testing/staff-size-fixture'
import { createStaffTextWeightFixture } from '../../testing/staff-text-weight-fixture'
import { createStaffUsageFixture } from '../../testing/staff-usage-fixture'
import { createStaffVisibilityFixture } from '../../testing/staff-visibility-fixture'
import { registerAppTestHooks } from './App.test-harness'
import { openWarningReport } from './App.warning-harness'

registerAppTestHooks()

const staffPath = 'part[2].measure[10].attributes[1].staff-details[1]'
const staffLoss = '경고 상세에서 개별 보표 설정 손실을 확인'

it.each(['one', 'second-staff'] as const)('explains %s staff line loss and the five-line fallback', async kind => {
  const { report, revealDetails, expectUnchangedProject } = await openWarningReport(
    'staff-lines.musicxml', createStaffLineFixture(kind))
  const message = report.getByText(/원본의 보표 줄 수는 보존하지 못했습니다/)
  expect(message).toBeVisible()
  expect(report.getByText(/현재는 5선 보표로 표시됩니다/)).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent(staffLoss)
  const item = revealDetails(message, `${staffPath}.staff-lines`)
  expect(item.getByText(/Unrepresented staff line count /)).toBeVisible()
  await expectUnchangedProject()
})

it.each(['space70', 'combined'] as const)('reports staff size loss for %s', async kind => {
  const { report, revealDetails, expectUnchangedProject } = await openWarningReport(
    'staff-size.musicxml', createStaffSizeFixture(kind))
  const message = report.getByText(/원본의 개별 보표 크기 또는 기보 배율 지정은 보존하지 못했습니다/)
  expect(message).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent(staffLoss)
  const item = revealDetails(message, `${staffPath}.staff-size`)
  expect(item.getByText(/Unrepresented individual staff size /)).toBeVisible()
  if (kind === 'combined') expect(report.getByText(/원본의 보표 줄 수는 보존하지 못했습니다/)).toBeVisible()
  await expectUnchangedProject()
})

it.each(['alternate', 'cue'] as const)('shows original staff usage for %s', async kind => {
  const { report, revealDetails, expectUnchangedProject } = await openWarningReport(
    'staff-usage.musicxml', createStaffUsageFixture(kind))
  const message = report.getByText(/보표의 대체·큐·편집 용도는 보존하지 못했습니다/)
  expect(message).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('보표 용도 설정 손실')
  const item = revealDetails(message, `${staffPath}.staff-type`)
  expect(item.getByText(/Unrepresented staff usage /)).toHaveTextContent('"staffNumber":"2"')
  await expectUnchangedProject()
})

it.each(['hidden-second', 'hidden-spacing'] as const)('shows original staff visibility for %s', async kind => {
  const { report, revealDetails, expectUnchangedProject } = await openWarningReport(
    'staff-visibility.musicxml', createStaffVisibilityFixture(kind))
  const message = report.getByText(/숨김으로 지정된 보표의 표시 설정은 보존하지 못했습니다/)
  expect(message).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('보표 숨김 설정 손실')
  const item = revealDetails(message, `${staffPath}.@print-object`)
  expect(item.getByText(/Unrepresented staff visibility /)).toHaveTextContent('"staffNumber":"2"')
  await expectUnchangedProject()
})

it('distinguishes retained staff words from lost bold styling', async () => {
  const { report, revealDetails, expectUnchangedProject } = await openWarningReport(
    'staff-weight.musicxml', createStaffTextWeightFixture())
  const message = report.getByText(/보표 글자의 굵게 서식은 보존하지 못했습니다/)
  expect(message).toBeVisible()
  expect(report.getByText(/글자 내용은 유지됩니다/)).toBeVisible()
  const item = revealDetails(message, 'part[2].measure[2].direction[1].direction-type[1].words.@font-weight')
  expect(item.getByText(/Unrepresented staff text font-weight /)).toBeVisible()
  await expectUnchangedProject()
})
