import { beginTupletInput, buildSequentialInput, cancelTupletInput, createNoteInputState, createTupletInputPreviewScore } from '../renderer/src/editor/note-input-state'
import { expect, it } from 'vitest'
import { createMusicXmlTimingCopy, parseMusicXml, serializeMusicXml } from './index'
import { encodeMusicXmlFile, decodeMusicXmlFile } from './container'
import { expandScoreRepeatsForMusicXml } from './expand-repeats'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../project/schema'
import { applyScoreCommand, durationToTicks, resolveNotePitch, TICKS_PER_QUARTER as q, type Score } from '../score-core'
import { buildDeleteCommand, buildDotCommand, buildDurationCommand, buildFilteredDeleteCommand, buildFilteredDeleteResult, buildRangeRestCommand, buildRestEntryCommand, buildTupletGroupCommand, createRangeSelection } from '../renderer/src/editor/editor-state'
import { createPlaybackTimeline } from '../renderer/src/playback/timeline'
import { createPianoCommands } from '../renderer/src/playback/piano-transport'
import { serializeMidiWithReport } from '../renderer/src/midi/serialize-midi'
import { readTestMidiEvents } from '../testing/midi-events'

const ratio = (actual: number, normal: number) =>
  `<time-modification><actual-notes>${actual}</actual-notes><normal-notes>${normal}</normal-notes></time-modification>`
const note = (step: string, duration: number, notation = '', type = 'quarter') =>
  `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${duration}</duration><type>${type}</type>${notation}</note>`
const start = (number: number) => `<tuplet type="start" number="${number}">
  <tuplet-actual><tuplet-number>3</tuplet-number></tuplet-actual>
  <tuplet-normal><tuplet-number>2</tuplet-number></tuplet-normal>
</tuplet>`
const stop = (number: number) => `<tuplet type="stop" number="${number}"/>`
const pair = (type: 'start' | 'stop') => `<ornaments><tremolo type="${type}">1</tremolo></ornaments>`

const source = `<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1"><measure number="1"><attributes><divisions>9</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
  ${note('C', 6, ratio(3, 2) + `<notations>${start(1)}</notations>`)}
  ${note('D', 4, ratio(18, 4) + `<notations>${start(2)}${pair('start')}</notations>`, 'half')}
  ${note('E', 4, ratio(18, 4) + `<notations>${pair('stop')}</notations>`, 'half')}
  ${note('F', 4, ratio(9, 4) + `<notations>${stop(1)}${stop(2)}</notations>`)}
  ${note('G', 9)}${note('A', 9)}
  </measure></part>
</score-partwise>`

const voiceOf = (score: Score) => score.parts[0].staves[0].measures[0].voices[0]

function rhythm(score: Score) {
  const { events, tuplets, tremoloPairs } = voiceOf(score)
  const indexOf = (id: string) => events.findIndex(event => event.id === id)
  return {
    onsets: events.map(event => event.position.tick),
    groups: tuplets?.map(group => [
      group.actualNotes, group.normalNotes, group.eventIds.map(indexOf),
      tuplets.findIndex(candidate => candidate.id === group.parentId)
    ]),
    pairs: tremoloPairs?.map(pair => [indexOf(pair.startEventId), indexOf(pair.endEventId), pair.marks])
  }
}

it('preserves nested groups and exact time through Native, XML, MXL and playback', () => {
  const score = parseMusicXml(source)
  expect(rhythm(score)).toEqual({
    onsets: [0, 2 * q / 3, 10 * q / 9, 14 * q / 9, 2 * q, 3 * q],
    groups: [[3, 2, [0, 1, 2, 3], -1], [3, 2, [1, 2, 3], 0]],
    pairs: [[1, 2, 1]]
  })
  const project = createNativeProject(score)
  expect(project.version).toBe(6)
  const reopened = decodeNativeProject(encodeNativeProject(project)).score
  const xml = serializeMusicXml(reopened)
  expect(xml).toContain(`<divisions>${q}</divisions>`)
  expect(xml).toContain('<tuplet-actual>')
  const mxl = encodeMusicXmlFile(xml, 'nested.mxl')
  for (const round of [reopened, parseMusicXml(xml), parseMusicXml(decodeMusicXmlFile(mxl, 'nested.mxl'))]) {
    expect(rhythm(round)).toEqual(rhythm(score))
    const play = createPianoCommands(createPlaybackTimeline(round), 0, 120, {})
    const midi = serializeMidiWithReport(round)
    expect(midi.warnings).toEqual([])
    const attacks = readTestMidiEvents(midi.bytes).filter(event =>
      (event.status & 0xf0) === 0x90 && event.data[1] > 0
    )
    expect(attacks.map(event => event.data[0])).toEqual([60, 62, 64, 62, 64, 65, 67, 69])
    expect(attacks.map(event => event.tick)).toEqual([0, 320, 427, 533, 640, 747, 960, 1440])
    expect(play.filter(event => event.type === 'on').map(event => event.time * 2))
      .toEqual([0, 2/3, 8/9, 10/9, 12/9, 14/9, 2, 3].map(value => expect.closeTo(value, 10)))
  }
})

it('copies distinct parent IDs into each expanded repeat and preserves both groups', () => {
  const repeated = source.replace('</attributes>', '</attributes><barline location="left"><repeat direction="forward"/></barline>')
    .replace('</measure>', '<barline location="right"><repeat direction="backward"/></barline></measure>')
  const expanded = expandScoreRepeatsForMusicXml(parseMusicXml(repeated))
  const measures = expanded.parts[0].staves[0].measures
  expect(measures).toHaveLength(2)
  const [first, second] = measures.map(measure => {
    const [outer, inner] = measure.voices[0].tuplets!
    expect(inner.parentId).toBe(outer.id)
    expect(measure.voices[0].tremoloPairs).toHaveLength(1)
    return outer.id
  })
  expect(first).not.toBe(second)
  expect(() => parseMusicXml(serializeMusicXml(expanded))).not.toThrow()
})

it('normalizes nested tuplet counts expressed in different MusicXML note units', () => {
  const childStart = `<tuplet type="start" number="2">
    <tuplet-actual><tuplet-number>3</tuplet-number><tuplet-type>eighth</tuplet-type></tuplet-actual>
    <tuplet-normal><tuplet-number>1</tuplet-number><tuplet-type>quarter</tuplet-type></tuplet-normal>
  </tuplet>`
  const nestedRatio = ratio(9, 4).replace('</time-modification>', '<normal-type>quarter</normal-type></time-modification>')
  const attributesEnd = source.indexOf('</attributes>') + '</attributes>'.length
  const xml = source.slice(0, attributesEnd) +
    note('C', 6, ratio(3, 2) + `<notations>${start(1)}</notations>`) +
    note('D', 6, ratio(3, 2)) +
    note('E', 2, nestedRatio + `<notations>${childStart}</notations>`, 'eighth') +
    note('F', 2, nestedRatio, 'eighth') +
    note('G', 2, nestedRatio + `<notations>${stop(1)}${stop(2)}</notations>`, 'eighth') +
    '<note><rest/><duration>18</duration><type>half</type></note></measure></part></score-partwise>'
  const score = parseMusicXml(xml)
  expect(rhythm(score)).toEqual({
    onsets: [0, 2 * q / 3, 4 * q / 3, 14 * q / 9, 16 * q / 9, 2 * q],
    groups: [[3, 2, [0, 1, 2, 3, 4], -1], [3, 2, [2, 3, 4], 0]],
    pairs: undefined
  })
  const project = decodeNativeProject(encodeNativeProject(createNativeProject(score)))
  expect(project.version).toBe(6)
  expect(rhythm(parseMusicXml(serializeMusicXml(project.score)))).toEqual(rhythm(score))
})

