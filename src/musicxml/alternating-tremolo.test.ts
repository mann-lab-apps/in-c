import { expect, it } from 'vitest'
import { createNativeProject, decodeNativeProject, encodeNativeProject, validateNativeProject } from '../project/schema'
import { applyScoreCommand, createMeasure, createNote, createVoice, TICKS_PER_QUARTER } from '../score-core'
import { parseMusicXml, serializeMusicXml } from './index'
import { expandScoreRepeatsForMusicXml } from './expand-repeats'
import { buildRangeClipboard, buildRangePasteCommand, buildRangePasteResult, createEventSelection, createRangeSelection, planSelectedTremoloPair } from '../renderer/src/editor/editor-state'
import { readTestMidiEvents } from '../testing/midi-events'
import { serializeMidiWithReport } from '../renderer/src/midi/serialize-midi'
import { createLoopPianoCommands, createPianoCommands } from '../renderer/src/playback/piano-transport'
import { createPlaybackTimeline } from '../renderer/src/playback/timeline'

const subdivisions = `<time-modification><actual-notes>2</actual-notes><normal-notes>1</normal-notes></time-modification>`
const alternatingTremoloSource = `<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>480</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
    <note><pitch><step>E</step><octave>4</octave></pitch><duration>240</duration><type>quarter</type>
      ${subdivisions}<notations><ornaments><tremolo type="start">2</tremolo></ornaments></notations></note>
    <note><pitch><step>G</step><octave>4</octave></pitch><duration>240</duration><type>quarter</type>
      ${subdivisions}<notations><ornaments><tremolo type="stop">2</tremolo></ornaments></notations></note>
    <note><pitch><step>A</step><octave>4</octave></pitch><duration>480</duration><type>quarter</type></note>
    <note><rest/><duration>960</duration><type>half</type></note>
  </measure></part>
</score-partwise>`

it('round-trips the pair, the notated duration and the following onset through MusicXML and Native', () => {
  const score = parseMusicXml(alternatingTremoloSource)
  const voice = score.parts[0].staves[0].measures[0].voices[0]
  expect(voice.tremoloPairs).toEqual([{ startEventId: voice.events[0].id, endEventId: voice.events[1].id, marks: 2 }])
  expect(voice.events.slice(0, 3).map(event => [event.position.tick, event.duration.value, event.duration.tuplet])).toEqual([
    [0, 'eighth', undefined], [TICKS_PER_QUARTER / 2, 'eighth', undefined], [TICKS_PER_QUARTER, 'quarter', undefined]
  ])
  expect(voice.tuplets ?? []).toEqual([])
  const native = createNativeProject(score)
  expect(native.version).toBe(5)
  const reloaded = decodeNativeProject(encodeNativeProject(native))
  const output = serializeMusicXml(reloaded.score)
  expect(output).toMatch(/<tremolo type="start">2<\/tremolo>/)
  expect(output).toMatch(/<tremolo type="stop">2<\/tremolo>/)
  expect(output.match(/<actual-notes>2<\/actual-notes>/g)).toHaveLength(2)
  const roundTrip = parseMusicXml(output).parts[0].staves[0].measures[0].voices[0]
  expect(roundTrip.tremoloPairs).toEqual(voice.tremoloPairs)
  expect(roundTrip.events.map(event => [event.position, event.duration])).toEqual(voice.events.map(event => [event.position, event.duration]))
})

it.each([
  ['missing stop', alternatingTremoloSource.replace('<tremolo type="stop">2</tremolo>', '')],
  ['different strokes', alternatingTremoloSource.replace('type="stop">2', 'type="stop">1')],
  ['different voices', alternatingTremoloSource.replace('<type>quarter</type>\n      ' + subdivisions + '<notations><ornaments><tremolo type="stop"', '<voice>2</voice><type>quarter</type>' + subdivisions + '<notations><ornaments><tremolo type="stop"')]
])('rejects %s without attaching the mark to another note', (_, source) => {
  expect(() => parseMusicXml(source)).toThrow(/1마디.*교대 트레몰로/)
})


function midiAttacks(bytes: Uint8Array) {
  return readTestMidiEvents(bytes).filter(event => (event.status & 0xf0) === 0x90 && event.data[1] > 0)
    .map(event => [event.tick, event.data[0]])
}

