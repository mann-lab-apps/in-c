import { canReplaceTremoloEndpoint, findTremoloPairForEvent } from './alternating-tremolo'
import { collectSpanEndpointIds, inspectSpanEndpointChanges, isLinkedNote, isOctaveEndpoint, isRestBoundary } from './span-references'
import { createFullMeasureRest, createNote, createRest } from './factories'
import { preserveFollowingPitchSounds } from './following-pitch-sounds'
import { resolveNotePitch } from './pitch'
import {
  durationToTicks,
  measureDurationTicks,
  sortVoiceEvents,
  validateMeasureRhythm,
  voiceEventDurationTicks
} from './timing'
import { preservesTiePitches, validateTieRelations } from './ties'
import type {
  Duration,
  DurationValue,
  Measure,
  Score,
  ScoreCommand,
  Staff,
  Tick,
  Voice,
  VoiceAddress,
  VoiceEvent
} from './types'
import { isFlatCompoundTupletMember, validateVoiceTuplets } from './tuplets'

interface RhythmEditInput {
  target: VoiceAddress
  eventId: string
  event: VoiceEvent
  createId: () => string
  preserveFollowingPositions?: boolean
  onTremoloConflict?: () => void
}

interface VoiceLocation {
  measure: Measure
  voice: Voice
}

const durationValues: DurationValue[] = [
  'whole',
  'half',
  'quarter',
  'eighth',
  '16th',
  '32nd',
  '64th'
]

const restDurationCandidates = durationValues
  .flatMap((value) =>
    [0, 1, 2, 3].map((dots) => ({
      duration: {
        value,
        dots
      } satisfies Duration,
      ticks: durationToTicks({
        value,
        dots
      })
    }))
  )
  .sort(
    (left, right) =>
      right.ticks - left.ticks ||
      left.duration.dots - right.duration.dots
  )

