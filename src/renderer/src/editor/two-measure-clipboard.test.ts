import { describe, expect, it, vi } from 'vitest'
import {
  applyScoreCommand, collectTiePairs, createDuration, createMeasure, createNote, createPart, createRest, createScore,
  createStaff, createVoice, TICKS_PER_QUARTER as T
} from '../../../score-core'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../../../project/schema'
import { parseMusicXml, serializeMusicXml } from '../../../musicxml'
import { createPianoCommands } from '../playback/piano-transport'
import { createPlaybackTimeline } from '../playback/timeline'
import { buildCompleteMeasureCutResult, buildFilteredRangeCopyResult, buildFilteredRangePasteResult, buildRangeClipboard, buildRangePasteCommand, captureCutClipboard, createEventSelection, createRangeSelection } from './editor-state'

function fixture() {
  const three = { beats: 3, beatType: 4 }
  const source = createMeasure({ id: 'first', number: 1, timeSignature: three,
    voices: [createVoice({ events: [createNote({ id: 'first-note', pitch: { step: 'F', octave: 4 },
      duration: createDuration('half', 1), lyrics: [{ number: 1, syllabic: 'single', text: '가사' }] })] })] })
  source.keySignature = { fifths: 1 }
  return createScore({ parts: [createPart({ staves: [createStaff({ measures: [
    source,
    createMeasure({ id: 'second', number: 2, voices: [createVoice({ events: [createNote({
      id: 'second-note', pitch: { step: 'F', octave: 4 }, duration: createDuration('whole')
    })] })] }),
    createMeasure({ id: 'third', number: 3, timeSignature: three }),
    createMeasure({ id: 'fourth', number: 4 })
  ] })] })] })
}

