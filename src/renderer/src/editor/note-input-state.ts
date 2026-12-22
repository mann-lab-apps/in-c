import { collectSpanEndpointIds, isRestBoundary } from '../../../score-core/span-references'
import { isPersistablePitch } from './pitch-range'
import { buildInsertMeasureAfter } from './measure-management'
import { sortScoreVoices } from '../../../score-core/voice-order'
import {
  applyScoreCommand,
  buildRhythmEditCommand,
  createFullMeasureRest,
  createMeasure,
  createNote,
  createRest,
  createTimePosition,
  createVoice,
  decomposeDurationTicks,
  durationToTicks,
  findTremoloPairForEvent,
  isFlatCompoundTupletMember,
  measureDurationTicks,
  nearestPitchAt,
  preserveFollowingPitchSounds,
  resolveNotePitch,
  sortVoiceEvents,
  type Duration,
  type Pitch,
  type PitchStep,
  type Score,
  type ScoreCommand,
  type Tick,
  type TupletGroup,
  type Voice,
  type VoiceAddress,
  type VoiceEvent
} from '../../../score-core'

export type NoteInputMode = 'note' | 'rest'

export interface NoteInputState {
  target: VoiceAddress
  tick: Tick
  duration: Duration
  mode: NoteInputMode
  accidental?: Pitch['alter']
  lastPitch?: Pitch
  tupletInput?: {
    id: string
    actualNotes: number
    normalNotes: number
    members: Array<{
      mode: NoteInputMode
      duration: Duration
      step?: PitchStep
      accidental?: Pitch['alter']
    }>
    baseDuration: Duration
    nested?: { restId: string; parentId: string }
  }
}

export interface SequentialInputResult {
  command: ScoreCommand
  eventId: string
  eventAddress?: VoiceAddress
  nextState: NoteInputState
  pending?: boolean
}

export function createNoteInputState(input: {
  target: VoiceAddress
  tick: Tick
  duration: Duration
  mode: NoteInputMode
  accidental?: Pitch['alter']
  lastPitch?: Pitch
  tupletInput?: NoteInputState['tupletInput']
}): NoteInputState {
  return {
    target: input.target,
    tick: input.tick,
    duration: input.duration,
    mode: input.mode,
    accidental: input.accidental,
    lastPitch: input.lastPitch,
    tupletInput: input.tupletInput
  }
}

function compoundTupletRest(voice: Voice, event: VoiceEvent | undefined) {
  return event?.type === 'rest' && event.duration.tuplet && isFlatCompoundTupletMember(voice, event.id)
    ? event : undefined
}

export function currentCompoundInputRest(score: Score, state: NoteInputState | undefined) {
  if (!state || state.tupletInput) return undefined
  const voice = locateInputVoice(score, state.target)?.voice
  return voice && compoundTupletRest(voice, voice.events.find(event => event.position.tick === state.tick))
}

export function hasTieAtInput(score: Score, state: NoteInputState): boolean {
  const voice = locateInputVoice(score, state.target)?.voice
  const event = voice?.events.find(candidate => candidate.position.tick === state.tick)
  return event?.type === 'note' && Boolean(event.ties?.start || event.ties?.stop)
}

export function currentInputTremoloPair(score: Score, state: NoteInputState | undefined) {
  if (!state) return undefined
  const voice = locateInputVoice(score, state.target)?.voice
  const event = voice?.events.find(candidate => candidate.position.tick === state.tick)
  return event && findTremoloPairForEvent(voice, event.id)
}

export function beginTupletInput(
  state: NoteInputState,
  id: string,
  actualNotes = 3,
  normalNotes = 2,
  score?: Score
): NoteInputState | undefined {
  if (
    state.tupletInput ||
    state.duration.dots > 0 ||
    actualNotes <= 1 ||
    normalNotes <= 0
  ) {
    return undefined
  }

  const location = score ? locateInputVoice(score, state.target) : undefined
  const event = location?.voice.events.find(candidate => candidate.position.tick === state.tick)
  const nestedTarget = score && location && event && actualNotes === 3 && normalNotes === 2
    ? findNestedTupletRest(score, location.voice, event)
    : undefined
  if (event?.type === 'rest' && event.duration.tuplet && !nestedTarget) return undefined

  const tupletInput: NonNullable<NoteInputState['tupletInput']> = {
    id,
    actualNotes,
    normalNotes,
    baseDuration: nestedTarget?.baseDuration ?? stripTupletRatio(state.duration),
    members: [],
    ...(nestedTarget ? { nested: { restId: nestedTarget.restId, parentId: nestedTarget.parentId } } : {})
  }
  if (score && location && event?.type === 'rest' && !nestedTarget &&
      hasProtectedRestInTupletRange(score, location.voice, state.tick, state.tick + tupletInputEffectiveTicks(tupletInput))) {
    return undefined
  }
  return { ...state, duration: tupledDuration(tupletInput.baseDuration, tupletInput), tupletInput }
}

