import { useLayoutEffect, useRef } from 'react'
import { Input } from '@ddirori/ui'
import { isDocumentSaveShortcut } from '../editor/draft-save'
import { useDocumentDraftSaveGuard } from '../editor/document-drafts'
import type { LyricEditorAnchor, LyricEditorRestore } from './lyric-editor-state'
import { readSvgShapeInk, readSvgTextInk } from './staff-ink-spacing'
import '../studio-inline-lyric-input.css'

export interface InlineLyricEditor extends LyricEditorAnchor {
  syllabic: 'single' | 'begin' | 'middle' | 'end'
  extend?: boolean
  onCommit: (
    text: string,
    options?: {
      syllabic?: 'single' | 'begin' | 'middle' | 'end'
      extend?: boolean
      moveNext?: boolean
    }
  ) => void
  onMoveVerse: (direction: 1 | -1) => void
  onCancel?: () => void
  onSaveBlocked?: () => void
}

const lyricClearance = 3

function lyricInputRoom(center: number, startTop: number, height: number, minimumWidth: number,
  ink: readonly { box: DOMRect; selected: boolean }[], scoreEdges: { left: number; right: number }) {
  let top = startTop
  // Keep the field on the lyric line when it fits. In dense or multi-verse
  // notation, look below the glyphs that block even the minimum-size field.
  for (;;) {
    let width = Infinity
    let nextTop = top
    let { left, right } = scoreEdges
    for (const { box, selected } of ink) {
      if (selected && top === startTop) continue
      if (top + height + lyricClearance <= box.top || top - lyricClearance >= box.bottom) continue
      const room = 2 * (Math.max(box.left - center, center - box.right) - lyricClearance)
      width = Math.min(width, room)
      if (room < minimumWidth) nextTop = Math.max(nextTop, box.bottom + lyricClearance)
      if (box.right <= center) left = Math.max(left, box.right + lyricClearance)
      if (box.left >= center) right = Math.min(right, box.left - lyricClearance)
    }
    if (nextTop === top) return { top, width: Math.min(width, right - left), left, right }
    top = nextTop
  }
}

