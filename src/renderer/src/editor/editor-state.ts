import { collectSpanEndpointIds, hairpinEndsAtMeasureBoundary, hairpinEndTick, inspectSpanEndpointChanges, isLinkedNote, isOctaveEndpoint, isRestBoundary } from '../../../score-core/span-references'
import { equalSpanEngraving } from '../../../project/span-engraving'
import type {
  Duration,
  DurationValue,
  Hairpin,
  HairpinTimeEnd,
  Measure,
  Note,
  OctaveShift,
  PitchStep,
  Rest,
  Score,
  ScoreCommand,
  Slur,
  VoiceAddress,
  TremoloPair,
  TupletGroup,
  VoiceEvent
} from '../../../score-core'
import {
  MAX_AUGMENTATION_DOTS,
  applyScoreCommand,
  buildRhythmDeleteCommand,
  buildRhythmEditCommand,
  collectOctaveShiftOffsets,
  collectTiePairs,
  collectUnsupportedChordTieWarnings,
  convertOctaveShiftPitches,
  createFullMeasureRest,
  createNote,
  createRest,
  createDuration as createScoreDuration,
  createTimePosition,
  decomposeDurationTicks,
  durationToTicks,
  effectiveAlterAt,
  findTremoloPairForEvent,
  isCompoundTripletRatio,
  isFlatCompoundTupletMember,
  measureDurationTicks,
  pitchToMidi,
  preserveFollowingPitchSounds,
  resolveTremoloPairs,
  sameTremoloDuration,
  sameVoiceEvents,
  sortVoiceEvents,
  validateMeasureRhythm,
  validateVoiceTuplets,
  voiceEventDurationTicks
} from '../../../score-core'

export type EditorMode = 'select' | 'note' | 'rest'

export type SelectionEventTypeFilter = 'notes' | 'rests' | 'notes-and-rests'

export interface SelectionFilter {
  eventTypes?: SelectionEventTypeFilter
}

export type EditorSelection =
  | {
      type: 'event'
      eventId: string
      address?: VoiceAddress
    }
  | {
      type: 'measure'
      measureId: string
      address?: VoiceAddress
    }
  | {
      type: 'range'
      anchorEventId: string
      focusEventId: string
      eventIds: string[]
      wholeMeasureRange?: true
      address?: VoiceAddress
    }

interface RangeEditResult {
  cutBlockedByOctavePitch?: boolean
  cutBlockedByOpenSpan?: boolean
  cutBlockedByOpenTremolo?: boolean
  command?: ScoreCommand
  pastedEventCount?: number
  pastedSelection?: EditorSelection
  replacedMeasureCount?: number
  requiredMeasureCount?: number
  removedSlurCount?: number
  addedSlurCount?: number
  reconnectedSlurCount?: number
  reusedSlurCount?: number
  addedHairpinCount?: number
  reusedHairpinCount?: number
  reconnectedHairpinCount?: number
  addedOctaveShiftCount?: number
  reusedOctaveShiftCount?: number
  blockedByOctaveEndpoint?: boolean
  blockedBySpanAnchor?: boolean
  blockedByLinkedNote?: boolean
  blockedByOpenTremolo?: boolean
  convertedNoteCount?: number
  deleteBlockedBy?: 'filter-mismatch' | 'tuplet-rest' | 'noncontiguous-range' | 'unchanged-rest'
  pasteBlockedBy?: 'filtered-measure-range' | 'filtered-measure-start' | 'destination-tie' | 'destination-tremolo' | 'pasted-tie' | 'tremolo-tie' |
    'octave-staff-tie' | 'octave-staff-pitch' | 'cut-octave-pitch' | 'cut-transposition' | 'tuplet-boundary' |
    'crossbar-selection' | 'partial-rest-duration' | 'rest-length' | 'measure-run-target'
  mismatchedMeasureIndex?: number
  mismatchedMeasureIsPartial?: boolean
  filteredEventCount?: number
}

export interface EventLocation {
  address: VoiceAddress
  event: VoiceEvent
  eventIndex: number
  measure: Measure
  measureNumber: number
}

export interface MeasureLocation {
  address: VoiceAddress
  measure: Measure
  measureNumber: number
  events: VoiceEvent[]
}

export interface RangeClipboardEvent {
  relativeTick: number
  event: VoiceEvent
  sourceTransposition?: number
  sourceAccidentals?: {
    pitch: Note['pitch']['alter']
    pitches?: Note['pitch']['alter'][]
    gracePitches?: Note['pitch']['alter'][]
  }
}

export interface RangeClipboard {
  // Present for a cut even if none of its notes had an octave shift.
  cutOctaveOffsets?: ReadonlyMap<string, number>
  durationTicks: number
  measureDurations?: readonly number[]
  // Present when a multi-bar selection contains only part of an edge bar.
  measureStartTicks?: readonly number[]
  sourceMeasureIds?: readonly string[]
  eventCount: number
  events: RangeClipboardEvent[]
  hairpins?: Hairpin[]
  slurs?: Slur[]
  octaveShifts?: OctaveShift[]
  tremoloPairs?: TremoloPair[]
  tuplets?: TupletGroup[]
}

export const durationLabels: Record<DurationValue, string> = {
  whole: '온음표',
  half: '2분음표',
  quarter: '4분음표',
  eighth: '8분음표',
  '16th': '16분음표',
  '32nd': '32분음표',
  '64th': '64분음표'
}

export function locateEvent(
  score: Score,
  eventId: string,
  address?: VoiceAddress
): EventLocation | undefined {
  if (address) {
    return locateEventAtAddress(score, eventId, address)
  }

  for (const part of score.parts) {
    for (const staff of part.staves) {
      for (const measure of staff.measures) {
        for (const voice of measure.voices) {
          const eventIndex = voice.events.findIndex((event) => event.id === eventId)

          if (eventIndex !== -1) {
            return {
              address: {
                partId: part.id,
                staffId: staff.id,
                measureId: measure.id,
                voiceId: voice.id
              },
              event: voice.events[eventIndex],
              eventIndex,
              measure,
              measureNumber: measure.number
            }
          }
        }
      }
    }
  }

  return undefined
}

export function locateMeasure(
  score: Score,
  measureId: string,
  address?: VoiceAddress
): MeasureLocation | undefined {
  if (address) {
    return locateMeasureAtAddress(score, measureId, address)
  }

  for (const part of score.parts) {
    for (const staff of part.staves) {
      const measure = staff.measures.find((candidate) => candidate.id === measureId)
      const voice = measure?.voices[0]

      if (measure && voice) {
        return {
          address: {
            partId: part.id,
            staffId: staff.id,
            measureId: measure.id,
            voiceId: voice.id
          },
          measure,
          measureNumber: measure.number,
          events: sortVoiceEvents(voice.events)
        }
      }
    }
  }

  return undefined
}

function locateEventAtAddress(
  score: Score,
  eventId: string,
  address: VoiceAddress
): EventLocation | undefined {
  const location = locateMeasureAtAddress(score, address.measureId, address)
  const eventIndex = location?.events.findIndex((event) => event.id === eventId)

  if (location && eventIndex !== undefined && eventIndex !== -1) {
    return {
      address: location.address,
      event: location.events[eventIndex],
      eventIndex,
      measure: location.measure,
      measureNumber: location.measureNumber
    }
  }

  const part = score.parts.find((candidate) => candidate.id === address.partId)
  const staff = part?.staves.find((candidate) => candidate.id === address.staffId)

  if (!part || !staff) {
    return undefined
  }

  for (const measure of staff.measures) {
    const voice = measure.voices.find(
      (candidate) => candidate.id === address.voiceId
    )
    const events = sortVoiceEvents(voice?.events ?? [])
    const nextEventIndex = events.findIndex((event) => event.id === eventId)

    if (voice && nextEventIndex !== -1) {
      return {
        address: {
          partId: part.id,
          staffId: staff.id,
          measureId: measure.id,
          voiceId: voice.id
        },
        event: events[nextEventIndex],
        eventIndex: nextEventIndex,
        measure,
        measureNumber: measure.number
      }
    }
  }

  return undefined
}

function locateMeasureAtAddress(
  score: Score,
  measureId: string,
  address: VoiceAddress
): MeasureLocation | undefined {
  const part = score.parts.find((candidate) => candidate.id === address.partId)
  const staff = part?.staves.find((candidate) => candidate.id === address.staffId)
  const measure = staff?.measures.find((candidate) => candidate.id === measureId)
  const voice =
    measure?.voices.find((candidate) => candidate.id === address.voiceId) ??
    measure?.voices[0]

  if (!measure || !voice) {
    return undefined
  }

  return {
    address: {
      partId: part!.id,
      staffId: staff!.id,
      measureId: measure.id,
      voiceId: voice.id
    },
    measure,
    measureNumber: measure.number,
    events: sortVoiceEvents(voice.events)
  }
}

export function createEventSelection(
  score: Score,
  eventId: string,
  address?: VoiceAddress
): EditorSelection {
  const location = locateEvent(score, eventId, address)

  return location
    ? {
        type: 'event',
        eventId,
        address: location.address
      }
    : {
        type: 'event',
        eventId
      }
}

export function createMeasureSelection(
  score: Score,
  measureId: string,
  address?: VoiceAddress
): EditorSelection {
  const location = locateMeasure(score, measureId, address)

  return location
    ? {
        type: 'measure',
        measureId,
        address: location.address
      }
    : {
        type: 'measure',
        measureId
      }
}

export function createRangeSelection(
  score: Score,
  anchorEventId: string,
  focusEventId: string,
  address?: VoiceAddress
): EditorSelection | undefined {
  const anchor = locateEvent(score, anchorEventId, address)
  const focus = locateEvent(score, focusEventId, address ?? anchor?.address)

  if (!anchor || !focus || !sameVoiceAddress(anchor.address, focus.address)) {
    return undefined
  }

  const eventIds = getVoiceEventIds(score, anchor.address)
  const anchorIndex = eventIds.indexOf(anchorEventId)
  const focusIndex = eventIds.indexOf(focusEventId)

  if (anchorIndex === -1 || focusIndex === -1) {
    return undefined
  }

  const startIndex = Math.min(anchorIndex, focusIndex)
  const endIndex = Math.max(anchorIndex, focusIndex)
  const selectedEventIds = eventIds.slice(startIndex, endIndex + 1)

  return selectedEventIds.length === 1
    ? {
        type: 'event',
        eventId: focusEventId,
        address: focus.address
      }
    : {
        type: 'range',
        anchorEventId,
        focusEventId,
        eventIds: selectedEventIds,
        address: anchor.address
      }
}

export function extendSelectionToMeasure(
  score: Score, selection: EditorSelection, measureId: string
): EditorSelection | undefined {
  const anchorAddress = selection.type === 'measure'
    ? locateMeasure(score, selection.measureId, selection.address)?.address
    : locateEvent(score, selection.type === 'range' ? selection.anchorEventId : selection.eventId, selection.address)?.address
  if (!anchorAddress || (selection.address && !sameVoiceAddress(selection.address, anchorAddress))) return undefined

  const anchor = locateSelectedMeasureRange(score, {
    type: 'measure', measureId: anchorAddress.measureId, address: anchorAddress
  })
  if (!anchor) return undefined
  if (measureId === anchor.measure.id) {
    return { type: 'measure', measureId, address: anchor.address }
  }

  const focus = locateSelectedMeasureRange(score, { type: 'measure', measureId, address: anchor.address })
  if (!focus) return undefined

  const staff = score.parts.find(part => part.id === anchor.address.partId)
    ?.staves.find(staff => staff.id === anchor.address.staffId)
  if (!staff) return undefined
  const forward = staff.measures.indexOf(anchor.measure) < staff.measures.indexOf(focus.measure)
  // Keep the original anchor measure even when selecting backwards or changing direction.
  const anchorEvent = forward ? anchor.events[0] : anchor.events[anchor.events.length - 1]
  const focusEvent = forward ? focus.events[focus.events.length - 1] : focus.events[0]
  const range = createRangeSelection(score, anchorEvent.id, focusEvent.id, anchor.address)
  return range?.type === 'range' && locateMeasureRun(score, range)
    ? { ...range, wholeMeasureRange: true }
    : undefined
}

export function getSelectionFocusEventId(
  selection: EditorSelection
): string | undefined {
  if (selection.type === 'event') {
    return selection.eventId
  }

  if (selection.type === 'range') {
    return selection.focusEventId
  }

  return undefined
}

export function getSelectedEventIds(selection: EditorSelection): string[] {
  if (selection.type === 'event') {
    return [selection.eventId]
  }

  if (selection.type === 'range') {
    return selection.eventIds
  }

  return []
}

export function getFilteredSelectedEventIds(
  score: Score,
  selection: EditorSelection,
  filter: SelectionFilter
): string[] {
  const eventIds = getSelectedEventIds(selection)

  if (!filter.eventTypes || filter.eventTypes === 'notes-and-rests') {
    return eventIds.filter((eventId) =>
      Boolean(locateEvent(score, eventId, selection.address))
    )
  }

  return eventIds.filter((eventId) => {
    const location = locateEvent(score, eventId, selection.address)

    if (!location) {
      return false
    }

    return filter.eventTypes === 'notes'
      ? location.event.type === 'note'
      : location.event.type === 'rest'
  })
}

export function planSelectedTremoloPair(score: Score, selection: EditorSelection): { active: boolean; command: ScoreCommand } | undefined {
  if (selection.type !== 'range' || selection.eventIds.length !== 2) return undefined
  const range = locateSelectionRange(score, selection)
  if (range?.events.length !== 2) return undefined
  const [start, end] = range.events
  const pairs = range.voice.tremoloPairs ?? []
  const current = pairs.find(pair => pair.startEventId === start.id && pair.endEventId === end.id)
  const tremoloPairs = current ? pairs.filter(pair => pair !== current)
    : [...pairs, { startEventId: start.id, endEventId: end.id, marks: 2 as const }]
  if (resolveTremoloPairs({ ...range.voice, tremoloPairs }).length !== tremoloPairs.length) return undefined
  return { active: Boolean(current), command: { type: 'voice-tremolos.replace', target: range.address, tremoloPairs } }
}

export function buildRangeClipboard(
  score: Score,
  selection: EditorSelection
): RangeClipboard | undefined {
  return buildRangeCopyResult(score, selection).clipboard
}

interface RangeCopyResult {
  clipboard?: RangeClipboard
  blockedBy?: 'filter-mismatch' | 'filtered-gap' | 'filtered-measure-run' | 'measure-span-anchor' | 'tie-boundary' | 'tuplet-boundary'
}

