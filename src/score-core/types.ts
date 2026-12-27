export type ScoreId = string
export type PartId = string
export type StaffId = string
export type MeasureId = string
export type VoiceId = string
export type VoiceEventId = string
export type Tick = number

export interface TimePosition {
  tick: Tick
}

export type DurationValue =
  | 'whole'
  | 'half'
  | 'quarter'
  | 'eighth'
  | '16th'
  | '32nd'
  | '64th'

export interface Duration {
  value: DurationValue
  dots: number
  tuplet?: {
    actualNotes: number
    normalNotes: number
  }
}

export type PitchStep = 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B'

export interface Pitch {
  step: PitchStep
  octave: number
  alter?: -2 | -1 | 0 | 1 | 2
}

export interface LyricSyllable {
  number?: number
  syllabic?: 'single' | 'begin' | 'middle' | 'end'
  text: string
  extend?: boolean
}

export type ClefSign = 'G' | 'F' | 'C' | 'percussion' | 'tab'

export interface Clef {
  sign: ClefSign
  line: number
  octaveChange?: number
}

export type KeyMode = 'major' | 'minor'

export interface KeySignature {
  fifths: number
  mode?: KeyMode
}

export interface TimeSignature {
  beats: number
  beatType: number
}

export type Articulation = 'staccato' | 'accent' | 'tenuto' | 'marcato'
export type BreathMark = 'breath' | 'caesura'

export interface TremoloMark {
  type: 'single'
  marks: 1 | 2 | 3
}

export interface TremoloPair {
  startEventId: VoiceEventId
  endEventId: VoiceEventId
  marks: TremoloMark['marks']
}

export type Ornament = 'trill' | 'mordent' | 'inverted-mordent' | 'turn'

export interface GraceNote {
  pitch: Pitch
  slash?: boolean
  /** Shares the preceding grace note's onset. */
  chord?: true
  /** Is engraved after its host rather than before it. */
  after?: true
}

export interface Note {
  type: 'note'
  id: VoiceEventId
  position: TimePosition
  pitch: Pitch
  pitches?: Pitch[]
  duration: Duration
  ties?: {
    start?: boolean
    stop?: boolean
  }
  articulations?: Articulation[]
  fermata?: boolean
  breathMark?: BreathMark
  tremolo?: TremoloMark
  lyrics?: LyricSyllable[]
  graceNotes?: GraceNote[]
  ornaments?: Ornament[]
}

export interface Rest {
  type: 'rest'
  id: VoiceEventId
  position: TimePosition
  duration: Duration
  fullMeasure?: boolean
  fermata?: boolean
  breathMark?: BreathMark
}

export type VoiceEvent = Note | Rest

export interface TupletGroup {
  id: string
  parentId?: string
  eventIds: VoiceEventId[]
  actualNotes: number
  normalNotes: number
}

export interface Voice {
  id: VoiceId
  events: VoiceEvent[]
  tuplets?: TupletGroup[]
  tremoloPairs?: TremoloPair[]
}

export interface Measure {
  id: MeasureId
  number: number
  timing: MeasureTiming
  timeSignature: TimeSignature
  keySignature: KeySignature
  clef: Clef
  transposition?: InstrumentTransposition
  repeat?: RepeatMark
  volta?: VoltaMark
  navigation?: NavigationMark[]
  voices: Voice[]
}

// MusicXML interval added to written pitches to obtain sounding pitches.
export interface InstrumentTransposition {
  diatonic?: number
  chromatic: number
  octaveChange?: number
}

export type MeasureTiming =
  | {
      type: 'regular'
    }
  | {
      type: 'pickup'
      durationTicks: Tick
    }

export interface Staff {
  id: StaffId
  measures: Measure[]
}

export type PlaybackInstrument = 'piano' | 'classical-guitar'

export interface Part {
  playbackInstrument?: PlaybackInstrument
  id: PartId
  name: string
  abbreviation?: string
  staves: Staff[]
}

export interface TempoMarking {
  bpm: number
  beatUnit?: DurationValue
  dots?: number
  text?: string
  transparent?: boolean
}

export interface TempoEvent extends TempoMarking {
  id: string
  measureId: MeasureId
  tick: Tick
}