it('alternates at the MuseScore onsets in piano and MIDI and leaves the next beat intact', () => {
  const score = parseMusicXml(alternatingTremoloSource)
  const expected = [[0, 64], [120, 67], [240, 64], [360, 67], [480, 69]]
  const timeline = createPlaybackTimeline(score)
  expect(timeline.events.slice(0, 3).map(event => event.startBeat)).toEqual([0, .5, 1])
  const piano = createPianoCommands(timeline, 0, 120, {})
  expect(piano.filter(event => event.type === 'on').map(event => [event.time * 960, event.pitch])).toEqual(expected)
  const midi = serializeMidiWithReport(score)
  expect(midi.warnings).toEqual([])
  expect(midiAttacks(midi.bytes)).toEqual(expected)
  const loop = createLoopPianoCommands(timeline, .5, .8, 120, {})
  expect(loop.filter(event => event.type === 'on').map(event => [event.time * 960, event.pitch])).toEqual([[0, 64], [120, 67]])
  expect(loop.at(-1)?.time).toBeCloseTo(.15)
  score.swingPlayback = { unit: 'eighth', ratio: '2:1' }
  expect(midiAttacks(serializeMidiWithReport(score).bytes)).toEqual(expected)
})

it('expands each repeat with its own clock and builds a full pair fallback when MIDI pitches overlap', () => {
  const score = parseMusicXml(alternatingTremoloSource)
  const measure = score.parts[0].staves[0].measures[0]
  measure.repeat = { start: true, end: true, times: 2 }
  const repeated = serializeMidiWithReport(score)
  expect(repeated.warnings).toEqual([])
  expect(midiAttacks(repeated.bytes)).toEqual([
    [0, 64], [120, 67], [240, 64], [360, 67], [480, 69],
    [1920, 64], [2040, 67], [2160, 64], [2280, 67], [2400, 69]
  ])
  measure.voices.push(createVoice({ id: 'voice-2', events: [
    createNote({ id: 'held-g', pitch: { step: 'G', octave: 4 } })
  ] }))
  const conflict = serializeMidiWithReport(score)
  expect(conflict.warnings).toEqual([expect.objectContaining({
    ornament: 'tremolo', ornamentOmission: 'overlap', path: 'part[1].staff[1].measure[1].voice[1].tremoloPairs[1]'
  })])
  delete measure.voices[0].tremoloPairs
  expect(conflict.bytes).toEqual(serializeMidiWithReport(score).bytes)
})

it('removes the link when its note is edited away and restores it on undo', () => {
  const score = parseMusicXml(alternatingTremoloSource)
  const part = score.parts[0], staff = part.staves[0], measure = staff.measures[0], voice = measure.voices[0]
  const target = { partId: part.id, staffId: staff.id, measureId: measure.id, voiceId: voice.id }
  const note = voice.events[0]
  const changed = applyScoreCommand(score, { type: 'voice-event.replace', target, eventId: note.id,
    event: { type: 'rest', id: note.id, duration: note.duration, position: note.position } })
  expect(createNativeProject(changed.score).version).toBe(2)
  const undo = applyScoreCommand(changed.score, changed.undo)
  expect(createNativeProject(undo.score)).toEqual(createNativeProject(score))
  expect(createNativeProject(applyScoreCommand(undo.score, undo.undo).score).version).toBe(2)
})

it('copies both endpoints to a new measure with new IDs and keeps a partial copy independent', () => {
  const score = parseMusicXml(alternatingTremoloSource)
  const staff = score.parts[0].staves[0]
  const [source] = staff.measures
  const original = source.voices[0]
  const target = structuredClone(source)
  target.id = 'target-measure'
  target.number = 2
  const destination = target.voices[0]
  delete destination.tremoloPairs
  destination.events.forEach(event => { event.id += '-target' })
  staff.measures.push(target)
  const selected = original.events.slice(0, 2).map(event => event.id)
  const copied = buildRangeClipboard(score, { type: 'range', anchorEventId: selected[0], focusEventId: selected[1], eventIds: selected })!
  expect(copied.tremoloPairs).toEqual(original.tremoloPairs)
  const single = buildRangeClipboard(score, { type: 'range', anchorEventId: selected[0], focusEventId: selected[0], eventIds: [selected[0]] })
  expect(single?.tremoloPairs).toBeUndefined()
  let id = 0
  const pasted = destination.events.slice(0, 2).map(event => event.id)
  const command = buildRangePasteCommand(score, { type: 'range', anchorEventId: pasted[0], focusEventId: pasted[1], eventIds: pasted }, copied, () => `copied-${++id}`)!
  const edit = applyScoreCommand(score, command)
  expect(createNativeProject(edit.score).score.parts[0].staves[0].measures[1].voices[0].tremoloPairs)
    .toEqual([{ startEventId: 'copied-1', endEventId: 'copied-2', marks: 2 }])
  expect(createNativeProject(applyScoreCommand(edit.score, edit.undo).score)).toEqual(createNativeProject(score))
})

