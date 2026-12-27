import type {
  Clef,
  Duration,
  DurationValue,
  KeySignature,
  Measure,
  Note,
  Part,
  Pitch,
  Rest,
  Score,
  Staff,
  TimePosition,
  TimeSignature,
  TupletGroup,
  Voice,
  VoiceEvent
} from './types'
import {
  MAX_AUGMENTATION_DOTS,
  createTimePosition,
  sortVoiceEvents
} from './timing'

export const trebleClef: Clef = {
  sign: 'G',
  line: 2
}

export const cMajor: KeySignature = {
  fifths: 0,
  mode: 'major'
}

export const commonTime: TimeSignature = {
  beats: 4,
  beatType: 4
}

export function createDuration(value: DurationValue, dots = 0): Duration {
  if (
    !Number.isInteger(dots) ||
    dots < 0 ||
    dots > MAX_AUGMENTATION_DOTS
  ) {
    throw new Error(
      `Duration dots must be an integer from 0 to ${MAX_AUGMENTATION_DOTS}: ${dots}`
    )
  }

  return {
    value,
    dots
  }
}

export function createNote(input: {
  id: string
  position?: TimePosition
  pitch: Pitch
  pitches?: Pitch[]
  duration?: Duration
  ties?: Note['ties']
  articulations?: Note['articulations']
  fermata?: boolean
  breathMark?: Note['breathMark']
  tremolo?: Note['tremolo']
  lyrics?: Note['lyrics']
  graceNotes?: Note['graceNotes']
  ornaments?: Note['ornaments']
}): Note {
  return {
    type: 'note',
    id: input.id,
    position: input.position ?? createTimePosition(0),
    pitch: input.pitch,
    pitches: input.pitches,
    duration: input.duration ?? createDuration('quarter'),
    ties: input.ties,
    articulations: input.articulations,
    fermata: input.fermata,
    breathMark: input.breathMark,
    tremolo: input.tremolo,
    lyrics: input.lyrics,
    graceNotes: input.graceNotes,
    ornaments: input.ornaments
  }
}

export function createRest(input: {
  id: string
  position?: TimePosition
  duration?: Duration
  fullMeasure?: boolean
  fermata?: boolean
  breathMark?: Rest['breathMark']
}): Rest {
  return {
    type: 'rest',
    id: input.id,
    position: input.position ?? createTimePosition(0),
    duration: input.duration ?? createDuration('quarter'),
    fullMeasure: input.fullMeasure,
    fermata: input.fermata,
    breathMark: input.breathMark
  }
}

export function createFullMeasureRest(input: {
  id: string
  position?: TimePosition
}): Rest {
  return createRest({
    id: input.id,
    position: input.position,
    duration: createDuration('whole'),
    fullMeasure: true
  })
}

export function createVoice(input?: {
  id?: string
  events?: VoiceEvent[]
  tuplets?: TupletGroup[]
}): Voice {
  return {
    id: input?.id ?? 'voice-1',
    events: sortVoiceEvents(input?.events ?? []),
    tuplets: input?.tuplets
  }
}

export function createMeasure(input?: {
  id?: string
  number?: number
  timeSignature?: TimeSignature
  keySignature?: KeySignature
  clef?: Clef
  transposition?: Measure['transposition']
  repeat?: Measure['repeat']
  volta?: Measure['volta']
  navigation?: Measure['navigation']
  voices?: Voice[]
  timing?: Measure['timing']
}): Measure {
  const number = input?.number ?? 1
  const id = input?.id ?? `measure-${number}`

  return {
    id,
    number,
    timing: input?.timing ?? { type: 'regular' },
    timeSignature: input?.timeSignature ?? commonTime,
    keySignature: input?.keySignature ?? cMajor,
    clef: input?.clef ?? trebleClef,
    transposition: input?.transposition,
    repeat: input?.repeat,
    volta: input?.volta,
    ...(input?.navigation?.length ? { navigation: input.navigation } : {}),
    voices:
      input?.voices ??
      [
        createVoice({
          events: [
            createFullMeasureRest({
              id: `${id}-full-measure-rest`
            })
          ]
        })
      ]
  }
}

export function createStaff(input?: { id?: string; measures?: Measure[] }): Staff {
  return {
    id: input?.id ?? 'staff-1',
    measures: input?.measures ?? [createMeasure()]
  }
}

export function createPart(input?: {
  playbackInstrument?: Part['playbackInstrument']
  id?: string
  name?: string
  abbreviation?: string
  staves?: Staff[]
}): Part {
  return {
    ...(input?.playbackInstrument && { playbackInstrument: input.playbackInstrument }),
    id: input?.id ?? 'part-1',
    name: input?.name ?? 'Piano',
    abbreviation: input?.abbreviation,
    staves: input?.staves ?? [createStaff()]
  }
}

export function createScore(input?: {
  id?: string
  title?: string
  composer?: string
  tempo?: Score['tempo']
  tempoEvents?: Score['tempoEvents']
  pedalEvents?: Score['pedalEvents']
  rhythmFeel?: Score['rhythmFeel']
  swingPlayback?: Score['swingPlayback']
  octaveShifts?: Score['octaveShifts']
  harmonies?: Score['harmonies']
  rehearsalMarks?: Score['rehearsalMarks']
  staffTexts?: Score['staffTexts']
  systemTexts?: Score['systemTexts']
  expressionTexts?: Score['expressionTexts']
  dynamics?: Score['dynamics']
  hairpins?: Score['hairpins']
  slurs?: Score['slurs']
  layout?: Score['layout']
  parts?: Part[]
}): Score {
  return {
    id: input?.id ?? 'score-1',
    title: input?.title ?? 'Untitled score',
    composer: input?.composer,
    tempo: input?.tempo,
    tempoEvents: input?.tempoEvents,
    pedalEvents: input?.pedalEvents,
    rhythmFeel: input?.rhythmFeel,
    ...(input?.swingPlayback ? { swingPlayback: input.swingPlayback } : {}),
    octaveShifts: input?.octaveShifts,
    harmonies: input?.harmonies,
    rehearsalMarks: input?.rehearsalMarks,
    staffTexts: input?.staffTexts,
    systemTexts: input?.systemTexts,
    expressionTexts: input?.expressionTexts,
    dynamics: input?.dynamics,
    hairpins: input?.hairpins,
    slurs: input?.slurs,
    layout: input?.layout,
    parts: input?.parts ?? [createPart()]
  }
}
