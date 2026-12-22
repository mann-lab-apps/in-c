import { fireEvent } from '@testing-library/react'
import { expect, vi } from 'vitest'

// Chromium emits focusout but retains the active element when the window loses focus.
export function deactivateWindow(field: HTMLElement) {
  const doc = field.ownerDocument
  expect(doc.activeElement).toBe(field)
  const focus = vi.spyOn(doc, 'hasFocus').mockReturnValue(false)
  try {
    fireEvent.focusOut(field, { relatedTarget: null })
  } finally {
    focus.mockRestore()
  }
}