function buildRangeCopyResult(score: Score, selection: EditorSelection, filter: SelectionFilter = {}): RangeCopyResult {
  const measures = locateMeasureRun(score, selection, selection.type === 'measure'
    ? { count: 1 }
    : { allowPartial: true })
  if (!measures) {
    const range = locateSelectionRange(score, selection)
    if (!range) return {}
    const tuplets = completeTupletsWithinRange(range)
    if (!tuplets) return { blockedBy: 'tuplet-boundary' }
    const clipboard = copyMeasureRange(range, tuplets)
    if (!clipboard) return { clipboard }
    if (!hasClosedClipboardTies(score, range.events)) return { blockedBy: 'tie-boundary' }
    const slurs = containedNoteSpans(score.slurs, [range])
    if (slurs.length) clipboard.slurs = structuredClone(slurs)
    const octaveShifts = containedNoteSpans(score.octaveShifts, [range], true)
    if (octaveShifts.length) clipboard.octaveShifts = structuredClone(octaveShifts)
    if (!score.hairpins?.length) return { clipboard }
    const selected = new Map(range.events.map(event => [event.id, event]))
    const endTick = range.events[0].position.tick + clipboard.durationTicks
    const hairpins = score.hairpins.filter(span => {
      const start = selected.get(span.startEventId)
      if (!start) return false
      if (span.endTime) {
        return span.endTime.measureId === range.address.measureId && span.endTime.voiceId === range.address.voiceId &&
          span.endTime.tick > start.position.tick && span.endTime.tick <= endTick
      }
      const end = selected.get(span.endEventId)
      return end !== undefined && (span.endAnchor !== undefined || end.position.tick > start.position.tick)
    })
    return { clipboard: hairpins.length
      ? { ...clipboard, hairpins: structuredClone(hairpins), sourceMeasureIds: [range.measure.id] }
      : clipboard }
  }
  if (selection.type === 'measure' && filter.eventTypes && filter.eventTypes !== 'notes-and-rests') {
    const type = filter.eventTypes === 'notes' ? 'note' : 'rest'
    if (measures[0].events.some(event => event.type !== type)) return { blockedBy: 'filtered-measure-run' }
  }
  if (!hasClosedClipboardTies(score, measures.flatMap(range => range.events))) return { blockedBy: 'tie-boundary' }
  const hairpins = containedMeasureRunHairpins(score, measures)
  const slurs = containedNoteSpans(score.slurs, measures)
  const octaveShifts = containedNoteSpans(score.octaveShifts, measures, true)
  const copiedHairpins = new Set(hairpins)
  const copiedSlurs = new Set(slurs)
  const copiedOctaves = new Set(octaveShifts)
  const endpoints = collectSpanEndpointIds(hairpins.length || slurs.length || octaveShifts.length
    ? { ...score, hairpins: score.hairpins?.filter(span => !copiedHairpins.has(span)),
      slurs: score.slurs?.filter(span => !copiedSlurs.has(span)),
      octaveShifts: score.octaveShifts?.filter(span => !copiedOctaves.has(span)) }
    : score)
  const measureDurations: number[] = []
  const partial = measures.some(range => range.events.length !== range.voice.events.length)
  const events: RangeClipboardEvent[] = []
  const tremoloPairs: TremoloPair[] = []
  const tuplets: TupletGroup[] = []
  let durationTicks = 0
  for (const measure of measures) {
    if (measure.events.some(event => endpoints.has(event.id))) return { blockedBy: 'measure-span-anchor' }
    const groups = completeTupletsWithinRange(measure)
    if (!groups) return { blockedBy: 'tuplet-boundary' }
    const bar = copyMeasureRange(measure, groups)
    if (!bar) return {}
    measureDurations.push(bar.durationTicks)
    if (bar.tremoloPairs) tremoloPairs.push(...bar.tremoloPairs)
    if (bar.tuplets) tuplets.push(...bar.tuplets)
    for (const event of bar.events) {
      events.push({ ...event, relativeTick: event.relativeTick + durationTicks })
    }
    durationTicks += bar.durationTicks
  }
  return {
    clipboard: { measureDurations, durationTicks, eventCount: events.length, events,
      ...(partial ? { measureStartTicks: measures.map(range => range.events[0].position.tick) } : {}),
      ...(hairpins.length ? { hairpins: structuredClone(hairpins), sourceMeasureIds: measures.map(range => range.measure.id) } : {}),
      ...(slurs.length ? { slurs: structuredClone(slurs) } : {}),
      ...(octaveShifts.length ? { octaveShifts: structuredClone(octaveShifts) } : {}),
      ...(tuplets.length ? { tuplets } : {}),
      ...(tremoloPairs.length ? { tremoloPairs } : {}) }
  }
}

type MeasureEventRange = NonNullable<ReturnType<typeof locateSelectionRange>>

function rangeEndTick(range: MeasureEventRange): number {
  const last = range.events[range.events.length - 1]
  return last.position.tick + voiceEventDurationTicks(last, range.measure)
}

function completeTupletsWithinRange(range: MeasureEventRange): TupletGroup[] | undefined {
  const groups = range.voice.tuplets
  if (!groups?.length) return []
  const ids = new Set(range.events.map(event => event.id))
  const selected = groups.filter(group => group.eventIds.some(id => ids.has(id)))
  if (selected.some(group => !group.eventIds.every(id => ids.has(id)))) return undefined
  return selected
}

function containedNoteSpans<T extends { startEventId: string; endEventId: string }>(
  spans: readonly T[] | undefined, measures: readonly MeasureEventRange[], allowOneNote = false
): T[] {
  if (!spans?.length) return []
  const selected = new Map<string, number>()
  for (const { events } of measures) {
    for (const event of events) {
      if (event.type === 'note') selected.set(event.id, selected.size)
    }
  }
  return spans.filter(span => {
    const start = selected.get(span.startEventId)
    const end = selected.get(span.endEventId)
    return start !== undefined && end !== undefined && (start < end || (allowOneNote && start === end))
  })
}

function containedMeasureRunHairpins(score: Score, measures: readonly MeasureEventRange[]): Hairpin[] {
  if (!score.hairpins?.length) return []
  const bars = new Map(measures.map((range, index) => [range.measure.id, { range, index }]))
  const anchors = new Map<string, { index: number; event: VoiceEvent }>()
  for (const [index, range] of measures.entries()) {
    for (const event of range.events) anchors.set(event.id, { index, event })
  }
  return score.hairpins.filter(span => {
    const start = anchors.get(span.startEventId)
    if (!start) return false
    if (span.endTime) {
      const end = bars.get(span.endTime.measureId)
      return Boolean(end && end.range.address.voiceId === span.endTime.voiceId &&
        span.endTime.tick >= end.range.events[0].position.tick && span.endTime.tick <= rangeEndTick(end.range) &&
        (end.index > start.index || (end.index === start.index && span.endTime.tick > start.event.position.tick)))
    }
    const end = anchors.get(span.endEventId)
    if (!end || end.index < start.index) return false
    if (end.index > start.index) return true
    const { measure, address: { voiceId } } = measures[start.index]
    return hairpinEndTick(span.endAnchor,
      { measure, voiceId, event: start.event }, { measure, voiceId, event: end.event }) > start.event.position.tick
  })
}

function containedTremoloPairs(pairs: readonly TremoloPair[] | undefined, events: readonly VoiceEvent[]): TremoloPair[] {
  if (!pairs?.length) return []
  const ids = new Set(events.map(event => event.id))
  return pairs.filter(pair => ids.has(pair.startEventId) && ids.has(pair.endEventId))
}

function copyMeasureRange(range: MeasureEventRange, tuplets: TupletGroup[]): RangeClipboard | undefined {
  if (!isSimpleRange(range.events, { allowFullMeasureRest: true, allowTies: true, allowTuplets: tuplets.length > 0 }) ||
    !isContiguousRange(range.events)) return undefined
  const startTick = range.events[0].position.tick
  const endTick = rangeEndTick(range)
  const tremoloPairs = containedTremoloPairs(range.voice.tremoloPairs, range.events)
  const transposition = measureTranspositionSemitones(range.measure)

  return {
    ...(tremoloPairs.length ? { tremoloPairs } : {}),
    ...(tuplets.length ? { tuplets: structuredClone(tuplets) } : {}),
    durationTicks: endTick - startTick,
    eventCount: range.events.length,
    events: range.events.map((event) => ({
      relativeTick: event.position.tick - startTick,
      event,
      ...(event.type === 'note' ? {
        ...(transposition ? { sourceTransposition: transposition } : {}),
        sourceAccidentals: clipboardAccidentals(range.measure, range.voice, event)
      } : {})
    }))
  }
}

function hasTieFlag(event: VoiceEvent): event is Note {
  return event.type === 'note' && Boolean(event.ties?.start || event.ties?.stop)
}

function measureTranspositionSemitones(measure: Measure): number {
  return (measure.transposition?.chromatic ?? 0) + 12 * (measure.transposition?.octaveChange ?? 0)
}

function preservesCutTransposition(measure: Measure, events: readonly RangeClipboardEvent[]): boolean {
  const destination = measureTranspositionSemitones(measure)
  return events.every(({ event, sourceTransposition }) => event.type !== 'note' || (sourceTransposition ?? 0) === destination)
}

function hasClosedClipboardTies(score: Score, events: readonly VoiceEvent[]): boolean {
  const tied = events.filter(hasTieFlag)
  if (!tied.length) return true
  const ids = new Set(tied.map(note => note.id))
  const endpoints = tied.reduce((count, note) => count + Number(Boolean(note.ties?.start)) + Number(Boolean(note.ties?.stop)), 0)
  const inRange = ({ fromEventId, toEventId }: { fromEventId: string; toEventId: string }) =>
    ids.has(fromEventId) && ids.has(toEventId)
  const hasChord = tied.some(note => (note.pitches?.length ?? 0) > 1)
  const pairs = collectTiePairs(score).filter(inRange)
  if (pairs.length * 2 !== endpoints || (hasChord && collectUnsupportedChordTieWarnings(score).some(inRange))) return false

  const performed = convertOctaveShiftPitches(score, 'performed')
  if (performed !== score && (collectTiePairs(performed).filter(inRange).length !== pairs.length ||
      (hasChord && collectUnsupportedChordTieWarnings(performed).some(inRange)))) return false

  const transposition = new Map<string, number>()
  for (const part of score.parts) for (const staff of part.staves) for (const measure of staff.measures) {
    if (!measure.transposition) continue
    const semitones = measureTranspositionSemitones(measure)
    for (const voice of measure.voices) for (const event of voice.events) {
      if (ids.has(event.id)) transposition.set(event.id, semitones)
    }
  }
  return pairs.every(({ fromEventId, toEventId }) =>
    (transposition.get(fromEventId) ?? 0) === (transposition.get(toEventId) ?? 0))
}

export function captureCutClipboard(score: Score, clipboard: RangeClipboard): RangeClipboard {
  const offsets = collectOctaveShiftOffsets(score)
  const cutOctaveOffsets = new Map<string, number>()
  for (const { event } of clipboard.events) {
    const shift = offsets.get(event.id)
    if (shift) cutOctaveOffsets.set(event.id, shift)
  }
  return { ...clipboard, cutOctaveOffsets }
}

function hasCutOctaveContext(score: Score, clipboard: RangeClipboard): boolean {
  return Boolean(clipboard.cutOctaveOffsets &&
    (clipboard.cutOctaveOffsets.size || clipboard.octaveShifts?.length || score.octaveShifts?.length))
}

function validatePastedSpans(
  score: Score, result: RangeEditResult, pasted: readonly VoiceEvent[] | undefined, clipboard: RangeClipboard
): RangeEditResult {
  const cutOffsets = hasCutOctaveContext(score, clipboard) ? clipboard.cutOctaveOffsets : undefined
  if (!result.command || (!pasted?.some(hasTieFlag) && !result.addedOctaveShiftCount && !cutOffsets)) return result
  const next = applyScoreCommand(score, result.command).score
  if (pasted && !hasClosedClipboardTies(next, pasted)) {
    return { pasteBlockedBy: 'pasted-tie' }
  }
  if (result.addedOctaveShiftCount && !preservesUntouchedTies(score, next)) {
    return { pasteBlockedBy: 'octave-staff-tie' }
  }
  if (cutOffsets) {
    const nextOffsets = collectOctaveShiftOffsets(next)
    if (result.addedOctaveShiftCount && !preservesUntouchedOctavePitches(score, next, nextOffsets)) {
      return { pasteBlockedBy: 'octave-staff-pitch' }
    }
    if (pasted?.some((event, index) => event.type === 'note' &&
      (nextOffsets.get(event.id) ?? 0) !== (cutOffsets.get(clipboard.events[index].event.id) ?? 0))) {
      return { pasteBlockedBy: 'cut-octave-pitch' }
    }
  }
  return result
}

function preservesUntouchedOctavePitches(before: Score, after: Score, afterOffsets: ReadonlyMap<string, number>): boolean {
  const beforeOffsets = collectOctaveShiftOffsets(before)
  const survivingIds = new Set(getScoreEventIds(after))
  return getScoreEventIds(before).every(id =>
    !survivingIds.has(id) || (beforeOffsets.get(id) ?? 0) === (afterOffsets.get(id) ?? 0))
}

function preservesUntouchedTies(before: Score, after: Score): boolean {
  const previous = collectTiePairs(convertOctaveShiftPitches(before, 'performed'))
  if (!previous.length) return true
  const survivingIds = new Set(getScoreEventIds(after))
  const performed = new Map(collectTiePairs(convertOctaveShiftPitches(after, 'performed'))
    .map(({ fromEventId, toEventId }) => [fromEventId, toEventId]))
  return previous.every(({ fromEventId, toEventId }) =>
    !survivingIds.has(fromEventId) || !survivingIds.has(toEventId) || performed.get(fromEventId) === toEventId)
}

export function buildFilteredRangeCopyResult(
  score: Score,
  selection: EditorSelection,
  filter: SelectionFilter
): RangeCopyResult {
  if (selection.type === 'measure') return buildRangeCopyResult(score, selection, filter)
  const filteredSelection = filterSelectionEvents(score, selection, filter)
  if (!filteredSelection) return { blockedBy: 'filter-mismatch' }

  const shortened = selection.type === 'range' && filteredSelection.type === 'range' &&
    filteredSelection.eventIds.length !== selection.eventIds.length
  if (shortened && locateMeasureRun(score, selection, { allowPartial: true })) return { blockedBy: 'filtered-measure-run' }
  const result = buildRangeCopyResult(score, filteredSelection)
  if (result.clipboard || result.blockedBy) return result
  if (!shortened) return {}

  const original = locateSameMeasureRange(score, selection)
  if (!original) return {}
  const filtered = locateSameMeasureRange(score, filteredSelection)
  return filtered && isSimpleRange(filtered.events) && !isContiguousRange(filtered.events) && isContiguousRange(original.events)
    ? { blockedBy: 'filtered-gap' } : {}
}

