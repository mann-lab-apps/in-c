import type { FocusEvent } from 'react'

const draftConfirmationPrompt = 'Enter로 값을 확정하거나 Escape로 취소한 뒤'
export const draftInputTargetGuidance = `${draftConfirmationPrompt} 입력 보표나 성부를 전환하세요.`
export const draftNoteInputGuidance = `${draftConfirmationPrompt} 음표 입력 모드를 전환하세요.`
export const draftScoreViewGuidance = `${draftConfirmationPrompt} 악보 보기나 대상 파트를 변경하세요.`
export const draftSelectGuidance = `${draftConfirmationPrompt} 악보를 선택하세요.`
export const draftTempoPointGuidance = `${draftConfirmationPrompt} 빠르기 위치를 선택하세요.`
export const draftSaveGuidance = `${draftConfirmationPrompt} 저장하세요.`
export const draftHistoryGuidance = `${draftConfirmationPrompt} 실행 취소 또는 다시 실행을 시도하세요.`
export const draftCopyGuidance = `${draftConfirmationPrompt} 선택한 표기를 복사하세요.`
export const draftDeleteGuidance = `${draftConfirmationPrompt} 선택한 표기를 지우세요.`
export const draftStructureGuidance = `${draftConfirmationPrompt} 악보 구조를 변경하세요.`

export function isDocumentSaveShortcut(event: {
  ctrlKey: boolean; metaKey: boolean; altKey: boolean; code: string
}): boolean {
  return (event.ctrlKey || event.metaKey) && !event.altKey && event.code === 'KeyS'
}

// Losing window focus fires focusout but leaves the input active. A real
// field change (including input.blur()) must still run the normal commit.
export function isWindowDeactivation(event: FocusEvent<HTMLElement>): boolean {
  const doc = event.currentTarget.ownerDocument
  return event.relatedTarget === null && !doc.hasFocus() && doc.activeElement === event.target
}
