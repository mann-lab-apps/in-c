import { fireEvent, within } from '@testing-library/react'
import { expect } from 'vitest'
import { chooseScoreView, openStudioWorkspace } from './App.test-harness'

// Changing the view remounts the panel. Read it again for each selection.
export function chooseOutputView(name: '악보 보기' | '파트보 선택', value: string) {
  openStudioWorkspace('악보')
  const panel = document.querySelector<HTMLElement>('section[aria-label="총보와 파트보 보기"]')
  if (!panel) throw new Error('Missing score view panel')
  chooseScoreView(name, value, panel)
}

export function editOutputTitle(value: string) {
  const header = within(document.querySelector<HTMLElement>('.score-canvas .score-title')!)
  fireEvent.click(header.getByRole('button', { name: '악보 제목 수정' }))
  const title = header.getByRole('textbox', { name: '악보 제목' })
  expect(header.getByLabelText('악보 제목')).toBe(title)
  fireEvent.change(title, { target: { value } })
  fireEvent.keyDown(title, { key: 'Enter' })
}
