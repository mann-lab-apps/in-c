// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { checkLayoutHistory, partCopyCases, startPartCopy } from './App.copy-source-harness'
import { chooseOutputView } from './App.output-controls-harness'
import { registerAppTestHooks } from './App.test-harness'

const cases = partCopyCases(['changed', 'clear', 'undo', 'neighbor', 'equal-fallback'])

function editPartTitle(value: string) {
  const metadata = within(document.querySelector<HTMLElement>('.studio-metadata-actions')!)
  fireEvent.click(metadata.getByRole('button', { name: '악보 정보' }))
  fireEvent.click(metadata.getByRole('button', { name: '파트보 제목 편집' }))
  const header = within(document.querySelector<HTMLElement>('[aria-label="파트보 제목"]')!)
  const field = header.getByRole('textbox', { name: '파트보 제목 입력' })
  fireEvent.change(field, { target: { value } })
  fireEvent.keyDown(field, { key: 'Enter' })
  fireEvent.blur(field)
}

describe('Independent part title and exported snapshot', () => {
  registerAppTestHooks()
  it.each(cases)('export.part-copy-title $channel $scenario preserves effective title and current native metadata', async ({ channel, scenario }) => {
    const { first, second, initial, originalXmlTitle, finishAndSave, writeFixtures } =
      await startPartCopy(channel, scenario === 'equal-fallback' ? 'fallback' : 'title')
    if (scenario === 'neighbor') {
      chooseOutputView('파트보 선택', second)
      editPartTitle('Changed neighbor title')
      chooseOutputView('파트보 선택', first)
    } else {
      editPartTitle(scenario === 'clear' ? '' : scenario === 'equal-fallback' ? initial.score.title : 'Changed selected title')
      if (scenario === 'undo') fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
    }
    const changed = scenario === 'changed' || scenario === 'clear'
    const shouldWarn = channel !== 'midi' && changed
    const saved = await finishAndSave(shouldWarn)
    const expectedTitle = scenario === 'clear' ? undefined : scenario === 'equal-fallback' ? initial.score.title
      : scenario === 'changed' ? 'Changed selected title' : 'Original selected title'
    expect(saved.partLayouts.find(p => p.partId === first)!.title).toBe(expectedTitle)
    expect(saved.partLayouts.find(p => p.partId === second)!.title)
      .toBe(scenario === 'neighbor' ? 'Changed neighbor title' : 'Neighbor selected title')
    if (changed) await checkLayoutHistory(initial, saved)
    writeFixtures(process.env.DDIRORI_PART_COPY_TITLE_QA_DIR, saved, scenario, { originalXmlTitle, expectedTitle, shouldWarn })
  }, 15_000)
})