function hasProtectedRestInTupletRange(score: Score, voice: Voice, startTick: Tick, endTick: Tick): boolean {
  const spanEndpointIds = collectSpanEndpointIds(score)
  return voice.events.some(event =>
    event.position.tick >= startTick && event.position.tick < endTick &&
    isRestBoundary(event, spanEndpointIds)
  )
}

function findNestedTupletRest(score: Score, voice: Voice, event: VoiceEvent) {
  if (event.type !== 'rest' || event.fullMeasure ||
    event.duration.dots !== 0 ||
    event.duration.tuplet?.actualNotes !== 3 || event.duration.tuplet.normalNotes !== 2 ||
    isRestBoundary(event, collectSpanEndpointIds(score))) return undefined
  let value: Duration['value']
  switch (event.duration.value) {
    case 'quarter': value = 'eighth'; break
    case 'eighth': value = '16th'; break
    default: return undefined
  }
  const groups = voice.tuplets ?? []
  if (groups.some(group => group.parentId && group.eventIds.includes(event.id))) return undefined
  const parent = groups.find(group => !group.parentId && group.actualNotes === 3 &&
    group.normalNotes === 2 && group.eventIds.includes(event.id))
  if (!parent) return undefined
  return { restId: event.id, parentId: parent.id, baseDuration: { value, dots: 0 } }
}

export function cancelTupletInput(state: NoteInputState): NoteInputState {
  const { tuplet: _tuplet, ...duration } = state.duration

  return {
    ...state,
    duration,
    tupletInput: undefined
  }
}

function stripTupletRatio(duration: Duration): Duration {
  const { tuplet: _tuplet, ...baseDuration } = duration
  return baseDuration
}

function tupledDuration(
  duration: Duration,
  tupletInput: NonNullable<NoteInputState['tupletInput']>
): Duration {
  return {
    ...stripTupletRatio(duration),
    tuplet: {
      actualNotes: tupletInput.nested ? 9 : tupletInput.actualNotes,
      normalNotes: tupletInput.nested ? 4 : tupletInput.normalNotes
    }
  }
}

function unmodifiedDurationTicks(duration: Duration): number {
  return durationToTicks(stripTupletRatio(duration))
}

function tupletInputTargetBaseTicks(
  tupletInput: NonNullable<NoteInputState['tupletInput']>
): number {
  return unmodifiedDurationTicks(tupletInput.baseDuration) *
    tupletInput.actualNotes
}

function tupletInputEffectiveTicks(
  tupletInput: NonNullable<NoteInputState['tupletInput']>
): number {
  return durationToTicks(tupledDuration(tupletInput.baseDuration, tupletInput)) *
    tupletInput.actualNotes
}

function planNestedTuplet(
  score: Score,
  state: NoteInputState,
  input: NonNullable<NoteInputState['tupletInput']>,
  groupId: string,
  idAt: (index: number) => string
) {
  const location = locateInputVoice(score, state.target)
  const nested = input.nested
  if (!location || !nested) return undefined
  const rest = location.voice.events.find(event => event.id === nested.restId && event.position.tick === state.tick)
  const target = rest && findNestedTupletRest(score, location.voice, rest)
  if (!rest || !target || target.parentId !== nested.parentId ||
    target.baseDuration.value !== input.baseDuration.value) return undefined

  const duration = tupledDuration(input.baseDuration, input)
  const stepTicks = durationToTicks(duration)
  const events = location.voice.events.filter(event => event.id !== rest.id)
  const eventIds: string[] = []
  let lastPitch = state.lastPitch
  for (let index = 0; index < input.actualNotes; index += 1) {
    const member = input.members[index]
    const id = idAt(index)
    const tick = state.tick + index * stepTicks
    const fields = { id, position: createTimePosition(tick), duration }
    if (member?.mode === 'note' && member.step) {
      lastPitch = createInputPitch(
        { ...location, voice: { ...location.voice, events: sortVoiceEvents(events) } },
        member.step, tick, member.accidental, lastPitch
      )
      if (!isPersistablePitch(lastPitch)) return undefined
      events.push(createNote({ ...fields, pitch: lastPitch }))
    } else {
      events.push(createRest(fields))
    }
    eventIds.push(id)
  }
  const tuplets = location.voice.tuplets!.map(group => group.id === target.parentId
    ? { ...group, eventIds: group.eventIds.flatMap(id => id === rest.id ? eventIds : [id]) }
    : group)
  tuplets.push({ id: groupId, parentId: target.parentId, actualNotes: input.actualNotes, normalNotes: input.normalNotes, eventIds })
  return {
    events: preserveFollowingPitchSounds(location.measure, location.voice, sortVoiceEvents(events), state.tick),
    tuplets, lastPitch, lastEventId: eventIds.at(-1)!, nextTick: state.tick + stepTicks * input.actualNotes
  }
}

