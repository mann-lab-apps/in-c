import { screen, within } from '@testing-library/react'
import { vi } from 'vitest'

export function paletteTransfer() {
  const values: Record<string, string> = {}
  return {
    values,
    effectAllowed: 'none',
    dropEffect: 'none',
    get types() { return Object.keys(values) },
    setData(type: string, value: string) { values[type] = value },
    getData(type: string) { return values[type] ?? '' }
  }
}

export function trackedTransfer() {
  const data = paletteTransfer()
  data.setData = vi.fn(data.setData)
  return data
}

export function paletteHint(name: string) {
  return within(screen.getByRole('complementary', { name: '고정 팔레트' })).getByLabelText(name)
}