it('rewrites both endpoints for every occurrence of a flattened repeat', () => {
  const score = parseMusicXml(alternatingTremoloSource)
  score.parts[0].staves[0].measures[0].repeat = { start: true, end: true, times: 2 }
  const expanded = expandScoreRepeatsForMusicXml(score)
  const reopened = parseMusicXml(serializeMusicXml(expanded))
  const measures = reopened.parts[0].staves[0].measures
  expect(measures).toHaveLength(2)
  for (const measure of measures) {
    const voice = measure.voices[0]
    expect(voice.tremoloPairs).toEqual([{ startEventId: voice.events[0].id, endEventId: voice.events[1].id, marks: 2 }])
  }
  expect(midiAttacks(serializeMidiWithReport(reopened).bytes)).toEqual(midiAttacks(serializeMidiWithReport(score).bytes))
})

it('copies a complete two-bar passage with each pair scoped to its new measure', () => {
  const score = parseMusicXml(alternatingTremoloSource)
  const measures = score.parts[0].staves[0].measures
  const first = measures[0]
  const second = structuredClone(first)
  second.id = 'copied-source-2'
  second.number = 2
  const voice = second.voices[0]
  voice.events.forEach(event => { event.id += '-2' })
  voice.tremoloPairs = voice.tremoloPairs!.map(pair => ({ ...pair, startEventId: pair.startEventId + '-2', endEventId: pair.endEventId + '-2' }))
  measures.push(second, createMeasure({ number: 3 }), createMeasure({ number: 4 }))
  const source = createRangeSelection(score, first.voices[0].events[0].id, second.voices[0].events.at(-1)!.id)!
  const clipboard = buildRangeClipboard(score, source)!
  expect(clipboard.measureDurations).toEqual([4 * TICKS_PER_QUARTER, 4 * TICKS_PER_QUARTER])
  const target = createRangeSelection(score, measures[2].voices[0].events[0].id, measures[3].voices[0].events[0].id)!
  let id = 0
  const edit = applyScoreCommand(score, buildRangePasteCommand(score, target, clipboard, () => `new-${++id}`)!)
  const saved = createNativeProject(edit.score)
  const voices = saved.score.parts[0].staves[0].measures.slice(2).map(measure => measure.voices[0])
  expect(voices.map(voice => voice.tremoloPairs)).toEqual([
    [{ startEventId: 'new-1', endEventId: 'new-2', marks: 2 }],
    [{ startEventId: 'new-5', endEventId: 'new-6', marks: 2 }]
  ])
  expect(createNativeProject(applyScoreCommand(edit.score, edit.undo).score)).toEqual(createNativeProject(score))
})

function tupletPair(dotted = false, reduced = false) {
  const duration = dotted ? 480 : 320
  const ratio = (actual: number, normal: number) => `<time-modification><actual-notes>${actual}</actual-notes><normal-notes>${normal}</normal-notes></time-modification>`
  const startTuplet = '<tuplet type="start"><tuplet-actual><tuplet-number>3</tuplet-number><tuplet-type>quarter</tuplet-type></tuplet-actual><tuplet-normal><tuplet-number>2</tuplet-number><tuplet-type>quarter</tuplet-type></tuplet-normal></tuplet>'
  const stopTuplet = '<tuplet type="stop"/>'
  const note = (pitch: string, boundary: 'start' | 'stop', tuplet: string) =>
    `<note><pitch><step>${pitch}</step><octave>4</octave></pitch><duration>${duration}</duration><type>half</type>${dotted ? '<dot/>' : ''}
      ${reduced ? ratio(3, 1) : ratio(6, 2)}<notations>${tuplet}<ornaments><tremolo type="${boundary}">1</tremolo></ornaments></notations></note>`
  const third = dotted ? '' : `<note><pitch><step>B</step><octave>4</octave></pitch><duration>320</duration><type>quarter</type>
      ${ratio(3, 2)}<notations>${stopTuplet}</notations></note>`
  return alternatingTremoloSource.replace(/<note>[\s\S]*?(?=<note><pitch><step>A<\/step>)/,
    note('E', 'start', startTuplet) + note('G', 'stop', dotted ? stopTuplet : '') + third)
    .replace('<rest/><duration>960</duration><type>half</type>', '<rest/><duration>480</duration><type>quarter</type>')
}