// React owns the public control; the existing notation renderer owns its anchor.
export function StudioInlineLyricInput({ editor, restore, foreignObject, x, y, theme }: {
  editor: InlineLyricEditor; restore: LyricEditorRestore
  foreignObject: SVGForeignObjectElement; x: number; y: number; theme: 'light' | 'dark'
}) {
  const root = useRef<HTMLDivElement>(null)
  const composing = useRef(false)
  const trackDraft = useDocumentDraftSaveGuard({
    workspace: 'document',
    hasPendingValue: input => input.dataset.editorReplacing !== 'true' &&
      (composing.current || input.value.trim() !== editor.value.trim()),
    isComposing: () => composing.current,
    onBlocked: () => editor.onSaveBlocked?.()
  })
  useLayoutEffect(() => {
    const node = root.current
    const svg = foreignObject.ownerSVGElement
    if (!node || !svg) return
    const selectedVerse = String(editor.number)
    const ownLyric = (element: SVGElement) =>
      element.dataset.eventId === editor.eventId && element.dataset.lyricNumber === selectedVerse
    const texts = [...svg.querySelectorAll<SVGTextElement>('.notation-lyric')]
    const hits = [...svg.querySelectorAll<SVGRectElement>('.notation-lyric-hit')]
    const lowerMarks = [...svg.querySelectorAll<SVGGraphicsElement>(
      'text[data-annotation-lane^="lower-"], .notation-hairpin > line'
    )]
    const key = (element: SVGElement) => JSON.stringify([element.dataset.eventId, element.dataset.lyricNumber])
    const hitByLyric = new Map(hits.map(hit => [key(hit), hit]))
    const ownInk = [...texts, ...hits].filter(ownLyric)
    let scale = 1
    let height = 0
    let left = -Infinity
    let right = Infinity
    const positionInput = () => {
      const width = node.getBoundingClientRect().width / scale
      const start = Math.max(left, Math.min(x - width / 2, right - width))
      foreignObject.setAttribute('x', String(start))
      foreignObject.setAttribute('width', String(width))
    }
    const place = () => {
      const input = node.querySelector('input')
      if (!input) return
      const matrix = svg.getScreenCTM?.()
      scale = Math.max(0.01, Math.hypot(matrix?.a ?? 1, matrix?.b ?? 0))
      // Measure and position the input in screen pixels so score zoom keeps its hit target.
      node.style.transform = `scale(${1 / scale})`
      height = node.getBoundingClientRect().height
      const minimumWidth = parseFloat(getComputedStyle(input).minWidth) || 32
      const originX = matrix?.e ?? 0
      const anchor = originX + x * scale
      const svgBox = svg.getBoundingClientRect()
      const scoreEdges = svgBox.width >= minimumWidth + 2 * lyricClearance
        ? { left: svgBox.left + lyricClearance, right: svgBox.right - lyricClearance }
        : { left: -Infinity, right: Infinity }
      const center = Math.max(scoreEdges.left + minimumWidth / 2, Math.min(anchor, scoreEdges.right - minimumWidth / 2))
      const baseline = (matrix?.f ?? 0) + y * scale
      const startTop = baseline - height / 2 - 5
      const lyrics = texts.flatMap(text => {
        const box = (hitByLyric.get(key(text)) ?? text).getBoundingClientRect()
        return box.width > 0 && box.height > 0 ? [{ box, selected: ownLyric(text) }] : []
      })
      let room = lyricInputRoom(center, startTop, height, minimumWidth, lyrics, scoreEdges)
      if (room.top !== startTop && document.fonts && matrix) {
        const context = document.createElement('canvas').getContext('2d')
        const markings = lowerMarks.flatMap(mark => {
          const ink = mark instanceof SVGTextElement && context ? readSvgTextInk(mark, context) : readSvgShapeInk(mark)
          return ink ? [{
            box: new DOMRect(matrix.e + ink.x * scale, matrix.f + ink.y * scale, ink.width * scale, ink.height * scale),
            selected: false
          }] : []
        })
        room = lyricInputRoom(center, startTop, height, minimumWidth, [...lyrics, ...markings], scoreEdges)
      }
      left = (room.left - originX) / scale
      right = (room.right - originX) / scale
      if (Number.isFinite(room.width)) node.style.setProperty('--studio-lyric-input-room', `${room.width}px`)
      else node.style.removeProperty('--studio-lyric-input-room')
      for (const ink of ownInk) ink.toggleAttribute('data-inline-lyric-replaced', room.top === startTop)
      foreignObject.setAttribute('y', String(y + (room.top - baseline) / scale))
      foreignObject.setAttribute('height', String(height / scale))
      positionInput()
    }
    place()
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(entries => {
      if (entries.some(entry => entry.target === svg) || node.getBoundingClientRect().height !== height) place()
      else positionInput()
    })
    observer?.observe(node)
    observer?.observe(svg)
    window.addEventListener('resize', place)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', place)
      for (const ink of ownInk) ink.removeAttribute('data-inline-lyric-replaced')
    }
  }, [foreignObject, x, y, editor.eventId, editor.number])
  useLayoutEffect(() => {
    const input = root.current?.querySelector('input')
    if (!input) return
    Object.assign(input.dataset, { eventId: editor.eventId, lyricNumber: String(editor.number),
      documentKey: String(editor.documentKey ?? ''), focusRequest: String(editor.focusRequest ?? 0), sourceValue: editor.value })
    delete input.dataset.editorReplacing
    trackDraft(input)
    let commitAfterComposition = false, suppressNextBlur = false
    let imeCommand: KeyboardEvent | undefined
    let compositionEndedAt: number | undefined
    const stop = (event: Event) => { event.stopPropagation(); event.stopImmediatePropagation() }
    const commit = (options?: Parameters<InlineLyricEditor['onCommit']>[1]) => {
      if (input.dataset.editorReplacing === 'true') return
      editor.onCommit(input.value, { syllabic: editor.syllabic, extend: editor.extend, ...options })
    }
    const listeners: [string, EventListener][] = []
    const bind = (type: string, handler: EventListener) => { input.addEventListener(type, handler); listeners.push([type, handler]) }
    bind('beforeinput', stop); bind('input', stop)
    bind('compositionstart', event => {
      stop(event); composing.current = true; input.dataset.editorComposing = 'true'
      imeCommand = undefined
      compositionEndedAt = undefined
    })
    bind('compositionend', event => {
      stop(event); composing.current = false; input.dataset.editorComposing = 'false'
      compositionEndedAt = event.timeStamp
      if (commitAfterComposition) { commitAfterComposition = false; commit() }
    })
    bind('blur', () => {
      if (input.dataset.editorReplacing === 'true') return
      if (suppressNextBlur) { suppressNextBlur = false; return }
      if (composing.current) { commitAfterComposition = true; return }
      commit()
    })
    bind('keydown', event => {
      const key = event as KeyboardEvent
      const composingKey = key.isComposing || composing.current || key.key === 'Process' || key.keyCode === 229
      if (!composingKey && isDocumentSaveShortcut(key)) return
      stop(event)
      if (composingKey) {
        const commandCode = key.code === 'Enter' || key.code === 'NumpadEnter' || key.code === 'Escape'
        // Microsoft IME can report a Process key with no physical code.
        const anonymousImeKey = composing.current && key.key === 'Process' && key.keyCode === 229 && !key.code
        imeCommand = commandCode || anonymousImeKey ? key : undefined
        return
      }
      // The IME can deliver the same press after compositionend. Its timestamp
      // either matches the first delivery or still falls within the composition.
      const replayedImeCommand = imeCommand !== undefined && imeCommand.code === key.code &&
        (key.key === 'Enter' || key.key === 'Escape') &&
        ((imeCommand.code !== '' && imeCommand.timeStamp === key.timeStamp) || (
          compositionEndedAt !== undefined &&
          key.timeStamp >= imeCommand.timeStamp && key.timeStamp <= compositionEndedAt
        ))
      imeCommand = undefined
      if (replayedImeCommand) {
        key.preventDefault()
        return
      }
      if (key.key === 'ArrowUp' || key.key === 'ArrowDown') {
        key.preventDefault(); commit(); editor.onMoveVerse(key.key === 'ArrowDown' ? 1 : -1)
      } else if (key.key === 'Enter') { key.preventDefault(); commit({ moveNext: true }) }
      else if (key.key === '_') { key.preventDefault(); commit({ syllabic: 'single', extend: true, moveNext: true }) }
      else if (key.key === 'Escape') {
        key.preventDefault()
        const restoreScoreFocus = document.activeElement === input
        input.value = editor.value
        suppressNextBlur = restoreScoreFocus
        input.blur()
        editor.onCancel?.()
        if (restoreScoreFocus) foreignObject.closest<HTMLElement>('.score-canvas')?.focus({ preventScroll: true })
      }
    })
    if (restore.focus) {
      input.focus()
      if (restore.draft) input.setSelectionRange(restore.draft.start ?? input.value.length,
        restore.draft.end ?? input.value.length, restore.draft.direction ?? 'none')
    }
    return () => {
      input.dataset.editorReplacing = 'true'
      for (const [type, handler] of listeners) input.removeEventListener(type, handler)
    }
  }, [editor, restore, foreignObject, trackDraft])
  return <div className="studio-inline-lyric-editor ddirori" data-theme={theme} data-density="compact" ref={root}>
    <Input key={`${editor.documentKey}:${editor.eventId}:${editor.number}:${editor.value}`} label="선택 음표 가사" aria-label="선택 음표 가사" labelVisibility="sr-only"
      defaultValue={restore.draft?.value ?? editor.value} maxLength={48} placeholder="가사" type="text" />
  </div>
}