export function createTupletInputPreviewScore(
  score: Score,
  state: NoteInputState
): Score {
  const tupletInput = state.tupletInput

  if (!tupletInput || tupletInput.members.length === 0) {
    return score
  }

  if (tupletInput.nested) {
    const groupId = `preview-${tupletInput.id}`
    const plan = planNestedTuplet(score, state, tupletInput, groupId, index => `${groupId}-${index + 1}`)
    return plan ? replaceWorkingVoiceContent(score, state.target, plan) : score
  }

  const location = locateInputVoice(score, state.target)

  if (!location) {
    return score
  }

  const event = location.voice.events.find(
    (candidate) => candidate.position.tick === state.tick
  )
  const groupEffectiveTicks = tupletInputEffectiveTicks(tupletInput)
  const groupEndTick = state.tick + groupEffectiveTicks

  if (
    !event ||
    event.type !== 'rest' ||
    groupEndTick > measureDurationTicks(location.measure) ||
    hasProtectedRestInTupletRange(score, location.voice, state.tick, groupEndTick)
  ) {
    return score
  }

  const groupDuration = decomposeDurationTicks(groupEffectiveTicks)

  if (!groupDuration || groupDuration.length !== 1) {
    return score
  }

  const spanCommand = buildRhythmEditCommand(score, {
    target: state.target,
    eventId: event.id,
    preserveFollowingPositions: true,
    event: createRest({
      id: event.id,
      position: event.position,
      duration: groupDuration[0]
    }),
    createId: previewIdSequence(tupletInput.id, 'span-rest')
  })

  if (!spanCommand || spanCommand.type !== 'voice-events.replace') {
    return score
  }

  let workingEvents = spanCommand.events.filter(
    (candidate) => candidate.id !== event.id
  )
  let workingScore = replaceWorkingVoiceEvents(
    score,
    state.target,
    workingEvents
  )
  const eventIds: string[] = []
  let lastPitch = state.lastPitch
  let tick = state.tick
  let baseTicks = 0
  const previewMembers = [...tupletInput.members]
  const fallbackDuration = tupledDuration(
    tupletInput.baseDuration,
    tupletInput
  )

  while (baseTicks < tupletInputTargetBaseTicks(tupletInput)) {
    const member = previewMembers.shift()
    const duration = member?.duration ?? fallbackDuration
    const nextBaseTicks = baseTicks + unmodifiedDurationTicks(duration)

    if (nextBaseTicks > tupletInputTargetBaseTicks(tupletInput)) {
      break
    }

    const position = createTimePosition(tick)
    const eventId = `preview-${tupletInput.id}-${eventIds.length + 1}`
    const currentLocation = locateInputVoice(workingScore, state.target)

    if (!currentLocation) {
      return score
    }

    const previewEvent =
      member?.mode === 'note' && member.step
        ? createNote({
            id: eventId,
            position,
            duration,
            pitch: createInputPitch(
              currentLocation,
              member.step,
              position.tick,
              member.accidental,
              lastPitch
            )
          })
        : createRest({
            id: eventId,
            position,
            duration
          })

    eventIds.push(eventId)
    lastPitch = previewEvent.type === 'note'
      ? previewEvent.pitch
      : lastPitch
    workingEvents = sortVoiceEvents([...workingEvents, previewEvent])
    workingScore = replaceWorkingVoiceEvents(
      workingScore,
      state.target,
      workingEvents
    )
    tick += durationToTicks(duration)
    baseTicks = nextBaseTicks
  }

  return replaceWorkingVoiceContent(score, state.target, {
    events: preserveFollowingPitchSounds(location.measure, location.voice, workingEvents, state.tick),
    tuplets: [
      ...(location.voice.tuplets ?? []),
      {
        id: `preview-${tupletInput.id}`,
        eventIds,
        actualNotes: tupletInput.actualNotes,
        normalNotes: tupletInput.normalNotes
      }
    ]
  })
}

// A note crossing a barline is re-entered one segment at a time.
function sameSpanNoteAttachments(event: VoiceEvent, duration: Duration) {
  if (event.type !== 'note' || durationToTicks(event.duration) !== durationToTicks(duration)) return undefined
  const { lyrics, articulations, graceNotes, ornaments, tremolo } = event
  return { lyrics, articulations, graceNotes, ornaments, tremolo }
}