it.each([[false, false], [false, true], [true, false]] as const)('recovers the tuplet ratio and rhythm for dotted=%s reduced=%s',
  (dotted, reduced) => {
    const score = parseMusicXml(tupletPair(dotted, reduced))
    const voice = score.parts[0].staves[0].measures[0].voices[0]
    const memberCount = dotted ? 2 : 3
    const group = voice.tuplets?.[0]
    expect(group).toMatchObject({ actualNotes: 3, normalNotes: 2, eventIds: voice.events.slice(0, memberCount).map(event => event.id) })
    expect(voice.tremoloPairs).toHaveLength(1)
    expect(voice.events[0].duration).toEqual({ value: 'quarter', dots: dotted ? 1 : 0, tuplet: { actualNotes: 3, normalNotes: 2 } })
    expect(voice.events[memberCount].position.tick).toBe(2 * TICKS_PER_QUARTER)
    const native = createNativeProject(score)
    expect(native.version).toBe(5)
    const xml = serializeMusicXml(decodeNativeProject(encodeNativeProject(native)).score)
    expect(xml.match(/<actual-notes>6<\/actual-notes>/g)).toHaveLength(2)
    expect(xml).toContain('<tuplet-number>3</tuplet-number>')
    expect(xml).toContain('<tuplet-type>quarter</tuplet-type>')
    const reopened = parseMusicXml(xml)
    const report = serializeMidiWithReport(reopened)
    expect(report.warnings).toEqual([])
    const repeated = Array.from({ length: dotted ? 6 : 4 }, (_, i) => [160 * i, i % 2 ? 67 : 64])
    expect(midiAttacks(report.bytes)).toEqual([...repeated, ...(dotted ? [] : [[640, 71]]), [960, 69]])
  })

it('rejects a combined ratio that disagrees with the declared group', () => {
  const source = tupletPair().replace('<tuplet-number>3</tuplet-number>', '<tuplet-number>5</tuplet-number>')
  expect(() => parseMusicXml(source)).toThrow(/1마디.*교대 트레몰로/)
})

it('preserves the dotted tuplet on tremolo removal, save and undo', () => {
  const score = parseMusicXml(tupletPair(true))
  const part = score.parts[0]
  const staff = part.staves[0]
  const measure = staff.measures[0]
  const voice = measure.voices[0]
  const target = { partId: part.id, staffId: staff.id, measureId: measure.id, voiceId: voice.id }
  const edit = applyScoreCommand(score, { type: 'voice-tremolos.replace', target })
  const edited = createNativeProject(edit.score)
  expect(edited.version).toBe(5)
  expect(() => validateNativeProject({ ...edited, version: 2 })).toThrow(/Unsupported.*version 2/)
  const reopened = parseMusicXml(serializeMusicXml(edited.score)).parts[0].staves[0].measures[0].voices[0]
  expect(reopened.tuplets).toEqual(voice.tuplets)
  expect(reopened.tremoloPairs).toBeUndefined()
  expect(reopened.events.map(event => event.position)).toEqual(voice.events.map(event => event.position))
  const range = createRangeSelection(edit.score, voice.events[0].id, voice.events[1].id, target)!
  const authored = planSelectedTremoloPair(edit.score, range)
  expect(authored?.active).toBe(false)
  expect(createNativeProject(applyScoreCommand(edit.score, authored!.command).score).score.parts[0].staves[0].measures[0].voices[0].tremoloPairs)
    .toEqual([{ startEventId: voice.events[0].id, endEventId: voice.events[1].id, marks: 2 }])
  expect(createNativeProject(applyScoreCommand(edit.score, edit.undo).score)).toEqual(createNativeProject(score))
})

