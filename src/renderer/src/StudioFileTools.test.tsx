// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { registerAppTestHooks } from './App.test-harness'
import { StudioFileTools } from './StudioFileTools'

describe('Studio file tools', () => {
  registerAppTestHooks()

  it('keeps the focused control and updates its description as deletion becomes unavailable', async () => {
    const clear = vi.fn()
    const reason = '선택한 쉼표를 같은 음가로 유지했습니다.'
    const tools = (disabled: boolean) => <StudioFileTools theme="light" fileActions={[]} filters={[]} editActions={[
      { id: 'clear', label: '선택 범위 지우기', icon: <span aria-hidden="true" />,
        action: clear, disabled, disabledReason: disabled ? reason : undefined }
    ]} />
    const { rerender } = render(tools(false))
    const button = screen.getByRole('button', { name: '선택 범위 지우기' })
    button.focus()
    fireEvent.click(button)
    expect(clear).toHaveBeenCalledOnce()

    rerender(tools(true))
    expect(screen.getByRole('button', { name: '선택 범위 지우기' })).toBe(button)
    expect(button).toHaveFocus()
    expect(button).toHaveAttribute('aria-disabled', 'true')
    await waitFor(() => expect(button).toHaveAccessibleDescription(reason))
    expect(screen.getByText(reason)).toBeVisible()
    fireEvent.click(button)
    expect(clear).toHaveBeenCalledOnce()

    rerender(tools(false))
    expect(button).toHaveFocus()
    expect(button).not.toHaveAttribute('aria-disabled')
    expect(screen.queryByText(reason)).toBeNull()
  })
})