export function buildRhythmEditCommand(
  score: Score,
  input: RhythmEditInput
): ScoreCommand | undefined {
  const location = locateVoice(score, input.target)

  if (!location || !validateMeasureRhythm(location.measure).isExact) {
    return undefined
  }

  const events = sortVoiceEvents(location.voice.events)
  const eventIndex = events.findIndex((event) => event.id === input.eventId)

  if (eventIndex === -1) {
    return undefined
  }

  const currentEvent = events[eventIndex]
  const startTick = currentEvent.position.tick
  const currentEndTick =
    startTick + voiceEventDurationTicks(currentEvent, location.measure)
  const replacement = normalizeReplacement(
    input.event,
    currentEvent.id,
    startTick
  )
  if (findTremoloPairForEvent(location.voice, currentEvent.id) && !canReplaceTremoloEndpoint(currentEvent, replacement)) {
    input.onTremoloConflict?.()
    return undefined
  }
  const convertsNoteToRest = currentEvent.type === 'note' && replacement.type === 'rest'
  if (convertsNoteToRest && isOctaveEndpoint(score, currentEvent.id)) {
    return undefined
  }
  const replacementEndTick =
    startTick + voiceEventDurationTicks(replacement, location.measure)
  const measureEndTick = measureDurationTicks(location.measure)

  if (currentEvent.type === 'note' && (currentEvent.ties?.start || currentEvent.ties?.stop)) {
    if (replacement.type !== 'note' ||
        (currentEvent.ties.start && replacementEndTick !== currentEndTick) ||
        (replacement.ties && (Boolean(replacement.ties.start) !== Boolean(currentEvent.ties.start) ||
          Boolean(replacement.ties.stop) !== Boolean(currentEvent.ties.stop))) ||
        !preservesTiePitches({ ...location, event: currentEvent }, { ...location, event: replacement })) {
      return undefined
    }
    replacement.ties = currentEvent.ties
  }

  if (convertsNoteToRest && currentEvent.duration.tuplet &&
      isFlatCompoundTupletMember(location.voice, currentEvent.id)) {
    if (currentEndTick !== replacementEndTick ||
        isLinkedNote(currentEvent, location.voice, collectSpanEndpointIds(score))) {
      return undefined
    }
    replacement.fermata = currentEvent.fermata
    replacement.breathMark = currentEvent.breathMark
  } else if (replacementEndTick === currentEndTick) {
    // Both notes and rests can carry these marks at the same rhythmic position.
    replacement.fermata ??= currentEvent.fermata
    replacement.breathMark ??= currentEvent.breathMark
  }

  if (replacementEndTick > measureEndTick) {
    return undefined
  }

  const before = events.slice(0, eventIndex)
  const after = events.slice(eventIndex + 1)
  let nextAfter = after
  let fillEvents: VoiceEvent[] = []

  if (replacementEndTick < currentEndTick) {
    if (currentEvent.type === 'rest' && replacement.type === 'rest' && !input.preserveFollowingPositions) {
      const releasedTicks = currentEndTick - replacementEndTick
      nextAfter = shiftEvents(after, -releasedTicks)
      fillEvents = createRestsForSpan({
        measure: location.measure,
        startTick: measureEndTick - releasedTicks,
        endTick: measureEndTick,
        createId: input.createId
      })
    } else {
      fillEvents = createRestsForSpan({
        measure: location.measure,
        startTick: replacementEndTick,
        endTick: currentEndTick,
        createId: input.createId
      })
    }
  } else if (replacementEndTick > currentEndTick) {
    const consumed = consumeFollowingRests({
      events: after,
      measure: location.measure,
      startTick: currentEndTick,
      endTick: replacementEndTick,
      createId: input.createId,
      spanEndpointIds: collectSpanEndpointIds(score)
    })

    if (!consumed) {
      return undefined
    }

    fillEvents = consumed.remainder
    nextAfter = consumed.events
  }

  const replacedEvents = sortVoiceEvents([
    ...before,
    replacement,
    ...fillEvents,
    ...nextAfter
  ])
  // Both inserting and removing a written accidental can retune later
  // inherited pitches. Apply the same rule for selection and step entry.
  const nextEvents = currentEvent.type === 'note' || replacement.type === 'note'
    ? preserveFollowingPitchSounds(location.measure, location.voice, replacedEvents, startTick)
    : replacedEvents
  const nextMeasure = {
    ...location.measure,
    voices: location.measure.voices.map((voice) =>
      voice.id === location.voice.id
        ? {
            ...voice,
            events: nextEvents
          }
        : voice
    )
  }

  if (
    !validateMeasureRhythm(nextMeasure).isExact ||
    validateVoiceTuplets(
      nextMeasure.voices.find((voice) => voice.id === location.voice.id)!
    ).length > 0
  ) {
    return undefined
  }

  const command: ScoreCommand = {
    type: 'voice-events.replace',
    target: input.target,
    events: nextEvents,
    editedEventId: replacement.id
  }
  // Slurs require note endpoints. The rest and its invalidated slurs form one
  // transaction so native save stays valid and undo restores manual geometry.
  if (convertsNoteToRest &&
    score.slurs?.some(span => span.startEventId === replacement.id || span.endEventId === replacement.id)) {
    return { type: 'score.batch', commands: [command, {
      type: 'score-slurs.update',
      slurs: score.slurs.filter(span => span.startEventId !== replacement.id && span.endEventId !== replacement.id)
    }] }
  }
  return command
}