it('rejects mismatched boundaries and protects a nested group from flat rhythm edits', () => {
  expect(() => parseMusicXml(source.replace(stop(2), stop(7)))).toThrow(/중첩 잇단음표/)
  const score = parseMusicXml(source)
  const voice = voiceOf(score)
  const selection = { type: 'event' as const, eventId: voice.events[1].id }
  const id = () => 'new-id'
  expect(buildDurationCommand(score, selection, { value: 'eighth', dots: 0 }, id)).toBeUndefined()
  expect(buildDotCommand(score, selection, 1, id)).toBeUndefined()
  expect(buildTupletGroupCommand(score, selection, id)).toBeUndefined()
  const regular = { type: 'event' as const, eventId: voice.events.at(-1)!.id }
  const command = buildDurationCommand(score, regular, { value: 'eighth', dots: 0 }, id)
  expect(command).toBeDefined()
  expect(voiceOf(applyScoreCommand(score, command!).score).tuplets).toEqual(voice.tuplets)
})

it.each(['note', 'rest'] as const)('edits an inside %s with exact group ends, undo, and file round trips', kind => {
  const input = kind === 'rest'
    ? source.replace('<pitch><step>F</step><octave>4</octave></pitch>', '<rest/>')
    : source
  const score = parseMusicXml(input)
  const voice = voiceOf(score)
  const selected = voice.events[3]
  expect(selected.type).toBe(kind)
  const selection = { type: 'event' as const, eventId: selected.id }
  const command = buildDurationCommand(score, selection, { value: 'eighth', dots: 0 }, () => 'nested-fill')
  expect(command).toBeDefined()
  const edited = applyScoreCommand(score, command!)
  const after = voiceOf(edited.score)
  expect(after.events.slice(3, 6).map(event => [event.id, event.position.tick, event.duration.value]))
    .toEqual([[selected.id, 14 * q / 9, 'eighth'], ['nested-fill', 16 * q / 9, 'eighth'], [voice.events[4].id, 2 * q, 'quarter']])
  expect(after.tuplets?.map(group => group.eventIds.at(-1))).toEqual(['nested-fill', 'nested-fill'])
  expect(after.tuplets![1].parentId).toBe(after.tuplets![0].id)
  expect(after.tremoloPairs).toEqual(voice.tremoloPairs)
  const undo = applyScoreCommand(edited.score, edited.undo)
  expect(undo.score).toEqual(score)
  expect(applyScoreCommand(undo.score, undo.undo).score).toEqual(edited.score)
  const xml = serializeMusicXml(edited.score)
  const mxl = encodeMusicXmlFile(xml, 'edited.mxl')
  const native = decodeNativeProject(encodeNativeProject(createNativeProject(edited.score)))
  expect(native.version).toBe(6)
  for (const reopened of [native.score, parseMusicXml(xml), parseMusicXml(decodeMusicXmlFile(mxl, 'edited.mxl'))]) {
    expect(rhythm(reopened)).toEqual(rhythm(edited.score))
    expect(voiceOf(reopened).events.map(event => [event.type, event.duration]))
      .toEqual(after.events.map(event => [event.type, event.duration]))
    const timeline = createPlaybackTimeline(reopened)
    if (kind === 'note') {
      const changed = timeline.events.find(event => Math.abs(event.startBeat - 14 / 9) < 1e-9)
      expect(changed?.durationBeats).toBeCloseTo(2 / 9, 10)
    }
    const beforePiano = createPianoCommands(createPlaybackTimeline(score), 0, 120, {}).filter(event => event.type === 'on')
    const piano = createPianoCommands(timeline, 0, 120, {}).filter(event => event.type === 'on')
    expect(piano.map(({ time, pitch }) => [time, pitch])).toEqual(beforePiano.map(({ time, pitch }) => [time, pitch]))
    expect(serializeMidiWithReport(reopened).warnings).toEqual([])
  }
  const expand = buildDurationCommand(edited.score, selection, { value: 'quarter', dots: 0 }, () => 'unused')
  expect(expand).toBeDefined()
  expect(applyScoreCommand(edited.score, expand!).score).toEqual(score)
})

it('uses part of the next inner rest for a dot and protects other groups and linked rests', () => {
  const score = parseMusicXml(source)
  const selection = { type: 'event' as const, eventId: voiceOf(score).events[3].id }
  const shrink = buildDurationCommand(score, selection, { value: 'eighth', dots: 0 }, () => 'nested-fill')!
  const shortened = applyScoreCommand(score, shrink).score
  const dot = buildDotCommand(shortened, selection, 1, () => 'shorter-fill')
  expect(dot).toBeDefined()
  const dotted = applyScoreCommand(shortened, dot!)
  expect(voiceOf(dotted.score).events[3].duration).toMatchObject({ value: 'eighth', dots: 1 })
  expect(voiceOf(dotted.score).events[4]).toMatchObject({
    id: 'nested-fill', type: 'rest', position: { tick: 17 * q / 9 }, duration: { value: '16th', dots: 0 }
  })
  expect(applyScoreCommand(dotted.score, dotted.undo).score).toEqual(shortened)
  const wider = { value: 'half', dots: 0 } as const
  expect(buildDurationCommand(shortened, selection, wider)).toBeUndefined()
  const protectedRest = voiceOf(shortened).events[4]
  if (protectedRest.type !== 'rest') throw new Error('Expected the inserted rest')
  protectedRest.fermata = true
  expect(buildDotCommand(shortened, selection, 1)).toBeUndefined()
  expect(buildDurationCommand(shortened, selection, { value: 'quarter', dots: 0 })).toBeUndefined()
})

it('keeps inferred barline hairpin releases on their original note', () => {
  const score = parseMusicXml(source.replace('<beats>4</beats>', '<beats>2</beats>')
    .replace(note('G', 9) + note('A', 9), ''))
  const measure = score.parts[0].staves[0].measures[0]
  const voice = measure.voices[0]
  const secondVoice = structuredClone(voice)
  secondVoice.id = 'voice-2'
  secondVoice.tremoloPairs = undefined
  for (const event of secondVoice.events) event.id += '-v2'
  for (const group of secondVoice.tuplets!) {
    group.id += '-v2'
    if (group.parentId) group.parentId += '-v2'
    group.eventIds = group.eventIds.map(id => id + '-v2')
  }
  measure.voices.push(secondVoice)
  const tail = voice.events.at(-1)!
  score.hairpins = [{
    id: 'barline-hairpin', type: 'crescendo', startEventId: secondVoice.events.at(-1)!.id, endEventId: tail.id
  }]
  const selection = { type: 'event' as const, eventId: tail.id }
  expect(buildDurationCommand(score, selection, { value: 'eighth', dots: 0 })).toBeUndefined()
  score.hairpins = undefined
  expect(buildDurationCommand(score, selection, { value: 'eighth', dots: 0 })).toBeDefined()
})