it('preserves the tuplet and tremolo anchors for each repeated occurrence', () => {
  const score = parseMusicXml(tupletPair(true))
  score.parts[0].staves[0].measures[0].repeat = { start: true, end: true, times: 2 }
  const expanded = parseMusicXml(serializeMusicXml(expandScoreRepeatsForMusicXml(score)))
  const bars = expanded.parts[0].staves[0].measures
  expect(bars).toHaveLength(2)
  for (const { voices: [voice] } of bars) {
    const [start, end] = voice.events
    expect(voice.tuplets?.[0].eventIds).toEqual([start.id, end.id])
    expect(voice.tremoloPairs).toEqual([{ startEventId: start.id, endEventId: end.id, marks: 1 }])
  }
  expect(midiAttacks(serializeMidiWithReport(expanded).bytes)).toEqual(midiAttacks(serializeMidiWithReport(score).bytes))
})

it('does not link equal-duration endpoints from different tuplet groups', () => {
  const score = parseMusicXml(tupletPair(true))
  const voice = score.parts[0].staves[0].measures[0].voices[0]
  delete voice.tremoloPairs
  const group = voice.tuplets![0]
  const left = voice.events.slice(0, 2)
  const right = left.map(event => ({
    ...event, id: event.id + '-next', position: { tick: event.position.tick + 2 * TICKS_PER_QUARTER }
  }))
  voice.events = [...left, ...right]
  voice.tuplets!.push({ ...group, id: group.id + '-next', eventIds: right.map(event => event.id) })
  expect(createNativeProject(score).version).toBe(5)
  const selection = createRangeSelection(score, left[1].id, right[0].id)!
  expect(planSelectedTremoloPair(score, selection)).toBeUndefined()
})

it.each([0, 1])('blocks replacing endpoint %s without its pair and allows replacing both', endpoint => {
  const score = parseMusicXml(alternatingTremoloSource)
  const { voices } = score.parts[0].staves[0].measures[0]
  const [start, end, following] = voices[0].events
  const partial = buildRangeClipboard(score, createEventSelection(score, start.id))!
  const target = createEventSelection(score, voices[0].events[endpoint].id)
  expect(buildRangePasteResult(score, target, partial, () => 'unused')).toEqual({ pasteBlockedBy: 'destination-tremolo' })

  const both = createRangeSelection(score, start.id, end.id)!
  const complete = buildRangeClipboard(score, both)!
  let id = 0
  const command = buildRangePasteCommand(score, both, complete, () => 'tremolo-replacement-' + ++id)
  expect(command).toBeDefined()
  const changed = applyScoreCommand(score, command!)
  const voice = changed.score.parts[0].staves[0].measures[0].voices[0]
  expect(voice.tremoloPairs).toEqual([{
    startEventId: voice.events[0].id, endEventId: voice.events[1].id, marks: 2
  }])
  expect(voice.events[2]).toEqual(following)
  expect(applyScoreCommand(changed.score, changed.undo).score).toEqual(score)
})

it.each([
  ['트릴', alternatingTremoloSource.replace('<tremolo type="start">2</tremolo>', '<trill-mark/><tremolo type="start">2</tremolo>'), '시작 음표'],
  ['페르마타', alternatingTremoloSource.replace('<tremolo type="stop">2</tremolo></ornaments>', '<tremolo type="stop">2</tremolo></ornaments><fermata/>'), '끝 음표'],
  ['꾸밈음', alternatingTremoloSource.replace('<note><pitch><step>E</step>', '<note><grace slash="yes"/><pitch><step>D</step><octave>4</octave></pitch><type>eighth</type></note><note><pitch><step>E</step>'), '시작 음표'],
] as const)('identifies %s on a structurally sound alternating tremolo endpoint', (mark, xml, endpoint) => {
  expect(() => parseMusicXml(xml)).toThrow(new RegExp(`P1 1마디 1보표 voice-1.*${endpoint}.*${mark}`))
})

