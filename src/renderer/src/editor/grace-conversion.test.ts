import { expect,it } from 'vitest'
import { applyScoreCommand, createNote, createRest, durationToTicks, measureDurationTicks, resolveNotePitch, voiceEventDurationTicks } from '../../../score-core'
import { createPartSpanResetFixture } from '../../../testing/part-span-reset-fixture'
import { buildGraceConversion } from './grace-conversion'
import { locateEvent } from './editor-state'
function fixture(){const project=createPartSpanResetFixture(),score=project.score,part=score.parts[0],staff=part.staves[0],measure=staff.measures[0],voice=measure.voices[0];voice.tuplets=undefined;voice.events=[createNote({id:'source',pitch:{step:'F',octave:4,alter:1}}),createNote({id:'host',position:{tick:durationToTicks({value:'quarter',dots:0})},pitch:{step:'F',octave:4}}),createRest({id:'tail',position:{tick:durationToTicks({value:'half',dots:0})},duration:{value:'half',dots:0}})];score.slurs=undefined;score.hairpins=undefined;score.octaveShifts=undefined;return{score,measure,voice,address:{partId:part.id,staffId:staff.id,measureId:measure.id,voiceId:voice.id}}}
it('converts a timed note to host grace, closes the gap and restores exactly with one undo',()=>{
 const {score,measure,voice,address}=fixture(),before=structuredClone(score);let id=0
 const result=buildGraceConversion(score,{address,event:voice.events[0],eventIndex:0,measure,measureNumber:1},()=>`new-rest-${++id}`)
 expect(result.reason).toBeUndefined();const applied=applyScoreCommand(score,result.command!),updated=applied.score.parts[0].staves[0].measures[0],next=updated.voices[0]
 expect(next.events[0]).toMatchObject({id:'host',position:{tick:0},graceNotes:[{pitch:{step:'F',octave:4,alter:1},slash:true}]})
 expect(next.events.map(e=>e.id)).toEqual(['host','tail','new-rest-1'])
 expect(resolveNotePitch(updated,next,next.events[0] as any)).toEqual(resolveNotePitch(measure,voice,voice.events[1] as any))
 expect(next.events.reduce((sum,event)=>sum+voiceEventDurationTicks(event,updated),0)).toBe(measureDurationTicks(updated))
 expect(applyScoreCommand(applied.score,applied.undo).score).toEqual(before);expect(score).toEqual(before)
})
it.each(['tie','tuplet','lyric','span','chord','last'])('explains unsupported %s rather than dropping notation',kind=>{
 const {score,measure,voice,address}=fixture();let note=voice.events[0] as any
 if(kind==='tie')note.ties={start:true};if(kind==='tuplet')voice.tuplets=[{}]as any;if(kind==='lyric')note.lyrics=[{text:'가',number:1}];if(kind==='span')score.slurs=[{id:'s',startEventId:'source',endEventId:'host'}];if(kind==='chord')note.pitches=[note.pitch,{step:'A',octave:4}];if(kind==='last'){note=voice.events[1];voice.events=voice.events.slice(0,2)}
 const before=structuredClone(score),result=buildGraceConversion(score,{address,event:note,eventIndex:0,measure,measureNumber:1},()=> 'unused')
 expect(result.command).toBeUndefined();expect(result.reason).toBeTruthy();expect(score).toEqual(before)
})