it.each(['note', 'rest'] as const)('resizes a direct outer %s without changing child membership or playback onsets', kind => {
  const score = parseMusicXml(kind === 'rest'
    ? source.replace('<pitch><step>C</step><octave>4</octave></pitch>', '<rest/>')
    : source)
  const voice = voiceOf(score)
  const selected = voice.events[0]
  expect(selected.type).toBe(kind)
  const selection = { type: 'event' as const, eventId: selected.id }
  const shrink = buildDurationCommand(score, selection, { value: 'eighth', dots: 0 }, () => 'outer-fill')
  expect(shrink).toBeDefined()
  const edited = applyScoreCommand(score, shrink!)
  const changed = voiceOf(edited.score)
  expect(changed.events.slice(0, 3).map(event => [event.id, event.position.tick]))
    .toEqual([[selected.id, 0], ['outer-fill', q / 3], [voice.events[1].id, 2 * q / 3]])
  expect(changed.tuplets?.[0].eventIds).toEqual([selected.id, 'outer-fill', ...voice.tuplets![0].eventIds.slice(1)])
  expect(changed.tuplets?.[1]).toEqual(voice.tuplets?.[1])
  expect(changed.events.slice(2)).toEqual(voice.events.slice(1))
  expect(changed.tremoloPairs).toEqual(voice.tremoloPairs)
  const undone = applyScoreCommand(edited.score, edited.undo)
  expect(undone.score).toEqual(score)
  expect(applyScoreCommand(undone.score, undone.undo).score).toEqual(edited.score)

  const dot = buildDotCommand(edited.score, selection, 1)
  expect(dot).toBeDefined()
  const dotted = applyScoreCommand(edited.score, dot!)
  expect(voiceOf(dotted.score).events[1]).toMatchObject({
    id: 'outer-fill', type: 'rest', position: { tick: q / 2 }, duration: { value: '16th', dots: 0 }
  })
  expect(voiceOf(dotted.score).tuplets?.[1]).toEqual(voice.tuplets?.[1])
  expect(applyScoreCommand(dotted.score, dotted.undo).score).toEqual(edited.score)

  const grownCommand = buildDurationCommand(edited.score, selection, { value: 'quarter', dots: 0 })
  expect(grownCommand).toBeDefined()
  expect(applyScoreCommand(edited.score, grownCommand!).score).toEqual(score)

  const xml = serializeMusicXml(edited.score)
  const mxl = encodeMusicXmlFile(xml, 'outer.mxl')
  const native = encodeNativeProject(createNativeProject(edited.score))
  const onset = (value: Score) => readTestMidiEvents(serializeMidiWithReport(value).bytes)
    .filter(event => (event.status & 0xf0) === 0x90 && event.data[1] > 0)
    .map(event => [event.tick, event.data[0]])
  for (const reopened of [
    decodeNativeProject(native).score, parseMusicXml(xml), parseMusicXml(decodeMusicXmlFile(mxl, 'outer.mxl'))
  ]) {
    expect(rhythm(reopened)).toEqual(rhythm(edited.score))
    expect(voiceOf(reopened).events[1].duration).toEqual({ value: 'eighth', dots: 0, tuplet: { actualNotes: 3, normalNotes: 2 } })
    expect(onset(reopened)).toEqual(onset(score))
  }
})

it('stops an outer expansion at the first child rest even after consuming an outer rest', () => {
  const first = note('D', 4, ratio(18, 4) + `<notations>${start(2)}${pair('start')}</notations>`, 'half')
  const second = note('E', 4, ratio(18, 4) + `<notations>${pair('stop')}</notations>`, 'half')
  const score = parseMusicXml(source
    .replace(first, note('D', 4, ratio(9, 4) + `<notations>${start(2)}</notations>`)
      .replace('<pitch><step>D</step><octave>4</octave></pitch>', '<rest/>'))
    .replace(second, note('E', 4, ratio(9, 4))))
  const selection = { type: 'event' as const, eventId: voiceOf(score).events[0].id }
  const shrink = buildDurationCommand(score, selection, { value: 'eighth', dots: 0 }, () => 'outer-fill')
  expect(shrink).toBeDefined()
  const shortened = applyScoreCommand(score, shrink!).score
  const before = structuredClone(shortened)
  expect(voiceOf(shortened).events[2]).toMatchObject({ type: 'rest', position: { tick: 2 * q / 3 } })
  expect(buildDurationCommand(shortened, selection, { value: 'quarter', dots: 1 })).toBeUndefined()
  expect(shortened).toEqual(before)
  const allowed = buildDurationCommand(shortened, selection, { value: 'quarter', dots: 0 })
  expect(allowed).toBeDefined()
  expect(applyScoreCommand(shortened, allowed!).score).toEqual(score)
})

function outerRestEntryFixture(value: 'eighth' | 'quarter' = 'eighth') {
  const sourceScore = parseMusicXml(value === 'eighth'
    ? source
    : source.replace('<pitch><step>C</step><octave>4</octave></pitch>', '<rest/>'))
  const originalVoice = voiceOf(sourceScore)
  let score = sourceScore
  if (value === 'eighth') {
    const selection = { type: 'event' as const, eventId: originalVoice.events[0].id }
    const shrink = buildDurationCommand(sourceScore, selection, { value: 'eighth', dots: 0 }, () => 'outer-rest')!
    score = applyScoreCommand(sourceScore, shrink).score
  }
  const part = score.parts[0]
  const staff = part.staves[0]
  const measure = staff.measures[0]
  const voice = measure.voices[0]
  const state = createNoteInputState({
    target: { partId: part.id, staffId: staff.id, measureId: measure.id, voiceId: voice.id },
    tick: value === 'eighth' ? q / 3 : 0, duration: { value: 'eighth', dots: 0 }, mode: 'note'
  })
  return { score, voice, state }
}

it.each([
  { value: 'eighth', innerValue: '16th', step: 4480 },
  { value: 'quarter', innerValue: 'eighth', step: 8960 }
] as const)('fills a direct outer $value rest with an inner triplet in one undoable edit', ({ value, innerValue, step }) => {
  const { score, voice, state } = outerRestEntryFixture(value)
  const index = voice.events.findIndex(event => event.position.tick === state.tick)
  const [first, second, third] = [state.tick, state.tick + step, state.tick + 2 * step]
  const original = structuredClone(score)
  const started = beginTupletInput(state, 'new-inner', 3, 2, score)
  expect(started?.duration).toEqual({ value: innerValue, dots: 0, tuplet: { actualNotes: 9, normalNotes: 4 } })
  let sequence = 0
  const id = () => 'new-note-' + (++sequence)
  const a = buildSequentialInput(score, started!, 'A', id)!
  expect(a.pending).toBe(true)
  expect(a.command).toEqual({ type: 'score.batch', commands: [] })
  const b = buildSequentialInput(score, { ...a.nextState, mode: 'rest' }, undefined, id)!
  expect(b.pending).toBe(true)
  const preview = createTupletInputPreviewScore(score, b.nextState)
  const previewVoice = voiceOf(preview)
  expect(previewVoice.events.slice(index, index + 3).map(event => [event.type, event.position.tick]))
    .toEqual([['note', first], ['rest', second], ['rest', third]])
  expect(previewVoice.tuplets?.find(group => group.id === 'preview-new-inner')?.parentId).toBe(voice.tuplets![0].id)
  expect(createTupletInputPreviewScore(score, cancelTupletInput(b.nextState))).toBe(score)
  expect(score).toEqual(original)

  const result = buildSequentialInput(score, { ...b.nextState, mode: 'note' }, 'C', id)!
  expect(result.pending).toBeFalsy()
  expect(result.nextState.tick).toBe(state.tick + 3 * step)
  const changed = applyScoreCommand(score, result.command)
  const editedVoice = voiceOf(changed.score)
  expect(editedVoice.events.slice(index, index + 3).map(event => [event.type, event.position.tick]))
    .toEqual([['note', first], ['rest', second], ['note', third]])
  expect(editedVoice.events.slice(0, index)).toEqual(voice.events.slice(0, index))
  expect(editedVoice.events.slice(index + 3)).toEqual(voice.events.slice(index + 1))
  expect(editedVoice.tuplets!.find(group => group.id === 'new-inner')).toEqual({
    id: 'new-inner', parentId: voice.tuplets![0].id, actualNotes: 3, normalNotes: 2,
    eventIds: editedVoice.events.slice(index, index + 3).map(event => event.id)
  })
  expect(editedVoice.tremoloPairs).toEqual(voice.tremoloPairs)
  const undo = applyScoreCommand(changed.score, changed.undo)
  expect(undo.score).toEqual(score)
  expect(applyScoreCommand(undo.score, undo.undo).score).toEqual(changed.score)
  const native = decodeNativeProject(encodeNativeProject(createNativeProject(changed.score)))
  const xml = serializeMusicXml(native.score)
  const mxl = encodeMusicXmlFile(xml, 'authored.mxl')
  for (const reopened of [native.score, parseMusicXml(xml), parseMusicXml(decodeMusicXmlFile(mxl, 'authored.mxl'))]) {
    const at = voiceOf(reopened)
    expect(at.events.map(e => [e.type, e.position.tick, e.duration])).toEqual(editedVoice.events.map(e => [e.type, e.position.tick, e.duration]))
    expect(at.tuplets!.filter(group => group.parentId === at.tuplets![0].id)).toHaveLength(2)
    expect(at.tremoloPairs).toHaveLength(1)
    expect(createPlaybackTimeline(reopened).events.map(e => e.startBeat))
      .toEqual(expect.arrayContaining([first / q, third / q, 2/3, 2, 3]))
  }
})

