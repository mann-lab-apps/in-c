import { durationToTicks, sortVoiceEvents } from './timing'
import type { Duration, DurationValue, Note, Ornament, TremoloPair, Voice, VoiceEvent } from './types'

const values: DurationValue[] = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd', '64th']

export function pairedTremoloDuration(value: DurationValue, direction: 'written' | 'actual'): DurationValue | undefined {
  return values[values.indexOf(value) + (direction === 'written' ? -1 : 1)]
}

export function findTremoloPairForEvent(voice: Voice | undefined, eventId: string): TremoloPair | undefined {
  return voice?.tremoloPairs?.find(pair => pair.startEventId === eventId || pair.endEventId === eventId)
}

export function sameTremoloDuration(left: Duration, right: Duration): boolean {
  return left.value === right.value && left.dots === right.dots &&
    left.tuplet?.actualNotes === right.tuplet?.actualNotes &&
    left.tuplet?.normalNotes === right.tuplet?.normalNotes
}

export function canReplaceTremoloEndpoint(current: VoiceEvent, replacement: VoiceEvent): boolean {
  return replacement.type === 'note' && sameTremoloDuration(current.duration, replacement.duration) &&
    conflictingMarks(replacement).length === 0
}

export type TremoloEndpointMark = 'tie' | 'single-tremolo' | 'fermata' | 'grace' | Ornament

interface TremoloEndpointConflict {
  start: { tick: number; marks: TremoloEndpointMark[] }
  stop: { tick: number; marks: TremoloEndpointMark[] }
}

export function resolveTremoloPairs(voice: Voice, onInvalid?: (conflict?: TremoloEndpointConflict) => void): TremoloPair[] {
  if (!voice.tremoloPairs?.length) return []
  const events = sortVoiceEvents(voice.events)
  const indices = new Map(events.map((event, index) => [event.id, index]))
  const used = new Set<string>()
  const tupletByEvent = new Map<string, NonNullable<Voice['tuplets']>[number]>()
  for (const group of voice.tuplets ?? []) for (const id of group.eventIds) {
    if (group.parentId || !tupletByEvent.has(id)) tupletByEvent.set(id, group)
  }
  return voice.tremoloPairs.filter(pair => {
    const startIndex = indices.get(pair.startEventId)
    if (startIndex === undefined || indices.get(pair.endEventId) !== startIndex + 1 ||
      used.has(pair.startEventId) || used.has(pair.endEventId)) {
      onInvalid?.()
      return false
    }

    const start = events[startIndex]
    const end = events[startIndex + 1]
    if (start.type !== 'note' || end.type !== 'note' || !pairedTremoloDuration(start.duration.value, 'written') ||
      !sameTremoloDuration(start.duration, end.duration) ||
      (start.duration.tuplet && (!tupletByEvent.has(start.id) || tupletByEvent.get(start.id) !== tupletByEvent.get(end.id))) ||
      start.position.tick + durationToTicks(start.duration) !== end.position.tick) {
      onInvalid?.()
      return false
    }
    const startMarks = conflictingMarks(start)
    const stopMarks = conflictingMarks(end)
    if (startMarks.length || stopMarks.length) {
      onInvalid?.({
        start: { tick: start.position.tick, marks: startMarks },
        stop: { tick: end.position.tick, marks: stopMarks }
      })
      return false
    }
    used.add(start.id)
    used.add(end.id)
    return true
  })
}

export type TremoloEndpoint = { type: 'start' | 'stop'; pair: TremoloPair }

export function tremoloPairEndpoints(voice: Voice) {
  const endpoints = new Map<string, TremoloEndpoint>()
  for (const pair of resolveTremoloPairs(voice)) {
    endpoints.set(pair.startEventId, { type: 'start', pair })
    endpoints.set(pair.endEventId, { type: 'stop', pair })
  }
  return endpoints
}

function conflictingMarks(note: Note): TremoloEndpointMark[] {
  const marks: TremoloEndpointMark[] = []
  if (note.ties?.start || note.ties?.stop) marks.push('tie')
  if (note.tremolo) marks.push('single-tremolo')
  if (note.fermata) marks.push('fermata')
  if (note.graceNotes?.length) marks.push('grace')
  if (note.ornaments) marks.push(...note.ornaments)
  return marks
}
