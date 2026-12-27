// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { createRehearsalComponentsFixture } from '../../testing/rehearsal-components-fixture'
import { createWordsColorFixture } from '../../testing/words-color-fixture'
import { createWordsComponentsFixture } from '../../testing/words-components-fixture'
import { createWordsFontFixture } from '../../testing/words-font-fixture'
import { registerAppTestHooks } from './App.test-harness'
import { openWarningReport } from './App.warning-harness'

registerAppTestHooks()

it('explains lost text color and preserves the Native round trip', async () => {
  const { report, revealDetails, expectUnchangedProject } = await openWarningReport(
    'color.musicxml', createWordsColorFixture('staff'))
  const message = report.getByText(/글자의 지정 색은 보존하지 못했습니다/)
  expect(message).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('글자의 지정 색 손실')
  revealDetails(message, /^Unrepresented words color /)
  await expectUnchangedProject('color.chromatics')
})

it('explains lost font family and size and opens only the requested details', async () => {
  const { report, revealDetails, expectUnchangedProject } = await openWarningReport(
    'font.musicxml', createWordsFontFixture('staff'))
  const message = report.getByText(/글자의 지정 글꼴은 보존하지 못했습니다/)
  expect(message).toBeVisible()
  expect(report.getByText(/글자의 지정 크기는 보존하지 못했습니다/)).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('글꼴·크기 서식 손실')
  revealDetails(message, /^Unrepresented words font-family /)
  expect(report.getByText(/^Unrepresented words font-size /)).not.toBeVisible()
  await expectUnchangedProject('font.chromatics')
})

it.each(['styled', 'multiple'] as const)('keeps the original chord for %s word components', async kind => {
  const { report, revealDetails, expectUnchangedProject } = await openWarningReport(
    'words-components.musicxml', createWordsComponentsFixture(kind))
  const messages = report.getAllByText(/여러 조각으로 작성된 글자는 현재 악보에 보존하지 못했습니다/)
  expect(messages).toHaveLength(kind === 'multiple' ? 3 : 1)
  const owner = kind === 'multiple' ? 'part[1].measure[3]' : 'part[2].measure[2]'
  const item = revealDetails(messages[0], `${owner}.direction[1].direction-type[1].words`)
  expect(item.getByText(/Unrepresented words components /)).toBeVisible()
  await expectUnchangedProject()
})

it.each(['styled', 'multiple'] as const)('explains %s rehearsal components without editing', async kind => {
  const { report, revealDetails, expectUnchangedProject } = await openWarningReport(
    'rehearsal-components.musicxml', createRehearsalComponentsFixture(kind))
  const messages = report.getAllByText(/여러 조각으로 작성된 연습표 글자는 현재 악보에 보존하지 못했습니다/)
  expect(messages).toHaveLength(kind === 'multiple' ? 3 : 1)
  const measure = kind === 'multiple' ? 3 : 2
  const item = revealDetails(messages[0], `part[1].measure[${measure}].direction[1].direction-type[1].rehearsal`)
  expect(item.getByText(/Unrepresented rehearsal components /)).toBeVisible()
  await expectUnchangedProject()
})