export function buildSequentialInput(
  score: Score,
  state: NoteInputState,
  step: PitchStep | undefined,
  createId: (kind: 'event' | 'measure') => string,
  onTremoloConflict?: () => void
): SequentialInputResult | undefined {
  // Keep normal entry and pending tuplet previews inside the native project's
  // existing pitch contract (-1..9). Reject, rather than silently changing pitch
  // or letting an unsavable note enter score/history/caret state.
  const location = locateInputVoice(score, state.target)
  if (!location) return undefined
  const event = location.voice.events.find(candidate => candidate.position.tick === state.tick)
  const measureTicks = measureDurationTicks(location.measure)
  // Enter the destination bar before checking its key and accidental history.
  if (!event && state.tick === measureTicks && location.voice.events.length > 0) {
    if (state.mode === 'note' && !step) return undefined
    return buildSequentialInputAfterMeasureEnd(score, state, step, createId, location, onTremoloConflict)
  }

  const inputRest = state.tupletInput ? undefined : compoundTupletRest(location.voice, event)
  const duration = inputRest?.duration ?? state.duration
  // Preview and commit add members one at a time. Range validation needs the
  // same accidental history without modifying the score or allocating real IDs.
  const staged = state.tupletInput?.members ?? []
  const stagedVoice = staged.length ? {
    ...location.voice,
    events: location.voice.events.filter(item => item.position.tick < state.tick)
  } : undefined
  const pitchLocation = stagedVoice ? { ...location, voice: stagedVoice } : location
  let reference = state.lastPitch
  let pitchTick = state.tick
  const newMember = { mode: state.mode, step, accidental: state.accidental, duration }
  for (const member of [...staged, newMember]) {
    if (member.mode === 'note' && member.step) {
      reference = createInputPitch(pitchLocation, member.step, pitchTick, member.accidental, reference)
      if (!isPersistablePitch(reference)) return undefined
      if (stagedVoice && member !== newMember) {
        stagedVoice.events.push(createNote({
          id: `pending-${pitchTick}`, position: createTimePosition(pitchTick),
          duration: member.duration, pitch: reference
        }))
      }
    }
    pitchTick += durationToTicks(member.duration)
  }
  if (location.voice.events.length === 0) {
    if (state.tick !== 0 || state.tupletInput || state.duration.tuplet ||
      (state.mode === 'note' && !step) ||
      (state.mode === 'rest' && durationToTicks(state.duration) > measureTicks)) return undefined

    // Explicit entry into an authored empty voice uses the normal rhythm planner
    // for duration/remainder/caret rules. Only the user's resulting events enter
    // history; inserts retain an exact inverse back to the originally empty voice
    // (a rhythm-preserving replace command cannot undo to an empty measure).
    const seed = createFullMeasureRest({ id: createId('event') })
    const working = replaceWorkingVoiceEvents(score, state.target, [seed])
    // Empty peer voices still belong to the authored score. They must not block
    // planning this explicit entry, nor be filled as a side effect. This measure
    // is a private clone; the resulting inserts target only the requested voice.
    const planningMeasure = locateInputVoice(working, state.target)!.measure
    planningMeasure.voices = planningMeasure.voices.filter(voice => voice.events.length > 0)
    const planned = buildSequentialInput(working, state, step, createId, onTremoloConflict)
    if (!planned) return undefined
    const commands = planned.command.type === 'score.batch' ? planned.command.commands : [planned.command]
    const preserveAppendVoices = (command: ScoreCommand): ScoreCommand => {
      if (command.type === 'score.batch') return { ...command, commands: command.commands.map(preserveAppendVoices) }
      if (command.type !== 'staff-measure.insert' || command.target.partId !== state.target.partId ||
        command.target.staffId !== state.target.staffId) return command
      return { ...command, measure: { ...command.measure, voices: location.measure.voices.map(voice =>
        command.measure.voices.find(next => next.id === voice.id) ?? createVoice({
          id: voice.id, events: [createFullMeasureRest({ id: createId('event') })]
        })) } }
    }
    return {
      ...planned,
      command: {
        type: 'score.batch',
        commands: commands.flatMap(command => command.type === 'voice-events.replace' &&
          command.target.partId === state.target.partId && command.target.staffId === state.target.staffId &&
          command.target.measureId === state.target.measureId && command.target.voiceId === state.target.voiceId
          ? command.events.map(event => ({ type: 'voice-event.insert' as const, target: state.target, event }))
          : [preserveAppendVoices(command)])
      }
    }
  }
  if (state.tupletInput) {
    return buildTupletSequentialInput(score, state, step, createId)
  }

  if (!event || (state.mode === 'note' && !step)) {
    return undefined
  }

  const nextTick = state.tick + durationToTicks(duration)

  if (inputRest && state.mode === 'rest') {
    return {
      command: { type: 'score.batch', commands: [] },
      eventId: inputRest.id,
      nextState: { ...state, tick: nextTick, accidental: undefined }
    }
  }

  if (nextTick > measureTicks) {
    return state.mode === 'note'
      ? buildTiedSequentialInput(
          score,
          state,
          step!,
          createId,
          location,
          event.id,
          onTremoloConflict
        )
      : undefined
  }

  const pitch =
    state.mode === 'note'
      ? createInputPitch(
          location,
          step!,
          state.tick,
          state.accidental,
          state.lastPitch
        )
      : undefined
  const replacement = pitch
    ? createNote({
        id: event.id,
        position: event.position,
        duration,
        pitch,
        ...sameSpanNoteAttachments(event, duration),
        fermata: inputRest?.fermata,
        breathMark: inputRest?.breathMark
      })
    : createRest({
        id: event.id,
        position: event.position,
        duration: state.duration
      })
  const editCommand = buildRhythmEditCommand(score, {
    target: state.target,
    eventId: event.id,
    event: replacement,
    createId: () => createId('event'),
    onTremoloConflict
  })

  if (!editCommand) {
    return undefined
  }

  if (nextTick < measureTicks) {
    return {
      command: editCommand,
      eventId: event.id,
      nextState: {
        ...state,
        accidental: undefined,
        lastPitch: pitch ?? state.lastPitch,
        tick: nextTick
      }
    }
  }

  const next = ensureNextInputMeasure(score, state.target, location, createId)
  if (!next) return undefined
  return {
    command: next.command
      ? { type: 'score.batch', commands: [editCommand, next.command] }
      : editCommand,
    eventId: event.id,
    nextState: {
      ...state,
      accidental: undefined,
      lastPitch: pitch ?? state.lastPitch,
      target: { ...state.target, measureId: next.measureId, voiceId: next.voiceId },
      tick: 0
    }
  }
}

