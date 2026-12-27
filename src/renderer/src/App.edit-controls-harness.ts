import { screen, within } from '@testing-library/react'
import { expect } from 'vitest'

// These non-form elements have their own aria-label, including when the dock is hidden.
// Keep label associations on form controls and all absence checks in Testing Library.
type EditorLabel = '다음 입력 설정' | '고정 팔레트' | '속성 도크' | '선택 표기 ID'
  | '확대율 상태' | '점 개수' | '음표 편집 대상' | '악보 페이지'
  | '파일 작업' | '내보내기 작업' | '파트 믹서' | '작업과 선택 상태' | '다음 입력' | '입력 위치'

export function editorLabel(name: EditorLabel) {
  const matches = document.body.querySelectorAll<HTMLElement>(`[aria-label="${name}"]`)
  expect(matches, name).toHaveLength(1)
  return matches[0]!
}

export function previewButton(name: string) {
  return within(screen.getByTestId('notation-preview')).getByRole('button', { name })
}

export function menuButton(name: string) {
  return within(screen.getByRole('navigation', { name: '앱 메뉴' })).getByRole('button', { name })
}

function regionButton(region: string, name: string | RegExp) {
  return within(screen.getByRole('region', { name: region })).getByRole('button', { name })
}

export function menuItem(name: string | RegExp) {
  return within(screen.getByRole('navigation', { name: '앱 메뉴' })).getByRole('menuitem', { name })
}

export function spanPropertyButton(name: string) {
  return regionButton('범위 표기 속성', name)
}

export function rangeButton(name: string) {
  return regionButton('범위 기호', name)
}

export function noteToolButton(name: string | RegExp) {
  return regionButton('음표 입력 도구', name)
}

export function workspaceButton(name: string) {
  return regionButton('작업 영역 도구', name)
}

export function dockButton(dock: '속성' | '팔레트', name: string) {
  const panel = screen.getByRole('complementary', { name: dock === '속성' ? '속성 도크' : '고정 팔레트' })
  return within(panel).getByRole('button', { name })
}

export function structureButton(name: string) {
  return regionButton('파트와 보표 구성', name)
}
