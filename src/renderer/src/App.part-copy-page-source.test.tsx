// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { checkLayoutHistory, partCopyCases, startPartCopy } from './App.copy-source-harness'
import { chooseOutputView } from './App.output-controls-harness'
import { pdfMarginInput } from './App.page-setup-harness'
import { openStudioWorkspace, registerAppTestHooks } from './App.test-harness'

const cases = partCopyCases(['changed', 'undo', 'return', 'neighbor', 'scale'])

function editMargin(value: number) {
  openStudioWorkspace('내보내기')
  const field = pdfMarginInput()
  field.focus()
  fireEvent.change(field, { target: { value: String(value) } })
  fireEvent.keyDown(field, { key: 'Enter', code: 'Enter' })
  fireEvent.blur(field)
}

describe('Independent part page settings and exported snapshot', () => {
  registerAppTestHooks()
  it.each(cases)('export.part-copy-page $channel $scenario preserves physical page settings and current native metadata', async ({ channel, scenario }) => {
    const { first, second, initial, finishAndSave, writeFixtures } =
      await startPartCopy(channel, 'page')
    if (scenario === 'neighbor') {
      openStudioWorkspace('악보')
      chooseOutputView('파트보 선택', second)
      editMargin(12)
      openStudioWorkspace('악보')
      chooseOutputView('파트보 선택', first)
    } else if (scenario === 'scale') {
      fireEvent.change(screen.getByRole('slider', { name: 'PDF 보표 크기 100%' }), { target: { value: '90' } })
    } else {
      editMargin(12)
      if (scenario === 'undo') fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
      if (scenario === 'return') editMargin(8)
    }
    const changed = scenario === 'changed'
    const shouldWarn = channel !== 'midi' && changed
    const saved = await finishAndSave(shouldWarn)
    const firstLayout = saved.partLayouts.find(p => p.partId === first)!
    const expectedMargin = scenario === 'changed' ? 12 : 8
    expect(firstLayout.layout.pageSetup?.pageMarginMm).toBe(expectedMargin)
    expect(firstLayout.layout.pageSetup?.staffSizePercent).toBe(scenario === 'scale' ? 90 : 100)
    expect(saved.partLayouts.find(p => p.partId === second)!.layout.pageSetup?.pageMarginMm).toBe(scenario === 'neighbor' ? 12 : 11)
    expect(saved.partLayouts.map(p => p.title)).toEqual(initial.partLayouts.map(p => p.title))
    if (changed) await checkLayoutHistory(initial, saved)
    writeFixtures(process.env.DDIRORI_PART_COPY_PAGE_QA_DIR, saved, scenario, { expectedMargin, shouldWarn })
  }, 15_000)
})
