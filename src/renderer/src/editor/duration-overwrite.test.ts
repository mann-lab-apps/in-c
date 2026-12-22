import {expect,it} from 'vitest'
import {TICKS_PER_QUARTER,applyScoreCommand,resolveNotePitch,validateMeasureRhythm} from '../../../score-core'
import {createStudioEditingFixture} from '../../../testing/studio-editing-fixture'
import {buildDurationCommand,locateEvent} from './editor-state'
import {buildDurationOverwrite} from './duration-overwrite'
it.each([0,1])('explicit overwrite preserves bar, unaffected positions and exact undo (%s dots)',dots=>{
 const score=createStudioEditingFixture().score,before=structuredClone(score),selection={type:'event' as const,eventId:'editing-source'},location=locateEvent(score,selection.eventId)!,duration={value:'quarter' as const,dots:dots===0?0:1}
 if(dots===0)Object.assign(duration,{value:'half'})
 expect(buildDurationCommand(score,selection,duration)).toBeUndefined()
 let i=0;const proposal=buildDurationOverwrite(score,location,duration,()=>`rest-${++i}`)
 expect(proposal.count).toBe(1);expect(score).toEqual(before)
 const applied=applyScoreCommand(score,proposal.command!),measure=applied.score.parts[0].staves[0].measures[0]
 expect(validateMeasureRhythm(measure).isExact).toBe(true)
 expect(measure.voices[0].events.find(e=>e.id==='editing-third')?.position).toEqual(before.parts[0].staves[0].measures[0].voices[0].events[2].position)
 if(dots===0)expect(measure.voices[0].events.find(e=>e.id==='editing-host')).toBeUndefined()
 else expect(measure.voices[0].events.find(e=>e.id==='editing-host')).toMatchObject({type:'rest',duration:{value:'eighth'},position:{tick:1.5 * TICKS_PER_QUARTER}})
 if(dots===1)expect(measure.voices[0].events.some(e=>e.type==='rest')).toBe(true)
 expect(applyScoreCommand(applied.score,applied.undo).score).toEqual(before)
})
it.each(['tie','span','tuplet','overflow'])('does not silently destroy protected %s',kind=>{
 const score=createStudioEditingFixture().score,measure=score.parts[0].staves[0].measures[0],voice=measure.voices[0]
 if(kind==='tie'&&voice.events[1].type==='note')voice.events[1].ties={stop:true}
 if(kind==='span')score.slurs=[{id:'protected',startEventId:'editing-host',endEventId:'editing-third'}]
 if(kind==='tuplet')voice.tuplets=[{id:'protected',eventIds:['editing-host'],actualNotes:3,normalNotes:2,baseDuration:{value:'quarter',dots:0}}] as any
 const selection=kind==='overflow'?'editing-fourth':'editing-source',before=structuredClone(score)
 const result=buildDurationOverwrite(score,locateEvent(score,selection),{value:'whole',dots:0},()=> 'unused')
 expect(result.command).toBeUndefined();expect(score).toEqual(before)
})

it('preserves a grace outside the overwritten range when its accidental source is removed', () => {
  const score = createStudioEditingFixture().score
  const bar = score.parts[0].staves[0].measures[0]
  bar.keySignature = { fifths: 0 }
  const [source, covered, remaining] = bar.voices[0].events
  if (source.type !== 'note' || covered.type !== 'note' || remaining.type !== 'note') throw new Error('Expected three notes')
  source.pitch = { step: 'G', octave: 4 }
  covered.pitch = { step: 'F', octave: 4, alter: 1 }
  remaining.graceNotes = [{ pitch: { step: 'F', octave: 4 }, slash: true }]
  const proposal = buildDurationOverwrite(score, locateEvent(score, source.id), { value: 'half', dots: 0 }, () => 'rest')
  expect(proposal.count).toBe(1)
  const { score: changed, undo } = applyScoreCommand(score, proposal.command!)
  const next = changed.parts[0].staves[0].measures[0]
  const voice = next.voices[0]
  const tail = voice.events.find(event => event.id === remaining.id)
  if (tail?.type !== 'note' || !tail.graceNotes?.[0]) throw new Error('Missing grace')
  expect(tail.position).toEqual(remaining.position)
  expect(resolveNotePitch(next, voice, { ...tail, pitch: tail.graceNotes[0].pitch })).toEqual({ step: 'F', octave: 4, alter: 1 })
  expect(applyScoreCommand(changed, undo).score).toEqual(score)
})

it.each(['half','whole'] as const)('refuses a %s overwrite that covers a paired tremolo', value => {
  const score = createStudioEditingFixture().score
  const voice = score.parts[0].staves[0].measures[0].voices[0]
  const [source, first, second] = voice.events
  voice.tremoloPairs = [{startEventId:first.id,endEventId:second.id,marks:2}]
  const original = structuredClone(score)
  const result = buildDurationOverwrite(score,locateEvent(score,source.id),{value,dots:0},()=>'unused')
  expect(result.command).toBeUndefined()
  expect(result.reason).toContain('교대 트레몰로를 먼저 해제')
  expect(score).toEqual(original)
})

it('shortens a neighboring note without touching the pair or changing the later onset', () => {
  const score = createStudioEditingFixture().score
  const voice = score.parts[0].staves[0].measures[0].voices[0]
  const [source, first, second, later] = voice.events
  voice.tremoloPairs = [{startEventId:first.id,endEventId:second.id,marks:2}]
  const original = structuredClone(score)
  const command = buildDurationCommand(score,{type:'event',eventId:source.id},{value:'eighth',dots:0},()=>'before-pair-rest')
  expect(command).toBeDefined()
  const applied = applyScoreCommand(score,command!)
  const next = applied.score.parts[0].staves[0].measures[0].voices[0]
  expect(next.events.filter(event=>event.id!==source.id && event.id!=='before-pair-rest')).toEqual([first,second,later])
  expect(next.tremoloPairs).toEqual(voice.tremoloPairs)
  expect(applyScoreCommand(applied.score,applied.undo).score).toEqual(original)
})