describe('clipboard for two complete neighboring measures', () => {
  it('moves a barline octave shift and tie together and restores each edit separately', () => {
    const score = fixture()
    const [first, second] = score.parts[0].staves[0].measures
    const start = first.voices[0].events[0]
    const stop = second.voices[0].events[0]
    if (start.type !== 'note' || stop.type !== 'note') throw new Error('Expected a note in each measure')
    start.ties = { start: true }
    stop.ties = { stop: true }
    stop.pitch.alter = 1
    const octave = { id: 'source-octave', type: '15mb' as const, startEventId: start.id, endEventId: stop.id }
    score.octaveShifts = [octave]
    const source = createRangeSelection(score, start.id, stop.id)!
    const clipboard = buildRangeClipboard(score, source)!
    expect(clipboard?.octaveShifts).toEqual([octave])
    const cut = buildCompleteMeasureCutResult(score, source, clipboard)
    expect(cut.command).toBeDefined()
    const cleared = applyScoreCommand(score, cut.command!)
    expect(cleared.score.octaveShifts).toBeUndefined()
    expect(cleared.score.parts[0].staves[0].measures.slice(0, 2).map(bar => bar.voices[0].events)).toMatchObject([
      [{ id: 'first-note', type: 'rest', fullMeasure: true }], [{ id: 'second-note', type: 'rest', fullMeasure: true }]
    ])
    let id = 0
    const command = buildRangePasteCommand(cleared.score, createEventSelection(cleared.score, 'third-full-measure-rest'), clipboard,
      () => `octave-${++id}`)!
    const result = applyScoreCommand(cleared.score, command)
    expect(result.score.octaveShifts).toEqual([{ ...octave, id: 'octave-3', startEventId: 'octave-1', endEventId: 'octave-2' }])
    const sounding = createPlaybackTimeline(result.score).events.filter(event => event.frequency)
    expect(sounding.map(event => event.durationBeats)).toEqual([7])
    expect(sounding[0].frequency).toBe(createPlaybackTimeline(score).events[0].frequency)
    expect(applyScoreCommand(result.score, result.undo).score).toEqual(cleared.score)
    expect(applyScoreCommand(cleared.score, cleared.undo).score).toEqual(score)
  })

  it('protects an octave shift with only its ending measure selected', () => {
    const score = fixture()
    score.octaveShifts = [{ id: 'source-octave', type: '8va', startEventId: 'first-note', endEventId: 'second-note' }]
    const source = createRangeSelection(score, 'second-note', 'third-full-measure-rest')!
    expect(buildFilteredRangeCopyResult(score, source, {})).toEqual({ blockedBy: 'measure-span-anchor' })
    expect(buildRangeClipboard(score, createEventSelection(score, 'second-note'))?.octaveShifts).toBeUndefined()
  })

  it('protects the destination voice at the end of a cut octave line across bars', () => {
    const score = fixture()
    score.octaveShifts = [{ id: 'source', type: '8vb', startEventId: 'first-note', endEventId: 'second-note' }]
    const bars = score.parts[0].staves[0].measures
    bars[3].voices.push(createVoice({ id: 'peer', events: [
      createNote({ id: 'peer-note', duration: createDuration('whole'), pitch: { step: 'A', octave: 4 } })
    ] }))
    const source = createRangeSelection(score, 'first-note', 'second-note')!
    const copied = buildRangeClipboard(score, source)!
    const clipboard = captureCutClipboard(score, copied)
    const cut = applyScoreCommand(score, buildCompleteMeasureCutResult(score, source, clipboard).command!)
    let id = 0
    const nextId = () => `paste-${++id}`
    const target = createEventSelection(cut.score, 'third-full-measure-rest')
    expect(buildFilteredRangePasteResult(cut.score, target, clipboard, nextId, {}))
      .toEqual({ pasteBlockedBy: 'octave-staff-pitch' })
    const retry = createEventSelection(cut.score, 'first-note')
    const restored = applyScoreCommand(cut.score, buildRangePasteCommand(cut.score, retry, clipboard, nextId)!)
    const sound = (value: typeof score) => createPlaybackTimeline(value).events.map(({ startBeat, durationBeats, frequency }) =>
      [startBeat, durationBeats, frequency])
    expect(sound(restored.score)).toEqual(sound(score))
    expect(applyScoreCommand(restored.score, restored.undo).score).toEqual(cut.score)
  })

  it('blocks cut notes from inheriting a line owned by the other voice across bars', () => {
    const score = fixture()
    const bars = score.parts[0].staves[0].measures
    for (const [index, duration] of (['half', 'whole'] as const).entries()) {
      bars[index + 2].voices.push(createVoice({ id: 'peer', events: [
        createNote({ id: `peer-${index}`, duration: createDuration(duration, index === 0 ? 1 : 0),
          pitch: { step: 'A', octave: 4 } })
      ] }))
    }
    score.octaveShifts = [{ id: 'peer-line', type: '8vb', startEventId: 'peer-0', endEventId: 'peer-1' }]
    const source = createRangeSelection(score, 'first-note', 'second-note')!
    const copied = buildRangeClipboard(score, source)!
    expect(copied.octaveShifts).toBeUndefined()
    const clipboard = captureCutClipboard(score, copied)
    const cut = applyScoreCommand(score, buildCompleteMeasureCutResult(score, source, clipboard).command!)
    let id = 0
    const nextId = () => `paste-${++id}`
    const target = createEventSelection(cut.score, 'third-full-measure-rest')
    expect(buildFilteredRangePasteResult(cut.score, target, clipboard, nextId, {}))
      .toEqual({ pasteBlockedBy: 'cut-octave-pitch' })
    const retry = createEventSelection(cut.score, 'first-note')
    const restored = applyScoreCommand(cut.score, buildRangePasteCommand(cut.score, retry, clipboard, nextId)!)
    expect(createPlaybackTimeline(restored.score).events.map(event => event.frequency))
      .toEqual(createPlaybackTimeline(score).events.map(event => event.frequency))
  })

  it('protects a cross-bar cut tie when the destination shifts both notes by the same interval', () => {
    const score = fixture()
    const [first, second, third, fourth] = score.parts[0].staves[0].measures
    const start = first.voices[0].events[0]
    const stop = second.voices[0].events[0]
    if (start.type !== 'note' || stop.type !== 'note') throw new Error('Expected tied notes')
    start.ties = { start: true }
    stop.ties = { stop: true }
    stop.pitch.alter = 1
    third.transposition = { chromatic: -2 }
    fourth.transposition = { chromatic: -2 }
    const source = createRangeSelection(score, start.id, stop.id)!
    const copied = buildRangeClipboard(score, source)!
    const clipboard = captureCutClipboard(score, copied)
    const cut = applyScoreCommand(score, buildCompleteMeasureCutResult(score, source, clipboard).command!)
    let id = 0
    const nextId = () => `shifted-${++id}`
    const target = createEventSelection(cut.score, 'third-full-measure-rest')
    expect(buildFilteredRangePasteResult(cut.score, target, clipboard, nextId, {}))
      .toEqual({ pasteBlockedBy: 'cut-transposition' })
    const ordinary = applyScoreCommand(cut.score, buildRangePasteCommand(cut.score, target, copied, nextId)!)
    const sound = (value: typeof score) => createPlaybackTimeline(value).events.find(event => event.frequency)
    expect(sound(ordinary.score)?.durationBeats).toBe(7)
    expect(sound(ordinary.score)?.frequency).toBeCloseTo(sound(score)!.frequency! * 2 ** (-2 / 12))
    const retry = createEventSelection(cut.score, start.id)
    const restored = applyScoreCommand(cut.score, buildRangePasteCommand(cut.score, retry, clipboard, nextId)!)
    expect(sound(restored.score)).toMatchObject({ durationBeats: 7, frequency: sound(score)?.frequency })
    expect(applyScoreCommand(restored.score, restored.undo).score).toEqual(cut.score)
  })

  it.each(['note', 'measure rest'] as const)('compares each measure with moved notes when the last event is a %s', last => {
    const score = fixture()
    const [first, second, third, fourth] = score.parts[0].staves[0].measures
    first.transposition = { chromatic: -2 }
    second.transposition = { chromatic: 4 }
    third.transposition = { chromatic: 10, octaveChange: -1 }
    fourth.transposition = { chromatic: -8 }
    if (last === 'measure rest') {
      second.voices[0].events = [createRest({ id: 'second-note', fullMeasure: true, duration: createDuration('whole') })]
    }
    const source = createRangeSelection(score, 'first-note', 'second-note')!
    const clipboard = captureCutClipboard(score, buildRangeClipboard(score, source)!)
    const cut = applyScoreCommand(score, buildCompleteMeasureCutResult(score, source, clipboard).command!)
    const target = createEventSelection(cut.score, 'third-full-measure-rest')
    let id = 0
    const nextId = () => `move-${++id}`
    const plan = buildFilteredRangePasteResult(cut.score, target, clipboard, nextId, {})
    if (last === 'note') {
      expect(plan).toEqual({ pasteBlockedBy: 'cut-transposition' })
      cut.score.parts[0].staves[0].measures[3].transposition = { chromatic: -8, octaveChange: 1 }
    } else {
      expect(plan.command).toBeDefined()
    }
    const result = applyScoreCommand(cut.score, buildRangePasteCommand(cut.score, target, clipboard, nextId)!)
    const pitches = (value: typeof score) => createPlaybackTimeline(value).events
      .flatMap(event => event.frequency === undefined ? [] : [event.frequency])
    expect(pitches(result.score)).toEqual(pitches(score))
  })

  it('copies a tie over a barline with different signatures and preserves the new sustain', () => {
    const score = fixture()
    const bars = score.parts[0].staves[0].measures
    const first = bars[0].voices[0].events[0]
    const second = bars[1].voices[0].events[0]
    if (first.type !== 'note' || second.type !== 'note') throw new Error('Expected tied notes in the fixture')
    first.ties = { start: true }
    second.pitch.alter = 1
    second.ties = { stop: true }
    const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'first-note', 'second-note')!)
    expect(clipboard).toMatchObject({ measureDurations: [3 * T, 4 * T], eventCount: 2 })
    const target = createEventSelection(score, 'third-full-measure-rest')
    let id = 0
    const result = buildFilteredRangePasteResult(score, target, clipboard!, () => `tie-paste-${++id}`, {})
    expect(result.command).toBeDefined()
    const applied = applyScoreCommand(score, result.command!)
    const pairs = collectTiePairs(applied.score)
    expect(pairs.at(-1)).toEqual({ fromEventId: 'tie-paste-1', toEventId: 'tie-paste-2' })
    expect(createPlaybackTimeline(applied.score).events.map(event => [event.eventId, event.durationBeats])).toEqual([
      ['first-note', 7], ['tie-paste-1', 7]
    ])
    const native = decodeNativeProject(encodeNativeProject(createNativeProject(applied.score)))
    expect(collectTiePairs(native.score)).toEqual(pairs)
    expect(collectTiePairs(parseMusicXml(serializeMusicXml(native.score)))).toHaveLength(2)
    expect(applyScoreCommand(applied.score, applied.undo).score).toEqual(score)
    const repeated = buildRangePasteCommand(applied.score, createEventSelection(applied.score, 'tie-paste-1'),
      clipboard!, () => `repeat-${++id}`)
    expect(repeated).toBeDefined()
    const repasted = applyScoreCommand(applied.score, repeated!)
    expect(collectTiePairs(repasted.score)).toEqual([
      { fromEventId: 'first-note', toEventId: 'second-note' }, { fromEventId: 'repeat-3', toEventId: 'repeat-4' }
    ])
    expect(createPlaybackTimeline(repasted.score).events.map(event => event.durationBeats)).toEqual([7, 7])
    expect(applyScoreCommand(repasted.score, repasted.undo).score).toEqual(applied.score)
    const untied = structuredClone(score)
    for (const bar of untied.parts[0].staves[0].measures.slice(0, 2)) {
      const [note] = bar.voices[0].events
      if (note.type === 'note') delete note.ties
    }
    const plainClipboard = buildRangeClipboard(untied, createRangeSelection(untied, 'first-note', 'second-note')!)!
    const onTop = buildRangePasteCommand(repasted.score, createEventSelection(repasted.score, 'repeat-3'),
      plainClipboard, () => `plain-${++id}`)
    expect(onTop).toBeDefined()
    const protectedSustain = applyScoreCommand(repasted.score, onTop!)
    expect(collectTiePairs(protectedSustain.score)).toEqual([
      { fromEventId: 'first-note', toEventId: 'second-note' }, { fromEventId: 'plain-5', toEventId: 'plain-6' }
    ])
    expect(createPlaybackTimeline(protectedSustain.score).events.map(event => event.durationBeats)).toEqual([7, 7])
    expect(applyScoreCommand(protectedSustain.score, protectedSustain.undo).score).toEqual(repasted.score)
    const selection = createRangeSelection(score, 'first-note', 'second-note')!
    const cut = buildCompleteMeasureCutResult(score, selection, clipboard!)
    expect(cut.command).toBeDefined()
    const cleared = applyScoreCommand(score, cut.command!)
    expect(collectTiePairs(cleared.score)).toEqual([])
    expect(cleared.score.parts[0].staves[0].measures.slice(0, 2).map(bar => bar.voices[0].events)).toMatchObject([
      [{ id: 'first-note', type: 'rest', fullMeasure: true }], [{ id: 'second-note', type: 'rest', fullMeasure: true }]
    ])
    const move = applyScoreCommand(cleared.score, buildRangePasteCommand(cleared.score, target, clipboard!, () => `moved-${++id}`)!)
    expect(createPlaybackTimeline(move.score).events.filter(event => event.frequency).map(event => event.durationBeats)).toEqual([7])
    expect(collectTiePairs(move.score)).toHaveLength(1)
    expect(applyScoreCommand(move.score, move.undo).score).toEqual(cleared.score)
    expect(applyScoreCommand(cleared.score, cleared.undo).score).toEqual(score)
    bars[3].transposition = { diatonic: -1, chromatic: -2 }
    expect(buildFilteredRangePasteResult(score, target, clipboard!, () => `incompatible-${++id}`, {}))
      .toEqual({ pasteBlockedBy: 'pasted-tie' })
  })

  it('moves an alternating tremolo when cutting bars of unequal lengths and leaves a second cut empty', () => {
    const score = fixture()
    const bars = score.parts[0].staves[0].measures
    const voice = bars[0].voices[0]
    voice.events = ['C', 'D', 'E'].map((step, i) => createNote({
      id: `tremolo-note-${i}`, pitch: { step: step as 'C' | 'D' | 'E', octave: 4 },
      position: { tick: i * T }, duration: createDuration('quarter')
    }))
    const pair = { startEventId: 'tremolo-note-0', endEventId: 'tremolo-note-1', marks: 2 as const }
    voice.tremoloPairs = [pair]
    const range = createRangeSelection(score, 'tremolo-note-0', 'second-note')!
    const clipboard = buildRangeClipboard(score, range)!
    expect(clipboard).toMatchObject({ measureDurations: [3 * T, 4 * T], tremoloPairs: [pair] })
    const cut = applyScoreCommand(score, buildCompleteMeasureCutResult(score, range, clipboard).command!)
    const cleared = cut.score.parts[0].staves[0].measures
    expect(cleared[0].voices[0].tremoloPairs).toBeUndefined()
    expect(cleared.slice(0, 2).map(bar => bar.voices[0].events[0])).toMatchObject([
      { id: 'tremolo-note-0', type: 'rest', fullMeasure: true },
      { id: 'second-note', type: 'rest', fullMeasure: true }
    ])
    expect(applyScoreCommand(cut.score, cut.undo).score).toEqual(score)
    const empty = createRangeSelection(cut.score, 'tremolo-note-0', 'second-note')!
    const emptyCopy = buildRangeClipboard(cut.score, empty)!
    expect(buildCompleteMeasureCutResult(cut.score, empty, emptyCopy)).toEqual({ deleteBlockedBy: 'unchanged-rest' })

    let id = 0
    const paste = buildRangePasteCommand(cut.score, createEventSelection(cut.score, 'third-full-measure-rest'),
      clipboard, () => `moved-${++id}`)!
    const pasted = applyScoreCommand(cut.score, paste)
    const target = pasted.score.parts[0].staves[0].measures[2].voices[0]
    expect(target.tremoloPairs).toEqual([{ startEventId: target.events[0].id, endEventId: target.events[1].id, marks: 2 }])
    const reopened = decodeNativeProject(encodeNativeProject(createNativeProject(pasted.score)))
    expect(reopened.score).toEqual(pasted.score)
    const exchanged = parseMusicXml(serializeMusicXml(pasted.score))
    const voiceReopened = exchanged.parts[0].staves[0].measures[2].voices[0]
    expect(voiceReopened.tremoloPairs).toEqual([{ startEventId: voiceReopened.events[0].id,
      endEventId: voiceReopened.events[1].id, marks: 2 }])
  })

  it('copies a complete slur and a timed hairpin to new events across bars', () => {
    const score = fixture()
    const bars = score.parts[0].staves[0].measures
    const slur = { id: 'source-slur', startEventId: 'first-note', endEventId: 'second-note', number: 3,
      engraving: { placement: 'above' as const, offsetY: -1, height: 2 } }
    const hairpin = { id: 'source-hairpin', type: 'crescendo' as const, startEventId: 'first-note',
      endTime: { measureId: 'second', voiceId: bars[1].voices[0].id, tick: 1.5 * T } }
    score.slurs = [slur]
    score.hairpins = [hairpin]
    const source = createRangeSelection(score, 'first-note', 'second-note')!
    const clipboard = buildRangeClipboard(score, source)
    expect(clipboard).toMatchObject({ slurs: [slur], hairpins: [hairpin] })
    const target = createEventSelection(score, 'third-full-measure-rest')
    let next = 0
    const paste = buildFilteredRangePasteResult(score, target, clipboard!, () => `paste-${++next}`, {})
    expect(paste).toMatchObject({ addedSlurCount: 1, addedHairpinCount: 1 })
    const applied = applyScoreCommand(score, paste.command!)
    expect(applied.score.slurs).toEqual([slur, { ...slur, id: 'paste-4', startEventId: 'paste-1', endEventId: 'paste-2' }])
    const saved = decodeNativeProject(encodeNativeProject(createNativeProject(applied.score)))
    expect(saved.score).toEqual(applied.score)
    const exchanged = parseMusicXml(serializeMusicXml(saved.score))
    const exchangedBars = exchanged.parts[0].staves[0].measures
    expect(exchanged.slurs).toHaveLength(2)
    expect(exchanged.slurs?.[1]).toMatchObject({ startEventId: exchangedBars[2].voices[0].events[0].id,
      endEventId: exchangedBars[3].voices[0].events[0].id })
    const undo = applyScoreCommand(applied.score, applied.undo)
    expect(undo.score).toEqual(score)
    expect(applyScoreCommand(undo.score, undo.undo).score).toEqual(applied.score)
    const repeated = buildFilteredRangePasteResult(applied.score, createEventSelection(applied.score, 'paste-1'),
      clipboard!, () => `paste-${++next}`, {})
    expect(repeated).toMatchObject({ reconnectedSlurCount: 1, addedSlurCount: 0, reusedSlurCount: 1,
      reconnectedHairpinCount: 1, addedHairpinCount: 0, reusedHairpinCount: 1 })
    const repeatedScore = applyScoreCommand(applied.score, repeated.command!)
    expect(repeatedScore.score.slurs).toEqual([slur, {
      ...applied.score.slurs![1], startEventId: 'paste-5', endEventId: 'paste-6'
    }])
    expect(applyScoreCommand(repeatedScore.score, repeatedScore.undo).score).toEqual(applied.score)
    expect(buildFilteredRangePasteResult(score, source, clipboard!, () => 'unused', {})).toEqual({ blockedBySpanAnchor: true })
  })
  it.each([0, 1.5 * T, 4 * T])('preserves the destination time ending at tick %s across bars', tick => {
    const score = fixture()
    const staff = score.parts[0].staves[0]
    const bars = staff.measures
    bars[2].voices[0].events = [{ ...bars[0].voices[0].events[0], id: 'dest-start' }]
    const existing = { id: 'target-timed', type: 'crescendo' as const, startEventId: 'dest-start',
      endTime: { measureId: 'fourth', voiceId: bars[3].voices[0].id, tick }, engraving: { offsetY: 2 } }
    score.hairpins = [existing]
    const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'first-note', 'second-note')!)!
    const target = createEventSelection(score, 'dest-start')
    let next = 0
    const plan = buildFilteredRangePasteResult(score, target, clipboard, () => `pasted-${++next}`, {})
    expect(plan.reconnectedHairpinCount).toBe(1)
    const applied = applyScoreCommand(score, plan.command!)
    expect(applied.score.hairpins).toEqual([{ ...existing, startEventId: 'pasted-1' }])
    expect(applyScoreCommand(applied.score, applied.undo).score).toEqual(score)
    const reimported = parseMusicXml(serializeMusicXml(applied.score))
    const end = reimported.parts[0].staves[0].measures[3]
    expect(reimported.hairpins?.[0].endTime).toEqual({ measureId: end.id, voiceId: end.voices[0].id, tick })
    const outside = createMeasure({ id: 'outside', number: 5 })
    staff.measures.push(outside)
    score.hairpins = [{ ...existing, endTime: { ...existing.endTime, measureId: outside.id, tick: 0 } }]
    const failId = vi.fn()
    expect(buildFilteredRangePasteResult(score, target, clipboard, failId, {})).toEqual({ blockedBySpanAnchor: true })
    expect(failId).not.toHaveBeenCalled()
  })
  it('reconnects destination hairpins, slurs and octave shifts across bars', () => {
    const score = fixture()
    const bars = score.parts[0].staves[0].measures
    const timed = {
      id: 'copied-timed', startEventId: 'first-note', type: 'crescendo' as const,
      endTime: { measureId: 'second', voiceId: bars[1].voices[0].id, tick: T }
    }
    const existing = {
      id: 'target-linked', startEventId: 'dest-start', endEventId: 'dest-end', endAnchor: 'release' as const, type: 'diminuendo' as const
    }
    bars[2].voices[0].events = [{ ...bars[0].voices[0].events[0], id: 'dest-start' }]
    bars[3].voices[0].events = [{ ...bars[1].voices[0].events[0], id: 'dest-end' }]
    score.hairpins = [timed, existing]
    const slur = { id: 'existing-slur', startEventId: 'dest-start', endEventId: 'dest-end',
      number: 2, engraving: { placement: 'above' as const, offsetY: -1 } }
    score.slurs = [slur]
    const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'first-note', 'second-note')!)!
    const target = createEventSelection(score, 'dest-start')
    let next = 0
    const plan = buildFilteredRangePasteResult(score, target, clipboard, () => `paste-${++next}`, {})
    expect(plan).toMatchObject({ reconnectedHairpinCount: 1, addedHairpinCount: 1, reconnectedSlurCount: 1 })
    const applied = applyScoreCommand(score, plan.command!)
    expect(applied.score.hairpins).toEqual([timed,
      { ...existing, startEventId: 'paste-1', endEventId: 'paste-2' },
      { ...timed, id: 'paste-3', startEventId: 'paste-1',
        endTime: { measureId: 'fourth', voiceId: bars[3].voices[0].id, tick: T } }
    ])
    expect(applied.score.slurs).toEqual([{ ...slur, startEventId: 'paste-1', endEventId: 'paste-2' }])
    expect(applyScoreCommand(applied.score, applied.undo).score).toEqual(score)
    const repeated = buildFilteredRangePasteResult(applied.score, createEventSelection(applied.score, 'paste-1'),
      clipboard, () => `paste-${++next}`, {})
    expect(repeated).toMatchObject({ reconnectedHairpinCount: 2, reusedHairpinCount: 1, addedHairpinCount: 0 })
    const repeatedScore = applyScoreCommand(applied.score, repeated.command!)
    expect(repeatedScore.score.hairpins).toEqual([timed,
      { ...existing, startEventId: 'paste-4', endEventId: 'paste-5' },
      { ...applied.score.hairpins![2], startEventId: 'paste-4' }
    ])
    expect(repeatedScore.score.slurs).toEqual([{ ...slur, startEventId: 'paste-4', endEventId: 'paste-5' }])
    expect(applyScoreCommand(repeatedScore.score, repeatedScore.undo).score).toEqual(applied.score)
    score.octaveShifts = [{ id: 'existing-octave', type: '8va', startEventId: 'dest-start', endEventId: 'dest-end' }]
    const withOctave = buildFilteredRangePasteResult(score, target, clipboard, () => `octave-${++next}`, {})
    expect(withOctave.command).toBeDefined()
    const octavePaste = applyScoreCommand(score, withOctave.command!)
    expect(octavePaste.score.octaveShifts).toEqual([
      { id: 'existing-octave', type: '8va', startEventId: 'octave-6', endEventId: 'octave-7' }
    ])
    expect(octavePaste.score.slurs).toEqual([{ ...slur, startEventId: 'octave-6', endEventId: 'octave-7' }])
    expect(applyScoreCommand(octavePaste.score, octavePaste.undo).score).toEqual(score)
  })

  it.each(['outside', 'missing onset', 'rest'] as const)('protects a destination slur with %s', condition => {
    const score = fixture()
    const bars = score.parts[0].staves[0].measures
    bars[2].voices[0].events = [{ ...bars[0].voices[0].events[0], id: 'dest-start' }]
    bars[3].voices[0].events = [{ ...bars[1].voices[0].events[0], id: 'dest-end' }]
    if (condition === 'missing onset') {
      bars[3].voices[0].events = [
        createNote({ id: 'dest-quarter', pitch: { step: 'C', octave: 4 } }),
        createNote({ id: 'dest-end', position: { tick: T }, pitch: { step: 'D', octave: 4 },
          duration: createDuration('half', 1) })
      ]
    }
    if (condition === 'rest') bars[1].voices[0].events = [createRest({ id: 'source-rest', duration: createDuration('whole') })]
    if (condition === 'outside') bars.push(createMeasure({ id: 'outside', number: 5,
      voices: [createVoice({ events: [{ ...bars[1].voices[0].events[0], id: 'later-note' }] })] }))
    score.slurs = [{ id: 'existing', startEventId: 'dest-start', endEventId: condition === 'outside' ? 'later-note' : 'dest-end' }]
    const source = createRangeSelection(score, 'first-note', bars[1].voices[0].events[0].id)!
    const clipboard = buildRangeClipboard(score, source)!
    const failId = vi.fn()
    expect(buildFilteredRangePasteResult(score, createEventSelection(score, 'dest-start'), clipboard, failId, {}))
      .toEqual({ blockedBySpanAnchor: true })
    expect(failId).not.toHaveBeenCalled()
  })
  it('remaps an independent ending to the matching destination bar and preserves its playback', () => {
    const score = fixture()
    const bars = score.parts[0].staves[0].measures
    const span = { id: 'source-timed', startEventId: 'first-note', type: 'crescendo' as const,
      endTime: { measureId: 'second', voiceId: bars[1].voices[0].id, tick: 1.5 * T },
      engraving: { offsetY: 1, height: 2 } }
    score.hairpins = [span]
    const source = createRangeSelection(score, 'first-note', 'second-note')!
    const clipboard = buildRangeClipboard(score, source)!
    expect(clipboard?.hairpins).toEqual([span])
    expect(buildRangeClipboard(score, { type: 'event', eventId: 'second-note' })?.hairpins).toBeUndefined()
    const original = structuredClone(score)
    const target = createRangeSelection(score, 'third-full-measure-rest', 'fourth-full-measure-rest')!
    let counter = 0
    const createId = () => `new-${++counter}`
    expect(buildFilteredRangePasteResult(score, source, clipboard, createId, {})).toEqual({ blockedBySpanAnchor: true })
    expect(counter).toBe(0)
    const plan = buildFilteredRangePasteResult(score, target, clipboard, createId, {})
    expect(plan.addedHairpinCount).toBe(1)
    const applied = applyScoreCommand(score, plan.command!)
    expect(applied.score.hairpins).toEqual([span, { ...span, id: 'new-3', startEventId: 'new-1',
      endTime: { measureId: 'fourth', voiceId: bars[3].voices[0].id, tick: 1.5 * T } }])
    const saved = createNativeProject(applied.score)
    expect(saved.version).toBe(3)
    expect(decodeNativeProject(encodeNativeProject(saved))).toEqual(saved)
    const restored = applyScoreCommand(applied.score, applied.undo)
    expect(restored.score).toEqual(original)
    expect(applyScoreCommand(restored.score, restored.undo).score).toEqual(applied.score)
    expect(score).toEqual(original)

    const timeline = createPlaybackTimeline(saved.score)
    const held = timeline.events.find(event => event.eventId === 'new-2')!
    expect(held.velocityEndBeat).toBe(held.startBeat + 1.5)
    const piano = createPianoCommands(timeline, 0, 120, {}).find(command =>
      command.type === 'on' && command.time === held.startBeat / 2 && command.velocityCurve)
    expect(piano?.velocityCurve?.at(-1)?.after).toBe(.75)
    const exchanged = parseMusicXml(serializeMusicXml(saved.score))
    const exchangedEnd = exchanged.parts[0].staves[0].measures[3]
    expect(exchanged.hairpins?.[1].endTime).toEqual({
      measureId: exchangedEnd.id, voiceId: exchangedEnd.voices[0].id, tick: 1.5 * T
    })

    const existing = { id: 'ends-in-destination', startEventId: 'second-note', type: 'diminuendo' as const,
      endTime: { measureId: 'third', voiceId: bars[2].voices[0].id, tick: T } }
    score.hairpins = [span, existing]
    const next = buildFilteredRangePasteResult(score, target, clipboard, createId, {})
    const overlap = applyScoreCommand(score, next.command!)
    expect(overlap.score.hairpins?.slice(0, 2)).toEqual([span, existing])
    expect(createNativeProject(overlap.score).version).toBe(3)
    expect(applyScoreCommand(overlap.score, overlap.undo).score).toEqual(score)
  })

  it('keeps source protection for an omitted timed ending or a shared unsupported anchor', () => {
    const score = fixture()
    const bars = score.parts[0].staves[0].measures
    const span = { id: 'timed', startEventId: 'first-note', type: 'crescendo' as const,
      endTime: { measureId: 'second', voiceId: bars[1].voices[0].id, tick: T } }
    score.hairpins = [span]
    const selection = createRangeSelection(score, 'first-note', 'second-note')!
    const outside = { ...score, hairpins: [{ ...span, endTime: { ...span.endTime, measureId: 'third' } }] }
    expect(buildFilteredRangeCopyResult(outside, selection, {})).toEqual({ blockedBy: 'measure-span-anchor' })
    bars[2].voices[0].events = [{ ...bars[0].voices[0].events[0], id: 'later-note' }]
    expect(buildFilteredRangeCopyResult({
      ...score, slurs: [{ id: 'shared', startEventId: 'first-note', endEventId: 'later-note' }]
    }, selection, {})).toEqual({ blockedBy: 'measure-span-anchor' })

    bars[0].voices[0].events = [
      createNote({ id: 'first-note', pitch: { step: 'F', octave: 4 }, duration: createDuration('quarter') }),
      createRest({ id: 'excluded', position: { tick: T }, duration: createDuration('half') })
    ]
    const complete = createRangeSelection(score, 'first-note', 'second-note')!
    expect(buildRangeClipboard(score, complete)?.hairpins).toEqual([span])
    expect(buildFilteredRangeCopyResult(score, complete, { eventTypes: 'notes' }))
      .toEqual({ blockedBy: 'filtered-measure-run' })
  })

  it.each(['onset', 'release', undefined] as const)('remaps a note ending with role %s across bars', endAnchor => {
    const score = fixture()
    const span = {
      id: 'source-note-hairpin', type: 'crescendo' as const, startEventId: 'first-note',
      endEventId: 'second-note', ...(endAnchor ? { endAnchor } : {}),
      engraving: { placement: 'below' as const, offsetY: 1, height: 2 }
    }
    score.hairpins = [span]
    const source = createRangeSelection(score, 'first-note', 'second-note')!
    const clipboard = buildRangeClipboard(score, source)
    expect(clipboard?.hairpins).toEqual([span])
    const target = createEventSelection(score, 'third-full-measure-rest')
    let nextId = 0
    const plan = buildFilteredRangePasteResult(score, target, clipboard!, () => `copy-${++nextId}`, {})
    expect(plan.addedHairpinCount).toBe(1)
    const pasted = applyScoreCommand(score, plan.command!)
    expect(pasted.score.hairpins).toEqual([span, {
      ...span, id: 'copy-3', startEventId: 'copy-1', endEventId: 'copy-2'
    }])
    const original = applyScoreCommand(pasted.score, pasted.undo)
    expect(original.score).toEqual(score)
    expect(applyScoreCommand(original.score, original.undo).score).toEqual(pasted.score)
    const saved = decodeNativeProject(encodeNativeProject(createNativeProject(pasted.score)))
    expect(saved.version).toBe(2)
    expect(saved.score).toEqual(pasted.score)

    const roundTrip = parseMusicXml(serializeMusicXml(saved.score))
    const bars = roundTrip.parts[0].staves[0].measures
    expect(roundTrip.hairpins?.[1]).toMatchObject({
      startEventId: bars[2].voices[0].events[0].id,
      endEventId: bars[3].voices[0].events[0].id
    })
    expect(roundTrip.hairpins?.[1].endAnchor).toBe(endAnchor)
    for (const [version, stopId] of [
      [saved.score, 'copy-2'], [roundTrip, bars[3].voices[0].events[0].id]
    ] as const) {
      const stop = createPlaybackTimeline(version).events.find(event => event.eventId === stopId)!
      if (endAnchor === 'onset') expect(stop.velocityEnd).toBe(stop.velocityStart)
      else expect(stop.velocityEnd).toBeGreaterThan(stop.velocityStart)
    }
  })

  it('protects a missing note endpoint and a slur sharing a copied hairpin endpoint', () => {
    const score = fixture()
    score.hairpins = [{
      id: 'source-hairpin', type: 'crescendo', startEventId: 'first-note', endEventId: 'second-note', endAnchor: 'release'
    }]
    const selection = createRangeSelection(score, 'first-note', 'second-note')!
    expect(buildRangeClipboard(score, { type: 'event', eventId: 'first-note' })?.hairpins).toBeUndefined()
    // The range includes the ending note, but its start is in the previous measure.
    const endOnly = createRangeSelection(score, 'second-note', 'third-full-measure-rest')!
    expect(buildFilteredRangeCopyResult(score, endOnly, {})).toEqual({ blockedBy: 'measure-span-anchor' })
    const bars = score.parts[0].staves[0].measures
    bars[2].voices[0].events = [{ ...bars[0].voices[0].events[0], id: 'later-note' }]
    score.slurs = [{ id: 'shared-end', startEventId: 'first-note', endEventId: 'later-note' }]
    expect(buildFilteredRangeCopyResult(score, selection, {})).toEqual({ blockedBy: 'measure-span-anchor' })
  })

  it('pastes note and timed endings together and protects an ending in another voice', () => {
    const score = fixture()
    const bars = score.parts[0].staves[0].measures
    const linked = {
      id: 'linked', type: 'crescendo' as const, startEventId: 'first-note',
      endEventId: 'second-note', endAnchor: 'onset' as const
    }
    const timed = {
      id: 'timed', type: 'diminuendo' as const, startEventId: 'first-note',
      endTime: { measureId: 'second', voiceId: bars[1].voices[0].id, tick: 1.5 * T }
    }
    score.hairpins = [linked, timed]
    const source = createRangeSelection(score, 'first-note', 'second-note')!
    const clipboard = buildRangeClipboard(score, source)!
    expect(clipboard.hairpins).toEqual([linked, timed])
    const target = createRangeSelection(score, 'third-full-measure-rest', 'fourth-full-measure-rest')!
    let nextId = 0
    const plan = buildFilteredRangePasteResult(score, target, clipboard, () => `mixed-${++nextId}`, {})
    expect(plan.addedHairpinCount).toBe(2)
    const pasted = applyScoreCommand(score, plan.command!)
    expect(pasted.score.hairpins).toEqual([linked, timed,
      { ...linked, id: 'mixed-3', startEventId: 'mixed-1', endEventId: 'mixed-2' },
      { ...timed, id: 'mixed-4', startEventId: 'mixed-1',
        endTime: { measureId: 'fourth', voiceId: bars[3].voices[0].id, tick: 1.5 * T } }
    ])
    const exchanged = parseMusicXml(serializeMusicXml(pasted.score))
    const stop = exchanged.parts[0].staves[0].measures[3]
    expect(exchanged.hairpins?.slice(2)).toMatchObject([
      { endEventId: stop.voices[0].events[0].id, endAnchor: 'onset' },
      { endTime: { measureId: stop.id, voiceId: stop.voices[0].id, tick: 1.5 * T } }
    ])
    bars[1].voices.push(createVoice({ id: 'voice-2', events: [createNote({
      id: 'other-stop', pitch: { step: 'G', octave: 4 }, duration: createDuration('whole')
    })] }))
    score.hairpins = [{ ...linked, endEventId: 'other-stop' }, timed]
    expect(buildFilteredRangeCopyResult(score, source, {})).toEqual({ blockedBy: 'measure-span-anchor' })
  })

  it('pastes matching bars with new IDs, per-bar accidentals, note attachments and one undo', () => {
    const original = fixture()
    const source = createRangeSelection(original, 'second-note', 'first-note')!
    const target = createRangeSelection(original, 'third-full-measure-rest', 'fourth-full-measure-rest')!
    const clipboard = buildRangeClipboard(original, source)!
    expect(clipboard?.events.map(event => event.relativeTick)).toEqual([0, 3 * T])
    let counter = 0
    const command = buildRangePasteCommand(original, target, clipboard, () => `new-${++counter}`)!
    expect(command.type).toBe('score.batch')
    const { score, undo } = applyScoreCommand(original, command)
    const bars = score.parts[0].staves[0].measures
    expect(bars.slice(0, 2)).toEqual(original.parts[0].staves[0].measures.slice(0, 2))
    expect(bars[2].voices[0].events).toMatchObject([{ id: 'new-1', position: { tick: 0 },
      pitch: { step: 'F', alter: 1 }, lyrics: [{ text: '가사' }] }])
    expect(bars[3].voices[0].events).toMatchObject([{ id: 'new-2', position: { tick: 0 }, pitch: { step: 'F' } }])
    expect(applyScoreCommand(score, undo).score).toEqual(original)
    expect(decodeNativeProject(encodeNativeProject(createNativeProject(score))).score).toEqual(score)
  })

  it('rejects a destination with a different meter boundary or an attached span endpoint', () => {
    const score = fixture()
    const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'first-note', 'second-note')!)!
    expect(clipboard).toBeDefined()
    const target = createRangeSelection(score, 'third-full-measure-rest', 'fourth-full-measure-rest')!
    const changed = structuredClone(score)
    const bars = changed.parts[0].staves[0].measures
    ;[bars[2].timeSignature, bars[3].timeSignature] = [bars[3].timeSignature, bars[2].timeSignature]
    expect(buildRangePasteCommand(changed, target, clipboard, () => 'unused')).toBeUndefined()
    const generated = vi.fn(() => 'unused')
    expect(buildFilteredRangePasteResult(changed, target, clipboard, generated, {})).toEqual({ mismatchedMeasureIndex: 0 })
    expect(generated).not.toHaveBeenCalled()
    score.hairpins = [{ id: 'span', type: 'crescendo', startEventId: 'second-note', endEventId: 'fourth-full-measure-rest' }]
    expect(buildRangePasteCommand(score, target, clipboard, () => 'unused')).toBeUndefined()
    expect(buildRangeClipboard(score, createRangeSelection(score, 'first-note', 'second-note')!)).toBeUndefined()
  })

  it('preserves inherited grace pitches when a two-bar paste overlaps its source', () => {
    const note = (id: string, step: 'C' | 'D') => createNote({
      id,
      pitch: { step, octave: 4 },
      duration: createDuration('whole'),
      graceNotes: [{ pitch: { step: 'F', octave: 4 }, slash: true }]
    })
    const original = createScore({ parts: [createPart({ staves: [createStaff({ measures: [
      createMeasure({ id: 'a', number: 1, keySignature: { fifths: 1 },
        voices: [createVoice({ events: [note('first', 'C')] })] }),
      createMeasure({ id: 'b', number: 2,
        voices: [createVoice({ events: [note('second', 'D')] })] }),
      createMeasure({ id: 'c', number: 3, keySignature: { fifths: 1 } })
    ] })] })] })
    const sourceBefore = structuredClone(original)
    const source = createRangeSelection(original, 'first', 'second')!
    const clipboard = buildRangeClipboard(original, source)!
    const target = createEventSelection(original, 'second')
    let counter = 0
    const command = buildRangePasteCommand(original, target, clipboard, () => `new-${++counter}`)!
    expect(command.type).toBe('score.batch')
    const { score, undo } = applyScoreCommand(original, command)
    const bars = score.parts[0].staves[0].measures
    expect(original).toEqual(sourceBefore)
    expect(bars[0]).toEqual(sourceBefore.parts[0].staves[0].measures[0])
    expect(bars.slice(1).map(bar => bar.voices[0].events[0])).toMatchObject([
      { id: 'new-1', pitch: { step: 'C' }, graceNotes: [{ pitch: { step: 'F', octave: 4, alter: 1 }, slash: true }] },
      { id: 'new-2', pitch: { step: 'D' }, graceNotes: [{ pitch: { step: 'F', octave: 4, alter: 0 }, slash: true }] }
    ])
    const undone = applyScoreCommand(score, undo)
    expect(undone.score).toEqual(sourceBefore)
    expect(applyScoreCommand(undone.score, undone.undo).score).toEqual(score)
    expect(decodeNativeProject(encodeNativeProject(createNativeProject(score))).score).toEqual(score)
  })
})

