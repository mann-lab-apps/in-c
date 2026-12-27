import { screen, within } from '@testing-library/react'
import { expect } from 'vitest'

// The canvas is labelled directly. Avoid scanning every label in the editor on each key.
export function getScoreCanvas() {
  const canvases = document.querySelectorAll<HTMLElement>('[aria-label="악보 캔버스"]')
  expect(canvases).toHaveLength(1)
  return canvases[0]!
}

export function exportAction(name: string) {
  const tools = screen.getByRole('region', { name: '내보내기 작업' })
  return within(tools).getByRole('button', { name })
}

export function scoreTitleInput() {
  return screen.getByRole('textbox', { name: '악보 제목' })
}