it('reports both affected endpoints with the source measure label, staff and voice', () => {
  const source = alternatingTremoloSource
    .replace('number="1"', 'number="12a"')
    .replace('</time></attributes>', '</time><staves>2</staves></attributes>')
    .replaceAll(/(<duration>\d+<\/duration>)/g, '$1<voice>7</voice>')
    .replaceAll(`${subdivisions}<notations>`, `${subdivisions}<staff>2</staff><notations>`)
    .replace('<duration>480</duration><voice>7</voice><type>quarter</type></note>', '<duration>480</duration><voice>7</voice><type>quarter</type><staff>2</staff></note>')
    .replace('<type>half</type></note>', '<type>half</type><staff>2</staff></note>')
    .replace('<tremolo type="start">2</tremolo>', '<mordent/><tremolo type="start">2</tremolo>')
    .replace('<tremolo type="stop">2</tremolo></ornaments>', '<tremolo type="stop">2</tremolo></ornaments><fermata/>')
  expect(() => parseMusicXml(source)).toThrow(/P1 1마디 2보표.*원본 마디 번호 12a.*원본 성부 7.*시작 음표\(마디 시작 기준 0박\).*모르덴트.*끝 음표\(마디 시작 기준 0\.5박\).*페르마타/)
})

it('reports structurally incompatible strokes separately from endpoint markings', () => {
  const source = alternatingTremoloSource
    .replace('<tremolo type="start">2</tremolo>', '<trill-mark/><tremolo type="start">2</tremolo>')
    .replace('type="stop">2', 'type="stop">1')
  expect(() => parseMusicXml(source)).toThrow(/같은 길이의 인접한 두 음표·화음과 동일한 획/)
})

it.each(['breath-mark', 'caesura'] as const)('keeps %s and both alternating tremolo endpoints through export', mark => {
  const source = alternatingTremoloSource.replace('<tremolo type="stop">2</tremolo></ornaments>',
    `<tremolo type="stop">2</tremolo></ornaments><articulations><${mark}/></articulations>`)
  const imported = parseMusicXml(source)
  const reopened = parseMusicXml(serializeMusicXml(imported))
  const voice = reopened.parts[0].staves[0].measures[0].voices[0]
  expect(voice.events[1].breathMark).toBe(mark === 'breath-mark' ? 'breath' : 'caesura')
  expect(voice.tremoloPairs).toEqual([{ startEventId:voice.events[0].id, endEventId:voice.events[1].id, marks:2 }])
  expect(serializeMidiWithReport(reopened).bytes).toEqual(serializeMidiWithReport(parseMusicXml(alternatingTremoloSource)).bytes)
})

it.each([
  ['쉼표', alternatingTremoloSource.replace('<pitch><step>E</step><octave>4</octave></pitch>', '<rest/>')],
  ['꾸밈음', alternatingTremoloSource.replace('<note><pitch><step>E</step>', '<note><grace/><pitch><step>E</step>')]
])('identifies an invalid raw start instruction on a %s', (mark, source) => {
  expect(() => parseMusicXml(source)).toThrow(new RegExp(`P1 1마디 1보표 voice-1.*시작 지시가 ${mark}`))
})

it('distinguishes single tremolo on the same note from a mismatched alternating pair', () => {
  const source = alternatingTremoloSource.replace('<tremolo type="stop">2</tremolo>',
    '<tremolo type="stop">2</tremolo><tremolo type="single">2</tremolo>')
  expect(() => parseMusicXml(source)).toThrow(/P1 1마디 1보표 voice-1.*끝 지시와 단음 트레몰로가 같은 음표/)
})

it('identifies a tie from the stop note to a following note', () => {
  const source = alternatingTremoloSource.replace('<step>G</step><octave>4</octave></pitch><duration>240</duration>',
    '<step>G</step><octave>4</octave></pitch><duration>240</duration><tie type="start"/>')
    .replace('<step>A</step><octave>4</octave></pitch><duration>480</duration>',
      '<step>G</step><octave>4</octave></pitch><duration>480</duration><tie type="stop"/>')
  expect(() => parseMusicXml(source)).toThrow(/끝 음표.*타이 표기가 겹칩니다/)
})

function chordMember(step: string, octave: number, notation = '', extra = '', alteration?: number) {
  return `<note><chord/><pitch><step>${step}</step>${alteration === undefined ? '' : `<alter>${alteration}</alter>`}<octave>${octave}</octave></pitch>` +
    `<duration>240</duration>${extra}<type>quarter</type>${subdivisions}${notation}</note>`
}

