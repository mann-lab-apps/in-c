import { collectUnsupportedChordTieWarnings, globalSwingPlaybackUnavailableReason, type Ornament, type Part, type Score, type VoiceAddress } from '../../../score-core'
import {
  createPlaybackTimeline,
  tempoMarkingToQuarterBpm,
  type PlaybackEvent,
  type PlaybackTimeline
} from '../playback/timeline'
import { createAlternatingTremoloPulses, createOrnamentNotes, createTremoloPulses, createTrillNotes } from '../playback/ornament-notes'

const MIDI_TICKS_PER_QUARTER = 480
const DEFAULT_QUARTER_BPM = 120
const DEFAULT_PROGRAM = 0
const PERCUSSION_CHANNEL = 9

const MIDI_PROGRAM_BY_PART_NAME: ReadonlyArray<readonly [RegExp, number]> = [
  [/piano|피아노/i, 0],
  [/violin|바이올린/i, 40],
  [/viola|비올라/i, 41],
  [/cello|violoncello|첼로/i, 42],
  [/flute|플루트/i, 73],
  [/clarinet|클라리넷/i, 71],
  [/alto sax|알토 색소폰/i, 65],
  [/horn|호른/i, 60],
  [/oboe|오보에/i, 68],
  [/bassoon|바순/i, 70],
  [/voice|vocal|soprano|alto|tenor|baritone|bass voice|성악/i, 52],
  // Resolve named families (Bassoon, bass clarinet/flute/voice) before the
  // generic bass fallback, while preserving double-bass and unknown policies.
  [/contrabass|double bass|bass|콘트라베이스/i, 43]
]

interface TimedMidiMessage {
  tick: number
  order: number
  bytes: number[]
}

type MidiExpression = Ornament | 'tremolo'
type OrnamentOmission = 'overlap' | 'resolution' | 'pitch-range'
type OrnamentExport = { kind: MidiExpression; omission?: OrnamentOmission }
type MidiNoteSpan = { pitch: number; start: number; end: number }
type MidiEventPlan = {
  event: PlaybackEvent
  channel: number
  principal: MidiNoteSpan[]
  ornamentKind?: MidiExpression
  ornament?: MidiNoteSpan[]
  omission?: OrnamentOmission
}
type OccupiedNote = MidiNoteSpan & { owner: MidiEventPlan; isOrnament: boolean }

export interface MidiExportWarning {
  code: 'unsupported-midi-clef' | 'unsupported-chord-tie' | 'shared-midi-channel' | 'unsupported-midi-grace' | 'unsupported-midi-expression' | 'unsupported-midi-swing' | 'unsupported-midi-navigation'
  ornament?: MidiExpression
  ornamentOmission?: OrnamentOmission
  measureId?: string
  measureNumber?: number
  path: string
  message: string
}

export interface MidiExportReport {
  bytes: Uint8Array
  warnings: MidiExportWarning[]
}

export class MidiTempoRangeError extends Error {
  readonly userMessage = '현재 빠르기를 MIDI 파일에 정확히 기록할 수 없습니다. 빠르기와 기준 음가를 확인한 뒤 다시 내보내 주세요. 악보와 변경 사항은 유지됩니다.'

  constructor(quarterBpm: number, microsecondsPerQuarter: number, source: string, readonly target?: { scope: 'score' } | { scope: 'measure'; measureId: string }) {
    super(`Invalid MIDI tempo at ${source}: quarterBpm=${quarterBpm}, microsecondsPerQuarter=${microsecondsPerQuarter}; expected an integer from 1 to 16777215.`)
    this.name = 'MidiTempoRangeError'
  }
}

export class MidiPitchRangeError extends Error {
  readonly userMessage = '현재 악보에는 MIDI 파일이 표현할 수 없는 음높이가 있습니다. 음높이·이조·옥타브선을 확인한 뒤 다시 내보내 주세요. 악보와 변경 사항은 유지됩니다.'

  constructor(frequency: number, midiNote: number, source: string, readonly target?: Pick<VoiceAddress, 'partId' | 'staffId' | 'measureId'>) {
    super(`Invalid MIDI pitch at ${source}: note=${midiNote}, frequency=${frequency}; expected an integer from 0 to 127.`)
    this.name = 'MidiPitchRangeError'
  }
}