function buildTupletSequentialInput(
  score: Score,
  state: NoteInputState,
  step: PitchStep | undefined,
  createId: (kind: 'event' | 'measure') => string
): SequentialInputResult | undefined {
  const tupletInput = state.tupletInput!

  if (state.mode === 'note' && !step) {
    return undefined
  }

  const member = {
    mode: state.mode,
    duration: state.duration,
    step,
    accidental: state.accidental
  }
  const members = [...tupletInput.members, member]
  if (tupletInput.nested) {
    const input = { ...tupletInput, members }
    const restId = tupletInput.nested.restId
    if (members.length < tupletInput.actualNotes) {
      return {
        command: { type: 'score.batch', commands: [] },
        eventId: restId,
        pending: true,
        nextState: { ...state, accidental: undefined, tupletInput: input }
      }
    }
    const plan = planNestedTuplet(score, state, input, input.id, index => index === 0 ? restId : createId('event'))
    if (!plan) return undefined
    return {
      command: {
        type: 'voice-content.replace', target: state.target,
        events: plan.events, tuplets: plan.tuplets, editedEventId: plan.lastEventId
      },
      eventId: plan.lastEventId,
      nextState: { ...cancelTupletInput(state), tick: plan.nextTick, accidental: undefined, lastPitch: plan.lastPitch }
    }
  }
  const location = locateInputVoice(score, state.target)

  if (!location) {
    return undefined
  }

  const event = location?.voice.events.find(
    (candidate) => candidate.position.tick === state.tick
  )

  const groupEffectiveTicks = tupletInputEffectiveTicks(tupletInput)
  const groupEndTick = state.tick + groupEffectiveTicks

  if (
    !event ||
    event.type !== 'rest' ||
    groupEndTick > measureDurationTicks(location.measure) ||
    hasProtectedRestInTupletRange(score, location.voice, state.tick, groupEndTick)
  ) {
    return undefined
  }

  const enteredBaseTicks = members.reduce(
    (sum, stagedMember) => sum + unmodifiedDurationTicks(stagedMember.duration),
    0
  )
  const targetBaseTicks = tupletInputTargetBaseTicks(tupletInput)

  if (enteredBaseTicks > targetBaseTicks) {
    return undefined
  }

  if (enteredBaseTicks < targetBaseTicks) {
    return {
      command: {
        type: 'score.batch',
        commands: []
      },
      eventId: event.id,
      pending: true,
      nextState: {
        ...state,
        accidental: undefined,
        tupletInput: {
          ...tupletInput,
          members
        }
      }
    }
  }

  const groupDuration = decomposeDurationTicks(groupEffectiveTicks)

  if (!groupDuration || groupDuration.length !== 1) {
    return undefined
  }

  const spanCommand = buildRhythmEditCommand(score, {
    target: state.target,
    eventId: event.id,
    preserveFollowingPositions: true,
    event: createRest({
      id: event.id,
      position: event.position,
      duration: groupDuration[0]
    }),
    createId: () => createId('event')
  })

  if (!spanCommand || spanCommand.type !== 'voice-events.replace') {
    return undefined
  }

  let workingEvents = spanCommand.events.filter(
    (candidate) => candidate.id !== event.id
  )
  let workingScore = replaceWorkingVoiceEvents(
    score,
    state.target,
    workingEvents
  )
  let tick = state.tick
  const eventIds: string[] = []
  let lastPitch = state.lastPitch

  members.forEach((stagedMember, memberIndex) => {
    const currentLocation = locateInputVoice(workingScore, state.target)

    if (!currentLocation) {
      return
    }

    const eventId = memberIndex === 0 ? event.id : createId('event')
    const pitch =
      stagedMember.mode === 'note'
        ? createInputPitch(
            currentLocation,
            stagedMember.step!,
            tick,
            stagedMember.accidental,
            lastPitch
          )
        : undefined
    const replacement = pitch
      ? createNote({
          id: eventId,
          position: createTimePosition(tick),
          duration: stagedMember.duration,
          pitch
        })
      : createRest({
          id: eventId,
          position: createTimePosition(tick),
          duration: stagedMember.duration
        })
    lastPitch = pitch ?? lastPitch
    workingEvents = sortVoiceEvents([...workingEvents, replacement])
    workingScore = replaceWorkingVoiceEvents(
      workingScore,
      state.target,
      workingEvents
    )
    eventIds.push(eventId)
    tick += durationToTicks(stagedMember.duration)
  })

  const finalLocation = locateInputVoice(workingScore, state.target)

  if (
    !finalLocation ||
    eventIds.length === 0
  ) {
    return undefined
  }

  const lastEventId = eventIds.at(-1)

  if (!lastEventId) {
    return undefined
  }

  const contentCommand: ScoreCommand = {
    type: 'voice-content.replace',
    target: state.target,
    events: preserveFollowingPitchSounds(location.measure, location.voice, finalLocation.voice.events, state.tick),
    tuplets: [
      ...(location.voice.tuplets ?? []),
      {
        id: tupletInput.id,
        eventIds,
        actualNotes: tupletInput.actualNotes,
        normalNotes: tupletInput.normalNotes
      }
    ],
    editedEventId: lastEventId
  }
  const nextDuration = cancelTupletInput(state).duration

  if (groupEndTick < measureDurationTicks(location.measure)) {
    return {
      command: contentCommand,
      eventId: lastEventId,
      nextState: {
        ...state,
        accidental: undefined,
        duration: nextDuration,
        lastPitch,
        tupletInput: undefined,
        tick: groupEndTick
      }
    }
  }

  const next = ensureNextInputMeasure(
    score,
    state.target,
    location,
    createId
  )

  if (!next) {
    return undefined
  }

  return {
    command: combineCommands(contentCommand, next.command),
    eventId: lastEventId,
    nextState: {
      ...state,
      accidental: undefined,
      duration: nextDuration,
      lastPitch,
      tupletInput: undefined,
      target: {
        ...state.target,
        measureId: next.measureId,
        voiceId: next.voiceId
      },
      tick: 0
    }
  }
}

