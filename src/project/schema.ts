import { parse } from 'zod'
import { z } from 'zod/mini'
import { LEGACY_TICK_SCALE, rescaleScoreTicks, scoreNeedsExtendedTuplets, scoreNeedsFineTicks } from './tick-resolution'
import { MAX_TUPLET_COUNT, measureDurationTicks, resolveTremoloPairs, validateMeasureRhythm, validateTieRelations, validateVoiceTuplets, type Measure, type Score, type Staff } from '../score-core'

export const NATIVE_FORMAT = 'chromatics-project'
export const NATIVE_VERSION = 2
const TIME_HAIRPIN_NATIVE_VERSION = 3
// The separate main format already uses version 4.
const EXTENDED_RHYTHM_NATIVE_VERSION = 5
const NESTED_RHYTHM_NATIVE_VERSION = 6
const nativeVersions = [NATIVE_VERSION, TIME_HAIRPIN_NATIVE_VERSION, EXTENDED_RHYTHM_NATIVE_VERSION, NESTED_RHYTHM_NATIVE_VERSION] as const
export const MAX_PROJECT_BYTES = 16 * 1024 * 1024
export const NATIVE_PROJECT_SIZE_LIMIT_ERROR = 'Chromatics project exceeds the 16 MiB limit.'

const id = z.string().check(z.minLength(1), z.maxLength(256))
const text = z.string().check(z.maxLength(8192))
// Keep both checks from int().safe() so out-of-range diagnostics retain their issue list.
const integer = z.number().check(z.int(), z.int())
const tick = integer.check(z.gte(0))
const positive = integer.check(z.gte(1))
const optionalFlag = z.optional(z.boolean())
const dots = z.optional(integer.check(z.gte(0), z.lte(3)))
function nonemptyList<T extends z.ZodMiniType>(item: T, limit: number) {
  return z.array(item).check(z.minLength(1), z.maxLength(limit))
}
function optionalList<T extends z.ZodMiniType>(item: T, limit = 10000) {
  return z.optional(z.array(item).check(z.maxLength(limit)))
}