export function buildRangePasteCommand(
  score: Score,
  selection: EditorSelection,
  clipboard: RangeClipboard,
  createId: () => string
): ScoreCommand | undefined {
  return buildRangePasteResult(score, selection, clipboard, createId).command
}

interface RangePasteOptions {
  acrossDocuments?: boolean
}

export function buildRangePasteResult(
  score: Score,
  selection: EditorSelection,
  clipboard: RangeClipboard,
  createId: () => string,
  options: RangePasteOptions = {}
): RangeEditResult {
  const singleMeasureRest = isSingleFullMeasureRest(clipboard)
  const durations = singleMeasureRest ? [clipboard.durationTicks] : clipboard.measureDurations
  if (!durations) {
    const range = locateSelectionRange(score, selection)
    if (!range) return {}
    if (!hasClosedClipboardTies(score, range.events)) return { pasteBlockedBy: 'destination-tie' }
    const { pasted, ...result } = pasteMeasureRange(score, range, clipboard, createId, options)
    if (result.command && clipboard.cutOctaveOffsets && !preservesCutTransposition(range.measure, clipboard.events)) {
      return { pasteBlockedBy: 'cut-transposition' }
    }
    return validatePastedSpans(score, result, pasted, clipboard)
  }
  const starts = clipboard.measureStartTicks
  if (starts && selection.type !== 'range') return { pasteBlockedBy: 'crossbar-selection' }
  const singleTarget = singleMeasureRest
    ? selection.type === 'measure' ? locateSelectedMeasureRange(score, selection) : locateSelectionRange(score, selection)
    : durations.length === 1 && selection.type === 'event' ? locateSelectionRange(score, selection) : undefined
  const exactTarget = singleTarget && rangeEndTick(singleTarget) - singleTarget.events[0].position.tick === durations[0]
  const measures = singleMeasureRest || exactTarget ? singleTarget && [singleTarget]
    : locateMeasureRun(score, selection, { count: durations.length, allowPartial: selection.type === 'range' })
  if (!measures) {
    if (starts) return { pasteBlockedBy: 'crossbar-selection' }
    if (!singleMeasureRest && selection.type === 'measure') return { pasteBlockedBy: 'measure-run-target' }
    if (!singleMeasureRest && selection.type === 'range') return { requiredMeasureCount: durations.length }
    return {}
  }
  const targetDurations = measures.map(range => rangeEndTick(range) - range.events[0].position.tick)
  const coversWholeMeasure = (range: MeasureEventRange, index: number) =>
    targetDurations[index] === measureDurationTicks(range.measure)
  const mismatchedMeasureIndex = targetDurations.findIndex((duration, index) => duration !== durations[index])
  if (mismatchedMeasureIndex !== -1) {
    if (singleMeasureRest) return { pasteBlockedBy: 'rest-length' }
    return {
      mismatchedMeasureIndex,
      ...(!coversWholeMeasure(measures[mismatchedMeasureIndex], mismatchedMeasureIndex)
        ? { mismatchedMeasureIsPartial: true }
        : {})
    }
  }
  const destinationEvents = measures.flatMap(range => range.events)
  if (!hasClosedClipboardTies(score, destinationEvents)) return { pasteBlockedBy: 'destination-tie' }
  const pastes: MeasurePaste[] = []
  const splitRestEnds = new Map<string, HairpinTimeEnd>()
  const tupletsByStart = new Map<string, TupletGroup[]>()
  for (const group of clipboard.tuplets ?? []) {
    const start = group.eventIds[0]
    const groups = tupletsByStart.get(start)
    if (groups) groups.push(group)
    else tupletsByStart.set(start, [group])
  }
  let offset = 0
  let cursor = 0
  for (const [index, range] of measures.entries()) {
    const durationTicks = durations[index]
    const end = offset + durationTicks
    const events: RangeClipboardEvent[] = []
    while (cursor < clipboard.events.length && clipboard.events[cursor].relativeTick < end) {
      const event = clipboard.events[cursor++]
      events.push({ ...event, relativeTick: event.relativeTick - offset })
    }
    if (!events.length) return {}
    const first = events[0].event
    if (first.type === 'rest' && first.fullMeasure && durationTicks !== measureDurationTicks(range.measure)) {
      const rests = createRestsForSpan(0, durationTicks, createId, first.id)
      if (!rests.length || (first.fermata && rests.length > 1)) return { pasteBlockedBy: 'partial-rest-duration' }
      rests[0].fermata = first.fermata
      rests[rests.length - 1].breathMark = first.breathMark
      events.splice(0, 1, ...rests.map(rest => ({ event: rest, relativeTick: rest.position.tick })))
      if (rests.length > 1) {
        splitRestEnds.set(first.id, { measureId: range.measure.id, voiceId: range.address.voiceId, tick: rangeEndTick(range) })
      }
    }
    const tremoloPairs = containedTremoloPairs(clipboard.tremoloPairs, events.map(({ event }) => event))
    const tuplets = events.flatMap(({ event }) => tupletsByStart.get(event.id) ?? [])
    pastes.push({ range, clipboard: { events, eventCount: events.length, durationTicks, tremoloPairs, tuplets } })
    offset = end
  }
  if (cursor !== clipboard.events.length) return {}

  const { hairpinConnections, slurConnections, octaveConnections, protectedScore } = planPasteSpanReconnections(score, pastes, options)
  const endpoints = collectSpanEndpointIds(protectedScore)
  const affectedEndpoints = measures.flatMap(range => range.events.filter(event => endpoints.has(event.id)))
  if (affectedEndpoints.length) {
    return affectedEndpoints.some(event => isOctaveEndpoint(score, event.id))
      ? { blockedByOctaveEndpoint: true }
      : { blockedBySpanAnchor: true }
  }

  const commands: ScoreCommand[] = []
  const pastedEvents = new Map<string, VoiceEvent>()
  const hasSpans = clipboard.hairpins?.length || clipboard.slurs?.length || clipboard.octaveShifts?.length ||
    hairpinConnections.size || slurConnections.size || octaveConnections.size
  const hasTies = destinationEvents.some(hasTieFlag) || clipboard.events.some(({ event }) => hasTieFlag(event))
  const checkCutOctaves = hasCutOctaveContext(score, clipboard)
  const keepRange = selection.type === 'range' && measures.length > 1
  const pastedIds: string[] = []
  for (const { range, clipboard: bar } of pastes) {
    const { pasted, ...result } = pasteMeasureRange(protectedScore, range, bar, createId, options)
    const { command } = result
    if (!command) return result
    if (clipboard.cutOctaveOffsets && !preservesCutTransposition(range.measure, bar.events)) {
      return { pasteBlockedBy: 'cut-transposition' }
    }
    commands.push(...(command.type === 'score.batch' ? command.commands : [command]))
    if (keepRange && pasted) pastedIds.push(...pasted.map(event => event.id))
    if (hasSpans || hasTies || checkCutOctaves) {
      for (const [eventIndex, { event, relativeTick }] of bar.events.entries()) {
        const replacementEvent = pasted?.[eventIndex]
        if (!replacementEvent || replacementEvent.position.tick !== range.events[0].position.tick + relativeTick) return {}
        pastedEvents.set(event.id, replacementEvent)
      }
    }
  }
  // Keep the original clipboard order for pitch checks when a rest produced
  // several events. Spans may still refer to any replacement rest.
  const originalPastes = clipboard.events.map(({ event }) => pastedEvents.get(event.id)).filter(event => event !== undefined)
  const pasteResult: RangeEditResult = {
    command: { type: 'score.batch', commands },
    pastedEventCount: pastes.reduce((count, { clipboard: bar }) => count + bar.eventCount, 0),
    ...(clipboard.measureDurations && measures.every(coversWholeMeasure)
      ? { replacedMeasureCount: measures.length }
      : {})
  }
  if (selection.type === 'range' && pastedIds.length > 1) {
    const firstId = pastedIds[0]
    const lastId = pastedIds[pastedIds.length - 1]
    const reversed = selection.anchorEventId === selection.eventIds.at(-1)
    pasteResult.pastedSelection = {
      type: 'range',
      anchorEventId: reversed ? lastId : firstId,
      focusEventId: reversed ? firstId : lastId,
      eventIds: pastedIds,
      ...(selection.wholeMeasureRange && pasteResult.replacedMeasureCount ? { wholeMeasureRange: true } : {}),
      address: measures[reversed ? measures.length - 1 : 0].address
    }
  }
  if (!hasSpans) return validatePastedSpans(score, pasteResult, originalPastes, clipboard)
  const hairpins = reconnectPasteHairpins(score, hairpinConnections, pastedEvents)
  if (!hairpins) return {}
  const mappedHairpins: Hairpin[] = []
  for (const span of clipboard.hairpins ?? []) {
    const startEventId = pastedEvents.get(span.startEventId)?.id
    if (!startEventId) return {}
    if (span.endTime) {
      const index = clipboard.sourceMeasureIds?.indexOf(span.endTime.measureId) ?? -1
      const end = measures[index]
      if (!end) return {}
      const tick = span.endTime.tick - (starts?.[index] ?? 0) + end.events[0].position.tick
      if (tick < end.events[0].position.tick || tick > rangeEndTick(end)) return {}
      mappedHairpins.push({ ...structuredClone(span), startEventId,
        endTime: { measureId: end.address.measureId, voiceId: end.address.voiceId, tick } })
    } else {
      const endEventId = pastedEvents.get(span.endEventId)?.id
      if (!endEventId) return {}
      const endTime = span.endAnchor === 'release' ? splitRestEnds.get(span.endEventId) : undefined
      mappedHairpins.push(endTime
        ? { id: span.id, type: span.type, engraving: structuredClone(span.engraving), startEventId, endTime }
        : { ...structuredClone(span), startEventId, endEventId })
    }
  }
  const counts = mergePastedHairpins(hairpins, mappedHairpins, createId)
  if (clipboard.hairpins?.length || hairpinConnections.size) commands.push({ type: 'score-hairpins.update', hairpins })
  const slurCounts = mergePasteSlurs(score, commands, slurConnections, clipboard.slurs, pastedEvents, createId)
  if (!slurCounts) return {}
  const octaveCounts = mergePasteOctaveShifts(score, commands, octaveConnections, clipboard.octaveShifts, pastedEvents, createId)
  if (!octaveCounts) return {}
  return validatePastedSpans(score, {
    ...pasteResult,
    ...counts,
    ...slurCounts,
    ...octaveCounts,
    reconnectedHairpinCount: hairpinConnections.size || undefined
  }, originalPastes, clipboard)
}

function isSingleFullMeasureRest(clipboard: RangeClipboard): boolean {
  const event = clipboard.events[0]?.event
  return !clipboard.measureDurations && clipboard.events.length === 1 && event?.type === 'rest' && event.fullMeasure === true
}

function locateSelectedMeasureRange(
  score: Score, selection: Extract<EditorSelection, { type: 'measure' }>
): MeasureEventRange | undefined {
  const location = locateMeasure(score, selection.measureId, selection.address)
  if (!location?.events.length || !validateMeasureRhythm(location.measure).isExact) return undefined
  if (selection.address && location.address.voiceId !== selection.address.voiceId) return undefined
  const voice = location.measure.voices.find(candidate => candidate.id === location.address.voiceId)
  return voice && { ...location, voice }
}

interface MeasurePaste {
  range: MeasureEventRange
  clipboard: RangeClipboard
}

interface SpanConnection {
  startSourceId: string
  endSourceId?: string
}

function planPasteSpanReconnections(score: Score, pastes: readonly MeasurePaste[], { acrossDocuments }: RangePasteOptions) {
  const hairpinConnections = new Map<string, SpanConnection>()
  const slurConnections = new Map<string, Required<SpanConnection>>()
  const octaveConnections = new Map<string, Required<SpanConnection>>()
  const candidateSlurs = score.slurs ?? []
  if (!score.hairpins?.length && !candidateSlurs.length && !score.octaveShifts?.length) {
    return { hairpinConnections, slurConnections, octaveConnections, protectedScore: score }
  }
  const copiedIds = new Set<string>()
  const candidates = new Map<string, {
    bar: number; tick: number; type: VoiceEvent['type']; replacementId: string; sameDuration: boolean
  }>()
  const bounds = new Map<string, { bar: number; voiceId: string; startTick: number; endTick: number }>()
  for (const [bar, { range, clipboard }] of pastes.entries()) {
    const start = range.events[0].position.tick
    bounds.set(range.measure.id, {
      bar, voiceId: range.address.voiceId, startTick: start, endTick: start + clipboard.durationTicks
    })
    const byTick = new Map(clipboard.events.map(({ event, relativeTick }) => {
      // IDs can coincide in separate Native files or MusicXML imports.
      if (!acrossDocuments) copiedIds.add(event.id)
      return [start + relativeTick, event]
    }))
    for (const event of range.events) {
      const replacement = byTick.get(event.position.tick)
      if (replacement?.type !== event.type) continue
      candidates.set(event.id, {
        bar, tick: event.position.tick, type: event.type, replacementId: replacement.id,
        sameDuration: voiceEventDurationTicks(replacement, range.measure) === voiceEventDurationTicks(event, range.measure)
      })
    }
  }
  for (const span of score.hairpins ?? []) {
    if (copiedIds.has(span.startEventId)) continue
    const start = candidates.get(span.startEventId)
    if (!start) continue
    if (span.endTime) {
      const { measureId, voiceId, tick } = span.endTime
      const end = bounds.get(measureId)
      if (end?.voiceId === voiceId && tick >= end.startTick && tick <= end.endTick &&
          (end.bar > start.bar || (end.bar === start.bar && tick > start.tick))) {
        hairpinConnections.set(span.id, { startSourceId: start.replacementId })
      }
      continue
    }
    if (copiedIds.has(span.endEventId)) continue
    const end = candidates.get(span.endEventId)
    if (!end || start.bar > end.bar) continue
    if (start.bar === end.bar && (end.tick < start.tick || (end.tick === start.tick && span.endAnchor !== 'release'))) continue
    // Legacy playback also uses the ending note's duration.
    if (span.endAnchor !== 'onset' && !end.sameDuration) continue
    hairpinConnections.set(span.id, { startSourceId: start.replacementId, endSourceId: end.replacementId })
  }
  for (const span of candidateSlurs) {
    if (pastes.length > 1 && (copiedIds.has(span.startEventId) || copiedIds.has(span.endEventId))) continue
    const start = candidates.get(span.startEventId)
    const end = candidates.get(span.endEventId)
    if (start?.type !== 'note' || end?.type !== 'note') continue
    if (end.bar > start.bar || (end.bar === start.bar && end.tick > start.tick)) {
      slurConnections.set(span.id, { startSourceId: start.replacementId, endSourceId: end.replacementId })
    }
  }
  for (const span of score.octaveShifts ?? []) {
    const start = candidates.get(span.startEventId)
    const end = candidates.get(span.endEventId)
    // The shift applies to the full staff through the release of the last note.
    if (start?.type !== 'note' || end?.type !== 'note' || !end.sameDuration) continue
    if (end.bar > start.bar || (end.bar === start.bar && end.tick >= start.tick)) {
      octaveConnections.set(span.id, { startSourceId: start.replacementId, endSourceId: end.replacementId })
    }
  }
  const protectedScore = hairpinConnections.size || slurConnections.size || octaveConnections.size
    ? { ...score, hairpins: score.hairpins?.filter(span => !hairpinConnections.has(span.id)),
      slurs: score.slurs?.filter(span => !slurConnections.has(span.id)),
      octaveShifts: score.octaveShifts?.filter(span => !octaveConnections.has(span.id)) }
    : score
  return { hairpinConnections, slurConnections, octaveConnections, protectedScore }
}