function replaceWorkingVoiceEvents(
  score: Score,
  target: VoiceAddress,
  events: NonNullable<
    Extract<ScoreCommand, { type: 'voice-events.replace' }>['events']
  >
): Score {
  return {
    ...score,
    parts: score.parts.map((part) =>
      part.id !== target.partId
        ? part
        : {
            ...part,
            staves: part.staves.map((staff) =>
              staff.id !== target.staffId
                ? staff
                : {
                    ...staff,
                    measures: staff.measures.map((measure) =>
                      measure.id !== target.measureId
                        ? measure
                        : {
                            ...measure,
                            voices: measure.voices.map((voice) =>
                              voice.id !== target.voiceId
                                ? voice
                                : {
                                    ...voice,
                                    events
                                  }
                            )
                          }
                    )
                  }
            )
          }
    )
  }
}

function replaceWorkingVoiceContent(
  score: Score,
  target: VoiceAddress,
  content: {
    events: VoiceEvent[]
    tuplets: TupletGroup[]
  }
): Score {
  return {
    ...score,
    parts: score.parts.map((part) =>
      part.id !== target.partId
        ? part
        : {
            ...part,
            staves: part.staves.map((staff) =>
              staff.id !== target.staffId
                ? staff
                : {
                    ...staff,
                    measures: staff.measures.map((measure) =>
                      measure.id !== target.measureId
                        ? measure
                        : {
                            ...measure,
                            voices: measure.voices.map((voice) =>
                              voice.id !== target.voiceId
                                ? voice
                                : {
                                    ...voice,
                                    events: content.events,
                                    tuplets: content.tuplets
                                  }
                            )
                          }
                    )
                  }
            )
          }
    )
  }
}

function previewIdSequence(prefix: string, kind: string): () => string {
  let index = 0

  return () => `preview-${prefix}-${kind}-${++index}`
}

function buildSequentialInputAfterMeasureEnd(
  score: Score,
  state: NoteInputState,
  step: PitchStep | undefined,
  createId: (kind: 'event' | 'measure') => string,
  location: NonNullable<ReturnType<typeof locateInputVoice>>,
  onTremoloConflict?: () => void
): SequentialInputResult | undefined {
  const next = ensureNextInputMeasure(score, state.target, location, createId)

  if (!next) {
    return undefined
  }

  const workingScore = next.command
    ? applyScoreCommand(score, next.command).score
    : score
  const nextState: NoteInputState = {
    ...state,
    target: {
      ...state.target,
      measureId: next.measureId,
      voiceId: next.voiceId
    },
    tick: 0
  }
  const input = buildSequentialInput(workingScore, nextState, step, createId, onTremoloConflict)

  if (!input) {
    return undefined
  }

  return {
    ...input,
    eventAddress: input.eventAddress ?? nextState.target,
    command: combineCommands(next.command, input.command)
  }
}

function combineCommands(
  ...commands: Array<ScoreCommand | undefined>
): ScoreCommand {
  const effectiveCommands = commands.filter(hasCommandEffects)

  if (effectiveCommands.length === 0) {
    return {
      type: 'score.batch',
      commands: []
    }
  }

  return effectiveCommands.length === 1
    ? effectiveCommands[0]!
    : {
        type: 'score.batch',
        commands: effectiveCommands
      }
}