function compactAdjacentRests(
  events: VoiceEvent[],
  measure: Measure,
  createId: () => string,
  spanEndpointIds: ReadonlySet<string>
): VoiceEvent[] {
  const compactedEvents: VoiceEvent[] = []
  const sortedEvents = sortVoiceEvents(events)

  for (let index = 0; index < sortedEvents.length; index += 1) {
    const event = sortedEvents[index]

    if (event.type !== 'rest' || event.duration.tuplet || isRestBoundary(event, spanEndpointIds)) {
      compactedEvents.push(event)
      continue
    }

    let endIndex = index
    let endTick = eventEndTick(event, measure)

    while (
      endIndex < sortedEvents.length - 1 &&
      sortedEvents[endIndex + 1].type === 'rest' &&
      !sortedEvents[endIndex + 1].duration.tuplet &&
      !isRestBoundary(sortedEvents[endIndex + 1], spanEndpointIds) &&
      sortedEvents[endIndex + 1].position.tick === endTick
    ) {
      endIndex += 1
      endTick = eventEndTick(sortedEvents[endIndex], measure)
    }

    if (endIndex === index) {
      compactedEvents.push(event)
      continue
    }

    compactedEvents.push(
      ...createRestsForSpan({
        measure,
        startTick: event.position.tick,
        endTick,
        firstId: event.id,
        createId
      })
    )
    index = endIndex
  }

  return sortVoiceEvents(compactedEvents)
}

export function buildRhythmDeleteCommand(
  score: Score,
  target: VoiceAddress,
  eventId: string
): ScoreCommand | undefined {
  const location = locateVoice(score, target)
  const event = location?.voice.events.find(
    (candidate) => candidate.id === eventId
  )

  if (!location || !event || !validateMeasureRhythm(location.measure).isExact) {
    return undefined
  }

  const events = sortVoiceEvents(location.voice.events)
  const eventIndex = events.findIndex((candidate) => candidate.id === eventId)

  if (eventIndex === -1) {
    return undefined
  }

  if (event.duration.tuplet) {
    if (event.type !== 'note' || !isFlatCompoundTupletMember(location.voice, event.id)) return undefined
    return buildRhythmEditCommand(score, {
      target,
      eventId: event.id,
      event: createRest({ id: event.id, position: event.position, duration: event.duration }),
      createId: inputIdFromEvent(event.id)
    })
  }

  if (event.type === 'note' && isOctaveEndpoint(score, event.id)) {
    return undefined
  }

  const replacedEvents = replaceDeletedEventWithFollowingRestSpan({
    events,
    eventIndex,
    event,
    measure: location.measure,
    spanEndpointIds: collectSpanEndpointIds(score)
  })

  if (!replacedEvents) {
    return undefined
  }

  const nextEvents = event.type === 'note'
    ? preserveFollowingPitchSounds(location.measure, location.voice, replacedEvents, event.position.tick)
    : replacedEvents
  const nextMeasure = {
    ...location.measure,
    voices: location.measure.voices.map((voice) =>
      voice.id === location.voice.id
        ? {
            ...voice,
            events: nextEvents
          }
        : voice
    )
  }

  if (
    !validateMeasureRhythm(nextMeasure).isExact ||
    validateVoiceTuplets({
      ...location.voice,
      events: nextEvents
    }).length > 0
  ) {
    return undefined
  }

  return buildTieNormalizedReplaceCommand(score, target, nextEvents)
}

function replaceDeletedEventWithFollowingRestSpan(input: {
  events: VoiceEvent[]
  eventIndex: number
  event: VoiceEvent
  measure: Measure
  spanEndpointIds: ReadonlySet<string>
}): VoiceEvent[] | undefined {
  const createId = inputIdFromEvent(input.event.id)
  const deletedStartTick = input.event.position.tick
  let deletedEndTick = eventEndTick(input.event, input.measure)
  let consumedFollowingRestCount = 0
  const after = input.events.slice(input.eventIndex + 1)

  for (const event of after) {
    if (
      event.type !== 'rest' ||
      event.duration.tuplet ||
      isRestBoundary(event, input.spanEndpointIds) ||
      event.position.tick !== deletedEndTick
    ) {
      break
    }

    deletedEndTick = eventEndTick(event, input.measure)
    consumedFollowingRestCount += 1
  }

  const replacementRests = createRestsForSpan({
    measure: input.measure,
    startTick: deletedStartTick,
    endTick: deletedEndTick,
    firstId: input.event.id,
    createId
  })

  if (replacementRests.length === 0) {
    return undefined
  }

  return compactAdjacentRests(
    sortVoiceEvents([
      ...input.events.slice(0, input.eventIndex),
      ...replacementRests,
      ...after.slice(consumedFollowingRestCount)
    ]),
    input.measure,
    createId,
    input.spanEndpointIds
  )
}