const step = z.enum(['C', 'D', 'E', 'F', 'G', 'A', 'B'])
const alter = z.union([z.literal(-2), z.literal(-1), z.literal(0), z.literal(1), z.literal(2)])
const harmonyPitch = z.strictObject({ step, alter: z.optional(alter) })
const pitch = z.extend(harmonyPitch, { octave: integer.check(z.gte(-1), z.lte(9)) })
const durationValue = z.enum(['whole', 'half', 'quarter', 'eighth', '16th', '32nd', '64th'])
const ratio = { actualNotes: positive.check(z.lte(MAX_TUPLET_COUNT)), normalNotes: positive.check(z.lte(MAX_TUPLET_COUNT)) }
const duration = z.strictObject({ value: durationValue, dots: integer.check(z.gte(0), z.lte(3)), tuplet: z.optional(z.strictObject(ratio)) })
const eventBase = {
  id, position: z.strictObject({ tick }), duration,
  fermata: optionalFlag, breathMark: z.optional(z.enum(['breath', 'caesura']))
}
const event = z.discriminatedUnion('type', [
  z.strictObject({
    ...eventBase, type: z.literal('note'), pitch, pitches: z.optional(nonemptyList(pitch, 128)),
    ties: z.optional(z.strictObject({ start: optionalFlag, stop: optionalFlag })),
    articulations: optionalList(z.enum(['staccato', 'accent', 'tenuto', 'marcato']), 4),
    tremolo: z.optional(z.strictObject({ type: z.literal('single'), marks: z.union([z.literal(1), z.literal(2), z.literal(3)]) })),
    lyrics: optionalList(z.strictObject({ number: z.optional(positive), syllabic: z.optional(z.enum(['single', 'begin', 'middle', 'end'])), text, extend: optionalFlag }), 100),
    graceNotes: z.optional(z.array(z.strictObject({
      pitch, slash: optionalFlag, chord: z.optional(z.literal(true)), after: z.optional(z.literal(true))
    })).check(z.maxLength(128), z.refine(notes => notes.every((note, index) => {
      const previous = notes[index - 1]
      if (note.chord && (!previous || previous.after !== note.after)) return false
      return !previous?.after || note.after === true
    }), 'Grace chords must follow their lead note on the same side of the host.'))),
    ornaments: optionalList(z.enum(['trill', 'mordent', 'inverted-mordent', 'turn']), 4)
  }),
  z.strictObject({ ...eventBase, type: z.literal('rest'), fullMeasure: optionalFlag })
])
const voice = z.strictObject({
  id, events: z.array(event).check(z.maxLength(4096)),
  tremoloPairs: z.optional(z.array(z.strictObject({ startEventId: id, endEventId: id, marks: z.literal([1, 2, 3]) })).check(z.minLength(1), z.maxLength(2048))),
  tuplets: optionalList(z.strictObject({ id, parentId: z.optional(id), eventIds: nonemptyList(id, 4096), ...ratio }), 4096)
})
const voltaEndpoints = { start: optionalFlag, end: optionalFlag }
const volta = z.union([
  z.strictObject({ number: z.union([z.literal(1), z.literal(2)]), ...voltaEndpoints }),
  z.strictObject({ passes: z.array(positive).check(z.refine(passes => !(passes.length === 1 && passes[0] === 1), 'Use the legacy encoding for a single 1st ending.')), ...voltaEndpoints })
])
const navigationPasses = z.optional(nonemptyList(positive, 100))
const navigationLabel = z.string().check(z.trim(), z.minLength(1), z.maxLength(1024))
const navigationDisplay = z.optional(z.strictObject({ words: z.string().check(z.minLength(1), z.maxLength(1024)), coda: z.optional(z.literal(true)) }))
const navigationMark = z.union([
  z.strictObject({ type: z.enum(['segno', 'coda']), label: navigationLabel, symbol: z.optional(z.literal(true)) }),
  z.strictObject({ type: z.enum(['dacapo', 'fine']), passes: navigationPasses, display: navigationDisplay }),
  z.strictObject({ type: z.enum(['dalsegno', 'tocoda']), label: navigationLabel, passes: navigationPasses, display: navigationDisplay })
])
const measure = z.strictObject({
  id, number: positive,
  timing: z.discriminatedUnion('type', [z.strictObject({ type: z.literal('regular') }), z.strictObject({ type: z.literal('pickup'), durationTicks: positive })]),
  timeSignature: z.strictObject({ beats: positive.check(z.lte(128)), beatType: z.union([z.literal(1), z.literal(2), z.literal(4), z.literal(8), z.literal(16), z.literal(32), z.literal(64)]) }),
  keySignature: z.strictObject({ fifths: integer.check(z.gte(-7), z.lte(7)), mode: z.optional(z.enum(['major', 'minor'])) }),
  clef: z.strictObject({ sign: z.enum(['G', 'F', 'C', 'percussion', 'tab']), line: positive.check(z.lte(6)), octaveChange: z.optional(integer.check(z.gte(-3), z.lte(3))) }),
  transposition: z.optional(z.strictObject({ diatonic: z.optional(integer.check(z.gte(-28), z.lte(28))), chromatic: integer.check(z.gte(-48), z.lte(48)), octaveChange: z.optional(integer.check(z.gte(-4), z.lte(4))) })),
  repeat: z.optional(z.strictObject({ start: optionalFlag, end: optionalFlag, times: z.optional(positive.check(z.lte(100))), afterJump: optionalFlag })),
  volta: z.optional(volta),
  navigation: z.optional(nonemptyList(navigationMark, 100)),
  voices: nonemptyList(voice, 4)
})
const tempo = z.strictObject({ bpm: z.number().check(z.positive(), z.lte(1000)), beatUnit: z.optional(durationValue), dots, text: z.optional(text), transparent: optionalFlag })
const measureMark = z.strictObject({ id, measureId: id, text })
const span = { id, startEventId: id, endEventId: id }
export const spanEngravingSchema = z.strictObject({
  placement: z.optional(z.enum(['above', 'below'])),
  offsetX: z.optional(z.number().check(z.gte(-8), z.lte(8))),
  offsetY: z.optional(z.number().check(z.gte(-8), z.lte(8))),
  height: z.optional(z.number().check(z.gte(0.5), z.lte(8)))
})
export const pageSetupSchema = z.strictObject({
  pageSize: z.optional(z.enum(['a4', 'letter'])), orientation: z.optional(z.enum(['portrait', 'landscape'])),
  pageMarginMm: z.optional(z.number().check(z.gte(0), z.lte(100))),
  staffSizePercent: z.optional(z.number().check(z.gte(25), z.lte(300))),
  systemSpacingPercent: z.optional(z.number().check(z.gte(25), z.lte(300)))
})
const layoutSchema = z.strictObject({
  systemBreakBeforeMeasureIds: optionalList(id),
  pageBreakBeforeMeasureIds: optionalList(id), pageSetup: z.optional(pageSetupSchema)
})
const hairpinType = z.enum(['crescendo', 'diminuendo'])