it('protects an annotated rest and rechecks the selected rest before committing', () => {
  const { score, voice, state } = outerRestEntryFixture()
  const rest = voice.events.find(event => event.id === 'outer-rest')!
  const started = beginTupletInput(state, 'new-inner', 3, 2, score)!
  expect(started.tupletInput?.nested).toBeDefined()
  const first = buildSequentialInput(score, started, 'A', () => 'unused')!
  const second = buildSequentialInput(score, first.nextState, 'B', () => 'unused')!
  rest.fermata = true
  expect(beginTupletInput(state, 'marked-inner', 3, 2, score)).toBeUndefined()
  expect(createTupletInputPreviewScore(score, second.nextState)).toBe(score)
  expect(buildSequentialInput(score, second.nextState, 'C', () => 'unused')).toBeUndefined()
})

it('creates a flat copy with exact playback, alternating tremolo and span anchors', () => {
  const { score, voice, state } = outerRestEntryFixture()
  const started = beginTupletInput(state, 'another-child', 3, 2, score)!
  let serial = 0
  const id = () => 'generated-inner-' + ++serial
  const first = buildSequentialInput(score, started, 'A', id)!
  const second = buildSequentialInput(score, { ...first.nextState, mode: 'rest' }, undefined, id)!
  const last = buildSequentialInput(score, second.nextState, 'C', id)!
  const edited = applyScoreCommand(score, last.command).score
  const editedVoice = voiceOf(edited)
  const firstNote = editedVoice.events[0]
  const secondNote = editedVoice.events[1]
  const lastNote = editedVoice.events.at(-1)!
  if (firstNote.type !== 'note' || secondNote.type !== 'note') throw new Error('Expected two contiguous notes')
  secondNote.pitch = { ...firstNote.pitch }
  firstNote.ties = { start: true }
  secondNote.ties = { stop: true }
  edited.slurs = [{ id: 'span', startEventId: firstNote.id, endEventId: lastNote.id }]
  const before = structuredClone(edited)
  const copy = createMusicXmlTimingCopy(edited)
  expect(edited).toEqual(before)
  expect(voiceOf(copy).tuplets).toHaveLength(1)
  expect(voiceOf(copy).tuplets![0]).toMatchObject({ actualNotes: 18, normalNotes: 8 })
  expect(voiceOf(copy).tremoloPairs).toEqual(voice.tremoloPairs)
  expect(copy.slurs).toEqual(before.slurs)
  expect(createPlaybackTimeline(copy)).toEqual(createPlaybackTimeline(edited))
  const xml = serializeMusicXml(copy)
  const reopened = parseMusicXml(decodeMusicXmlFile(encodeMusicXmlFile(xml, 'timing.mxl'), 'timing.mxl'))
  expect(voiceOf(reopened).tuplets).toHaveLength(1)
  expect(voiceOf(reopened).tremoloPairs).toHaveLength(1)
  expect(voiceOf(reopened).events[0]).toHaveProperty('ties.start', true)
  expect(voiceOf(reopened).events[1]).toHaveProperty('ties.stop', true)
  expect(reopened.slurs).toHaveLength(1)
  expect(serializeMidiWithReport(reopened).bytes).toEqual(serializeMidiWithReport(edited).bytes)
})

it('refuses a nested copy when the outer written duration would need multiple notes', () => {
  const { score, voice } = outerRestEntryFixture()
  const dotted = applyScoreCommand(score, buildDotCommand(score, { type: 'event', eventId: voice.events[0].id }, 1)!).score
  const source = structuredClone(dotted)
  expect(() => createMusicXmlTimingCopy(dotted)).toThrow(/1마디.*한 음표 또는 쉼표/)
  expect(dotted).toEqual(source)
  expect(() => serializeMusicXml(dotted)).not.toThrow()
})

it('uses a coarser 9:4 unit for a 64th and preserves both voices, ties, slur and tremolo', () => {
  const secondVoice = '<backup><duration>36</duration></backup><note><pitch><step>C</step><octave>3</octave></pitch>' +
    '<duration>36</duration><voice>2</voice><type>whole</type></note>'
  const nested = parseMusicXml(source.replace('</measure>', secondVoice + '</measure>'))
  const selected = voiceOf(nested).events[3]
  let counter = 0
  const shorter = buildDurationCommand(nested, { type: 'event', eventId: selected.id },
    { value: '64th', dots: 0 }, () => 'remainder-' + ++counter)
  expect(shorter).toBeDefined()
  const shortened = applyScoreCommand(nested, shorter!).score
  const firstVoice = voiceOf(shortened)
  const first = firstVoice.events[0]
  const [from, to] = firstVoice.events.slice(-2)
  if (from.type !== 'note' || to.type !== 'note') throw new Error('Expected the final two notes')
  to.pitch = { ...from.pitch }
  from.ties = { start: true }
  to.ties = { stop: true }
  shortened.slurs = [{ id: 'cross', startEventId: first.id, endEventId: to.id }]
  const before = structuredClone(shortened)
  const copy = createMusicXmlTimingCopy(shortened)
  expect(voiceOf(copy).tuplets).toEqual([
    expect.objectContaining({ actualNotes: 9, normalNotes: 4, eventIds: firstVoice.tuplets![0].eventIds })
  ])
  expect(shortened).toEqual(before)
  expect(createPlaybackTimeline(copy)).toEqual(createPlaybackTimeline(shortened))
  const xml = serializeMusicXml(copy)
  expect(xml).toContain('<normal-type>eighth</normal-type>')
  expect(xml).toContain('<tuplet-type>eighth</tuplet-type>')
  expect(xml).toContain('<type>64th</type>')
  const wire72 = xml
    .replaceAll('<actual-notes>9</actual-notes>', '<actual-notes>72</actual-notes>')
    .replaceAll('<actual-notes>18</actual-notes>', '<actual-notes>144</actual-notes>')
    .replaceAll('<normal-notes>4</normal-notes>', '<normal-notes>32</normal-notes>')
    .replaceAll('<tuplet-number>9</tuplet-number>', '<tuplet-number>72</tuplet-number>')
    .replaceAll('<tuplet-number>4</tuplet-number>', '<tuplet-number>32</tuplet-number>')
    .replaceAll('>eighth</tuplet-type>', '>64th</tuplet-type>')
    .replaceAll('>eighth</normal-type>', '>64th</normal-type>')
  const wire = decodeMusicXmlFile(encodeMusicXmlFile(xml, 'timing.mxl'), 'timing.mxl')
  const expectedEvents = firstVoice.events.map(event => [event.position.tick, durationToTicks(event.duration)])
  for (const contents of [xml, wire, wire72]) {
    const project = createNativeProject(parseMusicXml(contents))
    expect(project.version).toBe(6)
    const reopened = decodeNativeProject(encodeNativeProject(project)).score
    const measure = reopened.parts[0].staves[0].measures[0]
    expect(rhythm(reopened)).toEqual(rhythm(copy))
    expect(measure.voices[0].events.map(event => [event.position.tick, durationToTicks(event.duration)])).toEqual(expectedEvents)
    expect(measure.voices[1].events[0]).toMatchObject({ position: { tick: 0 }, pitch: { step: 'C', octave: 3 } })
    expect(measure.voices[0].events.at(-2)).toHaveProperty('ties.start', true)
    expect(measure.voices[0].events.at(-1)).toHaveProperty('ties.stop', true)
    expect(reopened.slurs).toEqual([
      expect.objectContaining({
        startEventId: measure.voices[0].events[0].id, endEventId: measure.voices[0].events.at(-1)!.id
      })
    ])
    expect(serializeMidiWithReport(reopened).bytes).toEqual(serializeMidiWithReport(shortened).bytes)
  }
})