export function serializeMidi(score: Score): Uint8Array {
  return serializeMidiWithReport(score).bytes
}

export function serializeMidiWithReport(score: Score, sourceNavigationIssue?: string): MidiExportReport {
  const unsupportedMeasureKeys = collectUnsupportedMidiMeasureKeys(score)
  const timeline = createPlaybackTimeline(score, { includeNavigationIssue: true })
  const tempoTrack = createTempoTrack(score, timeline)
  const partPlans = score.parts.map((part, partIndex) => timeline.events.flatMap(event =>
    event.partId === part.id && event.frequencies?.length &&
      !unsupportedMeasureKeys.has(createMeasureKey(event.partId, event.staffId, event.measureId))
      ? [planMidiEvent(event, event.frequencies, resolveMidiChannel(partIndex))] : []
  ))
  resolveOrnamentOverlaps(partPlans.flat())
  const partTracks = score.parts.map((part, partIndex) => createPartNoteTrack(
    score, timeline, part, resolveMidiChannel(partIndex), resolveMidiProgram(part), partPlans[partIndex]
  ))
  const ornamentExports = new Map<string, OrnamentExport>()
  for (const plans of partPlans) {
    for (const plan of plans) {
      const id = plan.event.eventId
      if (plan.ornamentKind && !ornamentExports.get(id)?.omission) {
        ornamentExports.set(id, { kind: plan.ornamentKind, omission: plan.omission })
      }
    }
  }

  const navigationIssue = timeline.navigationIssue ?? sourceNavigationIssue
  return {
    bytes: concatBytes([
      ascii('MThd'),
      uint32(6),
      uint16(1),
      uint16(1 + partTracks.length),
      uint16(MIDI_TICKS_PER_QUARTER),
      createTrackChunk(tempoTrack),
      ...partTracks.map((track) => createTrackChunk(track))
    ]),
    warnings: [
      ...collectUnsupportedMidiWarnings(score),
      ...collectUnsupportedChordTieWarnings(score),
      ...collectSharedMidiChannels(score),
      ...collectUnperformedMidiWarnings(score, timeline, ornamentExports),
      ...collectUnavailableSwingWarnings(score),
      ...(navigationIssue ? [{
        code: 'unsupported-midi-navigation' as const,
        path: 'score.navigation',
        message: navigationIssue
      }] : [])
    ]
  }
}

function collectUnavailableSwingWarnings(score: Score): MidiExportWarning[] {
  if (!score.swingPlayback) return []
  const reason = globalSwingPlaybackUnavailableReason(score)
  if (!reason) return []
  const { unit, ratio } = score.swingPlayback
  return [{
    code: 'unsupported-midi-swing', path: 'score.swingPlayback',
    message: `Stored global swing playback (${unit}, ${ratio}) cannot apply to ${reason === 'empty' ? 'an empty score' : 'unaligned staff timing'}; MIDI retains straight rhythm.`
  }]
}

function createTempoTrack(score: Score, timeline: PlaybackTimeline): number[] {
  const initialQuarterBpm = score.tempo
    ? tempoMarkingToQuarterBpm(score.tempo)
    : DEFAULT_QUARTER_BPM

  // Match playback's last tempo at a position even in players that read the
  // first of several tempo events at the same MIDI tick.
  const tempoMessages = new Map<number, TimedMidiMessage>()
  tempoMessages.set(0, {
    tick: 0,
    order: 1,
    bytes: tempoMetaEvent(initialQuarterBpm, 'score.tempo', { scope: 'score' })
  })
  for (const [index, event] of timeline.tempoEvents.entries()) {
    const tick = beatToMidiTick(event.startBeat)
    tempoMessages.set(tick, {
      tick,
      order: index + 2,
      bytes: tempoMetaEvent(event.quarterBpm, `tempo@beat[${event.startBeat}]`, { scope: 'measure', measureId: event.measureId })
    })
  }

  return renderTimedMessages([
    {
      tick: 0,
      order: 0,
      bytes: metaText(0x03, 'Chromatics Tempo')
    },
    ...tempoMessages.values()
  ])
}