/** Right damper pedal, owned by one instrument. Value is MIDI CC64 (0–127).
 * The current sampler uses the MIDI switch threshold; half pedal is retained
 * for export without claiming a continuous damper model. */
export interface PedalEvent {
  id: string
  partId: PartId
  staffId: StaffId
  measureId: MeasureId
  tick: Tick
  value: number
}

export type RhythmFeelUnit = 'eighth' | '16th'

export interface RhythmFeelMarking {
  unit: RhythmFeelUnit
  text?: string
}

// Explicit playback only. The existing rhythmFeel remains a printed marking.
export interface SwingPlayback {
  unit: RhythmFeelUnit
  ratio: '2:1' | '3:2'
}

export type OctaveShiftType = '8va' | '8vb' | '15ma' | '15mb'

export interface OctaveShift {
  id: string
  startEventId: VoiceEventId
  endEventId: VoiceEventId
  type: OctaveShiftType
}

export interface RepeatMark {
  start?: boolean
  end?: boolean
  times?: number
  afterJump?: boolean
}

// Markers are attached to the opening boundary. Actions occur after the bar.
interface NavigationWords {
  words: string
  coda?: true
}

export type NavigationMark =
  | { type: 'segno' | 'coda'; label: string; symbol?: true }
  | { type: 'dacapo' | 'fine'; passes?: number[]; display?: NavigationWords }
  | { type: 'dalsegno' | 'tocoda'; label: string; passes?: number[]; display?: NavigationWords }

export type VoltaMark = {
  start?: boolean
  end?: boolean
} & (
  | { number: 1 | 2; passes?: never }
  | { passes: number[]; number?: never }
)

export interface HarmonyMark {
  id: string
  measureId: MeasureId
  tick: Tick
  text: string
  root?: {
    step: PitchStep
    alter?: -2 | -1 | 0 | 1 | 2
  }
  kind?: string
  bass?: {
    step: PitchStep
    alter?: -2 | -1 | 0 | 1 | 2
  }
}

export interface RehearsalMark {
  id: string
  measureId: MeasureId
  text: string
}

export interface StaffText {
  id: string
  measureId: MeasureId
  text: string
}

export interface SystemText {
  id: string
  measureId: MeasureId
  text: string
}

export interface ExpressionText {
  id: string
  measureId: MeasureId
  tick: Tick
  text: string
}

export type DynamicValue =
  | 'ppp'
  | 'pp'
  | 'p'
  | 'mp'
  | 'mf'
  | 'f'
  | 'ff'
  | 'fff'
  | 'sfz'

export interface DynamicMark {
  id: string
  measureId: MeasureId
  value: DynamicValue
}

export type HairpinType = 'crescendo' | 'diminuendo'

// Distances use staff spaces. Omitted properties retain automatic placement.
export interface SpanEngraving {
  placement?: 'above' | 'below'
  offsetX?: number
  offsetY?: number
  height?: number
}

export interface HairpinTimeEnd {
  measureId: MeasureId
  voiceId: VoiceId
  tick: Tick
}

export type Hairpin = {
  id: string
  startEventId: VoiceEventId
  type: HairpinType
  engraving?: SpanEngraving
} & (
  | { endEventId: VoiceEventId; endAnchor?: 'onset' | 'release'; endTime?: never }
  | { endTime: HairpinTimeEnd; endEventId?: never; endAnchor?: never }
)

export interface Slur {
  id: string
  startEventId: VoiceEventId
  endEventId: VoiceEventId
  number?: number
  engraving?: SpanEngraving
}

export interface Score {
  id: ScoreId
  title: string
  composer?: string
  tempo?: TempoMarking
  tempoEvents?: TempoEvent[]
  pedalEvents?: PedalEvent[]
  rhythmFeel?: RhythmFeelMarking
  swingPlayback?: SwingPlayback
  gracePlayback?: boolean
  octaveShifts?: OctaveShift[]
  harmonies?: HarmonyMark[]
  rehearsalMarks?: RehearsalMark[]
  staffTexts?: StaffText[]
  systemTexts?: SystemText[]
  expressionTexts?: ExpressionText[]
  dynamics?: DynamicMark[]
  hairpins?: Hairpin[]
  slurs?: Slur[]
  layout?: ScoreLayout
  parts: Part[]
}