function buildTieNormalizedReplaceCommand(
  score: Score,
  target: VoiceAddress,
  targetEvents: VoiceEvent[]
): ScoreCommand | undefined {
  const nextScore = replaceVoiceEventsInScore(score, target, targetEvents)
  const normalizedVoice = normalizeTieRelationsForVoice(nextScore, target)

  if (!normalizedVoice) {
    return undefined
  }

  const commands: ScoreCommand[] = []

  for (const measure of normalizedVoice.measures) {
    const voice = measure.voices.find(
      (candidate) => candidate.id === target.voiceId
    )

    if (!voice) continue

    if (
      !validateMeasureRhythm(measure).isExact ||
      validateVoiceTuplets(voice).length > 0
    ) {
      return undefined
    }

    const previousEvents = getVoiceEvents(score, {
      ...target,
      measureId: measure.id
    })

    if (!previousEvents || sameVoiceEvents(previousEvents, voice.events)) {
      continue
    }

    commands.push({
      type: 'voice-events.replace',
      target: {
        ...target,
        measureId: measure.id
      },
      events: voice.events
    })
  }

  if (commands.length === 0) {
    return undefined
  }

  const normalizedScore = replaceMeasuresInScore(
    score,
    target,
    normalizedVoice.measures
  )

  if (validateTieRelations(normalizedScore).length > 0) {
    return undefined
  }

  const spanChanges = inspectSpanEndpointChanges(score, getVoiceEvents(score, target) ?? [], targetEvents)
  if (spanChanges.slursChanged) {
    commands.push({ type: 'score-slurs.update', slurs: spanChanges.slurs })
  }

  return commands.length === 1
    ? commands[0]
    : {
        type: 'score.batch',
        commands
      }
}

function normalizeTieRelationsForVoice(
  score: Score,
  target: VoiceAddress
): { measures: Measure[] } | undefined {
  const staff = locateStaff(score, target)

  if (!staff) {
    return undefined
  }

  const locations = staff.measures.flatMap((measure) => {
    const voice = measure.voices.find(
      (candidate) => candidate.id === target.voiceId
    )

    return voice
      ? sortVoiceEvents(voice.events).map((event) => ({
          measure,
          voice,
          event
        }))
      : []
  })
  const nextEventsById = new Map<string, VoiceEvent>()

  locations.forEach((location, index) => {
    if (location.event.type !== 'note') {
      nextEventsById.set(location.event.id, location.event)
      return
    }

    const previous = locations[index - 1]
    const next = locations[index + 1]
    const ties = {
      stop:
        location.event.ties?.stop &&
        previous?.event.type === 'note' &&
        previous.event.ties?.start &&
        areAdjacentEqualPitch(previous, location)
          ? true
          : undefined,
      start:
        location.event.ties?.start &&
        next?.event.type === 'note' &&
        next.event.ties?.stop &&
        areAdjacentEqualPitch(location, next)
          ? true
          : undefined
    }

    nextEventsById.set(location.event.id, {
      ...location.event,
      ties: ties.start || ties.stop ? ties : undefined
    })
  })

  return {
    measures: staff.measures.map((measure) => ({
      ...measure,
      voices: measure.voices.map((voice) =>
        voice.id === target.voiceId
          ? {
              ...voice,
              events: sortVoiceEvents(
                voice.events.map(
                  (event) => nextEventsById.get(event.id) ?? event
                )
              )
            }
          : voice
      )
    }))
  }
}

