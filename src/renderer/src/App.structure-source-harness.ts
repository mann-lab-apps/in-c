import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect } from 'vitest'
import type { Score } from '../../score-core'
import { openStudioWorkspace, playbackMockState } from './App.test-harness'

export function deleteActivePart() {
  openStudioWorkspace('악보')
  const parts = document.querySelector<HTMLElement>('[role="group"][aria-label="파트 구성"]')!
  fireEvent.click(within(parts).getByRole('button', { name: '파트 삭제' }))
}

export async function changePartsDuringCopy(source: Score, action: 'deleted' | 'undo-restored') {
  deleteActivePart()
  await waitFor(() => expect(playbackMockState.lastScore?.parts).toHaveLength(source.parts.length - 1))
  if (action === 'undo-restored') {
    const menu = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
    fireEvent.click(menu.getByRole('button', { name: '편집' }))
    fireEvent.click(menu.getByRole('menuitem', { name: '실행 취소' }))
    await waitFor(() => expect(playbackMockState.lastScore).toEqual(source))
  }
  return structuredClone(playbackMockState.lastScore!)
}
