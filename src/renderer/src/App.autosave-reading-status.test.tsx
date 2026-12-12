// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { registerAppTestHooks } from './App.test-harness'

registerAppTestHooks()

it.each(['summary', 'details', 'focused disclosure', 'moved focus', 'new failure'] as const)(
  'a successful autosave preserves the reader at the %s',
  async reader => {
    const write = vi.mocked(window.inC.autosave.write)
    const newFailure = reader === 'new failure'
    let finishRetry!: () => void
    write.mockRejectedValueOnce(new Error('Recovery disk unavailable'))
    write.mockImplementationOnce(() => new Promise((resolve, reject) => {
      finishRetry = newFailure
        ? () => reject(new Error('Latest recovery failure'))
        : () => resolve({ title: 'Recovered draft', updatedAt: '2026-12-05T00:00:00Z', version: 'test' })
    }))

    const { App } = await import('./App')
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: '새 악보 만들기' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: '새 악보 만들기' })).getByRole('button', { name: '만들기' }))
    fireEvent.click(await screen.findByRole('button', { name: '음표 입력 전환, 단축키 N' }))
    fireEvent.keyDown(window, { key: 'c', code: 'KeyC' })
    const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
    await waitFor(() => expect(status).toHaveTextContent('자동저장에 실패했습니다.'), { timeout: 3000 })
    fireEvent.keyDown(window, { key: 'd', code: 'KeyD' })
    await waitFor(() => expect(write).toHaveBeenCalledTimes(2), { timeout: 3000 })

    const group = screen.getByRole('group', { name: '자동저장 기술 정보' })
    const disclosure = within(group).getByRole('button', { name: '기술 정보' })
    const nextFocus = screen.getByRole('button', { name: '악보 정보' })
    const selection = window.getSelection()!
    if (reader === 'summary') {
      const active = document.activeElement as HTMLElement | null
      active?.blur()
      selection.selectAllChildren(status.querySelector('.studio-status__result')!)
    }
    if (reader === 'details' || newFailure) {
      fireEvent.click(disclosure)
      const active = document.activeElement as HTMLElement | null
      active?.blur()
      selection.selectAllChildren(within(group).getByText('Recovery disk unavailable'))
    }
    if (reader === 'focused disclosure') disclosure.focus()
    if (reader === 'moved focus') {
      disclosure.focus()
      nextFocus.focus()
    }
    const selected = selection.toString()
    const preview = screen.getByTestId('notation-preview')
    const pitches = preview.getAttribute('data-event-pitches')
    const previousEdits = status.textContent?.match(/\d+회 수정/)?.[0]

    await act(async () => finishRetry())

    if (reader === 'moved focus') {
      expect(nextFocus).toHaveFocus()
    } else {
      expect(status).toHaveTextContent(newFailure ? '자동저장에 다시 실패했습니다.' : '자동저장 복구본을 갱신했습니다.')
      expect(group).toBeInTheDocument()
      if (reader === 'focused disclosure') {
        expect(disclosure).toHaveFocus()
        fireEvent.keyDown(disclosure, { key: 'ArrowUp', code: 'ArrowUp' })
        await act(async () => nextFocus.focus())
      } else {
        expect(selected).not.toBe('')
        expect(selection.toString()).toBe(selected)
        fireEvent.keyDown(document.body, { key: 'Delete', code: 'Delete' })
        act(() => {
          selection.removeAllRanges()
          document.dispatchEvent(new Event('selectionchange'))
        })
      }
    }

    if (newFailure) {
      expect(status).toHaveTextContent('자동저장에 실패했습니다.')
      expect(status).not.toHaveTextContent('이전 오류 안내를 보고 있습니다.')
      fireEvent.click(within(group).getByRole('button', { name: '기술 정보' }))
      expect(within(group).getByText('Latest recovery failure')).toBeVisible()
    } else {
      expect(status).not.toHaveTextContent('자동저장에 실패했습니다.')
      expect(screen.queryByRole('group', { name: '자동저장 기술 정보' })).not.toBeInTheDocument()
    }
    expect(status).toHaveTextContent(previousEdits!)
    expect(preview.getAttribute('data-event-pitches')).toBe(pitches)
    expect(document.querySelector('.studio-document')).toHaveTextContent('저장하지 않은 변경')
  }
)

it('keeps a project save diagnostic readable when a pending autosave fails', async () => {
  let failAutosave!: () => void
  const write = vi.mocked(window.inC.autosave.write)
  write.mockImplementationOnce(() => new Promise((_resolve, reject) => {
    failAutosave = () => reject(new Error('Recovery directory unavailable'))
  }))
  vi.mocked(window.inC.project.save).mockRejectedValueOnce(new Error('Destination is a directory'))

  const { App } = await import('./App')
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: '새 악보 만들기' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: '새 악보 만들기' })).getByRole('button', { name: '만들기' }))
  fireEvent.click(await screen.findByRole('button', { name: '음표 입력 전환, 단축키 N' }))
  fireEvent.keyDown(window, { key: 'c', code: 'KeyC' })
  await waitFor(() => expect(write).toHaveBeenCalledTimes(1), { timeout: 3000 })
  const menu = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
  fireEvent.click(menu.getByRole('button', { name: '파일' }))
  fireEvent.click(menu.getByRole('menuitem', { name: '프로젝트 다른 이름으로 저장' }))
  const group = await screen.findByRole('group', { name: '프로젝트 저장 기술 정보' })
  fireEvent.click(within(group).getByRole('button', { name: '기술 정보' }))
  const active = document.activeElement as HTMLElement | null
  active?.blur()
  const selection = window.getSelection()!
  selection.selectAllChildren(within(group).getByText('Destination is a directory'))
  const preview = screen.getByTestId('notation-preview')
  const pitches = preview.getAttribute('data-event-pitches')

  await act(async () => failAutosave())
  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
  expect(status).toHaveTextContent('자동저장에 실패했습니다.')
  expect(group).toBeInTheDocument()
  expect(selection.toString()).toBe('Destination is a directory')
  fireEvent.keyDown(document.body, { key: 'Delete', code: 'Delete' })
  expect(preview.getAttribute('data-event-pitches')).toBe(pitches)
  expect(status).toHaveTextContent('1회 수정')

  act(() => {
    selection.removeAllRanges()
    document.dispatchEvent(new Event('selectionchange'))
  })
  expect(screen.queryByRole('group', { name: '프로젝트 저장 기술 정보' })).not.toBeInTheDocument()
  const current = screen.getByRole('group', { name: '자동저장 기술 정보' })
  fireEvent.click(within(current).getByRole('button', { name: '기술 정보' }))
  expect(within(current).getByText('Recovery directory unavailable')).toBeVisible()
})
