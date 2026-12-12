// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { registerAppTestHooks } from './App.test-harness'

registerAppTestHooks()

it.each(['retry input', 'keep newer focus'] as const)(
  'studio.new-score moves focus to the committed editor and can %s',
  async focus => {
    const frames = new Map<number, FrameRequestCallback>()
    let sequence = 0
    const request = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
      frames.set(++sequence, callback)
      return sequence
    })
    const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id) })
    const runFrame = () => {
      const pending = [...frames.values()]
      frames.clear()
      pending.forEach(callback => callback(0))
    }
    try {
      const { App } = await import('./App')
      render(<App />)
      await act(async () => {})
      fireEvent.click(screen.getByRole('button', { name: '새 악보 만들기' }))
      const submit = within(screen.getByRole('dialog', { name: '새 악보 만들기' })).getByRole('button', { name: '만들기' })
      act(() => {
        fireEvent.click(submit)
        // A frame can fire while React still has the document swap queued.
        expect(screen.queryByTestId('notation-preview')).not.toBeInTheDocument()
        runFrame()
      })
      const input = screen.getByRole('button', { name: '음표 입력 전환, 단축키 N' })
      const newer = screen.getByRole('button', { name: '악보 정보' })
      if (focus === 'keep newer focus') newer.focus()
      act(() => runFrame())
      expect(focus === 'retry input' ? input : newer).toHaveFocus()
    } finally {
      request.mockRestore()
      cancel.mockRestore()
    }
  }
)