it('reports a filter removing events from complete bars and retains full-bar copy for unpruned selections', () => {
  const score = fixture()
  const bars = score.parts[0].staves[0].measures
  bars[0].voices[0].events = [
    createNote({ id: 'first-note', pitch: { step: 'F', octave: 4 }, duration: createDuration('quarter') }),
    createRest({ id: 'excluded-rest', position: { tick: T }, duration: createDuration('half') })
  ]
  const source = createRangeSelection(score, 'first-note', 'second-note')!
  expect(buildFilteredRangeCopyResult(score, source, { eventTypes: 'notes' })).toEqual({ blockedBy: 'filtered-measure-run' })
  const { clipboard } = buildFilteredRangeCopyResult(score, source, { eventTypes: 'notes-and-rests' })
  expect(clipboard?.measureDurations).toEqual([3 * T, 4 * T])
  const target = createRangeSelection(score, 'third-full-measure-rest', 'fourth-full-measure-rest')!
  const generated = vi.fn(() => 'unused')
  expect(buildFilteredRangePasteResult(score, target, clipboard!, generated, { eventTypes: 'notes' }))
    .toEqual({ pasteBlockedBy: 'filtered-measure-range' })
  expect(generated).not.toHaveBeenCalled()

  const allNotes = fixture()
  const unchanged = createRangeSelection(allNotes, 'first-note', 'second-note')!
  expect(buildFilteredRangeCopyResult(allNotes, unchanged, { eventTypes: 'notes' }).clipboard)
    .toEqual(buildRangeClipboard(allNotes, unchanged))
})

