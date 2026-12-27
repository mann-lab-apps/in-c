// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { createPartGroupFixture } from '../../testing/part-group-fixture'
import {
  createFormalPartNameStyleFixture,
  createPartNameDisplayFixture,
  createSystemPartNameDisplayFixture
} from '../../testing/part-name-display-fixture'
import { createPartSymbolFixture } from '../../testing/part-symbol-fixture'
import { registerAppTestHooks } from './App.test-harness'
import { openWarningReport } from './App.warning-harness'

registerAppTestHooks()

async function verifyPartName(fileName: string, xml: string, path: string) {
  const { report, revealDetails, expectUnchangedProject } = await openWarningReport(fileName, xml)
  const message = report.getByText(/별도로 지정된 파트 이름·약칭의 표시 설정은 보존하지 못했습니다/)
  expect(message).toBeVisible()
  expect(revealDetails(message, path).getByText(/Unrepresented part name display /)).toBeVisible()
  await expectUnchangedProject()
}

it.each(['nameStyled', 'abbreviationHiddenEmpty'] as const)('shows part-list display loss for %s', async kind => {
  const field = kind === 'nameStyled' ? 'part-name-display' : 'part-abbreviation-display'
  await verifyPartName('part-display.musicxml', createPartNameDisplayFixture(kind), `part-list.score-part[1].${field}`)
})

it.each(['namePosition', 'abbreviationHidden'] as const)('shows formal label style loss for %s', async kind => {
  const field = kind === 'namePosition' ? 'part-name' : 'part-abbreviation'
  await verifyPartName('part-display.musicxml', createFormalPartNameStyleFixture(kind), `part-list.score-part[1].${field}`)
})

it.each(['nameStyled', 'abbreviationHiddenEmpty'] as const)('shows system display loss for %s', async kind => {
  const field = kind === 'nameStyled' ? 'part-name-display' : 'part-abbreviation-display'
  await verifyPartName('system-part-display.musicxml', createSystemPartNameDisplayFixture(kind),
    `part[1].measure[10].print[1].${field}`)
})

it.each(['named', 'nested'] as const)('explains %s part groups without promising restored brackets', async kind => {
  const { report, revealDetails, expectUnchangedProject } = await openWarningReport(
    'part-group.musicxml', createPartGroupFixture(kind))
  const messages = report.getAllByText(/원본 파트 묶음 지정은 보존하지 못했습니다/)
  expect(messages).toHaveLength(kind === 'nested' ? 2 : 1)
  const item = revealDetails(messages[0], 'part-list.part-group[1]')
  expect(item.getByText(/Unrepresented part-group /)).toBeVisible()
  await expectUnchangedProject()
})

it.each(['none', 'partial'] as const)('explains %s multistaff symbol loss', async kind => {
  const { report, revealDetails, expectUnchangedProject } = await openWarningReport(
    'part-symbol.musicxml', createPartSymbolFixture(kind))
  const message = report.getByText(/다중 보표의 원본 묶음 모양·범위는 보존하지 못했습니다/)
  expect(message).toBeVisible()
  const item = revealDetails(message, 'part[1].measure[1].attributes[1].part-symbol')
  expect(item.getByText(/Unrepresented part-symbol /)).toBeVisible()
  await expectUnchangedProject()
})