function createPartNoteTrack(
  score: Score,
  timeline: PlaybackTimeline,
  part: Part,
  channel: number,
  program: number,
  plans: MidiEventPlan[]
): number[] {
  const messages: TimedMidiMessage[] = [
    {
      tick: 0,
      order: 0,
      bytes: metaText(0x03, part.name || score.title || 'Chromatics Part')
    },
    {
      tick: 0,
      order: 1,
      bytes: [0xc0 | channel, program]
    }
  ]
  let order = 2

  for (const pedal of timeline.pedalEvents ?? []) {
    if (pedal.partId !== part.id) continue
    messages.push({ tick: beatToMidiTick(pedal.startBeat), order: order++, bytes: [0xb0 | channel, 64, pedal.value] })
  }
  if (timeline.pedalEvents?.some(pedal => pedal.partId === part.id)) {
    messages.push({ tick: beatToMidiTick(timeline.totalBeats), order: Number.MAX_SAFE_INTEGER,
      bytes: [0xb0 | channel, 64, 0] })
  }

  const notes = plans.flatMap(plan => (plan.omission ? plan.principal : plan.ornament ?? plan.principal)
    .map(note => ({ ...note, velocity: velocityToMidi(plan.event.velocityStart) })))
  const hasOrnaments = plans.some(plan => plan.ornament && !plan.omission)
  notes.forEach(({ pitch, start, end, velocity }, index) => {
    const noteOrder = order + index * 2
    // On a track with expanded figures, a later pulse and an earlier note-off
    // can share a tick even when their source events were ordered differently.
    messages.push({ tick: start, order: noteOrder + (hasOrnaments ? 2 * notes.length : 0), bytes: [0x90 | channel, pitch, velocity] })
    messages.push({ tick: end, order: noteOrder + 1, bytes: [0x80 | channel, pitch, 0] })
  })

  return renderTimedMessages(messages)
}

function planMidiEvent(event: PlaybackEvent, frequencies: number[], channel: number): MidiEventPlan {
  const note = (frequency: number) => frequencyToMidiNote(frequency,
    `part=${event.partId}, staff=${event.staffId}, measure=${event.measureId}, event=${event.eventId}`,
    { partId: event.partId, staffId: event.staffId, measureId: event.measureId })
  const start = beatToMidiTick(event.startBeat)
  const end = Math.max(start + 1, event.graceSegment
    ? beatToMidiTick(event.startBeat + event.durationBeats)
    : start + beatToMidiTick(event.durationBeats))
  const principal = frequencies.map(frequency => ({ pitch: note(frequency), start, end }))
  const alternation = createAlternatingTremoloPulses(event)
  const pulses = alternation
    ? alternation.flatMap(({ startBeat, endBeat, frequencies }) => frequencies.map(frequency => ({ startBeat, endBeat, frequency })))
    : event.standaloneTremolo
    ? createTremoloPulses(event)?.flatMap(pulse => frequencies.map(frequency => ({ ...pulse, frequency })))
    : event.standaloneTrill ? createTrillNotes(event, frequencies[0]) : createOrnamentNotes(event)
  if (!pulses) return { event, channel, principal }

  const ornamentKind: MidiExpression | undefined = alternation || event.standaloneTremolo ? 'tremolo'
    : event.standaloneTrill ? 'trill' : event.ornamentPlayback?.kind
  const plan = { event, channel, principal, ornamentKind }
  try {
    const ornament = pulses.map(pulse => ({
      pitch: note(pulse.frequency), start: beatToMidiTick(pulse.startBeat), end: beatToMidiTick(pulse.endBeat)
    }))
    if ((!alternation && !ornament.length) || ornament.some(pulse => pulse.end <= pulse.start)) {
      return { ...plan, omission: 'resolution' }
    }
    return { ...plan, ornament }
  } catch (error) {
    if (error instanceof MidiPitchRangeError) return { ...plan, omission: 'pitch-range' }
    throw error
  }
}