function passageFixture() {
  const score = fixture()
  const staff = score.parts[0].staves[0]
  const seven = { beats: 7, beatType: 8 }
  staff.measures.splice(1, 0, createMeasure({ id: 'silent', number: 2, timeSignature: seven }))
  staff.measures.splice(4, 0, createMeasure({ id: 'middle-target', number: 5, timeSignature: seven }))
  staff.measures.forEach((bar, index) => { bar.number = index + 1 })
  return score
}

it.each([false, true])('copies three complete bars including an odd-meter rest (timed hairpin %s)', timed => {
  const score = passageFixture()
  const timedSpan = { id: 'three-bar-hairpin', startEventId: 'first-note', type: 'crescendo' as const,
    endTime: { measureId: 'second', voiceId: score.parts[0].staves[0].measures[2].voices[0].id, tick: 4 * T } }
  if (timed) score.hairpins = [timedSpan]
  const original = structuredClone(score)
  const source = createRangeSelection(score, 'first-note', 'second-note')!
  const clipboard = buildRangeClipboard(score, source)!
  expect(clipboard?.measureDurations).toEqual([3 * T, 7 * T / 2, 4 * T])
  expect(clipboard.events.map(row => row.relativeTick)).toEqual([0, 3 * T, 13 * T / 2])
  const start = createEventSelection(score, 'third-full-measure-rest')
  expect(start).toMatchObject({ type:'event', eventId:'third-full-measure-rest' })
  const range = createRangeSelection(score, 'third-full-measure-rest', 'fourth-full-measure-rest')!
  for (const destination of [start, range]) {
    let counter = 0
    const command = buildRangePasteCommand(score, destination, clipboard, () => `pasted-${++counter}`)!
    expect(command.type).toBe('score.batch')
    const { score: pasted, undo } = applyScoreCommand(score, command)
    const bars = pasted.parts[0].staves[0].measures
    expect(bars.slice(0, 3)).toEqual(original.parts[0].staves[0].measures.slice(0, 3))
    expect(bars.slice(3).map(bar => bar.id)).toEqual(['third', 'middle-target', 'fourth'])
    expect(bars.slice(3).map(bar => bar.voices[0].events[0])).toMatchObject([
      { id:'pasted-1', pitch:{step:'F',alter:1}, lyrics:[{text:'가사'}] },
      { id:'pasted-2', type:'rest', fullMeasure:true },
      { id:'pasted-3', pitch:{step:'F'} }
    ])
    if (timed) expect(pasted.hairpins).toEqual([timedSpan, {
      ...timedSpan, id: 'pasted-4', startEventId: 'pasted-1',
      endTime: { measureId: 'fourth', voiceId: bars[5].voices[0].id, tick: 4 * T }
    }])
    expect(applyScoreCommand(pasted, undo).score).toEqual(original)
    expect(decodeNativeProject(encodeNativeProject(createNativeProject(pasted))).score).toEqual(pasted)
  }
})

it('rejects a passage without enough destination bars or with a mismatched interior bar', () => {
  const score = passageFixture()
  const clipboard = buildRangeClipboard(score, createRangeSelection(score, 'first-note', 'second-note')!)!
  expect(clipboard).toBeDefined()
  const generated = vi.fn(() => 'unused')
  expect(buildRangePasteCommand(score, createEventSelection(score, 'middle-target-full-measure-rest'), clipboard, generated)).toBeUndefined()
  const changed = structuredClone(score)
  changed.parts[0].staves[0].measures[4].timeSignature = { beats:4, beatType:4 }
  expect(buildRangePasteCommand(changed, createEventSelection(changed, 'third-full-measure-rest'), clipboard, generated)).toBeUndefined()
  expect(generated).not.toHaveBeenCalled()
  expect(buildFilteredRangePasteResult(score, createEventSelection(score, 'third-full-measure-rest'), clipboard, generated, {eventTypes:'rests'}))
    .toEqual({ pasteBlockedBy: 'filtered-measure-start' })
  expect(generated).not.toHaveBeenCalled()
})
