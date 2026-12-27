// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { checkLayoutHistory, partCopyCases, startPartCopy } from './App.copy-source-harness'
import { chooseOutputView } from './App.output-controls-harness'
import { openStudioWorkspace, registerAppTestHooks } from './App.test-harness'

const cases = partCopyCases(['system', 'page', 'undo', 'return', 'neighbor'])

function toggleBreak(kind: 'system' | 'page', remove = false) {
  openStudioWorkspace('악보')
  fireEvent.click(measureSelection().getAllByRole('button', { name: '2마디 선택' })[0])
  fireEvent.click(measureTools().getByRole('button', { name: `${kind === 'system' ? '시스템' : '페이지'} 나누기 ${remove ? '해제' : '추가'}` }))
}

const measureSelection = () => within(document.querySelector<HTMLElement>('[data-testid="notation-preview"]')!)
const measureTools = () => within(document.querySelector<HTMLElement>('.studio-measure-tools')!)

describe('Independent part breaks and exported snapshot', () => {
  registerAppTestHooks()
  it.each(cases)('export.part-copy-break $channel $scenario preserves actual print breaks and current native metadata', async ({ channel, scenario }) => {
    const { first, second, initial, finishAndSave, writeFixtures } =
      await startPartCopy(channel, 'page')
    const breakKind = scenario === 'page' ? 'page' : 'system'
    if (scenario === 'neighbor') {
      openStudioWorkspace('악보')
      chooseOutputView('파트보 선택', second)
      toggleBreak(breakKind)
      openStudioWorkspace('악보')
      chooseOutputView('파트보 선택', first)
    } else {
      toggleBreak(breakKind)
      if (scenario === 'undo') fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
      if (scenario === 'return') toggleBreak(breakKind, true)
    }
    const changed = scenario === 'system' || scenario === 'page'
    const shouldWarn = channel !== 'midi' && changed
    const saved = await finishAndSave(shouldWarn)
    const firstLayout = saved.partLayouts.find(p => p.partId === first)!
    const key = breakKind === 'system' ? 'systemBreakBeforeMeasureIds' : 'pageBreakBeforeMeasureIds'
    expect(firstLayout.layout[key] ?? []).toEqual(changed ? [initial.score.parts[0]!.staves[0]!.measures[1]!.id] : [])
    const neighbor = saved.partLayouts.find(p => p.partId === second)!
    expect(neighbor.layout[key] ?? []).toEqual(scenario === 'neighbor' ? [initial.score.parts[1]!.staves[0]!.measures[1]!.id] : [])
    expect(saved.partLayouts.map(p => p.title)).toEqual(initial.partLayouts.map(p => p.title))
    expect(saved.partLayouts.map(p => p.layout.pageSetup)).toEqual(initial.partLayouts.map(p => p.layout.pageSetup))
    if (changed) await checkLayoutHistory(initial, saved)
    writeFixtures(process.env.DDIRORI_PART_COPY_BREAK_QA_DIR, saved, scenario, { breakKind, shouldWarn })
  }, 15_000)
})
