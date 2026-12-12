import { durationToTicks, sortVoiceEvents } from './timing'
import type { DurationValue, TupletGroup, Voice } from './types'

export const MAX_TUPLET_COUNT = 64
export const compoundTripletRatio = { actualNotes: 9, normalNotes: 4 } as const

export function isCompoundTripletRatio({ actualNotes, normalNotes }: Pick<TupletGroup, 'actualNotes' | 'normalNotes'>): boolean {
  return actualNotes % compoundTripletRatio.actualNotes === 0 &&
    actualNotes / compoundTripletRatio.actualNotes * compoundTripletRatio.normalNotes === normalNotes
}

export function isFlatCompoundTupletMember(voice: Voice | undefined, eventId: string): boolean {
  const groups = voice?.tuplets
  const group = groups?.find(group => isCompoundTripletRatio(group) && group.eventIds.includes(eventId))
  return Boolean(group && !group.parentId && !groups?.some(candidate => candidate.parentId === group.id))
}

const tupletBaseValues: DurationValue[] = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd', '64th']

export function tupletBaseValue(totalTicks: number, slots: number): DurationValue | undefined {
  return tupletBaseValues.find(value => durationToTicks({ value, dots: 0 }) * slots === totalTicks)
}

export function validateVoiceTuplets(
  voice: Voice,
  { allowUndottedSlots = true, allowCompoundSlots = true }: {
    allowUndottedSlots?: boolean
    allowCompoundSlots?: boolean
  } = {}
): string[] {
  if (voice.tuplets?.some(group => group.parentId)) {
    return allowUndottedSlots ? validateNestedTuplets(voice) : ['Nested tuplets require an extended project.']
  }
  const events = sortVoiceEvents(voice.events)
  const eventsById = new Map(events.map((event) => [event.id, event]))
  const claimedEventIds = new Set<string>()
  const errors: string[] = []

  for (const group of voice.tuplets ?? []) {
    if (
      !Number.isInteger(group.actualNotes) ||
      !Number.isInteger(group.normalNotes) ||
      group.actualNotes <= 0 ||
      group.normalNotes <= 0 ||
      group.eventIds.length === 0
    ) {
      errors.push(`Invalid tuplet ratio or member count: ${group.id}`)
      continue
    }

    const members = group.eventIds.map((eventId) => eventsById.get(eventId))

    if (members.some((event) => !event)) {
      errors.push(`Tuplet member not found: ${group.id}`)
      continue
    }

    let expectedTick = members[0]!.position.tick
    let baseDurationTicks = 0
    let shortestBaseDurationTicks = Number.POSITIVE_INFINITY
    let shortestUndottedSlotTicks = Number.POSITIVE_INFINITY

    for (const event of members) {
      const ratio = event!.duration.tuplet

      if (
        claimedEventIds.has(event!.id) ||
        event!.position.tick !== expectedTick ||
        ratio?.actualNotes !== group.actualNotes ||
        ratio.normalNotes !== group.normalNotes
      ) {
        errors.push(`Invalid tuplet member sequence: ${group.id}`)
        break
      }

      claimedEventIds.add(event!.id)
      expectedTick += durationToTicks(event!.duration)
      const eventBaseDurationTicks = durationToTicks({
        ...event!.duration,
        tuplet: undefined
      })
      shortestUndottedSlotTicks = Math.min(shortestUndottedSlotTicks,
        durationToTicks({ value: event!.duration.value, dots: 0 }))
      baseDurationTicks += eventBaseDurationTicks
      shortestBaseDurationTicks = Math.min(
        shortestBaseDurationTicks,
        eventBaseDurationTicks
      )
    }

    // Two dotted quarters can fill the three quarter-note slots of a triplet.
    // A flattened pair of triplets can also subdivide a reference slot.
    if (baseDurationTicks !== shortestBaseDurationTicks * group.actualNotes &&
        (!allowUndottedSlots || baseDurationTicks !== shortestUndottedSlotTicks * group.actualNotes) &&
        (!allowUndottedSlots || !allowCompoundSlots || !isCompoundTripletRatio(group) ||
          !tupletBaseValue(baseDurationTicks, group.actualNotes))) {
      errors.push(`Invalid tuplet member sequence: ${group.id}`)
    }
  }

  for (const event of events) {
    if (event.duration.tuplet && !claimedEventIds.has(event.id)) {
      errors.push(`Tuplet duration has no complete group: ${event.id}`)
    }
  }

  return errors
}

// The named group owns its leaf events, including the members of a child
// group. Report the unit of this group at its own notated level.
export function nestedTupletBaseValue(voice: Voice, group: TupletGroup): DurationValue | undefined {
  const events = new Map(voice.events.map(event => [event.id, event]))
  const parent = voice.tuplets?.find(candidate => candidate.id === group.parentId)
  const elapsed = group.eventIds.reduce((length, id) => {
    const event = events.get(id)
    return event ? length + durationToTicks(event.duration) : NaN
  }, 0)
  const numerator = elapsed * (parent?.actualNotes ?? 1)
  const denominator = (parent?.normalNotes ?? 1) * group.normalNotes
  return tupletBaseValue(numerator, denominator)
}

function validateNestedTuplets(voice: Voice): string[] {
  const events = sortVoiceEvents(voice.events)
  const indices = new Map(events.map((event, index) => [event.id, index]))
  const groups = voice.tuplets!
  const byId = new Map(groups.map(group => [group.id, group]))
  if (byId.size !== groups.length) return ['Duplicate nested tuplet IDs.']

  const roots = new Map<string, TupletGroup>()
  const children = new Map<string, TupletGroup>()
  for (const group of groups) {
    const members = group.parentId ? children : roots
    const first = indices.get(group.eventIds[0])
    if (first === undefined || !isTupletCount(group.actualNotes) || !isTupletCount(group.normalNotes) ||
      group.eventIds.some((id, index) => indices.get(id) !== first + index || members.has(id))) {
      return [`Invalid nested tuplet member sequence: ${group.id}`]
    }
    let cursor = events[first].position.tick
    for (const id of group.eventIds) {
      const event = events[indices.get(id)!]
      if (event.position.tick !== cursor) return [`Invalid nested tuplet rhythm: ${group.id}`]
      cursor += durationToTicks(event.duration)
      members.set(id, group)
    }
  }

  for (const group of groups) {
    if (group.parentId && (!byId.has(group.parentId) ||
      group.eventIds.some(id => roots.get(id)?.id !== group.parentId))) {
      return [`Invalid nested tuplet parent: ${group.id}`]
    }
    if (!nestedTupletBaseValue(voice, group)) return [`Invalid nested tuplet base duration: ${group.id}`]
  }

  for (const event of events) {
    const root = roots.get(event.id)
    const child = children.get(event.id)
    const ratio = event.duration.tuplet
    if (!root && !ratio) continue
    if (!root || !ratio ||
      ratio.actualNotes * root.normalNotes * (child?.normalNotes ?? 1) !==
        ratio.normalNotes * root.actualNotes * (child?.actualNotes ?? 1)) {
      return [`Invalid nested tuplet ratio: ${event.id}`]
    }
  }
  return []
}

function isTupletCount(value: number): boolean {
  return Number.isInteger(value) && value > 0 && value <= MAX_TUPLET_COUNT
}

export function findTupletGroup(
  voice: Voice,
  eventId: string
): TupletGroup | undefined {
  return voice.tuplets?.find((group) => group.eventIds.includes(eventId))
}