function areAdjacentEqualPitch(
  left: { measure: Measure; voice: Voice; event: VoiceEvent },
  right: { measure: Measure; voice: Voice; event: VoiceEvent }
): boolean {
  if (left.event.type !== 'note' || right.event.type !== 'note') {
    return false
  }

  const leftPitch = resolveNotePitch(left.measure, left.voice, left.event)
  const rightPitch = resolveNotePitch(right.measure, right.voice, right.event)

  return (
    leftPitch.step === rightPitch.step &&
    leftPitch.octave === rightPitch.octave &&
    leftPitch.alter === rightPitch.alter
  )
}

function replaceVoiceEventsInScore(
  score: Score,
  target: VoiceAddress,
  events: VoiceEvent[]
): Score {
  return {
    ...score,
    parts: score.parts.map((part) =>
      part.id === target.partId
        ? {
            ...part,
            staves: part.staves.map((staff) =>
              staff.id === target.staffId
                ? {
                    ...staff,
                    measures: staff.measures.map((measure) =>
                      measure.id === target.measureId
                        ? replaceVoiceEventsInMeasure(
                            measure,
                            target.voiceId,
                            events
                          )
                        : measure
                    )
                  }
                : staff
            )
          }
        : part
    )
  }
}

function replaceMeasuresInScore(
  score: Score,
  target: VoiceAddress,
  measures: Measure[]
): Score {
  const measureById = new Map(measures.map((measure) => [measure.id, measure]))

  return {
    ...score,
    parts: score.parts.map((part) =>
      part.id === target.partId
        ? {
            ...part,
            staves: part.staves.map((staff) =>
              staff.id === target.staffId
                ? {
                    ...staff,
                    measures: staff.measures.map(
                      (measure) => measureById.get(measure.id) ?? measure
                    )
                  }
                : staff
            )
          }
        : part
    )
  }
}

function replaceVoiceEventsInMeasure(
  measure: Measure,
  voiceId: string,
  events: VoiceEvent[]
): Measure {
  return {
    ...measure,
    voices: measure.voices.map((voice) =>
      voice.id === voiceId
        ? {
            ...voice,
            events
          }
        : voice
    )
  }
}

function getVoiceEvents(
  score: Score,
  target: VoiceAddress
): VoiceEvent[] | undefined {
  const location = locateVoice(score, target)

  return location ? sortVoiceEvents(location.voice.events) : undefined
}

function locateStaff(score: Score, target: VoiceAddress): Staff | undefined {
  const part = score.parts.find((candidate) => candidate.id === target.partId)

  return part?.staves.find((candidate) => candidate.id === target.staffId)
}

export function sameVoiceEvents(left: VoiceEvent[], right: VoiceEvent[]): boolean {
  // Native decoding and constructors can order the same JSON fields differently.
  // Arrays keep their musical order; values (including explicit zero) stay exact.
  const orderedFields = (_key: string, value: unknown): unknown =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
      : value
  return (
    JSON.stringify(sortVoiceEvents(left), orderedFields) ===
    JSON.stringify(sortVoiceEvents(right), orderedFields)
  )
}

function inputIdFromEvent(eventId: string): () => string {
  let index = 0

  return () => `${eventId}-trailing-rest-${++index}`
}

function eventEndTick(event: VoiceEvent, measure: Measure): Tick {
  return event.position.tick + voiceEventDurationTicks(event, measure)
}

function shiftEvents(events: VoiceEvent[], deltaTicks: number): VoiceEvent[] {
  return events.map((event) => ({
    ...event,
    position: {
      ...event.position,
      tick: event.position.tick + deltaTicks
    }
  }))
}