function hasCommandEffects(
  command: ScoreCommand | undefined
): command is ScoreCommand {
  return Boolean(
    command &&
      (command.type !== 'score.batch' ||
        command.commands.some(hasCommandEffects))
  )
}

function buildTiedSequentialInput(
  score: Score,
  state: NoteInputState,
  step: PitchStep,
  createId: (kind: 'event' | 'measure') => string,
  initialLocation: NonNullable<ReturnType<typeof locateInputVoice>>,
  firstEventId: string,
  onTremoloConflict?: () => void
): SequentialInputResult | undefined {
  const pitch = createInputPitch(
    initialLocation,
    step,
    state.tick,
    state.accidental,
    state.lastPitch
  )
  const commands: ScoreCommand[] = []
  let workingScore = score
  let remainingTicks = durationToTicks(state.duration)
  let measureId = state.target.measureId
  let tick = state.tick
  let isFirstSegment = true

  while (remainingTicks > 0) {
    let location = locateInputVoice(workingScore, {
      ...state.target,
      measureId
    })

    if (!location) {
      return undefined
    }

    const availableTicks = measureDurationTicks(location.measure) - tick

    if (availableTicks <= 0) {
      const next = ensureNextInputMeasure(
        workingScore,
        state.target,
        location,
        createId
      )

      if (!next) {
        return undefined
      }

      if (next.command) {
        commands.push(next.command)
        workingScore = applyScoreCommand(workingScore, next.command).score
      }

      measureId = next.measureId
      tick = 0
      continue
    }

    const spanTicks = Math.min(remainingTicks, availableTicks)
    const durations = decomposeDurationTicks(spanTicks)

    if (!durations) {
      return undefined
    }

    for (const duration of durations) {
      location = locateInputVoice(workingScore, {
        ...state.target,
        measureId
      })
      const event = location?.voice.events.find(
        (candidate) => candidate.position.tick === tick
      )

      if (!location || !event) {
        return undefined
      }

      const segmentTicks = durationToTicks(duration)
      const hasPrevious = !isFirstSegment
      const hasNext = remainingTicks > segmentTicks
      const note = createNote({
        id: event.id,
        position: event.position,
        duration,
        pitch,
        ...sameSpanNoteAttachments(event, duration),
        ties:
          hasPrevious || hasNext
            ? {
                stop: hasPrevious || undefined,
                start: hasNext || undefined
              }
            : undefined
      })
      const command = buildRhythmEditCommand(workingScore, {
        target: {
          ...state.target,
          measureId
        },
        eventId: event.id,
        event: note,
        createId: () => createId('event'),
        onTremoloConflict
      })

      if (!command) {
        return undefined
      }

      commands.push(command)
      workingScore = applyScoreCommand(workingScore, command).score
      remainingTicks -= segmentTicks
      tick += segmentTicks
      isFirstSegment = false
    }
  }

  let finalLocation = locateInputVoice(workingScore, {
    ...state.target,
    measureId
  })

  if (!finalLocation) {
    return undefined
  }

  if (tick === measureDurationTicks(finalLocation.measure)) {
    const next = ensureNextInputMeasure(
      workingScore,
      state.target,
      finalLocation,
      createId
    )

    if (!next) {
      return undefined
    }

    if (next.command) {
      commands.push(next.command)
      workingScore = applyScoreCommand(workingScore, next.command).score
    }

    measureId = next.measureId
    tick = 0
    finalLocation = locateInputVoice(workingScore, {
      ...state.target,
      measureId
    })

    if (!finalLocation) {
      return undefined
    }
  }

  return {
    command: {
      type: 'score.batch',
      commands
    },
    eventId: firstEventId,
    nextState: {
      ...state,
      accidental: undefined,
      lastPitch: pitch,
      target: {
        ...state.target,
        measureId,
        voiceId: finalLocation.voice.id
      },
      tick
    }
  }
}

// The manual structural builder is also the authority for an aligned score's
// appended column. Extract only the new measures as insert commands: existing
// music/markings must not be replaced by the planner's pre-entry snapshot.
function buildAlignedInputAppend(
  score: Score,
  target: VoiceAddress,
  createId: (kind: 'event' | 'measure') => string
): { command: ScoreCommand; measureId: string; voiceId: string } | undefined {
  const edit = buildInsertMeasureAfter(score, target.measureId, createId)
  if (!edit || edit.selection.type !== 'event' ||
    edit.selection.address?.partId !== target.partId || edit.selection.address.staffId !== target.staffId) return undefined
  const planned = applyScoreCommand(score, edit.command).score
  const commands: ScoreCommand[] = []
  let active: { measureId: string; voiceId: string } | undefined
  for (const [partIndex, part] of planned.parts.entries()) for (const [staffIndex, staff] of part.staves.entries()) {
    const previous = score.parts[partIndex].staves[staffIndex]
    const measure = staff.measures[previous.measures.length]
    if (!measure || staff.measures.length !== previous.measures.length + 1) return undefined
    commands.push({ type: 'staff-measure.insert', target: { partId: part.id, staffId: staff.id }, measure })
    if (part.id === target.partId && staff.id === target.staffId) {
      if (measure.id !== edit.selection.address.measureId) return undefined
      const voice = measure.voices.find(voice => voice.id === target.voiceId) ?? measure.voices[0]
      if (!voice) return undefined
      active = { measureId: measure.id, voiceId: voice.id }
    }
  }
  return active ? { ...active, command: commands.length === 1 ? commands[0] : { type: 'score.batch', commands } } : undefined
}