function mergePasteOctaveShifts(
  score: Score, commands: ScoreCommand[], connections: ReadonlyMap<string, Required<SpanConnection>>,
  copied: readonly OctaveShift[] | undefined,
  pastedEvents: ReadonlyMap<string, VoiceEvent>, createId: () => string
): Pick<RangeEditResult, 'addedOctaveShiftCount' | 'reusedOctaveShiftCount'> | undefined {
  if (!connections.size && !copied?.length) return {}
  const octaveShifts: OctaveShift[] = []
  for (const span of score.octaveShifts ?? []) {
    const connection = connections.get(span.id)
    if (!connection) {
      octaveShifts.push(span)
      continue
    }
    const start = pastedEvents.get(connection.startSourceId)
    const end = pastedEvents.get(connection.endSourceId)
    if (start?.type !== 'note' || end?.type !== 'note') return undefined
    octaveShifts.push({ ...span, startEventId: start.id, endEventId: end.id })
  }
  const mapped: OctaveShift[] = []
  for (const span of copied ?? []) {
    const start = pastedEvents.get(span.startEventId)
    const end = pastedEvents.get(span.endEventId)
    if (start?.type !== 'note' || end?.type !== 'note') return undefined
    mapped.push({ ...span, startEventId: start.id, endEventId: end.id })
  }
  const reused = mergePastedSpans(octaveShifts, mapped, createId, (a, b) => a.endEventId === b.endEventId && a.type === b.type)
  commands.push({ type: 'score-octave-shifts.update', octaveShifts })
  return mapped.length ? { addedOctaveShiftCount: mapped.length - reused, reusedOctaveShiftCount: reused || undefined } : {}
}

function reconnectPasteHairpins(
  score: Score, connections: ReadonlyMap<string, SpanConnection>, pastedEvents: ReadonlyMap<string, VoiceEvent>
): Hairpin[] | undefined {
  const hairpins: Hairpin[] = []
  for (const span of score.hairpins ?? []) {
    const connection = connections.get(span.id)
    if (!connection) {
      hairpins.push(span)
      continue
    }
    const startEventId = pastedEvents.get(connection.startSourceId)?.id
    if (!startEventId) return undefined
    if (span.endTime) {
      hairpins.push({ ...span, startEventId })
      continue
    }
    if (!connection.endSourceId) return undefined
    const endEventId = pastedEvents.get(connection.endSourceId)?.id
    if (!endEventId) return undefined
    hairpins.push({ ...span, startEventId, endEventId })
  }
  return hairpins
}

function mergePastedHairpins(hairpins: Hairpin[], mapped: readonly Hairpin[], createId: () => string) {
  if (!mapped.length) return {}
  const reused = mergePastedSpans(hairpins, mapped, createId, equivalentPasteHairpins)
  return { addedHairpinCount: mapped.length - reused, reusedHairpinCount: reused || undefined }
}

function mergePastedSpans<T extends { id: string; startEventId: string }>(
  existing: T[], mapped: readonly T[], createId: () => string, equivalent: (a: T, b: T) => boolean
) {
  const available = new Map<string, T[]>()
  for (const span of existing) {
    const sameStart = available.get(span.startEventId)
    if (sameStart) sameStart.push(span)
    else available.set(span.startEventId, [span])
  }
  let reused = 0
  for (const span of mapped) {
    const sameStart = available.get(span.startEventId)
    const match = sameStart?.findIndex(candidate => equivalent(candidate, span)) ?? -1
    // Only consume existing spans. Copies already in the clipboard keep their multiplicity.
    if (sameStart && match >= 0) {
      sameStart.splice(match, 1)
      reused++
    } else {
      existing.push({ ...span, id: createId() })
    }
  }
  return reused
}

function equivalentPasteHairpins(a: Hairpin, b: Hairpin): boolean {
  if (a.type !== b.type || !equalSpanEngraving(a.engraving, b.engraving)) return false
  if (a.endTime && b.endTime) {
    return a.endTime.measureId === b.endTime.measureId && a.endTime.voiceId === b.endTime.voiceId &&
      a.endTime.tick === b.endTime.tick
  }
  return !a.endTime && !b.endTime && a.endEventId === b.endEventId && a.endAnchor === b.endAnchor
}

function mergePasteSlurs(
  score: Score, commands: ScoreCommand[], connections: ReadonlyMap<string, Required<SpanConnection>>,
  copied: readonly Slur[] | undefined,
  pastedEvents: ReadonlyMap<string, VoiceEvent>, createId: () => string
): Pick<RangeEditResult, 'addedSlurCount' | 'reconnectedSlurCount' | 'reusedSlurCount'> | undefined {
  if (!copied?.length && !connections.size) return {}
  const updateIndex = commands.findIndex(command => command.type === 'score-slurs.update')
  const update = commands[updateIndex]
  const survivingIds = update?.type === 'score-slurs.update' ? new Set(update.slurs?.map(span => span.id)) : undefined
  const slurs: Slur[] = []
  for (const span of score.slurs ?? []) {
    const connection = connections.get(span.id)
    if (connection) {
      const reconnected = remapPasteSlur(span, pastedEvents.get(connection.startSourceId),
        pastedEvents.get(connection.endSourceId))
      if (!reconnected) return undefined
      slurs.push(reconnected)
    } else if (!survivingIds || survivingIds.has(span.id)) {
      slurs.push(span)
    }
  }
  const mapped: Slur[] = []
  for (const span of copied ?? []) {
    const copy = remapPasteSlur(structuredClone(span), pastedEvents.get(span.startEventId), pastedEvents.get(span.endEventId))
    if (!copy) return undefined
    mapped.push(copy)
  }
  const reused = mergePastedSpans(slurs, mapped, createId, (a, b) =>
    a.endEventId === b.endEventId && a.number === b.number && equalSpanEngraving(a.engraving, b.engraving))
  const merged: ScoreCommand = { type: 'score-slurs.update', slurs }
  if (updateIndex < 0) commands.push(merged)
  else commands[updateIndex] = merged
  return {
    addedSlurCount: mapped.length ? mapped.length - reused : undefined,
    reconnectedSlurCount: connections.size || undefined,
    reusedSlurCount: reused || undefined
  }
}

function remapPasteSlur(span: Slur, start: VoiceEvent | undefined, end: VoiceEvent | undefined): Slur | undefined {
  if (start?.type !== 'note' || end?.type !== 'note' || start.id === end.id) return undefined
  return { ...span, startEventId: start.id, endEventId: end.id }
}

function reconnectDestinationTies(range: MeasureEventRange, pasted: readonly VoiceEvent[], voice: MeasureEventRange['voice']): boolean {
  const tied = range.events.filter(hasTieFlag)
  if (!tied.length) return true

  const byTick = new Map(pasted.map(event => [event.position.tick, event]))
  const pitches = (note: Note, context: MeasureEventRange['voice']) =>
    (note.pitches?.length ? note.pitches : [note.pitch]).map(pitch => pitchToMidi({
      ...pitch,
      alter: effectiveAlterAt({
        measure: range.measure, voice: context, step: pitch.step, octave: pitch.octave,
        tick: note.position.tick, override: pitch.alter
      })
    })).sort((left, right) => left - right)

  for (const note of tied) {
    const replacement = byTick.get(note.position.tick)
    if (replacement?.type !== 'note' || eventEndTick(replacement) !== eventEndTick(note)) return false
    if (hasTieFlag(replacement) && (Boolean(replacement.ties?.start) !== Boolean(note.ties?.start) ||
        Boolean(replacement.ties?.stop) !== Boolean(note.ties?.stop))) return false
    const before = pitches(note, range.voice)
    const after = pitches(replacement, voice)
    if (before.length !== after.length || before.some((pitch, index) => pitch !== after[index])) return false
    replacement.ties = { ...note.ties }
  }
  return true
}

function pasteMeasureRange(
  score: Score, range: MeasureEventRange, clipboard: RangeClipboard, createId: () => string, options: RangePasteOptions
): RangeEditResult & { pasted?: VoiceEvent[] } {
  const replaceTuplets = completeTupletsWithinRange(range)
  if (!replaceTuplets) return { pasteBlockedBy: 'tuplet-boundary' }
  if (!isSimpleRange(range.events, { allowFullMeasureRest: true, allowTies: true, allowTuplets: replaceTuplets.length > 0 })) return {}

  const startTick = range.events[0].position.tick
  const last = range.events[range.events.length - 1]
  const endTick = rangeEndTick(range)

  if (endTick - startTick !== clipboard.durationTicks) {
    return {}
  }
  if (hasOpenTremoloPair(range)) return { pasteBlockedBy: 'destination-tremolo' }

  const selectedIds = new Set(range.events.map((event) => event.id))
  const remainingEvents = range.voice.events.filter((event) => !selectedIds.has(event.id))
  const pastedEvents: VoiceEvent[] = []
  for (const { event, relativeTick, sourceAccidentals } of clipboard.events) {
    const pasted = cloneClipboardEvent(event, startTick + relativeTick, createId)
    if (pasted.type === 'note' && sourceAccidentals) {
      // Earlier pasted notes establish accidentals for the following notes.
      const voice = { ...range.voice, events: [...remainingEvents, ...pastedEvents] }
      const preserve = (pitch: Note['pitch'], alter: Note['pitch']['alter']) => {
        const destinationAlter = effectiveAlterAt({
          measure: range.measure, voice, step: pitch.step, octave: pitch.octave,
          tick: pasted.position.tick, override: pitch.alter
        })
        return alter === undefined || destinationAlter === alter ? pitch : { ...pitch, alter }
      }
      pasted.pitch = preserve(pasted.pitch, sourceAccidentals.pitch)
      if (pasted.pitches) {
        pasted.pitches = pasted.pitches.map((pitch, index) =>
          preserve(pitch, sourceAccidentals.pitches?.[index]))
      }
      if (pasted.graceNotes) {
        pasted.graceNotes = pasted.graceNotes.map((grace, index) => ({
          ...grace,
          pitch: preserve(grace.pitch, sourceAccidentals.gracePitches?.[index])
        }))
      }
    }
    pastedEvents.push(pasted)
  }
  const pastedBySourceId = new Map(clipboard.events.map(({ event }, index) => [event.id, pastedEvents[index]]))
  const events = sortVoiceEvents([...remainingEvents, ...pastedEvents])
  const changesTuplets = Boolean(clipboard.tuplets?.length || replaceTuplets.length)
  const tuplets = changesTuplets ? (range.voice.tuplets ?? []).filter(group => !replaceTuplets.includes(group)) : undefined
  if (tuplets) {
    const incoming = clipboard.tuplets ?? []
    const ids = incoming.map(() => createId())
    const remappedIds = new Map(incoming.map((group, index) => [group.id, ids[index]]))
    for (const [index, group] of incoming.entries()) {
      const eventIds: string[] = []
      for (const id of group.eventIds) {
        const pasted = pastedBySourceId.get(id)
        if (!pasted) return {}
        eventIds.push(pasted.id)
      }
      const parentId = group.parentId ? remappedIds.get(group.parentId) : undefined
      if (group.parentId && !parentId) return {}
      tuplets.push({ ...group, id: ids[index], eventIds, ...(parentId ? { parentId } : {}) })
    }
    const onsets = new Map(events.map(event => [event.id, event.position.tick]))
    tuplets.sort((left, right) => (onsets.get(left.eventIds[0]) ?? 0) - (onsets.get(right.eventIds[0]) ?? 0) ||
      Number(Boolean(left.parentId)) - Number(Boolean(right.parentId)))
  }
  const voice = { ...range.voice, events, tuplets: tuplets ?? range.voice.tuplets }
  if (!reconnectDestinationTies(range, pastedEvents, voice)) return { pasteBlockedBy: 'destination-tie' }
  const nextEvents = preserveFollowingPitchSounds(range.measure, range.voice, voice.events, last.position.tick)
  const nextMeasure = {
    ...range.measure,
    voices: range.measure.voices.map((voice) =>
      voice.id === range.address.voiceId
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
      ...voice,
      events: nextEvents
    }).length > 0
  ) {
    return {}
  }

  const editedEventId = pastedEvents[0]?.id
  if (editedEventId === undefined) return {}
  const { hairpinConnections: connections, slurConnections, octaveConnections, protectedScore } =
    planPasteSpanReconnections(score, [{ range, clipboard }], options)
  const result = finishRangeEdit(protectedScore, range.address, range.voice.events, nextEvents, editedEventId, tuplets)
  if (!result.command) return result
  if (!clipboard.hairpins?.length && !clipboard.slurs?.length && !clipboard.octaveShifts?.length &&
      !clipboard.tremoloPairs?.length && !connections.size && !slurConnections.size && !octaveConnections.size) {
    return { ...result, pasted: pastedEvents }
  }
  const commands: ScoreCommand[] = result.command.type === 'score.batch' ? [...result.command.commands] : [result.command]
  const hairpins = reconnectPasteHairpins(score, connections, pastedBySourceId)
  if (!hairpins) return {}
  const mappedHairpins: Hairpin[] = []
  for (const span of clipboard.hairpins ?? []) {
    const start = pastedBySourceId.get(span.startEventId)
    if (!start) return {}
    if (span.endTime) {
      const tick = startTick + (span.endTime.tick - clipboard.events[0].event.position.tick)
      if (tick <= start.position.tick || tick > endTick) return {}
      mappedHairpins.push({ ...structuredClone(span), startEventId: start.id,
        endTime: { measureId: range.address.measureId, voiceId: range.address.voiceId, tick } })
    } else {
      const end = pastedBySourceId.get(span.endEventId)
      if (!end) return {}
      mappedHairpins.push({ ...structuredClone(span), startEventId: start.id, endEventId: end.id })
    }
  }
  const counts = mergePastedHairpins(hairpins, mappedHairpins, createId)
  if (clipboard.hairpins?.length || connections.size) commands.push({ type: 'score-hairpins.update', hairpins })
  const slurCounts = mergePasteSlurs(score, commands, slurConnections, clipboard.slurs, pastedBySourceId, createId)
  if (!slurCounts) return {}
  const octaveCounts = mergePasteOctaveShifts(score, commands, octaveConnections, clipboard.octaveShifts, pastedBySourceId, createId)
  if (!octaveCounts) return {}
  if (clipboard.tremoloPairs?.length) {
    const tremoloPairs = resolveTremoloPairs({ ...range.voice, events: nextEvents })
    for (const pair of clipboard.tremoloPairs) {
      const start = pastedBySourceId.get(pair.startEventId)
      const end = pastedBySourceId.get(pair.endEventId)
      if (!start || !end) return {}
      if (hasTieFlag(start) || hasTieFlag(end)) return { pasteBlockedBy: 'tremolo-tie' }
      tremoloPairs.push({ ...pair, startEventId: start.id, endEventId: end.id })
    }
    commands.push({ type: 'voice-tremolos.replace', target: range.address, tremoloPairs })
  }
  return {
    ...result, ...counts, ...slurCounts, ...octaveCounts,
    pasted: pastedEvents,
    reconnectedHairpinCount: connections.size || undefined,
    command: { type: 'score.batch', commands }
  }
}