export interface ScoreLayout {
  systemBreakBeforeMeasureIds?: MeasureId[]
  pageBreakBeforeMeasureIds?: MeasureId[]
  pageSetup?: ScorePageSetup
}

export type ScorePageSize = 'a4' | 'letter'
export type ScorePageOrientation = 'portrait' | 'landscape'

export interface ScorePageSetup {
  pageSize?: ScorePageSize
  orientation?: ScorePageOrientation
  pageMarginMm?: number
  staffSizePercent?: number
  systemSpacingPercent?: number
}

export interface VoiceAddress {
  partId: PartId
  staffId: StaffId
  measureId: MeasureId
  voiceId: VoiceId
}

export interface StaffAddress {
  partId: PartId
  staffId: StaffId
}

export type ScoreCommand =
  | {
      type: 'score-metadata.update'
      title: string
      composer?: string
    }
  | {
      type: 'score-tempo.update'
      tempo?: TempoMarking
    }
  | {
      type: 'score-tempo-events.update'
      tempoEvents?: TempoEvent[]
    }
  | {
      type: 'score-pedal-events.update'
      pedalEvents?: PedalEvent[]
    }
  | {
      type: 'score-rhythm-feel.update'
      rhythmFeel?: RhythmFeelMarking
    }
  | {
      type: 'score-swing-playback.update'
      swingPlayback?: SwingPlayback
    }
  | {
      type: 'score-grace-playback.update'
      enabled?: boolean
    }
  | {
      type: 'score-octave-shifts.update'
      octaveShifts?: OctaveShift[]
    }
  | {
      type: 'score-rehearsal-marks.update'
      rehearsalMarks?: RehearsalMark[]
    }
  | {
      type: 'score-staff-texts.update'
      staffTexts?: StaffText[]
    }
  | {
      type: 'score-system-texts.update'
      systemTexts?: SystemText[]
    }
  | {
      type: 'score-expression-texts.update'
      expressionTexts?: ExpressionText[]
    }
  | {
      type: 'score-dynamics.update'
      dynamics?: DynamicMark[]
    }
  | {
      type: 'score-hairpins.update'
      hairpins?: Hairpin[]
    }
  | {
      type: 'score-slurs.update'
      slurs?: Slur[]
    }
  | {
      type: 'score-harmonies.update'
      harmonies?: HarmonyMark[]
    }
  | {
      type: 'score-layout.update'
      layout?: ScoreLayout
    }
  | {
      type: 'score-parts.replace'
      parts: Part[]
    }
  | {
      type: 'voice-event.insert'
      target: VoiceAddress
      event: VoiceEvent
      index?: number
    }
  | {
      type: 'voice-event.remove'
      target: VoiceAddress
      eventId: VoiceEventId
    }
  | {
      type: 'voice-event.replace'
      target: VoiceAddress
      eventId: VoiceEventId
      event: VoiceEvent
    }
  | {
      type: 'voice-tremolos.replace'
      target: VoiceAddress
      tremoloPairs?: TremoloPair[]
    }
  | {
      type: 'voice-events.replace'
      target: VoiceAddress
      events: VoiceEvent[]
      editedEventId?: VoiceEventId
    }
  | {
      type: 'voice-content.replace'
      target: VoiceAddress
      events: VoiceEvent[]
      tuplets?: TupletGroup[]
      editedEventId?: VoiceEventId
    }
  | {
      type: 'staff-measure.insert'
      target: StaffAddress
      measure: Measure
      index?: number
    }
  | {
      type: 'staff-measure.remove'
      target: StaffAddress
      measureId: MeasureId
    }
  | {
      type: 'staff-measure.voices.replace'
      target: StaffAddress
      measureId: MeasureId
      voices: Voice[]
    }
  | {
      type: 'staff-measures.replace'
      target: StaffAddress
      measures: Measure[]
    }
  | {
      type: 'score.batch'
      commands: ScoreCommand[]
    }

export interface CommandResult {
  score: Score
  undo: ScoreCommand
}