it('keeps the Native count cap and rejects a compact ratio without an exact unit', () => {
  const header = source.slice(0, source.indexOf('</attributes>') + '</attributes>'.length)
  const startMark = '<notations><tuplet type="start"/></notations>'
  const stopMark = '<notations><tuplet type="stop"/></notations>'
  const endScore = '</measure></part></score-partwise>'
  const fullGroup = header.replace('<divisions>9</divisions>', '<divisions>32</divisions>') +
    Array.from({ length: 72 }, (_, index) =>
      note('C', 1, ratio(72, 36) + (index === 0 ? startMark : index === 71 ? stopMark : ''), '64th')).join('') +
    '<note><rest/><duration>56</duration><type>quarter</type><dot/><dot/></note>' + endScore
  expect(() => createNativeProject(parseMusicXml(fullGroup))).toThrow(/64/)

  const inexact = header.replace('<divisions>9</divisions>', '<divisions>18</divisions>') +
    note('C', 32, ratio(72, 32) + startMark, 'whole') +
    note('D', 12, '<dot/>' + ratio(72, 32)) + note('E', 1, ratio(72, 32) + stopMark, '32nd') +
    '<note><rest/><duration>27</duration><type>quarter</type><dot/></note>' + endScore
  expect(() => parseMusicXml(inexact)).toThrow(/Invalid tuplet member sequence/)
})

it('uses Native v6 for coarser slots even when each onset fits the older tick scale', () => {
  const header = source.slice(0, source.indexOf('</attributes>') + '</attributes>'.length)
    .replace('<divisions>9</divisions>', '<divisions>18</divisions>')
  const dotted = '<dot/>' + ratio(9, 4)
  const xml = header +
    note('C', 24, dotted + '<notations><tuplet type="start"/></notations>', 'half') +
    note('D', 6, dotted, 'eighth') +
    note('E', 3, dotted, '16th') +
    note('F', 3, dotted + '<notations><tuplet type="stop"/></notations>', '16th') +
    '<note><rest/><duration>36</duration><type>half</type></note></measure></part></score-partwise>'
  const score = parseMusicXml(xml)
  expect(voiceOf(score).events.every(event =>
    event.position.tick % 3 === 0 && durationToTicks(event.duration) % 3 === 0)).toBe(true)
  const project = createNativeProject(score)
  expect(project.version).toBe(6)
  expect(rhythm(decodeNativeProject(encodeNativeProject(project)).score)).toEqual(rhythm(score))
})

it.each([[72, 32, 9, 4], [18, 8, 18, 8], [36, 16, 36, 16]])(
  'preserves a declared %i:%i group next to a nested group in the same voice',
  (actual, normal, savedActual, savedNormal) => {
    const nextBar = '<measure number="1"><attributes><divisions>144</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'
    const compound = ratio(actual, normal)
    const flatStart = start(1).replace('<tuplet-number>3</tuplet-number>', `<tuplet-number>${actual}</tuplet-number>`)
      .replace('<tuplet-number>2</tuplet-number>', `<tuplet-number>${normal}</tuplet-number>`)
    const prefix = source.slice(0, source.indexOf('<measure'))
    const contents = prefix + nextBar +
      note('C', 96, '<dot/>' + compound + '<notations>' + flatStart + '</notations>') +
      note('D', 4, compound, '64th') +
      note('E', 28, '<dot/><dot/>' + compound, '16th') +
      note('F', 32, compound, 'eighth') +
      note('G', 32, compound, 'eighth') +
      note('A', 96, '<dot/>' + compound + '<notations>' + stop(1) + '</notations>') +
      note('C', 96, ratio(3, 2) + '<notations>' + start(1) + '</notations>') +
      note('D', 64, ratio(9, 4) + '<notations>' + start(2) + '</notations>') +
      note('E', 64, ratio(9, 4)) +
      note('F', 64, ratio(9, 4) + '<notations>' + stop(2) + stop(1) + '</notations>') +
      '</measure></part></score-partwise>'
    const score = parseMusicXml(contents)
    const project = createNativeProject(score)
    expect(voiceOf(project.score).tuplets?.map(group => [group.actualNotes, group.normalNotes])).toEqual([[savedActual, savedNormal], [3, 2], [3, 2]])
    const copy = createMusicXmlTimingCopy(score)
    const reopened = createNativeProject(parseMusicXml(serializeMusicXml(copy)))
    expect(voiceOf(reopened.score).tuplets).toHaveLength(2)
    expect(serializeMidiWithReport(reopened.score).bytes).toEqual(serializeMidiWithReport(score).bytes)
  }
)

function openCompoundTimingCopy(actual: number, normal: number): Score {
  const prefix = source.slice(0, source.indexOf('<measure'))
  const compound = ratio(actual, normal)
  return createNativeProject(parseMusicXml(prefix +
    '<measure number="1"><attributes><divisions>144</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>' +
    note('C', 96, '<dot/>' + compound + '<notations><tuplet type="start"/></notations>') +
    note('D', 4, compound, '64th') +
    '<note><rest/><duration>28</duration><type>16th</type><dot/><dot/>' + compound + '</note>' +
    '<note><rest/><duration>32</duration><type>eighth</type>' + compound + '</note>' +
    note('G', 32, compound, 'eighth') +
    note('A', 96, '<dot/>' + compound + '<notations><tuplet type="stop"/></notations>') +
    '<note><rest/><duration>288</duration><type>half</type></note><backup><duration>576</duration></backup>' +
    '<note><pitch><step>C</step><octave>3</octave></pitch><duration>576</duration><voice>2</voice><type>whole</type></note>' +
    '</measure></part></score-partwise>')).score
}