// This annotation model is the existing score model, not a lossy XML payload.
export const scoreSchema: z.ZodMiniType<Score> = z.strictObject({
  id, title: text, composer: z.optional(text), tempo: z.optional(tempo),
  tempoEvents: optionalList(z.extend(tempo, { id, measureId: id, tick })),
  pedalEvents: optionalList(z.strictObject({ id, partId: id, staffId: id, measureId: id,
    tick, value: integer.check(z.gte(0), z.lte(127)) })),
  rhythmFeel: z.optional(z.strictObject({ unit: z.enum(['eighth', '16th']), text: z.optional(text) })),
  swingPlayback: z.optional(z.strictObject({ unit: z.enum(['eighth', '16th']), ratio: z.enum(['2:1', '3:2']) })),
  gracePlayback: optionalFlag,
  octaveShifts: optionalList(z.strictObject({ ...span, type: z.enum(['8va', '8vb', '15ma', '15mb']) })),
  harmonies: optionalList(z.extend(measureMark, { tick, root: z.optional(harmonyPitch), bass: z.optional(harmonyPitch), kind: z.optional(text) })),
  rehearsalMarks: optionalList(measureMark), staffTexts: optionalList(measureMark),
  systemTexts: optionalList(measureMark), expressionTexts: optionalList(z.extend(measureMark, { tick })),
  dynamics: optionalList(z.strictObject({ id, measureId: id, value: z.enum(['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'sfz']) })),
  hairpins: optionalList(z.union([
    z.strictObject({ ...span, type: hairpinType, endAnchor: z.optional(z.enum(['onset', 'release'])), engraving: z.optional(spanEngravingSchema) }),
    z.strictObject({ id, startEventId: id, endTime: z.strictObject({ measureId: id, voiceId: id, tick }),
      type: hairpinType, engraving: z.optional(spanEngravingSchema) })
  ])),
  slurs: optionalList(z.strictObject({ ...span, number: z.optional(positive), engraving: z.optional(spanEngravingSchema) })),
  layout: z.optional(layoutSchema),
  parts: nonemptyList(z.strictObject({
    id, name: text, abbreviation: z.optional(text),
    playbackInstrument: z.optional(z.enum(['piano', 'classical-guitar'])),
    staves: nonemptyList(z.strictObject({ id, measures: nonemptyList(measure, 10000) }), 8)
  }), 128)
})

export const nativeProjectSchema = z.strictObject({
  format: z.literal(NATIVE_FORMAT), version: z.literal(nativeVersions), score: scoreSchema,
  partLayouts: z.array(z.strictObject({ partId: id, title: z.optional(text), layout: layoutSchema })).check(z.maxLength(128)),
  view: z.discriminatedUnion('mode', [z.strictObject({ mode: z.literal('score') }), z.strictObject({ mode: z.literal('part'), partId: id })]),
  settings: z.strictObject({ inputMode: z.enum(['duration-first', 'pitch-first']) })
})
export type NativeProject = z.infer<typeof nativeProjectSchema>

export function validateNativeProject(input: unknown, units: 'editor' | 'file' = 'editor'): NativeProject {
  assertBoundedTree(input)
  // Version 1 had no portable span geometry. Reject invented v1 geometry rather
  // than treating it as an authorized migration payload.
  if (input && typeof input === 'object' && 'format' in input && input.format === NATIVE_FORMAT && 'version' in input && input.version === 1) {
    const legacy = parse(z.extend(nativeProjectSchema, { version: z.literal(1) }), input)
    if ([...(legacy.score.slurs ?? []), ...(legacy.score.hairpins ?? [])].some(item => item.engraving !== undefined)) {
      throw new Error('Span engraving is not supported in Chromatics project version 1.')
    }
    if (legacy.score.hairpins?.some(item => item.endAnchor !== undefined || item.endTime)) {
      throw new Error('Explicit hairpin endpoints are not supported in Chromatics project version 1.')
    }
    input = { ...legacy, version: NATIVE_VERSION }
  }
  if (input && typeof input === 'object' && 'format' in input && input.format === NATIVE_FORMAT && 'version' in input && !nativeVersions.some(version => version === input.version)) {
    const version = typeof input.version === 'number' && Number.isSafeInteger(input.version) ? `: ${input.version}` : ' value'
    throw new Error(`Unsupported Chromatics project version${version}. Original file was not modified.`)
  }
  const project = parse(nativeProjectSchema, input)
  if (units === 'file' && project.version !== NESTED_RHYTHM_NATIVE_VERSION) rescaleScoreTicks(project.score, LEGACY_TICK_SCALE)
  validateReferences(project)
  const expectedVersion = nativeProjectVersion(project.score)
  if (project.version !== expectedVersion) {
    const feature = expectedVersion >= EXTENDED_RHYTHM_NATIVE_VERSION || project.version >= EXTENDED_RHYTHM_NATIVE_VERSION
      ? 'this extended rhythm' : 'these hairpin endpoints'
    throw new Error(`Unsupported Chromatics project version ${project.version} for ${feature}. Original file was not modified.`)
  }
  return project
}

function hasExtendedRhythm(score: Score): boolean {
  return score.parts.some(part => part.staves.some(staff => staff.measures.some(measure =>
    measure.voices.some(voice => voice.tremoloPairs?.length ||
      (voice.tuplets?.length && voice.events.some(event => event.duration.tuplet && event.duration.dots > 0)
        && validateVoiceTuplets(voice, { allowUndottedSlots: false }).length > 0)))))
}

export function nativeProjectVersion(score: Score): NativeProject['version'] {
  if (scoreNeedsFineTicks(score) || scoreNeedsExtendedTuplets(score)) {
    return NESTED_RHYTHM_NATIVE_VERSION
  }
  if (hasExtendedRhythm(score)) return EXTENDED_RHYTHM_NATIVE_VERSION
  return score.hairpins?.some(hairpin => hairpin.endTime) ? TIME_HAIRPIN_NATIVE_VERSION : NATIVE_VERSION
}

export function createNativeProject(score: Score): NativeProject {
  return validateNativeProject({ format: NATIVE_FORMAT, version: nativeProjectVersion(score), score, partLayouts: [], view: { mode: 'score' }, settings: { inputMode: 'duration-first' } })
}

export function decodeNativeProject(contents: string): NativeProject {
  assertSize(contents)
  let input: unknown
  try { input = JSON.parse(contents) } catch { throw new Error('Invalid Chromatics project JSON. Original file was not modified.') }
  return validateNativeProject(input, 'file')
}

export function encodeNativeProject(project: NativeProject): string {
  const output = validateNativeProject(project)
  if (output.version !== NESTED_RHYTHM_NATIVE_VERSION) rescaleScoreTicks(output.score, 1 / LEGACY_TICK_SCALE)
  const contents = JSON.stringify(output)
  assertSize(contents)
  return contents
}

function assertSize(contents: string): void {
  if (contents.length > MAX_PROJECT_BYTES || new TextEncoder().encode(contents).byteLength > MAX_PROJECT_BYTES) {
    throw new Error(NATIVE_PROJECT_SIZE_LIMIT_ERROR)
  }
}

function assertBoundedTree(input: unknown): void {
  const active = new Set<object>()
  const stack = [{ value: input, depth: 0, exit: false }]
  let nodes = 0
  while (stack.length) {
    const { value, depth, exit } = stack.pop()!
    if (!exit && ++nodes > 300000) throw new Error('Project exceeds the value count limit.')
    if (!value || typeof value !== 'object') continue
    if (exit) { active.delete(value); continue }
    if (active.has(value) || depth > 32) throw new Error('Invalid project nesting or cycle.')
    const children = Object.values(value)
    if (nodes + stack.length + children.length > 300000) throw new Error('Project exceeds the value count limit.')
    active.add(value)
    stack.push({ value, depth, exit: true })
    for (const child of children) stack.push({ value: child, depth: depth + 1, exit: false })
  }
}

function validateReferences(project: NativeProject): void {
  const { score } = project
  const partIds = new Set<string>(), measureIds = new Set<string>(), eventIds = new Set<string>()
  const eventOwners = new Map<string, { partId: string; staff: Staff; measureIndex: number; tick: number }>()
  const measureLocations = new Map<string, { staff: Staff; measure: Measure; measureIndex: number }>()
  const partMeasures = new Map<string, Set<string>>()
  const add = (set: Set<string>, value: string) => { if (set.has(value)) throw new Error(`Duplicate project ID: ${value}`); set.add(value) }
  for (const part of score.parts) {
    add(partIds, part.id)
    const staffIds = new Set<string>()
    const owned = new Set<string>()
    partMeasures.set(part.id, owned)
    for (const staff of part.staves) {
      add(staffIds, staff.id)
      for (const [measureIndex, measure] of staff.measures.entries()) {
        add(measureIds, measure.id); owned.add(measure.id)
        measureLocations.set(measure.id, { staff, measure, measureIndex })
        const voiceIds = new Set<string>()
        for (const voice of measure.voices) {
          add(voiceIds, voice.id)
          for (const event of voice.events) {
            add(eventIds, event.id)
            eventOwners.set(event.id, { partId: part.id, staff, measureIndex, tick: event.position.tick })
          }
          if (voice.tremoloPairs && resolveTremoloPairs(voice).length !== voice.tremoloPairs.length) {
            throw new Error(`Invalid project alternating tremolo in ${measure.id} / ${voice.id}`)
          }
          const errors = validateVoiceTuplets(voice)
          if (errors.length) throw new Error(`Invalid project tuplet: ${errors.join('; ')}`)
        }
        const rhythm = validateMeasureRhythm(measure)
        if (rhythm.issues.some(issue => issue.type !== 'gap')) throw new Error(`Invalid project rhythm in ${measure.id}`)
      }
    }
  }
  const refs = new Set(measureIds)
  score.parts[0]?.staves[0]?.measures.forEach(measure => refs.add(`measure-${measure.number}`))
  const requireMeasure = (reference: string, allowed = refs) => { if (!allowed.has(reference)) throw new Error(`Dangling measure reference: ${reference}`) }
  const markingIds = new Set<string>()
  for (const pedal of score.pedalEvents ?? []) {
    add(markingIds, pedal.id)
    const owner = score.parts.find(part => part.id === pedal.partId)?.staves.find(staff => staff.id === pedal.staffId)
    const measure = owner?.measures.find(measure => measure.id === pedal.measureId)
    if (!measure || pedal.tick > measureDurationTicks(measure)) throw new Error(`Invalid project pedal anchor: ${pedal.id}`)
  }
  for (const marks of [score.tempoEvents, score.harmonies, score.rehearsalMarks, score.staffTexts, score.systemTexts, score.expressionTexts, score.dynamics]) {
    for (const mark of marks ?? []) { add(markingIds, mark.id); requireMeasure(mark.measureId) }
  }
  const noteIds = new Set(score.parts.flatMap(part => part.staves.flatMap(staff => staff.measures.flatMap(measure => measure.voices.flatMap(voice => voice.events.filter(event => event.type === 'note').map(event => event.id))))))
  for (const kind of ['slurs', 'hairpins', 'octaveShifts'] as const) {
    for (const span of score[kind] ?? []) {
      add(markingIds, span.id)
      const start = eventOwners.get(span.startEventId)
      if ('endTime' in span && span.endTime) {
        const { measureId, voiceId, tick } = span.endTime
        const end = measureLocations.get(measureId)
        if (!start || !end || start.staff !== end.staff ||
            !end.measure.voices.some(voice => voice.id === voiceId) || tick > measureDurationTicks(end.measure) ||
            start.measureIndex > end.measureIndex || (start.measureIndex === end.measureIndex && start.tick >= tick)) {
          throw new Error(`Invalid project hairpin time endpoint: ${span.id}`)
        }
        continue
      }
      const end = span.endEventId === undefined ? undefined : eventOwners.get(span.endEventId)
      if (!start || !end || start.partId !== end.partId ||
        (kind !== 'hairpins' && (!noteIds.has(span.startEventId) || !noteIds.has(span.endEventId!)))) {
        throw new Error(`Invalid project span endpoints: ${span.id}`)
      }
    }
  }
  const checkLayout = (layout: Score['layout'], allowed = measureIds) => {
    for (const reference of [...(layout?.systemBreakBeforeMeasureIds ?? []), ...(layout?.pageBreakBeforeMeasureIds ?? [])]) requireMeasure(reference, allowed)
  }
  checkLayout(score.layout)
  const layouts = new Set<string>()
  for (const part of project.partLayouts) {
    add(layouts, part.partId)
    const owned = partMeasures.get(part.partId)
    if (!owned) throw new Error(`Unknown layout part: ${part.partId}`)
    checkLayout(part.layout, owned)
  }
  if (project.view.mode === 'part' && !partIds.has(project.view.partId)) throw new Error('Unknown selected project part.')
  const ties = validateTieRelations(score)
  if (ties.length) throw new Error(`Invalid project ties: ${ties.join('; ')}`)
}