export function buildFilteredRangePasteCommand(
  score: Score,
  selection: EditorSelection,
  clipboard: RangeClipboard,
  createId: () => string,
  filter: SelectionFilter
): ScoreCommand | undefined {
  return buildFilteredRangePasteResult(score, selection, clipboard, createId, filter).command
}

export function buildFilteredRangePasteResult(
  score: Score,
  selection: EditorSelection,
  clipboard: RangeClipboard,
  createId: () => string,
  filter: SelectionFilter,
  options?: RangePasteOptions
): RangeEditResult {
  // A start anchor expands beyond the explicit selection. Require an unfiltered
  // selection so the command cannot overwrite events excluded by the filter.
  const durations = clipboard.measureDurations
  if (durations && selection.type !== 'range' &&
      filter.eventTypes && filter.eventTypes !== 'notes-and-rests') {
    return { pasteBlockedBy: clipboard.measureStartTicks ? 'crossbar-selection' : 'filtered-measure-start' }
  }
  const filteredSelection = filterSelectionEvents(score, selection, filter)
  const singleMeasureRest = isSingleFullMeasureRest(clipboard)
  if (singleMeasureRest && selection.type === 'measure' && !filteredSelection) return { pasteBlockedBy: 'filtered-measure-range' }
  if ((durations || singleMeasureRest) && selection.type === 'range' &&
      (!filteredSelection || (filteredSelection.type === 'range' && filteredSelection.eventIds.length !== selection.eventIds.length))) {
    return { pasteBlockedBy: 'filtered-measure-range' }
  }
  return filteredSelection ? buildRangePasteResult(score, filteredSelection, clipboard, createId, options) : {}
}

export function buildRangeRestCommand(score: Score, selection: EditorSelection): ScoreCommand | undefined {
  return buildRangeRestResult(score, selection).command
}

export function buildRangeRestResult(
  score: Score,
  selection: EditorSelection
): RangeEditResult {
  if (selection.type !== 'range') {
    return {}
  }

  return replaceRangeWithRests(score, locateSameMeasureRange(score, selection), { eventMarks: 'retain' })
}

function replaceRangeWithRests(
  score: Score,
  range: MeasureEventRange | undefined,
  { allowTies = false, allowTremoloPairs = false, allowWholeTuplets = false, eventMarks, spanEndpointIds }: {
    allowTies?: boolean
    allowTremoloPairs?: boolean
    allowWholeTuplets?: boolean
    eventMarks?: 'retain' | 'move'
    spanEndpointIds?: ReadonlySet<string>
  } = {}
): RangeEditResult {
  if (!range) return {}
  if (hasOpenTremoloPair(range)) return { blockedByOpenTremolo: true }
  const tupletEvents = range.events.filter(event => event.duration.tuplet)
  const notes = range.events.filter(event => event.type === 'note')
  const movingMarks = eventMarks === 'move'
  const targets = movingMarks
    ? range.events.filter(event => event.type === 'note' || event.fermata || event.breathMark)
    : notes
  if (targets.length === 0) return {}
  if (tupletEvents.length
    ? !allowWholeTuplets && tupletEvents.some(event => !isFlatCompoundTupletMember(range.voice, event.id))
    : !isSimpleRange(range.events, { allowTies })) return {}

  const hasTuplets = Boolean(range.voice.tuplets?.length)
  if (hasTuplets && !allowWholeTuplets) {
    const spanEndpoints = spanEndpointIds ?? collectSpanEndpointIds(score)
    // Cut callers permit links only after verifying that both ends travel together.
    if (notes.some(note => isLinkedNote(note, range.voice, spanEndpoints, { allowTies, allowTremoloPairs }))) {
      return { blockedByLinkedNote: true }
    }
  }

  const preserveMarkings = eventMarks === 'retain' || (hasTuplets && !movingMarks)
  const selectedIds = new Set(targets.map(event => event.id))

  const replacedEvents = sortVoiceEvents(
    range.voice.events.map((event) => {
      if (!selectedIds.has(event.id)) {
        return event
      }
      if (event.type === 'rest') {
        return { ...event, fermata: undefined, breathMark: undefined }
      }

      return {
        type: 'rest',
        id: event.id,
        position: event.position,
        duration: event.duration,
        ...(preserveMarkings ? { fermata: event.fermata, breathMark: event.breathMark } : {})
      } satisfies Rest
    })
  )
  const nextEvents = preserveFollowingPitchSounds(
    range.measure, range.voice, replacedEvents,
    (tupletEvents.length ? range.events[0] : range.events[range.events.length - 1]).position.tick
  )
  const nextMeasure = {
    ...range.measure,
    voices: range.measure.voices.map((voice) =>
      voice.id === range.address.voiceId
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
      ...range.voice,
      events: nextEvents
    }).length > 0
  ) {
    return {}
  }

  const result = finishRangeEdit(score, range.address, range.voice.events, nextEvents, range.events[0].id)
  return tupletEvents.length && result.command ? { ...result, convertedNoteCount: notes.length } : result
}

function finishRangeEdit(
  score: Score, target: VoiceAddress, before: VoiceEvent[], after: VoiceEvent[], editedEventId: string, tuplets?: TupletGroup[]
): RangeEditResult {
  const changes = inspectSpanEndpointChanges(score, before, after)
  if (changes.blockedByOctaveEndpoint) return { blockedByOctaveEndpoint: true }
  if (changes.blockedBySpanAnchor) return { blockedBySpanAnchor: true }
  const command: ScoreCommand = tuplets
    ? { type: 'voice-content.replace', target, events: after, editedEventId, tuplets: tuplets.length ? tuplets : undefined }
    : { type: 'voice-events.replace', target, events: after, editedEventId }
  if (!changes.slursChanged) return { command }
  return {
    command: { type: 'score.batch', commands: [command, { type: 'score-slurs.update', slurs: changes.slurs }] },
    removedSlurCount: (score.slurs?.length ?? 0) - (changes.slurs?.length ?? 0)
  }
}

export function buildNoteEntryCommand(
  score: Score,
  selection: EditorSelection,
  step: PitchStep,
  duration: Duration,
  createId: () => string
): ScoreCommand | undefined {
  if (selection.type === 'event') {
    const location = locateEvent(score, selection.eventId, selection.address)

    if (!location) {
      return undefined
    }

    return buildRhythmEditCommand(score, {
      target: location.address,
      eventId: location.event.id,
      createId,
      event: {
        type: 'note',
        id: location.event.id,
        position: location.event.position,
        pitch: {
          step,
          octave: location.event.type === 'note' ? location.event.pitch.octave : 4
        },
        duration: resolveReplacementDuration(
          location.measure,
          location.event,
          duration
        )
      }
    })
  }

  if (selection.type !== 'measure') {
    return undefined
  }

  const location = locateMeasure(score, selection.measureId, selection.address)

  if (!location) {
    return undefined
  }

  const rest = location.events.find((event) => event.type === 'rest')

  if (!rest) {
    return undefined
  }

  return buildRhythmEditCommand(score, {
    target: location.address,
    eventId: rest.id,
    createId,
    event: {
      type: 'note',
      id: rest.id,
      position: rest.position,
      pitch: {
        step,
        octave: 4
      },
      duration: resolveReplacementDuration(location.measure, rest, duration)
    }
  })
}

export function resolveReplacementDuration(
  measure: Measure,
  event: VoiceEvent,
  fallback: Duration
): Duration {
  if (event.type !== 'rest' || !event.fullMeasure) {
    return fallback
  }

  return decomposeDurationTicks(measureDurationTicks(measure))?.[0] ?? fallback
}

export function buildRestEntryCommand(
  score: Score,
  selection: EditorSelection,
  duration: Duration,
  createId: () => string
): ScoreCommand | undefined {
  if (selection.type === 'event') {
    const location = locateEvent(score, selection.eventId, selection.address)

    if (!location) {
      return undefined
    }

    return buildRhythmEditCommand(score, {
      target: location.address,
      eventId: location.event.id,
      createId,
      event: {
        type: 'rest',
        id: location.event.id,
        position: location.event.position,
        duration
      }
    })
  }

  if (selection.type !== 'measure') {
    return undefined
  }

  const location = locateMeasure(score, selection.measureId, selection.address)

  if (!location) {
    return undefined
  }

  const rest = location.events.find((event) => event.type === 'rest')

  if (!rest) {
    return undefined
  }

  return buildRhythmEditCommand(score, {
    target: location.address,
    eventId: rest.id,
    createId,
    event: {
      type: 'rest',
      id: rest.id,
      position: rest.position,
      duration
    }
  })
}

export function isNestedTupletMember({ measure, address, event }: EventLocation): boolean {
  const groups = measure.voices.find(voice => voice.id === address.voiceId)?.tuplets
  const group = groups?.find(candidate => candidate.eventIds.includes(event.id))
  return Boolean(group && (group.parentId || groups?.some(candidate => candidate.parentId === group.id)))
}

export function isNestedOrCompoundTupletMember(location: EventLocation): boolean {
  const ratio = location.event.duration.tuplet
  return isNestedTupletMember(location) || (ratio !== undefined && isCompoundTripletRatio(ratio))
}

export function findAlternatingTremoloAt(location: EventLocation | undefined): TremoloPair | undefined {
  if (!location) return undefined
  const voice = location.measure.voices.find(candidate => candidate.id === location.address.voiceId)
  return findTremoloPairForEvent(voice, location.event.id)
}

export function durationChangeTouchesTremolo(location: EventLocation | undefined, duration: Duration): boolean {
  if (!location || sameTremoloDuration(location.event.duration, duration)) return false
  return Boolean(findAlternatingTremoloAt(location))
}

export function buildDurationCommand(
  score: Score,
  selection: EditorSelection,
  duration: Duration,
  createId: () => string = createRhythmEventId
): ScoreCommand | undefined {
  if (selection.type !== 'event') {
    return undefined
  }

  const location = locateEvent(score, selection.eventId, selection.address)

  if (!location || durationChangeTouchesTremolo(location, duration)) {
    return undefined
  }

  if (isNestedOrCompoundTupletMember(location)) {
    return buildLocalTupletMemberDurationCommand(score, location, duration, createId)
  }

  if (location.event.duration.tuplet && !duration.tuplet) {
    const command = buildTupletMemberDurationCommand(
      location,
      duration,
      createId
    )

    if (command) {
      return command
    }
  }

  return buildRhythmEditCommand(score, {
    target: location.address,
    eventId: location.event.id,
    createId,
    event: {
      ...location.event,
      ...(location.event.type === 'rest'
        ? {
            fullMeasure: undefined
          }
        : {}),
      duration
    }
  })
}

function buildLocalTupletMemberDurationCommand(
  score: Score,
  { measure, address, event }: EventLocation,
  duration: Duration,
  createId: () => string
): ScoreCommand | undefined {
  const voice = measure.voices.find(candidate => candidate.id === address.voiceId)
  const groups = voice?.tuplets
  const owner = groups?.find(group => group.parentId && group.eventIds.includes(event.id))
    ?? groups?.find(group => group.eventIds.includes(event.id))
  const ratio = event.duration.tuplet
  if (!voice || !groups || !owner || !ratio) return undefined
  if (voice.tremoloPairs?.some(pair => pair.startEventId === event.id || pair.endEventId === event.id) ||
    (event.type === 'note' && (event.ties?.start || event.ties?.stop))) return undefined
  const endAtRelease = score.hairpins?.some(span => {
    if (span.endEventId !== event.id) return false
    if (span.endAnchor) return span.endAnchor === 'release'
    const start = locateEvent(score, span.startEventId)
    return start?.measure === measure && start.address.voiceId !== address.voiceId &&
      hairpinEndsAtMeasureBoundary(measure, start.event, event)
  })
  if (endAtRelease) return undefined
  if (duration.tuplet && (duration.tuplet.actualNotes !== ratio.actualNotes ||
    duration.tuplet.normalNotes !== ratio.normalNotes)) return undefined

  const baseTicks = (value: Duration) => durationToTicks({ ...value, tuplet: undefined })
  const elapsedTicks = (value: Duration) => baseTicks(value) * ratio.normalNotes / ratio.actualNotes
  const nextTicks = elapsedTicks(duration)
  if (!Number.isSafeInteger(nextTicks)) return undefined

  let restTicks = baseTicks(event.duration) - baseTicks(duration)
  if (restTicks === 0) return undefined

  // A rest in a child group also belongs to its parent. Only a rest at the
  // selected member's own level can supply extra time.
  const replaced = new Set([event.id])
  let restId: string | undefined
  if (restTicks < 0) {
    const events = new Map(voice.events.map(member => [member.id, member]))
    const spanEndpoints = collectSpanEndpointIds(score)
    const childMembers = new Set(groups.filter(group => group.parentId === owner.id).flatMap(group => group.eventIds))
    const start = owner.eventIds.indexOf(event.id) + 1
    for (const id of owner.eventIds.slice(start)) {
      const member = events.get(id)
      if (member?.type !== 'rest' || childMembers.has(id) || isRestBoundary(member, spanEndpoints)) return undefined
      replaced.add(id)
      restTicks += baseTicks(member.duration)
      if (restTicks >= 0) {
        restId = id
        break
      }
    }
    if (restTicks < 0) return undefined
  }

  const restDurations = decomposeDurationTicks(restTicks)
  if (!restDurations || restDurations.some(rest => !Number.isSafeInteger(elapsedTicks(rest)))) return undefined
  let tick = event.position.tick + nextTicks
  const rewritten: VoiceEvent[] = [{ ...event, duration: { ...duration, tuplet: ratio } }]
  for (const [index, rest] of restDurations.entries()) {
    rewritten.push(createRest({
      id: index === 0 && restId ? restId : createId(),
      position: createTimePosition(tick),
      duration: { ...rest, tuplet: ratio }
    }))
    tick += elapsedTicks(rest)
  }

  const replacementIds = rewritten.map(member => member.id)
  const tuplets = groups.map(group =>
    group.id === owner.id || group.id === owner.parentId
      ? { ...group, eventIds: group.eventIds.flatMap(id => id === event.id ? replacementIds : replaced.has(id) ? [] : [id]) }
      : group
  )
  const events = sortVoiceEvents([...voice.events.filter(member => !replaced.has(member.id)), ...rewritten])
  const nextVoice = { ...voice, events, tuplets }
  const nextMeasure = { ...measure, voices: measure.voices.map(candidate => candidate === voice ? nextVoice : candidate) }
  if (!validateMeasureRhythm(nextMeasure).isExact || validateVoiceTuplets(nextVoice).length) return undefined
  return { type: 'voice-content.replace', target: address, events, tuplets, editedEventId: event.id }
}