it.each([[9, 4], [18, 8], [36, 16]])(
  'edits duration and dots in the reopened %i:%i timing copy',
  (actual, normal) => {
    const original = openCompoundTimingCopy(actual, normal)
    const voice = voiceOf(original)
    const select = { type: 'event', eventId: voice.events[1].id } as const
    let sequence = 0
    const id = () => 'copy-rest-' + ++sequence
    const longer = buildDurationCommand(original, select, { value: '32nd', dots: 0 }, id)
    expect(longer).toBeDefined()
    const lengthened = applyScoreCommand(original, longer!).score
    const addDot = buildDotCommand(lengthened, select, 1, id)
    expect(addDot).toBeDefined()
    const dotted = applyScoreCommand(lengthened, addDot!)
    const events = voiceOf(dotted.score).events
    expect(events[1]).toMatchObject({ id: select.eventId, position: { tick: 2 * q / 3 },
      duration: { value: '32nd', dots: 1, tuplet: { actualNotes: actual, normalNotes: normal } } })
    expect(durationToTicks(events[1].duration)).toBe(q / 12)
    expect(events.filter(event => event.type === 'note').slice(2))
      .toEqual(voice.events.filter(event => event.type === 'note').slice(2))
    expect(dotted.score.parts[0].staves[0].measures[0].voices[1])
      .toEqual(original.parts[0].staves[0].measures[0].voices[1])
    expect(applyScoreCommand(dotted.score, dotted.undo).score).toEqual(lengthened)
    const shorter = buildDurationCommand(dotted.score, select, { value: '64th', dots: 0 }, id)
    expect(shorter).toBeDefined()
    const restored = applyScoreCommand(dotted.score, shorter!).score
    expect(voiceOf(restored).events[1].duration).toEqual(voice.events[1].duration)

    const xml = serializeMusicXml(dotted.score)
    for (const reopened of [decodeNativeProject(encodeNativeProject(createNativeProject(dotted.score))).score,
      parseMusicXml(decodeMusicXmlFile(encodeMusicXmlFile(xml, 'edited.mxl'), 'edited.mxl'))]) {
      expect(rhythm(reopened)).toEqual(rhythm(dotted.score))
      expect(serializeMidiWithReport(reopened).bytes).toEqual(serializeMidiWithReport(dotted.score).bytes)
    }
  }
)

it('refuses to consume a marked rest or resize a tied compound member', () => {
  const original = openCompoundTimingCopy(9, 4)
  const voice = voiceOf(original)
  const marked = voice.events[2]
  if (marked.type !== 'rest') throw new Error('Expected a tuplet rest')
  marked.fermata = true
  const restSelection = { type: 'event', eventId: voice.events[1].id } as const
  expect(buildDurationCommand(original, restSelection, { value: '32nd', dots: 0 })).toBeUndefined()
  const [tieStart, tieStop] = voice.events
  if (tieStart.type !== 'note' || tieStop.type !== 'note') throw new Error('Expected adjacent notes')
  tieStop.pitch = { ...tieStart.pitch }
  tieStart.ties = { start: true }
  tieStop.ties = { stop: true }
  expect(buildDurationCommand(original, { type: 'event', eventId: tieStart.id },
    { value: '64th', dots: 0 })).toBeUndefined()
})

it.each([[9, 4], [18, 8], [36, 16]])('keeps the %i:%i group intact when clearing one note', (actual, normal) => {
  const original = openCompoundTimingCopy(actual, normal)
  const voice = voiceOf(original)
  const selected = voice.events[1]
  if (selected.type !== 'note') throw new Error('Expected a note')
  selected.fermata = true
  const selection = { type: 'event', eventId: selected.id } as const
  const clear = buildDeleteCommand(original, selection)
  expect(clear).toBeDefined()
  const result = applyScoreCommand(original, clear!)
  const convert = buildRestEntryCommand(original, selection, selected.duration, () => 'unused')
  expect(convert).toBeDefined()
  expect(applyScoreCommand(original, convert!).score).toEqual(result.score)
  const voiceAfter = voiceOf(result.score)
  expect(voiceAfter.tuplets).toEqual(voice.tuplets)
  expect(voiceAfter.events[1]).toMatchObject({ type: 'rest', id: selected.id, position: selected.position,
    duration: selected.duration, fermata: true })
  expect(voiceAfter.events.filter(event => event.id !== selected.id)).toEqual(voice.events.filter(event => event.id !== selected.id))
  expect(result.score.parts[0].staves[0].measures[0].voices[1]).toEqual(original.parts[0].staves[0].measures[0].voices[1])
  expect(applyScoreCommand(result.score, result.undo).score).toEqual(original)
  const xml = serializeMusicXml(result.score)
  for (const reopened of [decodeNativeProject(encodeNativeProject(createNativeProject(result.score))).score,
    parseMusicXml(decodeMusicXmlFile(encodeMusicXmlFile(xml, 'cleared.mxl'), 'cleared.mxl'))]) {
    expect(voiceOf(reopened).events[1]).toMatchObject({ type: 'rest', position: selected.position,
      duration: selected.duration, fermata: true })
    expect(serializeMidiWithReport(reopened).bytes).toEqual(serializeMidiWithReport(result.score).bytes)
  }
})

it('protects notes with a tie, slur, hairpin or tremolo when converting to a rest', () => {
  const expectProtected = (score: Score, index: number) => {
    const event = voiceOf(score).events[index]
    const selection = { type: 'event', eventId: event.id } as const
    expect(buildDeleteCommand(score, selection)).toBeUndefined()
    expect(buildRestEntryCommand(score, selection, event.duration, () => 'unused')).toBeUndefined()
  }
  const original = openCompoundTimingCopy(9, 4)
  const [from, to] = voiceOf(original).events
  expect(from.type).toBe('note')
  expect(to.type).toBe('note')
  original.slurs = [{ id: 'slur', startEventId: from.id, endEventId: to.id }]
  expectProtected(original, 1)
  delete original.slurs
  original.hairpins = [{ id: 'hairpin', type: 'crescendo', startEventId: from.id,
    endEventId: to.id, endAnchor: 'release' }]
  expectProtected(original, 1)
  delete original.hairpins
  if (from.type !== 'note' || to.type !== 'note') throw new Error('Expected two notes')
  to.pitch = { ...from.pitch }
  from.ties = { start: true }
  to.ties = { stop: true }
  expectProtected(original, 0)
  expectProtected(original, 1)
  const tremolo = createMusicXmlTimingCopy(parseMusicXml(source))
  expectProtected(tremolo, 1)
  expectProtected(tremolo, 2)
})

it.each([[9, 4], [18, 8], [36, 16]])(
  'fills successive rests of different sizes in a reopened %i:%i group',
  (actual, normal) => {
    const original = openCompoundTimingCopy(actual, normal)
    const [part] = original.parts
    const [staff] = part.staves
    const [measure] = staff.measures
    const voice = voiceOf(original)
    const [first, next] = voice.events.slice(2, 4)
    if (first.type !== 'rest' || next.type !== 'rest') throw new Error('Expected consecutive rests')
    first.fermata = true
    const state = createNoteInputState({
      target: { partId: part.id, staffId: staff.id, measureId: measure.id, voiceId: voice.id },
      tick: first.position.tick, duration: { value: 'quarter', dots: 0 }, mode: 'note'
    })
    const a = buildSequentialInput(original, state, 'A', () => 'unused')
    expect(a).toBeDefined()
    expect(a!.nextState).toMatchObject({ tick: next.position.tick, duration: state.duration })
    const firstResult = applyScoreCommand(original, a!.command)
    const b = buildSequentialInput(firstResult.score, a!.nextState, 'B', () => 'unused')
    expect(b).toBeDefined()
    const second = applyScoreCommand(firstResult.score, b!.command)
    const after = voiceOf(second.score)
    expect(after.events[2]).toMatchObject({ id: first.id, type: 'note', position: first.position,
      duration: first.duration, fermata: true })
    expect(after.events[3]).toMatchObject({ id: next.id, type: 'note', position: next.position, duration: next.duration })
    expect(b!.nextState.tick).toBe(voice.events[4].position.tick)
    expect(after.events.filter(event => event.id !== first.id && event.id !== next.id))
      .toEqual(voice.events.filter(event => event.id !== first.id && event.id !== next.id))
    expect(after.tuplets).toEqual(voice.tuplets)
    const reopenedMeasure = decodeNativeProject(encodeNativeProject(createNativeProject(second.score)))
      .score.parts[0].staves[0].measures[0]
    expect(reopenedMeasure.voices[1]).toEqual(measure.voices[1])
    expect(applyScoreCommand(firstResult.score, firstResult.undo).score).toEqual(original)
    expect(applyScoreCommand(second.score, second.undo).score).toEqual(firstResult.score)
  }
)