function alternatingChordSource(startMember = chordMember('B', 4, '', '', -1), stopMember = chordMember('D', 5)) {
  return alternatingTremoloSource
    .replace('</ornaments></notations></note>\n    <note><pitch><step>G', `</ornaments></notations></note>${startMember}\n    <note><pitch><step>G`)
    .replace('</ornaments></notations></note>\n    <note><pitch><step>A', `</ornaments></notations></note>${stopMember}\n    <note><pitch><step>A`)
}

it.each([
  ['트릴', '<notations><ornaments><trill-mark/></ornaments></notations>', ''],
  ['페르마타', '<notations><fermata/></notations>', ''],
  ['단음 트레몰로', '<notations><ornaments><tremolo type="single">1</tremolo></ornaments></notations>', ''],
  ['타이', '', '<tie type="start"/>'],
])('reports %s on the second chord member of an alternating tremolo endpoint', (mark, notation, extra) => {
  const xml = alternatingChordSource(undefined, chordMember('D', 5, notation, extra))
  expect(() => parseMusicXml(xml)).toThrow(new RegExp(`P1 1마디 1보표 voice-1.*끝 화음의 2번째 구성음.*${mark}`))
})

it('reports the source index of later marked chord members on either endpoint', () => {
  const xml = alternatingChordSource(
    chordMember('B', 4, '', '', -1) + chordMember('C', 5, '<notations><ornaments><turn/></ornaments></notations>'),
    chordMember('D', 5, '<notations><fermata/></notations>')
  )
  expect(() => parseMusicXml(xml)).toThrow(/시작 화음의 3번째 구성음\(마디 시작 기준 0박\).*턴.*끝 화음의 2번째 구성음\(마디 시작 기준 0\.5박\).*페르마타/)
})

it.each(['only on a later member', 'identical on both members'] as const)(
  'imports a chord tremolo start %s and writes one boundary per chord', placement => {
    const start = '<notations><ornaments><tremolo type="start">2</tremolo></ornaments></notations>'
    const input = alternatingChordSource(chordMember('B', 4, start, '', -1))
    const xml = placement === 'only on a later member' ? input.replace(start, '') : input
    const score = parseMusicXml(xml)
    const voice = score.parts[0].staves[0].measures[0].voices[0]
    expect(voice.events[0]).toMatchObject({ pitches:[{ step:'E', octave:4 },{ step:'B', octave:4, alter:-1 }] })
    expect(voice.events[1]).toMatchObject({ pitches:[{ step:'G', octave:4 },{ step:'D', octave:5 }] })
    expect(voice.tremoloPairs).toEqual([{ startEventId:voice.events[0].id, endEventId:voice.events[1].id, marks:2 }])

    const emitted = serializeMusicXml(score)
    expect(emitted.match(/<tremolo type="start">2<\/tremolo>/g)).toHaveLength(1)
    expect(emitted.match(/<tremolo type="stop">2<\/tremolo>/g)).toHaveLength(1)
    const reopened = parseMusicXml(emitted)
    const midi = [[0,64],[0,70],[120,67],[120,74],[240,64],[240,70],[360,67],[360,74],[480,69]]
    expect(midiAttacks(serializeMidiWithReport(score).bytes)).toEqual(midi)
    expect(serializeMidiWithReport(reopened).bytes).toEqual(serializeMidiWithReport(score).bytes)
  }
)

it('leaves an ornament on a following chord outside the alternating tremolo', () => {
  const xml = alternatingChordSource().replace(
    '<duration>480</duration><type>quarter</type></note>',
    '<duration>480</duration><type>quarter</type><notations><ornaments><mordent/></ornaments></notations></note>' +
    '<note><chord/><pitch><step>C</step><octave>5</octave></pitch><duration>480</duration><type>quarter</type></note>'
  )
  const voice = parseMusicXml(xml).parts[0].staves[0].measures[0].voices[0]
  expect(voice.tremoloPairs).toHaveLength(1)
  expect(voice.events[2]).toMatchObject({ ornaments:['mordent'] })
})

it('reports a tie on an alternating chord member even when it can reach the next written pitch', () => {
  const xml = alternatingChordSource(undefined, chordMember('D', 5, '', '<tie type="start"/>'))
    .replace('<step>A</step><octave>4</octave></pitch><duration>480</duration>',
      '<step>D</step><octave>5</octave></pitch><duration>480</duration><tie type="stop"/>')
  expect(() => parseMusicXml(xml)).toThrow(/끝 화음의 2번째 구성음.*타이/)
})