it('preserves existing grace notes at their shifted onsets when adding the converted grace', () => {
  const { score, measure, voice } = fixture()
  measure.keySignature = { fifths: 0 }
  const quarter = durationToTicks({ value: 'quarter', dots: 0 })
  const f = { step: 'F', octave: 4 } as const
  const eighth = { value: 'eighth', dots: 0 } as const
  voice.events = [
    voice.events[0],
    createNote({ id: 'host', position: { tick: quarter }, pitch: { step: 'G', octave: 4 },
      duration: eighth, graceNotes: [{ pitch: f, slash: true }] }),
    createNote({ id: 'later-sharp', position: { tick: quarter * 1.5 }, pitch: { ...f, alter: 1 }, duration: eighth }),
    createNote({ id: 'later-grace', position: { tick: 2 * quarter }, pitch: { step: 'A', octave: 4 },
      graceNotes: [{ pitch: f, slash: true }] }),
    createRest({ id: 'tail-rest', position: { tick: 3 * quarter } })
  ]
  const original = structuredClone(score)
  const proposal = buildGraceConversion(score, locateEvent(score, 'source'), () => 'end-rest')
  const { score: changed, undo } = applyScoreCommand(score, proposal.command!)
  const events = changed.parts[0].staves[0].measures[0].voices[0].events
  expect(events[0]).toMatchObject({ id: 'host', position: { tick: 0 }, duration: eighth,
    graceNotes: [{ pitch: { ...f, alter: 1 }, slash: true }, { pitch: { ...f, alter: 1 }, slash: true }] })
  expect(events[1]).toMatchObject({ id: 'later-sharp', position: { tick: quarter / 2 } })
  expect(events[2]).toMatchObject({ id: 'later-grace', position: { tick: quarter }, graceNotes: [{ pitch: f, slash: true }] })
  expect(events.at(-1)).toMatchObject({ type: 'rest', position: { tick: 3 * quarter } })
  expect(applyScoreCommand(changed, undo).score).toEqual(original)
})

it('retimes a later alternating tremolo without losing its endpoints when converting an earlier note', () => {
  const { score, measure, voice } = fixture()
  const quarter = durationToTicks({ value: 'quarter', dots: 0 })
  const first = createNote({
    id: 'later-first', position: { tick: 2 * quarter }, pitch: { step: 'F', octave: 4 }
  })
  const second = createNote({
    id: 'later-second', position: { tick: 3 * quarter }, pitch: { step: 'A', octave: 4 }
  })
  voice.events.splice(2, 1, first, second)
  voice.tremoloPairs = [{ startEventId: first.id, endEventId: second.id, marks: 3 }]
  const source = structuredClone(score)
  const proposal = buildGraceConversion(score, locateEvent(score, 'source'), () => 'grace-end-rest')
  expect(proposal.command).toBeDefined()
  const changed = applyScoreCommand(score, proposal.command!)
  const updated = changed.score.parts[0].staves[0].measures[0]
  const nextVoice = updated.voices[0]
  expect(nextVoice.tremoloPairs).toEqual(voice.tremoloPairs)
  expect(nextVoice.events.slice(1, 3)).toMatchObject([
    { id: first.id, position: { tick: quarter } },
    { id: second.id, position: { tick: 2 * quarter } }
  ])
  expect(resolveNotePitch(updated, nextVoice, nextVoice.events[1] as typeof first)).toEqual(resolveNotePitch(measure, voice, first))
  expect(applyScoreCommand(changed.score, changed.undo).score).toEqual(source)
})

it.each([
  { accidental: undefined, soundingAlter: 1 },
  { accidental: 0, soundingAlter: 0 }
] as const)('keeps the written F sound from a G major key or a natural sign ($soundingAlter)', ({ accidental, soundingAlter }) => {
  const { score, measure, voice } = fixture()
  measure.keySignature = { fifths: 1 }
  voice.events[0] = createNote({ id: 'source', pitch: { step: 'F', octave: 4, alter: accidental } })
  const proposal = buildGraceConversion(score, locateEvent(score, 'source'), () => 'end-rest')
  const applied = applyScoreCommand(score, proposal.command!)
  const updated = applied.score.parts[0].staves[0].measures[0]
  const nextVoice = updated.voices[0]
  const host = nextVoice.events[0]
  expect(host).toMatchObject({ id: 'host', graceNotes: [{ pitch: { step: 'F', octave: 4, alter: soundingAlter }, slash: true }] })
  expect(resolveNotePitch(updated, nextVoice, host as ReturnType<typeof createNote>))
    .toEqual(resolveNotePitch(measure, voice, voice.events[1] as ReturnType<typeof createNote>))
  expect(applyScoreCommand(applied.score, applied.undo).score).toEqual(score)
})