it('advances past an existing compound rest without rewriting it or its marks', () => {
  const score = openCompoundTimingCopy(9, 4)
  const [part] = score.parts
  const [staff] = part.staves
  const [measure] = staff.measures
  const voice = voiceOf(score)
  const [rest, next] = voice.events.slice(2, 4)
  if (rest.type !== 'rest') throw new Error('Expected an existing rest')
  rest.fermata = true
  const state = createNoteInputState({
    target: { partId: part.id, staffId: staff.id, measureId: measure.id, voiceId: voice.id },
    tick: rest.position.tick, duration: { value: 'quarter', dots: 0 }, mode: 'rest'
  })
  const before = structuredClone(score)
  const result = buildSequentialInput(score, state, undefined, () => {
    throw new Error('Keeping the existing rest does not create events')
  })
  expect(result).toMatchObject({ command: { type: 'score.batch', commands: [] }, eventId: rest.id,
    nextState: { tick: next.position.tick, duration: state.duration } })
  expect(score).toEqual(before)
})

it('uses the normal input duration again when the next rest is outside the flattened group', () => {
  const original = openCompoundTimingCopy(9, 4)
  const [part] = original.parts
  const [staff] = part.staves
  const [measure] = staff.measures
  const voice = voiceOf(original)
  const [last, tail] = voice.events.slice(-2)
  const clear = buildDeleteCommand(original, { type: 'event', eventId: last.id })!
  const withRest = applyScoreCommand(original, clear).score
  const state = createNoteInputState({
    target: { partId: part.id, staffId: staff.id, measureId: measure.id, voiceId: voice.id },
    tick: last.position.tick, duration: { value: 'quarter', dots: 0 }, mode: 'note'
  })
  const inside = buildSequentialInput(withRest, state, 'G', () => 'unused')
  expect(inside).toBeDefined()
  expect(inside!.nextState.tick).toBe(tail.position.tick)
  const after = applyScoreCommand(withRest, inside!.command).score
  const outside = buildSequentialInput(after, inside!.nextState, 'A', () => 'tail-rest')
  expect(outside).toBeDefined()
  expect(outside!.nextState.tick).toBe(tail.position.tick + q)
  const edited = voiceOf(applyScoreCommand(after, outside!.command).score)
  expect(edited.events.find(event => event.id === tail.id)).toMatchObject({ type: 'note',
    duration: { value: 'quarter', dots: 0 } })
  expect(edited.events.find(event => event.id === tail.id)?.duration.tuplet).toBeUndefined()
  expect(edited.tuplets).toEqual(voice.tuplets)
})

it('keeps the inherited accidental of a later note after the compound member is cleared', () => {
  const score = openCompoundTimingCopy(9, 4)
  const measure = score.parts[0].staves[0].measures[0]
  const voice = voiceOf(score)
  const selected = voice.events[1]
  const later = voice.events[4]
  if (selected.type !== 'note' || later.type !== 'note') throw new Error('Expected two notes')
  selected.pitch = { step: 'F', octave: 4, alter: 1 }
  later.pitch = { step: 'F', octave: 4 }
  expect(resolveNotePitch(measure, voice, later).alter).toBe(1)
  const command = buildDeleteCommand(score, { type: 'event', eventId: selected.id })!
  const next = voiceOf(applyScoreCommand(score, command).score)
  expect(next.events[4]).toMatchObject({ id: later.id, position: later.position, pitch: { alter: 1 } })
})

it.each([[9, 4], [18, 8], [36, 16]])(
  'clears a selected range in a %i:%i group without moving its rests or other voices',
  (actual, normal) => {
    const original = openCompoundTimingCopy(actual, normal)
    const measure = original.parts[0].staves[0].measures[0]
    const voice = voiceOf(original)
    const note = voice.events[1]
    if (note.type !== 'note') throw new Error('Expected a selectable note')
    note.fermata = true
    const selection = createRangeSelection(original, note.id, voice.events[4].id)!
    const commands = [
      buildRangeRestCommand(original, selection),
      buildDeleteCommand(original, selection),
      buildFilteredDeleteCommand(original, selection, { eventTypes: 'notes' })
    ]
    for (const command of commands) {
      expect(command).toBeDefined()
      const edited = applyScoreCommand(original, command!)
      const next = edited.score.parts[0].staves[0].measures[0]
      expect(next.voices[1]).toEqual(measure.voices[1])
      expect(next.voices[0].tuplets).toEqual(voice.tuplets)
      expect(next.voices[0].events[1]).toMatchObject({
        id: note.id, position: note.position, duration: note.duration, fermata: true, type: 'rest'
      })
      expect(next.voices[0].events[4]).toMatchObject({
        id: voice.events[4].id, duration: voice.events[4].duration, type: 'rest'
      })
      for (const index of [0, 2, 3, 5, 6]) expect(next.voices[0].events[index]).toEqual(voice.events[index])
      expect(applyScoreCommand(edited.score, edited.undo).score).toEqual(original)
      const reopened = createNativeProject(parseMusicXml(serializeMusicXml(edited.score))).score
      expect(serializeMidiWithReport(reopened).bytes).toEqual(serializeMidiWithReport(edited.score).bytes)
    }
    const filter = { eventTypes: 'rests' } as const
    expect(buildFilteredDeleteResult(original, selection, filter)).toEqual({ deleteBlockedBy: 'tuplet-rest' })
    const restSelection = { type: 'event', eventId: voice.events[3].id } as const
    expect(buildFilteredDeleteResult(original, restSelection, filter)).toEqual({ deleteBlockedBy: 'tuplet-rest' })
    expect(buildFilteredDeleteResult(original, { type: 'event', eventId: note.id }, filter))
      .toEqual({ deleteBlockedBy: 'filter-mismatch' })
  }
)

it('does not clear part of a compound range when one selected note has a connection', () => {
  const original = openCompoundTimingCopy(9, 4)
  const { events } = voiceOf(original)
  const selection = createRangeSelection(original, events[0].id, events[4].id)!
  const expectBlocked = () => {
    expect(buildRangeRestCommand(original, selection)).toBeUndefined()
    expect(buildDeleteCommand(original, selection)).toBeUndefined()
    expect(buildFilteredDeleteCommand(original, selection, { eventTypes: 'notes' })).toBeUndefined()
  }
  original.slurs = [{ id: 'protected', startEventId: events[0].id, endEventId: events[5].id }]
  expectBlocked()
  delete original.slurs
  const [from, to] = events
  if (from.type !== 'note' || to.type !== 'note') throw new Error('Expected adjacent notes')
  to.pitch = { ...from.pitch }
  from.ties = { start: true }
  to.ties = { stop: true }
  expectBlocked()
})

