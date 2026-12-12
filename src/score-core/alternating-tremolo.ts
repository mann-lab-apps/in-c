import { durationToTicks, sortVoiceEvents } from './timing'
import type { DurationValue, Note, TremoloPair, Voice } from './types'

const values: DurationValue[] = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd', '64th']

export function pairedTremoloDuration(value: DurationValue, direction: 'written' | 'actual'): DurationValue | undefined {
  return values[values.indexOf(value) + (direction === 'written' ? -1 : 1)]
}

export function resolveTremoloPairs(voice: Voice): TremoloPair[] {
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
      used.has(pair.startEventId) || used.has(pair.endEventId)) return false

    const start = events[startIndex]
    const end = events[startIndex + 1]
    if (start.type !== 'note' || end.type !== 'note' || !isTremoloEndpoint(start) || !isTremoloEndpoint(end) ||
      start.duration.value !== end.duration.value || start.duration.dots !== end.duration.dots ||
      start.duration.tuplet?.actualNotes !== end.duration.tuplet?.actualNotes ||
      start.duration.tuplet?.normalNotes !== end.duration.tuplet?.normalNotes ||
      (start.duration.tuplet && (!tupletByEvent.has(start.id) || tupletByEvent.get(start.id) !== tupletByEvent.get(end.id))) ||
      start.position.tick + durationToTicks(start.duration) !== end.position.tick) return false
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

function isTremoloEndpoint(note: Note): boolean {
  return !!pairedTremoloDuration(note.duration.value, 'written') &&
    !note.ties?.start && !note.ties?.stop && !note.tremolo && !note.fermata &&
    !note.graceNotes?.length && !note.ornaments?.length
}