function resolveOrnamentOverlaps(plans: MidiEventPlan[]): void {
  const groups = new Map<NonNullable<PlaybackEvent['alternatingTremolo']>, MidiEventPlan[]>()
  for (const plan of plans) {
    const pair = plan.event.alternatingTremolo
    if (!pair) continue
    const members = groups.get(pair)
    if (members) members.push(plan)
    else groups.set(pair, [plan])
  }
  const retainWholePairs = () => {
    for (const members of groups.values()) {
      const omission = members.find(member => member.omission)?.omission
      if (omission) for (const member of members) member.omission = omission
    }
  }
  retainWholePairs()
  const byKey = new Map<number, OccupiedNote[]>()
  const key = (plan: MidiEventPlan, note: MidiNoteSpan) => plan.channel * 128 + note.pitch
  // Only inspect keys that an expanded figure intends to use.
  for (const plan of plans) {
    for (const note of plan.omission ? [] : plan.ornament ?? []) {
      const pitchKey = key(plan, note)
      const entry = { ...note, owner: plan, isOrnament: true }
      const notes = byKey.get(pitchKey)
      if (notes) notes.push(entry)
      else byKey.set(pitchKey, [entry])
    }
  }
  for (const plan of plans) {
    for (const note of plan.principal) {
      byKey.get(key(plan, note))?.push({ ...note, owner: plan, isOrnament: false })
    }
  }
  // Reserve every original note before considering intersections between
  // expansions. A figure that will already fall back has no auxiliary notes.
  for (const notes of byKey.values()) {
    notes.sort((a, b) => a.start - b.start)
    forEachMidiOverlap(notes, (a, b) => {
      if (a.isOrnament !== b.isOrnament) (a.isOrnament ? a : b).owner.omission = 'overlap'
    })
  }
  retainWholePairs()
  const conflicting = new Set<MidiEventPlan>()
  for (const notes of byKey.values()) {
    forEachMidiOverlap(notes.filter(note => note.isOrnament && !note.owner.omission), (a, b) => {
      conflicting.add(a.owner)
      conflicting.add(b.owner)
    })
  }
  for (const plan of conflicting) plan.omission = 'overlap'
  retainWholePairs()
}

function forEachMidiOverlap(
  notes: OccupiedNote[],
  visit: (previous: OccupiedNote, note: OccupiedNote) => void
): void {
  let active: OccupiedNote[] = []
  for (const note of notes) {
    active = active.filter(previous => previous.end >= note.start)
    for (const previous of active) {
      const pair = note.owner.event.alternatingTremolo
      if (previous.owner === note.owner || (pair && previous.owner.event.alternatingTremolo === pair) ||
          (!previous.isOrnament && !note.isOrnament)) continue
      // Across tracks we cannot guarantee the ordering of a shared key's
      // off/on at the same tick. Within a track the renderer orders them.
      if (previous.end === note.start && previous.owner.event.partId === note.owner.event.partId) continue
      visit(previous, note)
    }
    active.push(note)
  }
}