it('clears ordinary notes beside a tuplet without editing the group', () => {
  const flat = createMusicXmlTimingCopy(parseMusicXml(source))
  const original = createNativeProject(parseMusicXml(serializeMusicXml(flat))).score
  const voice = voiceOf(original)
  const [start, end] = voice.events.slice(-2)
  const range = createRangeSelection(original, start.id, end.id)!
  const command = buildRangeRestCommand(original, range)
  expect(command).toBeDefined()
  const result = applyScoreCommand(original, command!)
  expect(voiceOf(result.score).tuplets).toEqual(voice.tuplets)
  expect(voiceOf(result.score).events.slice(0, -2)).toEqual(voice.events.slice(0, -2))
  expect(voiceOf(result.score).events.slice(-2)).toMatchObject([start, end].map(event =>
    ({ type: 'rest', position: event.position, duration: event.duration })))
  expect(applyScoreCommand(result.score, result.undo).score).toEqual(original)
  const clear = buildDeleteCommand(original, range)
  expect(clear).toBeDefined()
  const cleared = applyScoreCommand(original, clear!)
  expect(voiceOf(cleared.score).tuplets).toEqual(voice.tuplets)
  expect(voiceOf(cleared.score).events.slice(0, -1)).toEqual(voice.events.slice(0, -2))
  expect(voiceOf(cleared.score).events.at(-1)).toMatchObject({
    type: 'rest', position: start.position, duration: { value: 'half', dots: 0 }
  })
  expect(applyScoreCommand(cleared.score, cleared.undo).score).toEqual(original)
  const lastMember = voice.events.at(-3)!
  const mixed = createRangeSelection(original, lastMember.id, start.id)!
  const mixedResult = applyScoreCommand(original, buildRangeRestCommand(original, mixed)!)
  expect(voiceOf(mixedResult.score).events.slice(-3, -1))
    .toMatchObject([lastMember, start].map(event => ({ id: event.id, type: 'rest', duration: event.duration })))
  expect(voiceOf(mixedResult.score).tuplets).toEqual(voice.tuplets)
  expect(voiceOf(mixedResult.score).tremoloPairs).toEqual(voice.tremoloPairs)

  original.slurs = [{ id: 'outside-linked', startEventId: start.id, endEventId: end.id }]
  expect(buildDeleteCommand(original, range)).toBeUndefined()
  expect(buildFilteredDeleteCommand(original, range, { eventTypes: 'notes' })).toBeUndefined()
})

it('leaves mixed selections with a nested group protected', () => {
  const nested = parseMusicXml(source)
  const events = voiceOf(nested).events
  const mixed = createRangeSelection(nested, events[0].id, events.at(-1)!.id)!
  expect(buildRangeRestCommand(nested, mixed)).toBeUndefined()
  expect(buildDeleteCommand(nested, mixed)).toBeUndefined()
})

it('preserves release anchors and does not take time from an adjacent note', () => {
  const original = openCompoundTimingCopy(18, 8)
  const voice = voiceOf(original)
  const [start, end] = voice.events
  const selection = { type: 'event', eventId: end.id } as const
  const thirtySecond = { value: '32nd', dots: 0 } as const
  original.hairpins = [{ id: 'release', type: 'crescendo', startEventId: start.id,
    endEventId: end.id, endAnchor: 'release' }]
  expect(buildDurationCommand(original, selection, thirtySecond)).toBeUndefined()
  delete original.hairpins
  // The two consecutive rests supply less time than a dotted quarter.
  expect(buildDurationCommand(original, selection, { value: 'quarter', dots: 1 })).toBeUndefined()
  expect(buildDurationCommand(original, selection, thirtySecond)).toBeDefined()
})

it('refuses to resize one endpoint of an alternating tremolo after flattening', () => {
  const flat = createMusicXmlTimingCopy(parseMusicXml(source))
  const reopened = createNativeProject(parseMusicXml(serializeMusicXml(flat))).score
  const [{ startEventId, endEventId }] = voiceOf(reopened).tremoloPairs!
  for (const eventId of [startEventId, endEventId]) {
    const selection = { type: 'event', eventId } as const
    expect(buildDurationCommand(reopened, selection, { value: '64th', dots: 0 })).toBeUndefined()
    expect(buildDotCommand(reopened, selection, 1)).toBeUndefined()
  }
  expect(serializeMidiWithReport(reopened).bytes).toEqual(serializeMidiWithReport(flat).bytes)
})

it('refuses a nested 5:4 even when its total fits the same space as the original triplet', () => {
  const attrsEnd = source.indexOf('</attributes>') + '</attributes>'.length
  const section = source.slice(0, attrsEnd).replace('<divisions>9</divisions>', '<divisions>15</divisions>')
  const innerStart = start(2).replace('<tuplet-number>3</tuplet-number>', '<tuplet-number>5</tuplet-number>')
    .replace('<tuplet-number>2</tuplet-number>', '<tuplet-number>4</tuplet-number>')
  const combined = ratio(15, 8)
  const xml = section +
    note('C', 10, ratio(3, 2) + `<notations>${start(1)}</notations>`) +
    note('D', 2, combined + `<notations>${innerStart}</notations>`, '16th') +
    ['E', 'F', 'G'].map(step => note(step, 2, combined, '16th')).join('') +
    note('A', 2, combined + `<notations>${stop(2)}</notations>`, '16th') +
    note('B', 10, ratio(3, 2) + `<notations>${stop(1)}</notations>`) +
    '<note><rest/><duration>30</duration><type>half</type></note></measure></part></score-partwise>'
  const score = parseMusicXml(xml)
  expect(voiceOf(score).tuplets?.[1]).toMatchObject({ actualNotes: 5, normalNotes: 4 })
  expect(() => createMusicXmlTimingCopy(score)).toThrow(/셋잇단음표 안에 셋잇단음표/)
})

it('creates a first inner group from a flat triplet rest and upgrades the Native version', () => {
  const attrsEnd = source.indexOf('</attributes>') + '</attributes>'.length
  const rest = (markers: string) => `<note><rest/><duration>3</duration><type>eighth</type>${ratio(3, 2)}${markers}</note>`
  const xml = source.slice(0, attrsEnd) + rest(`<notations>${start(1)}</notations>`) +
    rest('') + rest(`<notations>${stop(1)}</notations>`) +
    '<note><rest/><duration>27</duration><type>half</type><dot/></note></measure></part></score-partwise>'
  const score = parseMusicXml(xml)
  const part = score.parts[0]
  const staff = part.staves[0]
  const measure = staff.measures[0]
  const voice = measure.voices[0]
  expect(createNativeProject(score).version).toBe(2)
  const state = createNoteInputState({
    target: { partId: part.id, staffId: staff.id, measureId: measure.id, voiceId: voice.id },
    tick: 0, duration: { value: 'eighth', dots: 0 }, mode: 'rest'
  })
  const started = beginTupletInput(state, 'first-inner', 3, 2, score)!
  let index = 0
  const id = () => 'created-' + (++index)
  const a = buildSequentialInput(score, started, undefined, id)!
  const b = buildSequentialInput(score, a.nextState, undefined, id)!
  const c = buildSequentialInput(score, b.nextState, undefined, id)!
  const inserted = applyScoreCommand(score, c.command)
  expect(voiceOf(inserted.score).tuplets?.map(group => group.parentId))
    .toEqual([undefined, voice.tuplets![0].id])
  expect(createNativeProject(inserted.score).version).toBe(6)
  expect(beginTupletInput(state, 'deeper', 3, 2, inserted.score)).toBeUndefined()
  expect(applyScoreCommand(inserted.score, inserted.undo).score).toEqual(score)
})