function buildTupletMemberDurationCommand(
  location: EventLocation,
  duration: Duration,
  createId: () => string
): ScoreCommand | undefined {
  const ratio = location.event.duration.tuplet

  if (!ratio || duration.dots > 0) {
    return undefined
  }

  const voice = location.measure.voices.find(
    (candidate) => candidate.id === location.address.voiceId
  )
  const group = voice?.tuplets?.find((candidate) =>
    candidate.eventIds.includes(location.event.id)
  )

  if (!voice || !group) {
    return undefined
  }

  const events = sortVoiceEvents(voice.events)
  const members = group.eventIds
    .map((eventId) => events.find((event) => event.id === eventId))
    .filter((event): event is VoiceEvent => Boolean(event))
  const selectedIndex = members.findIndex(
    (member) => member.id === location.event.id
  )

  if (selectedIndex === -1 || members.length !== group.eventIds.length) {
    return undefined
  }

  const nextDuration: Duration = {
    ...duration,
    tuplet: ratio
  }
  const currentBaseTicks = durationToTicks({
    ...location.event.duration,
    tuplet: undefined
  })
  const nextBaseTicks = durationToTicks(duration)

  if (nextBaseTicks < currentBaseTicks) {
    return buildShrunkenTupletMemberDurationCommand(
      location,
      voice,
      group,
      events,
      members,
      selectedIndex,
      duration,
      createId
    )
  }

  let baseTicksToConsume = nextBaseTicks - currentBaseTicks

  if (baseTicksToConsume <= 0) {
    return undefined
  }

  const consumedEventIds = new Set<string>()

  for (let index = selectedIndex + 1; index < members.length; index += 1) {
    const member = members[index]
    const memberBaseTicks = durationToTicks({
      ...member.duration,
      tuplet: undefined
    })

    if (member.type !== 'rest' || memberBaseTicks > baseTicksToConsume) {
      return undefined
    }

    consumedEventIds.add(member.id)
    baseTicksToConsume -= memberBaseTicks

    if (baseTicksToConsume === 0) {
      if (index !== members.length - 1) {
        return undefined
      }

      break
    }
  }

  if (baseTicksToConsume !== 0 || consumedEventIds.size === 0) {
    return undefined
  }

  const memberIdSet = new Set(group.eventIds)
  const nextMembers = members.filter(
    (member) => !consumedEventIds.has(member.id)
  )
  let tick = members[0].position.tick
  const rewrittenMembers = nextMembers.map((member) => {
    const rewrittenDuration =
      member.id === location.event.id ? nextDuration : member.duration
    const rewritten = {
      ...member,
      ...(member.type === 'rest' ? { fullMeasure: undefined } : {}),
      position: createTimePosition(tick),
      duration: rewrittenDuration
    } satisfies VoiceEvent

    tick += durationToTicks(rewrittenDuration)
    return rewritten
  })
  const nextTuplets = (voice.tuplets ?? []).map((candidate) =>
    candidate.id === group.id
      ? {
          ...candidate,
          eventIds: rewrittenMembers.map((member) => member.id)
        }
      : candidate
  )
  const nextEvents = [
    ...events.filter((event) => !memberIdSet.has(event.id)),
    ...rewrittenMembers
  ]
  const nextVoice = {
    ...voice,
    events: sortVoiceEvents(nextEvents),
    tuplets: nextTuplets
  }
  const nextMeasure = {
    ...location.measure,
    voices: location.measure.voices.map((candidate) =>
      candidate.id === voice.id ? nextVoice : candidate
    )
  }

  if (
    !validateMeasureRhythm(nextMeasure).isExact ||
    validateVoiceTuplets(nextVoice).length > 0
  ) {
    return undefined
  }

  return {
    type: 'voice-content.replace',
    target: location.address,
    events: nextVoice.events,
    tuplets: nextVoice.tuplets,
    editedEventId: location.event.id
  }
}

function buildShrunkenTupletMemberDurationCommand(
  location: EventLocation,
  voice: NonNullable<Measure['voices'][number]>,
  group: NonNullable<Measure['voices'][number]['tuplets']>[number],
  events: VoiceEvent[],
  members: VoiceEvent[],
  selectedIndex: number,
  duration: Duration,
  createId: () => string
): ScoreCommand | undefined {
  const ratio = location.event.duration.tuplet

  if (!ratio) {
    return undefined
  }

  const memberBaseTicks = members.map((member) =>
    durationToTicks({
      ...member.duration,
      tuplet: undefined
    })
  )
  const slotBaseTicks = Math.min(...memberBaseTicks)
  const nextBaseTicks = durationToTicks(duration)

  if (nextBaseTicks !== slotBaseTicks) {
    return undefined
  }

  const selectedMember = members[selectedIndex]
  const currentBaseTicks = memberBaseTicks[selectedIndex]
  const releasedBaseTicks = currentBaseTicks - nextBaseTicks
  const restDurations = decomposeDurationTicks(releasedBaseTicks)

  if (!selectedMember || !restDurations?.length) {
    return undefined
  }

  const nextDuration: Duration = {
    ...duration,
    tuplet: ratio
  }
  const insertedRests: VoiceEvent[] = []
  let tick = selectedMember.position.tick + durationToTicks(nextDuration)

  restDurations.forEach((restDuration) => {
    const tupletRestDuration: Duration = {
      ...restDuration,
      tuplet: ratio
    }

    insertedRests.push(
      createRest({
        id: createId(),
        position: createTimePosition(tick),
        duration: tupletRestDuration
      })
    )
    tick += durationToTicks(tupletRestDuration)
  })

  const memberIdSet = new Set(group.eventIds)
  const rewrittenMembers = members.flatMap((member) => {
    if (member.id !== selectedMember.id) {
      return [member]
    }

    const rewritten = {
      ...member,
      ...(member.type === 'rest' ? { fullMeasure: undefined } : {}),
      duration: nextDuration
    } satisfies VoiceEvent

    return [rewritten, ...insertedRests]
  })
  const nextTuplets = (voice.tuplets ?? []).map((candidate) =>
    candidate.id === group.id
      ? {
          ...candidate,
          eventIds: rewrittenMembers.map((member) => member.id)
        }
      : candidate
  )
  const nextVoice = {
    ...voice,
    events: sortVoiceEvents([
      ...events.filter((event) => !memberIdSet.has(event.id)),
      ...rewrittenMembers
    ]),
    tuplets: nextTuplets
  }
  const nextMeasure = {
    ...location.measure,
    voices: location.measure.voices.map((candidate) =>
      candidate.id === voice.id ? nextVoice : candidate
    )
  }

  if (
    !validateMeasureRhythm(nextMeasure).isExact ||
    validateVoiceTuplets(nextVoice).length > 0
  ) {
    return undefined
  }

  return {
    type: 'voice-content.replace',
    target: location.address,
    events: nextVoice.events,
    tuplets: nextVoice.tuplets,
    editedEventId: location.event.id
  }
}

export function buildDotCommand(
  score: Score,
  selection: EditorSelection,
  direction: -1 | 1,
  createId: () => string = createRhythmEventId
): ScoreCommand | undefined {
  if (selection.type !== 'event') {
    return undefined
  }

  const location = locateEvent(score, selection.eventId, selection.address)

  if (!location) {
    return undefined
  }

  const dots = location.event.duration.dots + direction

  if (
    dots < 0 ||
    dots > MAX_AUGMENTATION_DOTS ||
    (direction === -1 &&
      location.event.type === 'note' &&
      location.event.ties?.start)
  ) {
    return undefined
  }

  return buildDurationCommand(
    score,
    selection,
    {
      ...location.event.duration,
      dots
    },
    createId
  )
}

export function buildTupletGroupCommand(
  score: Score,
  selection: EditorSelection,
  createId: () => string,
  actualNotes = 3,
  normalNotes = 2
): ScoreCommand | undefined {
  return buildTupletGroupCommandResult(
    score, selection, createId, actualNotes, normalNotes
  ).command
}

export function buildTupletGroupCommandResult(
  score: Score,
  selection: EditorSelection,
  createId: () => string,
  actualNotes = 3,
  normalNotes = 2
): { command?: ScoreCommand; blockedByRestNotation?: boolean; blockedBySpanAnchor?: boolean; blockedByTremoloPair?: boolean } {
  const command = buildTupletGroupCandidate(
    score, selection, createId, actualNotes, normalNotes
  )
  if (command?.type === 'voice-content.replace' && selection.type === 'event') {
    const location = locateEvent(score, selection.eventId, selection.address)
    const voice = location?.measure.voices.find(v => v.id === location.address.voiceId)
    const after = new Map(command.events.map(event => [event.id, event]))
    const losesRestNotation = voice?.events.some(event => {
      if (event.type !== 'rest' || (!event.fermata && !event.breathMark)) return false
      const next = after.get(event.id)
      return next?.type !== 'rest' ||
        (event.fermata && !next.fermata) ||
        (event.breathMark && event.breathMark !== next.breathMark)
    })
    if (losesRestNotation) return { blockedByRestNotation: true }
    const removedIds = new Set(voice?.events.filter(event => !after.has(event.id)).map(event => event.id))
    if ([...(score.hairpins ?? []), ...(score.slurs ?? []), ...(score.octaveShifts ?? [])]
      .some(span => removedIds.has(span.startEventId) || (span.endEventId !== undefined && removedIds.has(span.endEventId)))) {
      return { blockedBySpanAnchor: true }
    }
    if (voice?.tremoloPairs?.length) {
      const nextPairs = new Set(resolveTremoloPairs({ ...voice, events: command.events, tuplets: command.tuplets }))
      if (resolveTremoloPairs(voice).some(pair => !nextPairs.has(pair))) return { blockedByTremoloPair: true }
    }
  }
  return { command }
}

function buildTupletGroupCandidate(
  score: Score,
  selection: EditorSelection,
  createId: () => string,
  actualNotes = 3,
  normalNotes = 2
): ScoreCommand | undefined {
  if (selection.type !== 'event') {
    return undefined
  }

  const location = locateEvent(score, selection.eventId, selection.address)
  const voice = location?.measure.voices.find(
    (candidate) => candidate.id === location.address.voiceId
  )

  if (!location || !voice || isNestedTupletMember(location)) {
    return undefined
  }

  const events = sortVoiceEvents(voice.events)
  const startIndex = events.findIndex((event) => event.id === selection.eventId)
  const existingGroup = voice.tuplets?.find((group) =>
    group.eventIds.includes(selection.eventId)
  )

  if (existingGroup) {
    return buildUntupletGroupCommand(
      location,
      voice,
      events,
      existingGroup,
      createId
    )
  }

  return buildTupletFromAvailableSpan(
    location,
    voice,
    events,
    startIndex,
    createId,
    actualNotes,
    normalNotes
  )
}

function buildTupletFromAvailableSpan(
  location: EventLocation,
  voice: NonNullable<Measure['voices'][number]>,
  events: VoiceEvent[],
  startIndex: number,
  createId: () => string,
  actualNotes: number,
  normalNotes: number
): ScoreCommand | undefined {
  const baseDuration = location.event.duration

  if (
    startIndex === -1 ||
    baseDuration.tuplet ||
    baseDuration.dots > 0 ||
    (location.event.type === 'note' &&
      (location.event.ties?.start || location.event.ties?.stop))
  ) {
    return undefined
  }

  const tupletDuration: Duration = {
    ...baseDuration,
    tuplet: {
      actualNotes,
      normalNotes
    }
  }
  const tupletTicks = durationToTicks(tupletDuration)
  const startTick = location.event.position.tick
  const groupEndTick = startTick + tupletTicks * actualNotes

  if (groupEndTick > measureDurationTicks(location.measure)) {
    return undefined
  }

  const before = events.filter((event) => eventEndTick(event) <= startTick)
  const overlapping = events.filter(
    (event) =>
      event.position.tick < groupEndTick &&
      eventEndTick(event) > startTick
  )
  const after = events.filter((event) => event.position.tick >= groupEndTick)

  if (overlapping[0]?.id !== location.event.id) {
    return undefined
  }

  let coveredUntil = startTick
  const memberEvents: VoiceEvent[] = []
  const consumedIds = new Set<string>()
  const trailingRests: VoiceEvent[] = []

  for (const event of overlapping) {
    if (event.position.tick > coveredUntil) {
      return undefined
    }

    if (
      event.duration.tuplet ||
      (event.type === 'note' && (event.ties?.start || event.ties?.stop))
    ) {
      return undefined
    }

    const endTick = eventEndTick(event)

    if (
      event.type === 'note' ||
      (event.type === 'rest' &&
        event.duration.value === baseDuration.value &&
        event.duration.dots === baseDuration.dots &&
        memberEvents.length === 0)
    ) {
      if (
        event.duration.value !== baseDuration.value ||
        event.duration.dots !== baseDuration.dots ||
        memberEvents.length >= actualNotes
      ) {
        return undefined
      }

      memberEvents.push(event)
    }

    consumedIds.add(event.id)
    coveredUntil = Math.max(coveredUntil, endTick)

    if (event.type === 'rest' && endTick > groupEndTick) {
      trailingRests.push(
        ...createRestsForSpan(groupEndTick, endTick, createId, event.id)
      )
    }
  }

  if (coveredUntil < groupEndTick) {
    return undefined
  }

  const converted = Array.from({ length: actualNotes }, (_, index) => {
    const event = memberEvents[index]
    const position = createTimePosition(startTick + tupletTicks * index)

    return event
      ? resizeTupletMember(event, position.tick, tupletDuration)
      : createRest({
          id: createId(),
          position,
          duration: tupletDuration
        })
  })

  return {
    type: 'voice-content.replace',
    target: location.address,
    events: sortVoiceEvents([
      ...before,
      ...converted,
      ...trailingRests,
      ...after.filter((event) => !consumedIds.has(event.id))
    ]),
    tuplets: [
      ...(voice.tuplets ?? []),
      {
        id: `tuplet-${crypto.randomUUID()}`,
        eventIds: converted.map((event) => event.id),
        actualNotes,
        normalNotes
      }
    ],
    editedEventId: location.event.id
  }
}