function collectUnperformedMidiWarnings(
  score: Score, timeline: PlaybackTimeline, ornamentExports: ReadonlyMap<string, OrnamentExport>
): MidiExportWarning[] {
  const graceEvents = new Set(timeline.events.filter(event => event.graceSegment === 'leading').map(event => event.eventId))
  const warnings: MidiExportWarning[] = []
  score.parts.forEach((part, partIndex) => {
    part.staves.forEach((staff, staffIndex) => {
      staff.measures.forEach((measure, measureIndex) => {
        // The existing clef diagnostic already explains whole-measure omission.
        if (isUnsupportedMidiClef(measure.clef.sign)) return
        measure.voices.forEach((voice, voiceIndex) => {
          const voicePath = `part[${partIndex + 1}].staff[${staffIndex + 1}].measure[${measureIndex + 1}].voice[${voiceIndex + 1}]`
          const pairStarts = new Map(voice.tremoloPairs?.map((pair, index) => [pair.startEventId, index + 1]))
          const pairEnds = new Set(voice.tremoloPairs?.map(pair => pair.endEventId))
          voice.events.forEach((event, eventIndex) => {
            if (event.type !== 'note') return
            const source = { measureId: measure.id, measureNumber: measure.number }
            const path = `${voicePath}.event[${eventIndex + 1}]`
            if (event.graceNotes?.length && !graceEvents.has(event.id)) warnings.push({
              code: 'unsupported-midi-grace',
              ...source,
              path: path + '.graceNotes',
              message: `Grace notes (${event.graceNotes.length}) are not performed in MIDI export; the main note is retained. Keep the project or MusicXML for notation.`
            })
            const ornament = ornamentExports.get(event.id)
            if (event.ornaments?.includes('trill') && !ornament) warnings.push({
              code: 'unsupported-midi-expression', ...source, path: path + '.ornaments',
              message: 'Notated trill is not expanded in MIDI export; the main notes are retained. Keep the project or MusicXML and compare exported playback.'
            })
            const pairIndex = pairStarts.get(event.id)
            if (ornament?.omission && !pairEnds.has(event.id)) {
              const reasons = {
                overlap: 'a shared MIDI key conflicts with another note',
                resolution: 'the ornament cannot fit into the available MIDI ticks',
                'pitch-range': 'an auxiliary pitch is outside the MIDI range'
              }
              warnings.push({
                code: 'unsupported-midi-expression', ornament: ornament.kind, ornamentOmission: ornament.omission,
                ...source,
                path: pairIndex ? `${voicePath}.tremoloPairs[${pairIndex}]` : path + (ornament.kind === 'tremolo' ? '.tremolo' : '.ornaments'),
                message: `Notated ${ornament.kind} was exported as the main note at one or more occurrences because ${reasons[ornament.omission]}.`
              })
            }
            if (event.tremolo?.type === 'single' && ornament?.kind !== 'tremolo') warnings.push({
              code: 'unsupported-midi-expression', ...source, path: path + '.tremolo',
              message: `Single-event tremolo (marks=${event.tremolo.marks}) is not expanded in MIDI export; the main notes are retained. Keep the project or MusicXML and compare exported playback.`
            })
          })
        })
      })
    })
  })
  return warnings
}

function collectSharedMidiChannels(score: Score): MidiExportWarning[] {
  const owners = new Map<number, number>()
  return score.parts.flatMap((_, partIndex) => {
    const channel = resolveMidiChannel(partIndex)
    const owner = owners.get(channel)
    if (owner === undefined) {
      owners.set(channel, partIndex)
      return []
    }
    return [{
      code: 'shared-midi-channel' as const,
      path: `part[${partIndex + 1}].midi-channel`,
      message: `MIDI channel ${channel + 1} is shared with part ${owner + 1}; instrument programs, pedal and overlapping notes can affect each other. Keep the project and compare exported playback.`
    }]
  })
}

function collectUnsupportedMidiMeasureKeys(score: Score): Set<string> {
  return new Set(
    score.parts.flatMap((part) =>
      part.staves.flatMap((staff) =>
        staff.measures
          .filter((measure) => isUnsupportedMidiClef(measure.clef.sign))
          .map((measure) => createMeasureKey(part.id, staff.id, measure.id))
      )
    )
  )
}

function collectUnsupportedMidiWarnings(score: Score): MidiExportWarning[] {
  const warnings: MidiExportWarning[] = []
  const seen = new Set<string>()

  score.parts.forEach((part, partIndex) => {
    part.staves.forEach((staff, staffIndex) => {
      staff.measures.forEach((measure, measureIndex) => {
        const sign = measure.clef.sign

        if (!isUnsupportedMidiClef(sign)) {
          return
        }

        const key = `${part.id}:${staff.id}:${sign}`

        if (seen.has(key)) {
          return
        }

        seen.add(key)
        warnings.push({
          code: 'unsupported-midi-clef',
          path: `part[${partIndex + 1}].staff[${staffIndex + 1}].measure[${measureIndex + 1}].clef`,
          message:
            sign === 'percussion'
              ? 'Percussion notation is not interpreted in V1 MIDI export; notes on this staff were skipped.'
              : 'Tab notation is not interpreted in V1 MIDI export; notes on this staff were skipped.'
        })
      })
    })
  })

  return warnings
}