function consumeFollowingRests(input: {
  events: VoiceEvent[]
  measure: Measure
  startTick: Tick
  endTick: Tick
  createId: () => string
  spanEndpointIds: ReadonlySet<string>
}): { events: VoiceEvent[]; remainder: VoiceEvent[] } | undefined {
  let coveredUntil = input.startTick
  let consumedCount = 0
  let trailingRest: VoiceEvent | undefined
  let trailingEndTick = coveredUntil

  for (const event of input.events) {
    if (coveredUntil >= input.endTick) {
      break
    }

    if (event.type !== 'rest' || event.position.tick !== coveredUntil) {
      return undefined
    }

    const eventEnd = event.position.tick + voiceEventDurationTicks(event, input.measure)
    if (event.fermata || event.breathMark ||
      (input.spanEndpointIds.has(event.id) && eventEnd <= input.endTick)) {
      return undefined
    }

    trailingRest = event
    trailingEndTick =
      event.position.tick + voiceEventDurationTicks(event, input.measure)
    coveredUntil = trailingEndTick
    consumedCount += 1
  }

  if (coveredUntil < input.endTick) {
    return undefined
  }

  const remainder =
    trailingRest && trailingEndTick > input.endTick
      ? createRestsForSpan({
          measure: input.measure,
          startTick: input.endTick,
          endTick: trailingEndTick,
          createId: input.createId,
          firstId: trailingRest.id
        })
      : []

  return {
    events: input.events.slice(consumedCount),
    remainder
  }
}

function createRestsForSpan(input: {
  measure: Measure
  startTick: Tick
  endTick: Tick
  createId: () => string
  firstId?: string
}): VoiceEvent[] {
  const durationTicks = input.endTick - input.startTick

  if (durationTicks <= 0) {
    return []
  }

  if (
    input.startTick === 0 &&
    durationTicks === measureDurationTicks(input.measure)
  ) {
    return [
      createFullMeasureRest({
        id: input.firstId ?? input.createId()
      })
    ]
  }

  const durations = decomposeDurationTicks(durationTicks)

  if (!durations) {
    return []
  }

  let tick = input.startTick

  return durations.map((duration, index) => {
    const rest = createRest({
      id: index === 0 && input.firstId ? input.firstId : input.createId(),
      position: {
        tick
      },
      duration
    })

    tick += durationToTicks(duration)
    return rest
  })
}

export function decomposeDurationTicks(
  totalTicks: Tick
): Duration[] | undefined {
  const cache = new Map<Tick, Duration[] | undefined>()

  function visit(remainingTicks: Tick): Duration[] | undefined {
    if (remainingTicks === 0) {
      return []
    }

    if (cache.has(remainingTicks)) {
      return cache.get(remainingTicks)
    }

    for (const candidate of restDurationCandidates) {
      if (candidate.ticks > remainingTicks) {
        continue
      }

      const remainder = visit(remainingTicks - candidate.ticks)

      if (remainder) {
        const result = [candidate.duration, ...remainder]
        cache.set(remainingTicks, result)
        return result
      }
    }

    cache.set(remainingTicks, undefined)
    return undefined
  }

  return visit(totalTicks)
}

function normalizeReplacement(
  event: VoiceEvent,
  id: string,
  tick: Tick
): VoiceEvent {
  if (event.type === 'rest') {
    return {
      ...event,
      id,
      position: {
        tick
      },
      fullMeasure: event.fullMeasure
    }
  }

  return {
    ...event,
    id,
    position: {
      tick
    }
  }
}

function locateVoice(
  score: Score,
  target: VoiceAddress
): VoiceLocation | undefined {
  const part = score.parts.find((candidate) => candidate.id === target.partId)
  const staff = part?.staves.find(
    (candidate) => candidate.id === target.staffId
  )
  const measure = staff?.measures.find(
    (candidate) => candidate.id === target.measureId
  )
  const voice = measure?.voices.find(
    (candidate) => candidate.id === target.voiceId
  )

  return measure && voice
    ? {
        measure,
        voice
      }
    : undefined
}