export function buildDeleteCommand(
  score: Score,
  selection: EditorSelection
): ScoreCommand | undefined {
  return buildFilteredDeleteResult(score, selection, {}).command
}

export function buildFilteredDeleteCommand(score: Score, selection: EditorSelection, filter: SelectionFilter): ScoreCommand | undefined {
  return buildFilteredDeleteResult(score, selection, filter).command
}

export function buildCutWithContainedHairpins(
  score: Score, selection: EditorSelection, copiedHairpins: readonly Hairpin[]
): RangeEditResult {
  const copiedIds = new Set(copiedHairpins.map(span => span.id))
  const remaining = score.hairpins?.filter(span => !copiedIds.has(span.id))
  const result = buildFilteredDeleteResult({ ...score, hairpins: remaining }, selection, {})
  if (!result.command) return result
  return {
    ...result,
    command: { type: 'score.batch', commands: [
      result.command,
      { type: 'score-hairpins.update', hairpins: remaining }
    ] }
  }
}

function planOctaveShiftCut(score: Score, events: readonly VoiceEvent[], copied: readonly OctaveShift[] | undefined) {
  if (!score.octaveShifts?.length) return {}
  const selected = new Set(events.filter(event => event.type === 'note').map(event => event.id))
  const moved = score.octaveShifts.filter(span => selected.has(span.startEventId) || selected.has(span.endEventId))
  if (!moved.length) return {}
  const copiedIds = new Set(copied?.map(span => span.id))
  if (moved.some(span => !copiedIds.has(span.id) || !selected.has(span.startEventId) || !selected.has(span.endEventId))) {
    return { blockedByOctaveEndpoint: true }
  }

  // Staff-wide shifts add at each note onset. Removing the copied marks must
  // have a net effect of zero on every note that stays in the score.
  const offsets = collectOctaveShiftOffsets({ ...score, octaveShifts: moved })
  if ([...offsets].some(([id, offset]) => offset !== 0 && !selected.has(id))) return { cutBlockedByOctavePitch: true }

  const removed = new Set(moved)
  const remaining = score.octaveShifts.filter(span => !removed.has(span))
  const octaveUpdate = { type: 'score-octave-shifts.update' as const, octaveShifts: remaining.length ? remaining : undefined }
  return { octaveUpdate }
}

function hasOpenTremoloPair(range: MeasureEventRange): boolean {
  const pairs = range.voice.tremoloPairs
  if (!pairs?.length) return false
  const ids = new Set(range.events.map(event => event.id))
  return pairs.some(pair => ids.has(pair.startEventId) !== ids.has(pair.endEventId))
}

export function buildCutWithContainedNotation(
  score: Score, selection: EditorSelection, clipboard: RangeClipboard, filter: SelectionFilter
): RangeEditResult | undefined {
  const allowWholeTuplets = Boolean(clipboard.tuplets?.length)
  const allowTremoloPairs = Boolean(clipboard.tremoloPairs?.length)
  const hasContainedNotation = allowWholeTuplets || allowTremoloPairs || Boolean(clipboard.octaveShifts?.length) ||
    clipboard.events.some(({ event }) => hasTieFlag(event))
  const filtered = filterSelectionEvents(score, selection, filter)
  const range = filtered && locateSelectionRange(score, filtered)
  if (range && hasOpenTremoloPair(range)) return { cutBlockedByOpenTremolo: true }
  if (!hasContainedNotation && (selection.type !== 'range' ||
      clipboard.events.some(({ event }) => event.duration.tuplet) ||
      !clipboard.events.some(({ event }) => event.fermata || event.breathMark))) return undefined
  if (!hasContainedNotation && !range?.voice.tuplets?.length) return undefined
  if (!range || !isContiguousRange(range.events) || !hasClosedClipboardTies(score, range.events)) return {}
  if (allowWholeTuplets && !completeTupletsWithinRange(range)?.length) return {}

  const { octaveUpdate, ...octaveBlock } = planOctaveShiftCut(score, range.events, clipboard.octaveShifts)
  if (octaveBlock.blockedByOctaveEndpoint || octaveBlock.cutBlockedByOctavePitch) return octaveBlock
  const protectedScore = octaveUpdate ? { ...score, octaveShifts: octaveUpdate.octaveShifts } : score
  const copiedHairpins = new Set(clipboard.hairpins?.map(span => span.id))
  const copiedSlurs = new Set(clipboard.slurs?.map(span => span.id))
  const hairpins = score.hairpins?.filter(span => !copiedHairpins.has(span.id))
  const affectedIds = new Set(range.events.filter(event => !hasContainedNotation || event.type === 'note').map(event => event.id))
  const remainingEndpoints = collectSpanEndpointIds({
    ...protectedScore, hairpins, slurs: score.slurs?.filter(span => !copiedSlurs.has(span.id))
  })
  if ([...affectedIds].some(id => remainingEndpoints.has(id))) return { cutBlockedByOpenSpan: true }

  const result = replaceRangeWithRests(copiedHairpins.size ? { ...protectedScore, hairpins } : protectedScore,
    range, { allowTies: true, allowTremoloPairs, allowWholeTuplets, eventMarks: 'move', spanEndpointIds: remainingEndpoints })
  if (!result.command || (!copiedHairpins.size && !octaveUpdate)) return result
  const commands: ScoreCommand[] = [result.command]
  if (copiedHairpins.size) commands.push({ type: 'score-hairpins.update', hairpins })
  if (octaveUpdate) commands.push(octaveUpdate)
  return { ...result, command: { type: 'score.batch', commands } }
}

export function buildCompleteMeasureCutResult(
  score: Score, selection: EditorSelection, clipboard: RangeClipboard
): RangeEditResult {
  // Use the clipboard planned for this selection. The copy plan checks the
  // rhythm and protects spans that cannot travel with the range.
  if (!clipboard.measureDurations) return {}
  const ranges = locateMeasureRun(score, selection, {
    count: clipboard.measureDurations.length, allowPartial: Boolean(clipboard.measureStartTicks)
  })
  if (!ranges) return {}
  const selectedEvents = ranges.flatMap(range => range.events)
  if (!hasClosedClipboardTies(score, selectedEvents)) return { blockedByLinkedNote: true }
  const { octaveUpdate, ...octaveBlock } = planOctaveShiftCut(score, selectedEvents, clipboard.octaveShifts)
  if (octaveBlock.blockedByOctaveEndpoint || octaveBlock.cutBlockedByOctavePitch) return octaveBlock
  const movedSlurs = new Set(clipboard.slurs?.map(span => span.id))
  const movedHairpins = new Set(clipboard.hairpins?.map(span => span.id))
  const slurs = score.slurs?.filter(span => !movedSlurs.has(span.id))
  const hairpins = score.hairpins?.filter(span => !movedHairpins.has(span.id))
  const protectedScore = { ...score, slurs, hairpins,
    octaveShifts: octaveUpdate ? octaveUpdate.octaveShifts : score.octaveShifts }
  const endpoints = collectSpanEndpointIds(protectedScore)
  if (selectedEvents.some(event => endpoints.has(event.id))) return { cutBlockedByOpenSpan: true }
  const commands: ScoreCommand[] = []
  for (const range of ranges) {
    const { address, voice, events } = range
    if (!completeTupletsWithinRange(range)) return {}
    if (events.length !== voice.events.length) {
      if (events.every(event => event.type === 'rest' && !event.fermata && !event.breathMark)) continue
      if (hasOpenTremoloPair(range)) return { cutBlockedByOpenTremolo: true }
      const result = replaceRangeWithRests(protectedScore, range, { allowTies: true, allowWholeTuplets: true, eventMarks: 'move' })
      if (!result.command) return result
      commands.push(result.command)
      continue
    }
    const [first] = events
    if (voice.tremoloPairs?.length) {
      commands.push({ type: 'voice-tremolos.replace', target: address, tremoloPairs: undefined })
    }
    if (events.length === 1 && first.type === 'rest' && first.fullMeasure && !first.fermata && !first.breathMark) continue
    const rests = [createFullMeasureRest({ id: first.id })]
    commands.push(voice.tuplets?.length
      ? { type: 'voice-content.replace', target: address, events: rests, tuplets: undefined }
      : { type: 'voice-events.replace', target: address, events: rests })
  }
  if (clipboard.slurs?.length) {
    commands.push({ type: 'score-slurs.update', slurs })
  }
  if (clipboard.hairpins?.length) {
    commands.push({ type: 'score-hairpins.update', hairpins })
  }
  if (octaveUpdate) commands.push(octaveUpdate)
  return commands.length ? { command: { type: 'score.batch', commands } } : { deleteBlockedBy: 'unchanged-rest' }
}

export function buildFilteredDeleteResult(
  score: Score,
  selection: EditorSelection,
  filter: SelectionFilter
): RangeEditResult {
  if (selection.type === 'measure') return {}
  const filteredEventIds = filter.eventTypes === 'notes' || filter.eventTypes === 'rests'
    ? getFilteredSelectedEventIds(score, selection, filter)
    : undefined
  if (filteredEventIds?.length === 0) return { deleteBlockedBy: 'filter-mismatch' }

  if (selection.type === 'event') {
    const location = locateEvent(score, selection.eventId, selection.address)
    if (!location) return {}
    const { event, address } = location
    if (findAlternatingTremoloAt(location)) return { blockedByOpenTremolo: true }
    if (event.type === 'rest' && event.duration.tuplet) return { deleteBlockedBy: 'tuplet-rest' }
    return { command: buildRhythmDeleteCommand(score, address, event.id) }
  }

  if (!filteredEventIds) return buildRangeDeleteResult(score, selection)
  const filteredSelection = { ...selection, eventIds: filteredEventIds }
  const result = filter.eventTypes === 'notes'
    ? replaceRangeWithRests(score, locateSameMeasureRange(score, filteredSelection))
    : buildRangeDeleteResult(score, filteredSelection)
  return result.command ? { ...result, filteredEventCount: filteredEventIds.length } : result
}

function filterSelectionEvents(
  score: Score,
  selection: EditorSelection,
  filter: SelectionFilter
): EditorSelection | undefined {
  if (!filter.eventTypes || filter.eventTypes === 'notes-and-rests') {
    return selection
  }

  const filteredEventIds = getFilteredSelectedEventIds(score, selection, filter)

  if (filteredEventIds.length === 0) {
    return undefined
  }

  if (selection.type === 'event') {
    return filteredEventIds.includes(selection.eventId) ? selection : undefined
  }

  if (selection.type !== 'range') {
    return undefined
  }

  if (filteredEventIds.length === selection.eventIds.length) return selection

  return {
    ...selection,
    anchorEventId: filteredEventIds[0],
    focusEventId: filteredEventIds[filteredEventIds.length - 1],
    eventIds: filteredEventIds
  }
}

function buildRangeDeleteResult(
  score: Score,
  selection: Extract<EditorSelection, { type: 'range' }>
): RangeEditResult {
  const range = locateSameMeasureRange(score, selection)

  if (!range) return {}
  if (range.events.some(event => event.duration.tuplet)) {
    if (range.events.every(event => event.type === 'rest')) return { deleteBlockedBy: 'tuplet-rest' }
    return replaceRangeWithRests(score, range)
  }
  if (hasOpenTremoloPair(range)) return { blockedByOpenTremolo: true }
  if (!isSimpleRange(range.events)) return {}
  if (!isContiguousRange(range.events)) return { deleteBlockedBy: 'noncontiguous-range' }

  const spanEndpointIds = collectSpanEndpointIds(score)
  if (range.voice.tuplets?.length && range.events.some(event => event.type === 'rest'
    ? isRestBoundary(event, spanEndpointIds)
    : event.fermata || event.breathMark || isLinkedNote(event, range.voice, spanEndpointIds))) {
    return { blockedByLinkedNote: true }
  }

  const events = sortVoiceEvents(range.voice.events)
  const firstEvent = range.events[0]
  const lastEvent = range.events[range.events.length - 1]
  const firstIndex = events.findIndex((event) => event.id === firstEvent.id)
  const lastIndex = events.findIndex((event) => event.id === lastEvent.id)

  if (firstIndex === -1 || lastIndex === -1) {
    return {}
  }

  const removeIds = new Set(range.events.map((event) => event.id))
  let endTick = eventEndTick(lastEvent)

  for (const event of events.slice(lastIndex + 1)) {
    if (
      event.type !== 'rest' ||
      event.duration.tuplet ||
      isRestBoundary(event, spanEndpointIds) ||
      event.position.tick !== endTick
    ) {
      break
    }

    removeIds.add(event.id)
    endTick = eventEndTick(event)
  }

  let generatedRestIndex = 0
  const restEvents = createRestsForSpan(
    firstEvent.position.tick,
    endTick,
    () => `${firstEvent.id}-delete-rest-${++generatedRestIndex}`,
    firstEvent.id
  )

  if (restEvents.length === 0) {
    return {}
  }

  const replacedEvents = sortVoiceEvents([
    ...events.filter((event) => !removeIds.has(event.id)),
    ...restEvents
  ])
  const nextEvents = preserveFollowingPitchSounds(range.measure, range.voice, replacedEvents, lastEvent.position.tick)
  const nextMeasure = {
    ...range.measure,
    voices: range.measure.voices.map((voice) =>
      voice.id === range.address.voiceId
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
      ...range.voice,
      events: nextEvents
    }).length > 0
  ) {
    return {}
  }

  if (firstEvent.type === 'rest' && removeIds.size === 1 && sameVoiceEvents([firstEvent], restEvents)) {
    return { deleteBlockedBy: 'unchanged-rest' }
  }

  return finishRangeEdit(score, range.address, range.voice.events, nextEvents, restEvents[0].id)
}

export function getAdjacentEventId(
  score: Score,
  eventId: string,
  direction: -1 | 1,
  address?: VoiceAddress
): string | undefined {
  const eventIds = address
    ? getVoiceEventIds(score, address)
    : getScoreEventIds(score)
  const currentIndex = eventIds.indexOf(eventId)

  if (currentIndex === -1) {
    return undefined
  }

  return eventIds[currentIndex + direction]
}