function createMeasureKey(
  partId: string,
  staffId: string,
  measureId: string
): string {
  return `${partId}:${staffId}:${measureId}`
}

function isUnsupportedMidiClef(sign: string): boolean {
  return sign === 'percussion' || sign === 'tab'
}

function resolveMidiChannel(partIndex: number): number {
  const channel = partIndex % 15

  return channel >= PERCUSSION_CHANNEL ? channel + 1 : channel
}

function resolveMidiProgram(part: Part): number {
  const partLabel = `${part.name} ${part.abbreviation ?? ''}`
  const match = MIDI_PROGRAM_BY_PART_NAME.find(([pattern]) =>
    pattern.test(partLabel)
  )

  return match?.[1] ?? DEFAULT_PROGRAM
}

function renderTimedMessages(messages: TimedMidiMessage[]): number[] {
  const bytes: number[] = []
  let previousTick = 0

  const sortedMessages = [...messages].sort((left, right) =>
    left.tick - right.tick || left.order - right.order
  )

  for (const message of sortedMessages) {
    bytes.push(...variableLengthQuantity(message.tick - previousTick))
    bytes.push(...message.bytes)
    previousTick = message.tick
  }

  bytes.push(0x00, 0xff, 0x2f, 0x00)
  return bytes
}

function createTrackChunk(trackBytes: number[]): number[] {
  return [
    ...ascii('MTrk'),
    ...uint32(trackBytes.length),
    ...trackBytes
  ]
}

function tempoMetaEvent(quarterBpm: number, source: string, target: NonNullable<MidiTempoRangeError['target']>): number[] {
  const microsecondsPerQuarter = Math.round(60_000_000 / quarterBpm)

  if (!Number.isSafeInteger(microsecondsPerQuarter) || microsecondsPerQuarter < 1 || microsecondsPerQuarter > 0xffffff) {
    throw new MidiTempoRangeError(quarterBpm, microsecondsPerQuarter, source, target)
  }

  return [
    0xff,
    0x51,
    0x03,
    (microsecondsPerQuarter >> 16) & 0xff,
    (microsecondsPerQuarter >> 8) & 0xff,
    microsecondsPerQuarter & 0xff
  ]
}

function metaText(type: number, value: string): number[] {
  const text = Array.from(new TextEncoder().encode(value))

  return [0xff, type, ...variableLengthQuantity(text.length), ...text]
}

function frequencyToMidiNote(frequency: number, source: string, target: Pick<VoiceAddress, 'partId' | 'staffId' | 'measureId'>): number {
  const midi = Math.round(69 + 12 * Math.log2(frequency / 440))

  // Validate only frequencies that this track will emit, after the existing
  // unsupported-clef omission. Do not silently substitute a different pitch.
  if (!Number.isFinite(frequency) || frequency <= 0 || !Number.isInteger(midi) || midi < 0 || midi > 127) {
    throw new MidiPitchRangeError(frequency, midi, source, target)
  }
  return midi
}

function velocityToMidi(velocity: number): number {
  return Math.min(127, Math.max(1, Math.round((velocity / 0.24) * 112)))
}

function beatToMidiTick(beat: number): number {
  return Math.round(beat * MIDI_TICKS_PER_QUARTER)
}

function variableLengthQuantity(value: number): number[] {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`Invalid MIDI delta time: ${value}`)
  }

  const bytes = [value & 0x7f]
  let remaining = value >> 7

  while (remaining > 0) {
    bytes.unshift((remaining & 0x7f) | 0x80)
    remaining >>= 7
  }

  return bytes
}

function concatBytes(chunks: number[][]): Uint8Array {
  return new Uint8Array(chunks.flat())
}

function ascii(value: string): number[] {
  return [...value].map((character) => character.charCodeAt(0))
}

function uint16(value: number): number[] {
  return [(value >> 8) & 0xff, value & 0xff]
}

function uint32(value: number): number[] {
  return [
    (value >> 24) & 0xff,
    (value >> 16) & 0xff,
    (value >> 8) & 0xff,
    value & 0xff
  ]
}
