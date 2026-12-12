import type { Articulation, BreathMark, Ornament, Score, VoiceAddress, VoiceEvent } from '../../../score-core'
import type { SpanReference } from './span-editing'
import { articulationTermOptions, breathMarkTermOptions, koreanMusicTerms, studioOrnamentOptions } from './korean-music-terms'

export type EventMark =
  | { kind: 'articulation'; articulation: Articulation; index: number }
  | { kind: 'pause'; pause: 'fermata' | BreathMark }
  | { kind: 'ornament'; ornament: Ornament; index: number }

export type EventMarkReference = EventMark & { id: string; address: VoiceAddress }

export function eventMarkSelectionKey(mark: EventMarkReference): string {
  const { id, address } = mark
  const event = [address.partId, address.staffId, address.measureId, address.voiceId, id]
  switch (mark.kind) {
    case 'articulation': return JSON.stringify([...event, mark.articulation, mark.index])
    case 'ornament': return JSON.stringify([...event, mark.ornament, mark.index])
    case 'pause': return JSON.stringify([...event, mark.pause])
  }
}

export function eventMarkLabel(mark: EventMark): string {
  if (mark.kind === 'articulation') {
    return articulationTermOptions.find(option => option.value === mark.articulation)?.label ?? koreanMusicTerms.expressiveSymbols
  }
  if (mark.kind === 'ornament') {
    return studioOrnamentOptions.find(option => option.value === mark.ornament)?.label ?? '장식음'
  }
  return mark.pause === 'fermata'
    ? koreanMusicTerms.fermata
    : breathMarkTermOptions.find(option => option.value === mark.pause)?.label ?? koreanMusicTerms.expressiveSymbols
}

export function eventMarks(event: VoiceEvent): EventMark[] {
  const marks: EventMark[] = event.type === 'note'
    ? (event.articulations ?? []).map((articulation, index) => ({ kind: 'articulation', articulation, index }))
    : []
  if (event.fermata) marks.push({ kind: 'pause', pause: 'fermata' })
  if (event.type === 'note') {
    event.ornaments?.forEach((ornament, index) => marks.push({ kind: 'ornament', ornament, index }))
  }
  if (event.breathMark) marks.push({ kind: 'pause', pause: event.breathMark })
  return marks
}

export function hasEventMark(event: VoiceEvent, mark: EventMark): boolean {
  if (mark.kind === 'articulation') return event.type === 'note' && event.articulations?.[mark.index] === mark.articulation
  if (mark.kind === 'ornament') return event.type === 'note' && event.ornaments?.[mark.index] === mark.ornament
  return mark.pause === 'fermata' ? event.fermata === true : event.breathMark === mark.pause
}

export type NotationReference =
  | { kind: 'event' | 'dynamics' | 'harmonies' | SpanReference['kind']; id: string }
  | (EventMark & { id: string })

type TimedNotationReference = NotationReference & { tick: number }
type NotationTarget = TimedNotationReference & { address: VoiceAddress }

export function adjacentNotationTarget(
  score: Score,
  address: VoiceAddress,
  current: NotationReference,
  direction: -1 | 1
): NotationTarget | undefined {
  const staff = score.parts.find(part => part.id === address.partId)?.staves.find(staff => staff.id === address.staffId)
  if (!staff) return undefined

  const marksByMeasure = new Map<string, TimedNotationReference[]>()
  for (const mark of score.dynamics ?? []) {
    if (!marksByMeasure.has(mark.measureId)) {
      marksByMeasure.set(mark.measureId, [{ kind: 'dynamics', id: mark.id, tick: 0 }])
    }
  }
  for (const mark of score.harmonies ?? []) {
    const marks = marksByMeasure.get(mark.measureId) ?? []
    marks.push({ kind: 'harmonies', id: mark.id, tick: mark.tick })
    marksByMeasure.set(mark.measureId, marks)
  }

  const spansByEvent = new Map<string, SpanReference[]>()
  for (const [kind, spans] of [['hairpin', score.hairpins], ['slur', score.slurs]] as const) {
    for (const span of spans ?? []) {
      const references = spansByEvent.get(span.startEventId) ?? []
      references.push({ kind, id: span.id })
      spansByEvent.set(span.startEventId, references)
    }
  }

  const targets: NotationTarget[] = []
  for (const measure of staff.measures) {
    const voice = measure.voices.find(voice => voice.id === address.voiceId)
    if (!voice) continue
    const items: TimedNotationReference[] = []
    for (const event of voice.events) {
      const { id, position: { tick } } = event
      items.push({ kind: 'event', id, tick })
      for (const mark of eventMarks(event)) items.push({ ...mark, id, tick })
    }
    // A staff marking opens the first voice of its measure in the inspector.
    if (measure.voices[0] === voice) items.push(...(marksByMeasure.get(measure.id) ?? []))
    for (const event of voice.events) {
      for (const reference of spansByEvent.get(event.id) ?? []) {
        items.push({ ...reference, tick: event.position.tick })
      }
    }
    items.sort((left, right) => left.tick - right.tick)
    const itemAddress = { ...address, measureId: measure.id }
    for (const item of items) targets.push({ ...item, address: itemAddress })
  }

  const index = targets.findIndex(item => {
    if (item.kind !== current.kind || item.id !== current.id || item.address.measureId !== address.measureId) return false
    if (item.kind === 'pause') return current.kind === 'pause' && item.pause === current.pause
    if (item.kind === 'ornament') {
      return current.kind === 'ornament' && item.index === current.index && item.ornament === current.ornament
    }
    if (item.kind === 'articulation') {
      return current.kind === 'articulation' && item.index === current.index && item.articulation === current.articulation
    }
    return true
  })
  return index < 0 ? undefined : targets[index + direction]
}