function ensureNextInputMeasure(
  score: Score,
  target: VoiceAddress,
  location: NonNullable<ReturnType<typeof locateInputVoice>>,
  createId: (kind: 'event' | 'measure') => string
): {
  command?: ScoreCommand
  measureId: string
  voiceId: string
} | undefined {
  const nextMeasure = location.staff.measures[location.measureIndex + 1]

  if (nextMeasure) {
    const nextVoice = nextMeasure.voices.find(voice => voice.id === target.voiceId)
    if (nextVoice) return { measureId: nextMeasure.id, voiceId: nextVoice.id }

    if (/^voice-[1-9]\d*$/.test(target.voiceId)) {
      const voice = createVoice({
        id: target.voiceId,
        events: [createFullMeasureRest({ id: createId('event') })]
      })
      return {
        measureId: nextMeasure.id,
        voiceId: voice.id,
        command: {
          type: 'staff-measure.voices.replace',
          target: { partId: target.partId, staffId: target.staffId },
          measureId: nextMeasure.id,
          voices: sortScoreVoices([...nextMeasure.voices, voice])
        }
      }
    }

    const firstVoice = nextMeasure.voices[0]
    return firstVoice ? { measureId: nextMeasure.id, voiceId: firstVoice.id } : undefined
  }

  const aligned = buildAlignedInputAppend(score, { ...target, measureId: location.measure.id }, createId)
  if (aligned) return aligned

  // Keep the existing unaligned-import behavior separate from aligned authoring.
  const measureId = createId('measure')
  const measure = createMeasure({
    id: measureId,
    number: location.measure.number + 1,
    clef: { ...location.measure.clef },
    transposition: location.measure.transposition,
    keySignature: { ...location.measure.keySignature },
    timeSignature: { ...location.measure.timeSignature },
    voices: [
      createVoice({
        id: target.voiceId,
        events: [
          createFullMeasureRest({
            id: createId('event')
          })
        ]
      })
    ]
  })

  return {
    measureId,
    voiceId: target.voiceId,
    command: {
      type: 'staff-measure.insert',
      target: {
        partId: target.partId,
        staffId: target.staffId
      },
      measure
    }
  }
}

function createInputPitch(
  location: NonNullable<ReturnType<typeof locateInputVoice>>,
  step: PitchStep,
  tick: Tick,
  accidental?: Pitch['alter'],
  referencePitch?: Pitch
): Pitch {
  const reference = referencePitch ?? findPreviousPitch(location, tick)
  return nearestPitchAt({
    measure: location.measure,
    voice: location.voice,
    step,
    tick,
    override: accidental,
    reference
  })
}

function findPreviousPitch(
  location: NonNullable<ReturnType<typeof locateInputVoice>>,
  tick: Tick
): Pitch | undefined {
  const currentMeasureNote = sortVoiceEvents(location.voice.events)
    .filter(
      (event) =>
        event.type === 'note' &&
        event.position.tick < tick
    )
    .at(-1)

  if (currentMeasureNote?.type === 'note') {
    return resolveNotePitch(
      location.measure,
      location.voice,
      currentMeasureNote
    )
  }

  for (
    let measureIndex = location.measureIndex - 1;
    measureIndex >= 0;
    measureIndex -= 1
  ) {
    const voice =
      location.staff.measures[measureIndex].voices.find(
        (candidate) => candidate.id === location.voice.id
      ) ?? location.staff.measures[measureIndex].voices[0]
    const note = sortVoiceEvents(voice?.events ?? [])
      .filter((event) => event.type === 'note')
      .at(-1)

    if (note?.type === 'note') {
      return resolveNotePitch(
        location.staff.measures[measureIndex],
        voice!,
        note
      )
    }
  }

  return undefined
}

function locateInputVoice(score: Score, target: VoiceAddress) {
  const part = score.parts.find((candidate) => candidate.id === target.partId)
  const staff = part?.staves.find(
    (candidate) => candidate.id === target.staffId
  )
  const measureIndex =
    staff?.measures.findIndex(
      (candidate) => candidate.id === target.measureId
    ) ?? -1
  const measure = measureIndex >= 0 ? staff?.measures[measureIndex] : undefined
  const voice = measure?.voices.find(
    (candidate) => candidate.id === target.voiceId
  )

  return staff && measure && voice
    ? {
        staff,
        measure,
        measureIndex,
        voice
      }
    : undefined
}
