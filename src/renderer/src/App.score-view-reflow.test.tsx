// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'

registerAppTestHooks()
it.each(['footer', 'surface', 'tempo-footer', 'tempo-surface', 'manual', 'newer-focus', 'footer-wheel', 'footer-zero-wheel'] as const)('keeps view-field reflow ownership: %s', async kind => {
  const originalObserver = globalThis.ResizeObserver
  const observers = new Set<{ callback: ResizeObserverCallback; targets: Set<Element> }>()
  vi.stubGlobal('ResizeObserver', class {
    targets = new Set<Element>()
    constructor(readonly callback: ResizeObserverCallback) { observers.add(this) }
    observe(target: Element) { this.targets.add(target) }
    unobserve(target: Element) { this.targets.delete(target) }
    disconnect() { observers.delete(this); this.targets.clear() }
  })
  const frames = new Map<number, FrameRequestCallback>(); let next = 0
  const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { frames.set(++next, cb); return next })
  const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id) })
  const scroll = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
  const flush = () => act(() => { const batch = [...frames.values()]; frames.clear(); batch.forEach(cb => cb(0)) })
  try {
    window.history.replaceState({}, '', '/?fixture=release-test')
    const { App } = await import('./App'); render(<App />)
    const tempo = kind.startsWith('tempo-')
    fireEvent.click(screen.getByRole('button', { name: tempo ? '형식' : '보기' }))
    fireEvent.click(screen.getByRole('menuitem', { name: tempo ? '악보 설정' : '총보·파트보 보기' }))
    const target = tempo
      ? screen.getByRole<HTMLInputElement>('checkbox', { name: '앞꾸밈음 발음' })
      : screen.getByRole<HTMLButtonElement>('combobox', { name: '악보 보기' })
    let top = 300
    target.scrollIntoView = vi.fn()
    vi.spyOn(target, 'getBoundingClientRect').mockImplementation(() => new DOMRect(20, top, 240, 60))
    for (const label of target.labels ?? []) vi.spyOn(label, 'getBoundingClientRect').mockImplementation(() => new DOMRect(20, top - 30, 240, 20))
    const footer = document.querySelector('main > .studio-status')!
    vi.spyOn(footer, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 600, 960, 150))
    act(() => target.focus()); flush(); flush(); frames.clear()
    vi.mocked(target.scrollIntoView).mockClear(); scroll.mockClear()
    const source = structuredClone(playbackMockState.lastScore!)
    const preview = screen.getByTestId('notation-preview'), selected = preview.getAttribute('data-selected-event-id')
    if (kind === 'manual') fireEvent.wheel(document.documentElement, { deltaY: -400 })
    const other = screen.getByRole('button', { name: '악보로 이동' })
    if (kind === 'newer-focus') act(() => other.focus())
    top = 850
    const surface = kind.endsWith('surface') ? target.closest('.studio-score-view, .studio-tempo-tools')! : footer
    act(() => { for (const observer of observers) if (observer.targets.has(surface)) observer.callback([], observer as unknown as ResizeObserver) })
    // Exercise manual intent after reflow has queued its reveal, before that RAF runs.
    if (kind === 'footer-wheel' || kind === 'footer-zero-wheel') {
      expect(frames.size).toBeGreaterThan(0)
      fireEvent.wheel(footer, { deltaX: 0, deltaY: kind === 'footer-wheel' ? -400 : 0 })
    }
    flush()
    if (kind === 'manual' || kind === 'newer-focus' || kind === 'footer-wheel') {
      expect(target.scrollIntoView).not.toHaveBeenCalled(); expect(scroll).not.toHaveBeenCalled()
    } else {
      expect(target.scrollIntoView).toHaveBeenCalledOnce()
      expect(scroll.mock.calls.some(([, y]) => typeof y === 'number' && y >= 300)).toBe(true)
    }
    expect(kind === 'newer-focus' ? other : target).toHaveFocus()
    expect(playbackMockState.lastScore).toEqual(source)
    expect(preview.getAttribute('data-selected-event-id')).toBe(selected)
    expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
    expect(window.inC.project.save).not.toHaveBeenCalled()
  } finally {
    cleanup(); raf.mockRestore(); cancel.mockRestore(); scroll.mockRestore(); vi.stubGlobal('ResizeObserver', originalObserver)
  }
})

it.each([
  ['checkbox', '앞꾸밈음 발음'],
  ['combobox', '전역 스윙 재생'],
  ['slider', /^빠르기 /]
] as const)('reveals the global tempo %s and its label above the status bar', async (role, name) => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const { App } = await import('./App')
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: '형식' }))
  fireEvent.click(screen.getByRole('menuitem', { name: '악보 설정' }))
  const target = screen.getByRole<HTMLInputElement | HTMLButtonElement>(role, { name })
  const scroll = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
  try {
    target.scrollIntoView = vi.fn()
    vi.spyOn(target, 'getBoundingClientRect').mockReturnValue(new DOMRect(28, 747, 20, 20))
    const label = target.labels![0]
    if (role === 'checkbox') {
      const hint = screen.getByText(/일반 단음 앞의 꾸밈음/)
      expect(target).toHaveAccessibleDescription(hint.textContent!)
      vi.spyOn(hint, 'getBoundingClientRect').mockReturnValue(new DOMRect(24, 788, 430, 24))
    }
    vi.spyOn(label, 'getBoundingClientRect').mockReturnValue(new DOMRect(24, 741, 300, 42))
    vi.spyOn(document.querySelector('main > .studio-status')!, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 741, 1280, 59))
    act(() => target.focus())
    await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)) })
    expect(target).toHaveFocus()
    expect(scroll.mock.calls.some(([, y]) => typeof y === 'number' && y >= (role === 'checkbox' ? 71 : 42))).toBe(true)
    expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
  } finally {
    cleanup()
    scroll.mockRestore()
  }
})