function getScoreEventIds(score: Score): string[] {
  return score.parts.flatMap((part) =>
    part.staves.flatMap((staff) =>
      staff.measures.flatMap((measure) =>
        measure.voices.flatMap((voice) =>
          sortVoiceEvents(voice.events).map((event) => event.id)
        )
      )
    )
  )
}

function getVoiceEventIds(score: Score, address: VoiceAddress): string[] {
  return score.parts.flatMap((part) =>
    part.id !== address.partId
      ? []
      : part.staves.flatMap((staff) =>
          staff.id !== address.staffId
            ? []
            : staff.measures.flatMap((measure) => {
                const voice = measure.voices.find(
                  (candidate) => candidate.id === address.voiceId
                )

                return voice
                  ? sortVoiceEvents(voice.events).map((event) => event.id)
                  : []
              })
        )
  )
}

function sameVoiceAddress(left: VoiceAddress, right: VoiceAddress): boolean {
  return (
    left.partId === right.partId &&
    left.staffId === right.staffId &&
    left.voiceId === right.voiceId
  )
}

export function createDuration(value: DurationValue, dots = 0): Duration {
  return createScoreDuration(value, dots)
}

function createRestsForSpan(
  startTick: number,
  endTick: number,
  createId: () => string,
  firstId?: string
): Rest[] {
  const durations = decomposeDurationTicks(endTick - startTick)

  if (!durations) {
    return []
  }

  let tick = startTick

  return durations.map((duration) => {
    const rest = createRest({
      id: firstId && tick === startTick ? firstId : createId(),
      position: createTimePosition(tick),
      duration
    })

    tick += durationToTicks(duration)
    return rest
  })
}

function locateSameMeasureRange(
  score: Score,
  selection: Extract<EditorSelection, { type: 'range' }>
):
  | {
      address: VoiceAddress
      measure: Measure
      voice: Measure['voices'][number]
      events: VoiceEvent[]
  }
  | undefined {
  const locations = selection.eventIds.map((eventId) =>
    locateEvent(score, eventId, selection.address)
  )

  if (locations.some((location) => !location)) {
    return undefined
  }

  const first = locations[0]

  if (
    !first ||
    !locations.every(
      (location) =>
        location &&
        sameVoiceAddress(first.address, location.address) &&
        first.address.measureId === location.address.measureId
    )
  ) {
    return undefined
  }

  const voice = first.measure.voices.find(
    (candidate) => candidate.id === first.address.voiceId
  )

  if (!voice) {
    return undefined
  }

  const selectedIds = new Set(selection.eventIds)
  const events = sortVoiceEvents(voice.events).filter((event) =>
    selectedIds.has(event.id)
  )

  if (events.length !== selection.eventIds.length) {
    return undefined
  }

  return {
    address: first.address,
    measure: first.measure,
    voice,
    events
  }
}

function locateSelectionRange(
  score: Score,
  selection: EditorSelection
):
  | {
      address: VoiceAddress
      measure: Measure
      voice: Measure['voices'][number]
      events: VoiceEvent[]
    }
  | undefined {
  if (selection.type === 'range') {
    return locateSameMeasureRange(score, selection)
  }

  if (selection.type !== 'event') {
    return undefined
  }

  const location = locateEvent(score, selection.eventId, selection.address)

  if (!location) {
    return undefined
  }

  const voice = location.measure.voices.find(
    (candidate) => candidate.id === location.address.voiceId
  )

  if (!voice) {
    return undefined
  }

  return {
    address: location.address,
    measure: location.measure,
    voice,
    events: [location.event]
  }
}

function locateMeasureRun(
  score: Score, selection: EditorSelection, { count, allowPartial = false }: { count?: number; allowPartial?: boolean } = {}
): MeasureEventRange[] | undefined {
  if (selection.type !== 'range' && count === undefined) return undefined
  const selectedMeasure = selection.type === 'measure' ? locateSelectedMeasureRange(score, selection) : undefined
  const firstId = selection.type === 'range' ? selection.eventIds[0]
    : selection.type === 'event' ? selection.eventId : selectedMeasure?.events[0].id
  const first = firstId && locateEvent(score, firstId, selectedMeasure?.address ?? selection.address)
  if (!first || (!allowPartial && first.event.position.tick !== 0)) return undefined
  const staff = score.parts.find(part => part.id === first.address.partId)
    ?.staves.find(staff => staff.id === first.address.staffId)
  if (!staff) return undefined
  const start = staff.measures.indexOf(first.measure)
  if (start < 0) return undefined

  const last = selection.type === 'range'
    ? locateEvent(score, selection.eventIds[selection.eventIds.length - 1], selection.address)
    : undefined
  if (selection.type === 'range' && (!last || !sameVoiceAddress(first.address, last.address))) return undefined
  const end = last ? staff.measures.indexOf(last.measure) + 1 : start + (count ?? 0)
  if (end > staff.measures.length || (count === undefined ? end - start < 2 : end - start !== count)) return undefined

  const ranges: MeasureEventRange[] = []
  let cursor = 0
  for (const measure of staff.measures.slice(start, end)) {
    const voice = measure.voices.find(voice => voice.id === first.address.voiceId)
    if (!voice?.events.length || !validateMeasureRhythm(measure).isExact) return undefined
    const ordered = sortVoiceEvents(voice.events)
    const startIndex = allowPartial && measure === first.measure ? ordered.findIndex(event => event.id === first.event.id) : 0
    const endIndex = allowPartial && last?.measure === measure ? ordered.findIndex(event => event.id === last.event.id) + 1 : ordered.length
    const events = ordered.slice(startIndex, endIndex)
    if (!events.length) return undefined
    if (selection.type === 'range' && !events.every(event => event.id === selection.eventIds[cursor++])) return undefined
    ranges.push({ address: { ...first.address, measureId: measure.id }, measure, voice, events })
  }
  return selection.type === 'range' && cursor !== selection.eventIds.length ? undefined : ranges
}

function isSimpleRange(
  events: VoiceEvent[],
  options: { allowFullMeasureRest?: boolean; allowTies?: boolean; allowTuplets?: boolean } = {}
): boolean {
  return events.every((event) => {
    if (event.duration.tuplet && !options.allowTuplets) {
      return false
    }

    if (event.type === 'rest') {
      return options.allowFullMeasureRest || !event.fullMeasure
    }

    return options.allowTies || !hasTieFlag(event)
  })
}

function isContiguousRange(events: VoiceEvent[]): boolean {
  if (events.length === 0) {
    return false
  }

  let tick = events[0].position.tick

  return events.every((event) => {
    const isContiguous = event.position.tick === tick

    tick = eventEndTick(event)
    return isContiguous
  })
}

function clipboardAccidentals(
  measure: Measure,
  voice: Measure['voices'][number],
  event: Note
): NonNullable<RangeClipboardEvent['sourceAccidentals']> {
  const resolve = (pitch: Note['pitch']) => effectiveAlterAt({
    measure, voice, step: pitch.step, octave: pitch.octave,
    tick: event.position.tick, override: pitch.alter
  })
  return {
    pitch: resolve(event.pitch),
    ...(event.pitches ? { pitches: event.pitches.map(resolve) } : {}),
    ...(event.graceNotes ? { gracePitches: event.graceNotes.map(grace => resolve(grace.pitch)) } : {})
  }
}

function cloneClipboardEvent(
  event: VoiceEvent,
  tick: number,
  createId: () => string
): VoiceEvent {
  // Preserve event contents without sharing chord or attachment objects.
  return {
    ...structuredClone(event),
    id: createId(),
    position: createTimePosition(tick)
  }
}

function eventEndTick(event: VoiceEvent): number {
  return event.position.tick + durationToTicks(event.duration)
}

function buildUntupletGroupCommand(
  location: EventLocation,
  voice: NonNullable<Measure['voices'][number]>,
  events: VoiceEvent[],
  group: NonNullable<Measure['voices'][number]['tuplets']>[number],
  createId: () => string
): ScoreCommand | undefined {
  const members = group.eventIds
    .map((eventId) => events.find((event) => event.id === eventId))
    .filter((event): event is VoiceEvent => Boolean(event))

  if (members.length !== group.eventIds.length || members.length === 0) {
    return undefined
  }

  const firstMember = members[0]
  const firstTupletDuration = firstMember.duration

  if (!firstTupletDuration.tuplet || firstTupletDuration.dots > 0) {
    return undefined
  }

  const baseDurations = members.map((member) => ({
    ...member.duration,
    tuplet: undefined
  }))
  const memberTicks = members.map((member) => durationToTicks(member.duration))
  const regularTicks = baseDurations.map((duration) =>
    durationToTicks(duration)
  )
  const startTick = firstMember.position.tick
  const currentEndTick =
    startTick + memberTicks.reduce((sum, ticks) => sum + ticks, 0)
  const expandedEndTick =
    startTick + regularTicks.reduce((sum, ticks) => sum + ticks, 0)
  let expectedTick = startTick

  if (
    members.some(
      (event, index) => {
        const isInvalid =
          event.position.tick !== expectedTick ||
          event.duration.dots > 0 ||
          event.duration.tuplet?.actualNotes !== group.actualNotes ||
          event.duration.tuplet.normalNotes !== group.normalNotes ||
          (event.type === 'note' && (event.ties?.start || event.ties?.stop))

        expectedTick += memberTicks[index]
        return isInvalid
      }
    )
  ) {
    return undefined
  }

  const memberIds = new Set(group.eventIds)
  const firstIndex = events.findIndex((event) => event.id === firstMember.id)

  // Ratios such as 2:3 grow their notated values. Removing the ratio shortens
  // them: retain later events at their original ticks and fill only the released
  // interval, rather than treating this as the usual triplet expansion.
  if (expandedEndTick < currentEndTick) {
    const releasedRests = createRestsForSpan(expandedEndTick, currentEndTick, createId)
    if (releasedRests.length === 0) return undefined
    return {
      type: 'voice-content.replace',
      target: location.address,
      events: sortVoiceEvents([
        ...events.filter(event => !memberIds.has(event.id)),
        ...createUntupledMembers(members, baseDurations, startTick),
        ...releasedRests
      ]),
      tuplets: (voice.tuplets ?? []).filter(candidate => candidate.id !== group.id),
      editedEventId: firstMember.id
    }
  }

  if (expandedEndTick <= measureDurationTicks(location.measure)) {
    const afterMembers = events.filter(
      (event) => !memberIds.has(event.id) && event.position.tick >= currentEndTick
    )
    const consumed = consumeRestSpan(
      afterMembers,
      currentEndTick,
      expandedEndTick,
      createId
    )

    if (consumed) {
      const converted = createUntupledMembers(
        members,
        baseDurations,
        startTick
      )

      return {
        type: 'voice-content.replace',
        target: location.address,
        events: sortVoiceEvents([
          ...events.filter(
            (event) =>
              event.position.tick < startTick &&
              !memberIds.has(event.id)
          ),
          ...converted,
          ...consumed.trailingRests,
          ...consumed.remainingEvents
        ]),
        tuplets: (voice.tuplets ?? []).filter((candidate) => candidate.id !== group.id),
        editedEventId: events[firstIndex]?.id ?? firstMember.id
      }
    }
  }

  return buildCompactUntupletGroupCommand(
    location,
    voice,
    events,
    group,
    members,
    regularTicks,
    baseDurations,
    startTick,
    currentEndTick
  )
}

function buildCompactUntupletGroupCommand(
  location: EventLocation,
  voice: NonNullable<Measure['voices'][number]>,
  events: VoiceEvent[],
  group: NonNullable<Measure['voices'][number]['tuplets']>[number],
  members: VoiceEvent[],
  regularTicks: number[],
  baseDurations: Duration[],
  startTick: number,
  endTick: number
): ScoreCommand | undefined {
  const memberIds = new Set(group.eventIds)
  const converted: VoiceEvent[] = []
  let tick = startTick

  for (let index = 0; index < members.length; index += 1) {
    const event = members[index]
    const baseDuration = baseDurations[index]
    const baseTicks = regularTicks[index]

    if (tick + baseTicks > endTick) {
      if (event.type === 'note') {
        return undefined
      }

      continue
    }

    converted.push(resizeTupletMember(event, tick, baseDuration))
    tick += baseTicks
  }

  return {
    type: 'voice-content.replace',
    target: location.address,
    events: sortVoiceEvents([
      ...events.filter(
        (event) =>
          event.position.tick < startTick &&
          !memberIds.has(event.id)
      ),
      ...converted,
      ...events.filter(
        (event) =>
          event.position.tick >= endTick &&
          !memberIds.has(event.id)
      )
    ]),
    tuplets: (voice.tuplets ?? []).filter((candidate) => candidate.id !== group.id),
    editedEventId: members[0]?.id
  }
}

function createUntupledMembers(
  members: VoiceEvent[],
  baseDurations: Duration[],
  startTick: number
): VoiceEvent[] {
  let tick = startTick

  return members.map((event, index) => {
    const duration = baseDurations[index]
    const converted = resizeTupletMember(event, tick, duration)

    tick += durationToTicks(duration)
    return converted
  })
}

function resizeTupletMember(
  event: VoiceEvent,
  tick: number,
  duration: Duration
): VoiceEvent {
  // Rhythm changes keep the existing chord and attached notation, without
  // sharing nested drafts or carrying a full-measure rest into a shorter slot.
  const converted = {
    ...structuredClone(event),
    position: createTimePosition(tick),
    duration: structuredClone(duration)
  }
  if (converted.type === 'rest') delete converted.fullMeasure
  return converted
}

function consumeRestSpan(
  events: VoiceEvent[],
  startTick: number,
  endTick: number,
  createId: () => string
): { remainingEvents: VoiceEvent[]; trailingRests: VoiceEvent[] } | undefined {
  let coveredUntil = startTick
  let consumedCount = 0
  let trailingRest: VoiceEvent | undefined
  let trailingEndTick = startTick

  for (const event of events) {
    if (coveredUntil >= endTick) {
      break
    }

    if (event.type !== 'rest' || event.position.tick !== coveredUntil) {
      return undefined
    }

    trailingRest = event
    trailingEndTick = event.position.tick + durationToTicks(event.duration)
    coveredUntil = trailingEndTick
    consumedCount += 1
  }

  if (coveredUntil < endTick) {
    return undefined
  }

  return {
    remainingEvents: events.slice(consumedCount),
    trailingRests:
      trailingRest && trailingEndTick > endTick
        ? createRestsForSpan(endTick, trailingEndTick, createId, trailingRest.id)
        : []
  }
}

function createRhythmEventId(): string {
  return `event-${crypto.randomUUID()}`
}
