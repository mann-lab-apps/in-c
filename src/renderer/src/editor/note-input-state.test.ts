import { describe, expect, it } from 'vitest'
import { createEventSelection } from './editor-state'
import { buildPitchStepCommand, buildAccidentalCommand, buildPitchMovementCommand } from './pitch-editing'

import {
  TICKS_PER_QUARTER,
  applyScoreCommand,
  createDuration,
  createFullMeasureRest,
  createMeasure,
  createNote,
  createPart,
  createRest,
  createScore,
  createStaff,
  createTimePosition,
  createVoice,
  type VoiceEvent,
  validateMeasureRhythm,
  validateVoiceTuplets
} from '../../../score-core'
import {
  beginTupletInput,
  buildSequentialInput,
  cancelTupletInput,
  createNoteInputState,
  createTupletInputPreviewScore
} from './note-input-state'

const quarter = TICKS_PER_QUARTER
const target = {
  partId: 'part-1',
  staffId: 'staff-1',
  measureId: 'measure-1',
  voiceId: 'voice-1'
}

describe('note input state', () => {
  it.each([0, 1])('tied re-entry preserves the connection at end %i and refuses an unmatched edit', index => {
    const f = { step: 'F', octave: 4, alter: 1 } as const
    const score = scoreWithEvents([
      createNote({ id: 'from', pitch: f, ties: { start: true } }),
      createNote({ id: 'to', position: createTimePosition(quarter), pitch: f, ties: { stop: true } }),
      ...quarterRests(2)
    ])
    const before = structuredClone(score)
    const selection = createEventSelection(score, index === 0 ? 'from' : 'to')
    const state = createNoteInputState({
      target, tick: index * quarter, duration: createDuration('quarter'), mode: 'note', accidental: 1
    })
    expect(buildSequentialInput(score, state, 'G', idSequence())).toBeUndefined()
    expect(buildSequentialInput(score, { ...state, mode: 'rest' }, undefined, idSequence())).toBeUndefined()
    expect(buildPitchStepCommand(score, selection, 'G')).toBeUndefined()
    expect(buildAccidentalCommand(score, selection, 0)).toBeUndefined()
    expect(buildPitchMovementCommand(score, selection, 'chromatic', 1)).toBeUndefined()
    const retry = buildSequentialInput(score, state, 'F', idSequence())!
    const edit = applyScoreCommand(score, retry.command)
    expect(readEvents(edit.score)).toEqual(readEvents(before))
    expect(applyScoreCommand(edit.score, edit.undo).score).toEqual(before)
    expect(score).toEqual(before)
  })

  it('keeps attachments on both sides of a barline when re-entering the same tied note', () => {
    const pitch = { step: 'F', octave: 4, alter: 1 } as const
    const score = scoreWithEvents([
      createRest({ id: 'pad', duration: createDuration('half', 1) }),
      createNote({
        id: 'from', position: createTimePosition(quarter * 3), pitch, ties: { start: true },
        lyrics: [{ number: 1, text: '노래', syllabic: 'single' }],
        graceNotes: [{ pitch: { step: 'E', octave: 4 }, slash: true }]
      })
    ])
    score.parts[0].staves[0].measures.push(createMeasure({
      id: 'measure-2', number: 2, voices: [createVoice({
        id: 'voice-1',
        events: [
          createNote({ id: 'to', pitch, ties: { stop: true }, articulations: ['tenuto'] }),
          ...quarterRests(1)
        ]
      })]
    }))
    const before = structuredClone(score)
    const state = createNoteInputState({
      target, tick: quarter * 3, duration: createDuration('half'), mode: 'note', accidental: 1
    })
    const input = buildSequentialInput(score, state, 'F', idSequence())!
    const edit = applyScoreCommand(score, input.command)
    expect(edit.score).toEqual(before)
    expect(applyScoreCommand(edit.score, edit.undo).score).toEqual(before)
  })

  it('tied re-entry cannot reduce a whole chord to its unchanged first pitch', () => {
    const pitch = { step: 'C', octave: 4 } as const
    const pitches = [pitch, { step: 'E' as const, octave: 4 }]
    const score = scoreWithEvents([
      createNote({ id: 'from', pitch, pitches, ties: { start: true } }),
      createNote({ id: 'to', position: createTimePosition(quarter), pitch, pitches, ties: { stop: true } }),
      ...quarterRests(2)
    ])
    const state = createNoteInputState({ target, tick: 0, mode: 'note', duration: createDuration('quarter') })
    expect(buildSequentialInput(score, state, 'C', idSequence())).toBeUndefined()
    expect(buildPitchStepCommand(score, createEventSelection(score, 'from'), 'C')).toBeUndefined()
  })

  it.each(['note', 'rest', 'chord'] as const)('re-entry on a %s preserves following chord and grace sounds', kind => {
    const f = { step: 'F', octave: 4 } as const
    const a = { step: 'A', octave: 4 } as const
    const natural = { ...f, alter: 0 } as const
    const pitches = kind === 'chord' ? [natural, { ...a, alter: -1 as const }] : undefined
    const score = scoreWithEvents([
      kind === 'rest' ? createRest({ id: 'lead' }) : createNote({ id: 'lead', pitch: natural, pitches }),
      createNote({
        id: 'chord', position: createTimePosition(quarter), pitch: f, pitches: [f, a],
        graceNotes: [{ pitch: f, slash: true }], articulations: ['accent']
      }),
      createNote({ id: 'carry', position: createTimePosition(quarter * 2), pitch: f }),
      createNote({ id: 'explicit', position: createTimePosition(quarter * 3), pitch: natural })
    ], 1)
    const before = structuredClone(score)
    const state = createNoteInputState({
      target, tick: 0, mode: 'note', duration: createDuration('quarter'),
      accidental: kind === 'rest' ? 0 : undefined
    })
    const input = buildSequentialInput(score, state, kind === 'rest' ? 'F' : 'G', idSequence())!
    const edit = applyScoreCommand(score, input.command)
    const events = readEvents(edit.score)
    const retained = { ...f, alter: kind === 'rest' ? 1 : 0 }

    expect(events[1]).toMatchObject({
      id: 'chord', pitch: retained, pitches: [retained, kind === 'chord' ? { ...a, alter: -1 } : a],
      graceNotes: [{ pitch: retained, slash: true }], articulations: ['accent']
    })
    expect(events.slice(2)).toEqual(readEvents(before).slice(2))
    expect(score).toEqual(before)
    const undo = applyScoreCommand(edit.score, edit.undo)
    expect(undo.score).toEqual(before)
    expect(applyScoreCommand(undo.score, undo.undo).score).toEqual(edit.score)
  })

  it.each([false, true])('tuplet re-entry protects inherited pitches in preview and commit (nested %s)', nested => {
    const score = scoreWithEvents([
      createRest({ id: 'lead' }),
      createNote({ id: 'after', pitch: { step: 'F', octave: 4 }, position: createTimePosition(quarter) }),
      ...quarterRests(2)
    ])
    const voice = score.parts[0].staves[0].measures[0].voices[0]
    if (nested) {
      const triplet = { actualNotes: 3, normalNotes: 2 }
      const rests = [0, 1, 2].map(index => createRest({
        id: 'outer-' + index,
        position: createTimePosition(index * quarter / 3),
        duration: { ...createDuration('eighth'), tuplet: triplet }
      }))
      voice.events.splice(0, 1, ...rests)
      voice.tuplets = [{ ...triplet, id: 'outer', eventIds: rests.map(rest => rest.id) }]
    }
    const original = structuredClone(score)
    const state = createNoteInputState({ target, tick: 0, mode: 'note', duration: createDuration('eighth') })
    const group = beginTupletInput(state, 'input', 3, 2, score)!
    const ids = idSequence()
    const first = buildSequentialInput(score, { ...group, accidental: 1 }, 'F', ids)!
    const second = buildSequentialInput(score, first.nextState, 'F', ids)!
    const last = buildSequentialInput(score, second.nextState, 'G', ids)!
    const edit = applyScoreCommand(score, last.command)
    for (const result of [createTupletInputPreviewScore(score, second.nextState), edit.score]) {
      expect(readEvents(result).slice(0, 2)).toMatchObject([1, 1].map(alter => ({ pitch: { alter } })))
      expect(readEvents(result).find(e => e.id === 'after')).toMatchObject({ pitch: { alter: 0 } })
    }
    expect(score).toEqual(original)
    expect(applyScoreCommand(edit.score, edit.undo).score).toEqual(original)
  })

  it('same-span re-entry keeps the selected note attachments when replacing a chord', () => {
    const pitch = { step: 'C', octave: 4 } as const
    const marks = {
      lyrics: [{ number: 1, text: '도', syllabic: 'single' as const }],
      graceNotes: [{ pitch, slash: true }], tremolo: { type: 'single' as const, marks: 2 as const },
      articulations: ['staccato' as const], ornaments: ['trill' as const]
    }
    const score = scoreWithEvents([
      createNote({ id: 'lead', pitch, pitches: [pitch, { step: 'E', octave: 4 }], ...marks }),
      ...quarterRests(1)
    ])
    const state = createNoteInputState({ target, tick: 0, mode: 'note', duration: createDuration('quarter') })
    const input = buildSequentialInput(score, state, 'D', idSequence())!
    const edit = applyScoreCommand(score, input.command)
    const changed = readEvents(edit.score)[0]
    expect(changed).toMatchObject({ id: 'lead', pitch: { step: 'D', octave: 4 }, ...marks })
    expect(changed).not.toHaveProperty('pitches', expect.any(Array))
    expect(applyScoreCommand(edit.score, edit.undo).score).toEqual(score)
  })

  it.each([
    { source: 'rest', mode: 'note', breathMark: 'breath' },
    { source: 'note', mode: 'rest', breathMark: 'caesura' },
    { source: 'note', mode: 'note', breathMark: 'caesura' }
  ] as const)('preserves score marks for same-span input from $source to $mode', ({ source, mode, breathMark }) => {
    const marks = { fermata: true, breathMark }
    const duration = createDuration('quarter')
    const selected = source === 'rest'
      ? createRest({ id: 'marked', duration, ...marks })
      : createNote({ id: 'marked', duration, pitch: { step: 'F', octave: 4 }, ...marks })
    const score = scoreWithEvents([
      selected,
      createNote({ id: 'after', position: createTimePosition(quarter), pitch: { step: 'G', octave: 4 } }),
      createRest({ id: 'tail', position: createTimePosition(2 * quarter), duration: createDuration('half') })
    ])
    const measure = score.parts[0].staves[0].measures[0]
    const peer = createVoice({ id: 'voice-2', events: [createFullMeasureRest({ id: 'peer' })] })
    measure.voices.push(peer)
    const original = structuredClone(score)
    const state = createNoteInputState({ target, tick: 0, duration, mode })
    const input = buildSequentialInput(score, state, mode === 'note' ? 'E' : undefined, idSequence())!
    const edit = applyScoreCommand(score, input.command)
    const edited = edit.score.parts[0].staves[0].measures[0]

    expect(edited.voices[0].events[0]).toMatchObject({
      id: selected.id, type: mode, position: selected.position, duration, ...marks
    })
    expect(edited.voices[0].events.slice(1)).toEqual(measure.voices[0].events.slice(1))
    expect(edited.voices[1]).toEqual(peer)
    expect(input.nextState.tick).toBe(quarter)
    const undo = applyScoreCommand(edit.score, edit.undo)
    expect(undo.score).toEqual(original)
    expect(applyScoreCommand(undo.score, undo.undo).score).toEqual(edit.score)
  })

  it('keeps the existing mark replacement behavior when the input shortens a rest', () => {
    const score = scoreWithEvents([
      createRest({ id: 'marked', duration: createDuration('half'), fermata: true, breathMark: 'breath' }),
      createNote({ id: 'after', position: createTimePosition(2 * quarter), pitch: { step: 'F', octave: 4 }, duration: createDuration('half') })
    ])
    const state = createNoteInputState({ target, tick: 0, duration: createDuration('quarter'), mode: 'note' })
    const input = buildSequentialInput(score, state, 'E', idSequence())!
    const { score: edited } = applyScoreCommand(score, input.command)
    const events = edited.parts[0].staves[0].measures[0].voices[0].events

    expect(events[0]).toMatchObject({ id: 'marked', type: 'note', duration: createDuration('quarter') })
    expect(events[0].fermata).toBeUndefined()
    expect(events[0].breathMark).toBeUndefined()
    expect(events.at(-1)?.position.tick).toBe(2 * quarter)
  })

  it('[note-input.empty-long] splits the original dotted-whole request into an existing following bar',()=>{
    const score=twoMeasureScore();score.parts[0].staves[0].measures[0].voices[0].events=[]
    const input=buildSequentialInput(score,createNoteInputState({target,tick:0,duration:createDuration('whole',1),mode:'note'}),'C',idSequence())!
    expect(input).toBeDefined()
    const result=applyScoreCommand(score,input.command),measures=result.score.parts[0].staves[0].measures
    expect(measures).toHaveLength(2);expect(measures[0].voices[0].events[0]).toMatchObject({type:'note',duration:createDuration('whole'),ties:{start:true}})
    expect(measures[1].voices[0].events[0]).toMatchObject({type:'note',duration:createDuration('half'),ties:{stop:true}})
    expect(input.nextState).toMatchObject({target:{measureId:'measure-2'},tick:2*quarter})
    expect(measures.every(m=>validateMeasureRhythm(m).isExact)).toBe(true);expect(applyScoreCommand(result.score,result.undo).score).toEqual(score)
  })
  it.each(['meter','pickup','dotted','short-meter','compound-meter','odd','short-multi','short-multi-existing'] as const)('[note-input.empty-long] matches normal tied entry in an empty %s measure and restores authored emptiness',async kind=>{
    const {serializeMidi}=await import('../midi/serialize-midi'),{serializeMusicXml,parseMusicXml}=await import('../../../musicxml'),{createNativeProject,encodeNativeProject}=await import('../../../project/schema')
    const source=createScore();source.title=`Generated empty long ${kind}`
    const primary=source.parts[0].staves[0];primary.id='primary';primary.measures[0].id='primary-short';primary.measures[0].voices[0].events=[createFullMeasureRest({id:'primary-rest'})]
    if(kind==='meter')primary.measures[0].timeSignature={beats:3,beatType:4}
    else if(kind==='short-meter'||kind==='short-multi'||kind==='short-multi-existing')primary.measures[0].timeSignature={beats:3,beatType:8}
    else if(kind==='compound-meter')primary.measures[0].timeSignature={beats:6,beatType:8}
    else if(kind==='odd')primary.measures[0].timeSignature={beats:7,beatType:8}
    else if(kind==='pickup')primary.measures[0].timing={type:'pickup',durationTicks:quarter}
    const lower=structuredClone(primary);lower.id='lower';lower.measures[0].id='lower-short';lower.measures[0].clef={sign:'F',line:4};lower.measures[0].voices[0].events=[]
    if(kind==='odd'||kind==='short-multi'||kind==='short-multi-existing'){
      lower.measures[0].voices[0].events=[createFullMeasureRest({id:'lower-peer-rest'})]
      lower.measures[0].voices.push(createVoice({id:'voice-2',events:[]}))
    }
    const other=structuredClone(source.parts[0]);other.id='violin';other.name='Violin';other.staves[0].id='other';other.staves[0].measures[0].id='other-short';other.staves[0].measures[0].voices[0].events[0].id='other-rest'
    source.parts[0].staves.push(lower);source.parts.push(other)
    if(kind==='short-multi-existing'){
      for(const part of source.parts)for(const staff of part.staves){
        const next=structuredClone(staff.measures[0]);next.id=staff.id+'-existing';next.number=2
        for(const voice of next.voices)voice.events=[createFullMeasureRest({id:staff.id+'-existing-'+voice.id})]
        staff.measures.push(next)
      }
      source.layout={systemBreakBeforeMeasureIds:['primary-existing']}
    }
    const voiceIndex=kind==='odd'||kind==='short-multi'||kind==='short-multi-existing'?1:0
    const state=createNoteInputState({target:{partId:source.parts[0].id,staffId:'lower',measureId:'lower-short',voiceId:`voice-${voiceIndex+1}`},tick:0,duration:kind==='pickup'?createDuration('half',1):createDuration('whole',kind==='dotted'?1:0),mode:'note'})
    const control=structuredClone(source);control.parts[0].staves[1].measures[0].voices[voiceIndex].events=[createFullMeasureRest({id:'control-rest'})]
    const normal=buildSequentialInput(control,state,'C',idSequence())!,expected=applyScoreCommand(control,normal.command).score
    if(process.env.DDIRORI_EMPTY_LONG_QA_DIR){
      const {mkdirSync,writeFileSync}=await import('node:fs'),{join}=await import('node:path'),dir=join(process.env.DDIRORI_EMPTY_LONG_QA_DIR,kind)
      mkdirSync(dir,{recursive:true});writeFileSync(join(dir,'source.chromatics'),encodeNativeProject(createNativeProject(source)));writeFileSync(join(dir,'expected.mid'),serializeMidi(expected));writeFileSync(join(dir,'control-before-xml.chromatics'),encodeNativeProject(createNativeProject(expected)))
      writeFileSync(join(dir,'expected-target.json'),JSON.stringify({voiceId:state.target.voiceId,measureCount:expected.parts[0].staves[1].measures.length,measures:expected.parts[0].staves[1].measures.map(m=>({timing:m.timing,timeSignature:m.timeSignature,events:m.voices[voiceIndex].events.map(({id,...event})=>event)}))},null,2))
      writeFileSync(join(dir,'expected.musicxml'),serializeMusicXml(expected))
      if(kind==='short-multi-existing'){
        const project=createNativeProject(source)
        project.partLayouts=[{partId:source.parts[0].id,layout:{systemBreakBeforeMeasureIds:[]}}]
        writeFileSync(join(dir,'source-independent.chromatics'),encodeNativeProject(project))
        writeFileSync(join(dir,'expected-part.mid'),serializeMidi({...expected,parts:[expected.parts[0]]}))
      }

    }
    const input=buildSequentialInput(source,state,'C',idSequence())
    expect(input).toBeDefined()
    const result=applyScoreCommand(source,input!.command)
    expect(result.score.parts.flatMap(p=>p.staves.map(s=>s.measures.length))).toEqual(Array(3).fill(kind==='short-meter'||kind==='short-multi'||kind==='short-multi-existing'?3:2))
    for(const part of result.score.parts)for(const staff of part.staves)for(const measure of staff.measures)expect(validateMeasureRhythm(measure).isExact).toBe(true)
    expect(serializeMidi(result.score)).toEqual(serializeMidi(expected));expect(serializeMidi(parseMusicXml(serializeMusicXml(result.score)))).toEqual(serializeMidi(expected))
    expect(applyScoreCommand(result.score,result.undo).score).toEqual(source);expect(lower.measures[0].voices[voiceIndex].events).toEqual([])
    if(kind==='odd'||kind==='short-multi'||kind==='short-multi-existing')expect(result.score.parts[0].staves[1].measures[0].voices[0]).toEqual(lower.measures[0].voices[0])
    if(kind==='short-multi-existing'){
      expect(result.score.layout).toEqual(source.layout)
      for(const [pi,part]of source.parts.entries())for(const [si,staff]of part.staves.entries())for(const [mi,measure]of staff.measures.entries()){
        const after=result.score.parts[pi].staves[si].measures[mi]
        if(pi===0&&si===1)expect(after.voices[0]).toEqual(measure.voices[0])
        else expect(after).toEqual(measure)
      }
    }


  })
  it.each(['tie','tuplet'] as const)('[note-input.boundary-exchange] preserves ensemble %s input across append and XML/native exchange',async kind=>{
    const {measureDynamicsFixture}=await import('../../../testing/measure-dynamics-fixture')
    const {serializeMusicXml,parseMusicXml}=await import('../../../musicxml'),{serializeMidi}=await import('../midi/serialize-midi'),{createNativeProject,encodeNativeProject,decodeNativeProject}=await import('../../../project/schema')
    const {source}=measureDynamicsFixture();source.title=`Generated boundary ${kind}`
    const measure=source.parts[0].staves[1].measures[3],voice=measure.voices[0]
    if(kind==='tuplet')voice.events.splice(1,1,
      createRest({id:'lower-bar-4-b',position:{tick:2*quarter},duration:createDuration('quarter')}),
      createRest({id:'lower-bar-4-c',position:{tick:3*quarter},duration:createDuration('quarter')}))
    const selected=voice.events.at(-1)!
    const state=createNoteInputState({target:{partId:source.parts[0].id,staffId:source.parts[0].staves[1].id,measureId:measure.id,voiceId:voice.id},tick:selected.position.tick,duration:createDuration(kind==='tie'?'whole':'eighth'),mode:'note',lastPitch:selected.type==='note'?selected.pitch:undefined})
    const ids=idSequence(),input=kind==='tie'?buildSequentialInput(source,state,'C',ids)!:(()=>{
      const first=buildSequentialInput(source,beginTupletInput(state,'boundary-tuplet')!,'C',ids)!
      const second=buildSequentialInput(source,first.nextState,'D',ids)!
      expect(first.pending&&second.pending).toBe(true)
      return buildSequentialInput(source,second.nextState,'E',ids)!
    })()
    const result=applyScoreCommand(source,input.command),lower=result.score.parts[0].staves[1].measures
    expect(result.score.parts.flatMap(p=>p.staves.map(s=>s.measures.length))).toEqual([5,5,5])
    for(const part of result.score.parts)for(const staff of part.staves)for(const bar of staff.measures)expect(validateMeasureRhythm(bar).isExact).toBe(true)
    if(kind==='tie'){
      expect(lower[3].voices[0].events[1]).toMatchObject({type:'note',ties:{start:true},duration:createDuration('half')})
      expect(lower[4].voices[0].events[0]).toMatchObject({type:'note',ties:{stop:true},duration:createDuration('half')})
    }else{
      const group=lower[3].voices[0].tuplets![0]
      expect(group.eventIds).toEqual(lower[3].voices[0].events.filter(e=>e.duration.tuplet).map(e=>e.id));expect(group).toMatchObject({actualNotes:3,normalNotes:2})
    }
    expect(result.score.slurs).toEqual(source.slurs);expect(result.score.hairpins).toEqual(source.hairpins)
    expect(applyScoreCommand(result.score,result.undo).score).toEqual(source)
    expect(decodeNativeProject(encodeNativeProject(createNativeProject(result.score))).score).toEqual(result.score)
    const xml=serializeMusicXml(result.score),midi=serializeMidi(result.score)
    expect(serializeMidi(parseMusicXml(xml))).toEqual(midi)
    if(process.env.DDIRORI_BOUNDARY_INPUT_QA_DIR){
      const {mkdirSync,writeFileSync}=await import('node:fs'),{join}=await import('node:path'),dir=join(process.env.DDIRORI_BOUNDARY_INPUT_QA_DIR,kind)
      mkdirSync(dir,{recursive:true});writeFileSync(join(dir,'source.chromatics'),encodeNativeProject(createNativeProject(source)));writeFileSync(join(dir,'expected.chromatics'),encodeNativeProject(createNativeProject(result.score)));writeFileSync(join(dir,'expected.musicxml'),xml);writeFileSync(join(dir,'expected.mid'),midi)
      writeFileSync(join(dir,'expected-part.mid'),serializeMidi({...result.score,parts:[result.score.parts[0]]}))
    }
  })
  it.each([1,2])('[note-input.empty-append] preserves empty peers and all new-bar voices when entering voice %i',number=>{
    const score=createScore(),measure=score.parts[0].staves[0].measures[0]
    measure.voices[0].events=[];measure.voices.push(createVoice({id:'voice-2',events:[]}))
    const input=buildSequentialInput(score,createNoteInputState({target:{...target,voiceId:`voice-${number}`},tick:0,duration:createDuration('whole'),mode:'note'}),'C',idSequence())!
    const result=applyScoreCommand(score,input.command),measures=result.score.parts[0].staves[0].measures
    expect(measures[0].voices[2-number].events).toEqual([])
    expect(measures[0].voices[number-1].events).toHaveLength(1)
    expect(measures[1].voices.map(v=>v.id)).toEqual(['voice-1','voice-2'])
    expect(validateMeasureRhythm(measures[1]).isExact).toBe(true)
    expect(input.nextState.target.voiceId).toBe(`voice-${number}`)
    expect(applyScoreCommand(result.score,result.undo).score).toEqual(score)
  })
  it.each(['note','rest'] as const)('[note-input.ensemble-append] keeps aligned staves and parts aligned after final-bar %s entry',mode=>{
    const score=createScore(),first=score.parts[0].staves[0],lower=structuredClone(first)
    lower.id='lower';lower.measures[0].id='lower-bar';lower.measures[0].clef={sign:'F',line:4};lower.measures[0].transposition={diatonic:-1,chromatic:-2}
    lower.measures[0].voices[0].events[0].id='lower-rest';lower.measures[0].voices.push(createVoice({id:'voice-2',events:[createRest({id:'lower-voice2',duration:createDuration('whole')})]}));score.parts[0].staves.push(lower)
    const other=structuredClone(score.parts[0]);other.id='other';other.staves=[structuredClone(first)];other.staves[0].id='other-staff';other.staves[0].measures[0].id='other-bar';other.staves[0].measures[0].voices[0].events[0].id='other-rest';score.parts.push(other)
    const state=createNoteInputState({target:{...target,staffId:'lower',measureId:'lower-bar',voiceId:'voice-2'},tick:0,duration:createDuration('whole'),mode})
    const input=buildSequentialInput(score,state,mode==='note'?'C':undefined,idSequence())!,result=applyScoreCommand(score,input.command)
    expect(result.score.parts.flatMap(p=>p.staves.map(s=>s.measures.length))).toEqual([2,2,2])
    for(const [pi,part]of result.score.parts.entries())for(const [si,staff]of part.staves.entries()){
      const previous=score.parts[pi].staves[si].measures[0],next=staff.measures[1]
      expect(next).toMatchObject({number:2,clef:previous.clef,keySignature:previous.keySignature,timeSignature:previous.timeSignature})
      expect(next.transposition).toEqual(previous.transposition);expect(next.voices.map(v=>v.id)).toEqual(previous.voices.map(v=>v.id));expect(validateMeasureRhythm(next).isExact).toBe(true)
    }
    expect(input.nextState.target).toMatchObject({partId:'part-1',staffId:'lower',voiceId:'voice-2',measureId:result.score.parts[0].staves[1].measures[1].id})
    expect(applyScoreCommand(result.score,result.undo).score).toEqual(score)
  })
  it('[note-input.empty-peer] fills only the requested voice when both voices are authored empty',async()=>{
    const score=twoMeasureScore(),measure=score.parts[0].staves[0].measures[0]
    measure.voices[0].events=[];measure.voices.push(createVoice({id:'voice-2',events:[]}))
    if(process.env.DDIRORI_EMPTY_MULTIVOICE_QA_DIR){
      const {mkdirSync,writeFileSync}=await import('node:fs'),{join}=await import('node:path'),{createNativeProject,encodeNativeProject}=await import('../../../project/schema')
      const dir=process.env.DDIRORI_EMPTY_MULTIVOICE_QA_DIR;mkdirSync(dir,{recursive:true});writeFileSync(join(dir,'source.chromatics'),encodeNativeProject(createNativeProject(score)))
    }
    const ids=idSequence(),state=createNoteInputState({target,tick:0,duration:createDuration('whole'),mode:'note'})
    const first=buildSequentialInput(score,state,'C',ids)
    expect(first).toBeDefined()
    const firstResult=applyScoreCommand(score,first!.command),firstMeasure=firstResult.score.parts[0].staves[0].measures[0]
    expect(firstMeasure.voices[1]).toEqual(measure.voices[1]);expect(firstMeasure.voices[0].events).toHaveLength(1)
    expect(validateMeasureRhythm(firstMeasure).isExact).toBe(false)
    expect(applyScoreCommand(firstResult.score,firstResult.undo).score).toEqual(score)
    const second=buildSequentialInput(firstResult.score,{...state,target:{...target,voiceId:'voice-2'},mode:'rest'},undefined,ids)!
    const final=applyScoreCommand(firstResult.score,second.command)
    expect(validateMeasureRhythm(final.score.parts[0].staves[0].measures[0]).isExact).toBe(true)
    expect(final.score.parts[0].staves[0].measures[0].voices[0]).toEqual(firstMeasure.voices[0])
    expect(applyScoreCommand(final.score,final.undo).score).toEqual(firstResult.score)
    expect(measure.voices.every(v=>v.events.length===0)).toBe(true)
  })
  it.each(['note','rest'] as const)('[note-input.empty-voice] enters %s and restores the authored empty voice in one undo',mode=>{
    const score=twoMeasureScore();score.parts[0].staves[0].measures[0].voices[0].events=[]
    const before=structuredClone(score),state=createNoteInputState({target,tick:0,duration:createDuration('whole'),mode})
    const input=buildSequentialInput(score,state,mode==='note'?'C':undefined,idSequence())
    expect(input).toBeDefined()
    const result=applyScoreCommand(score,input!.command)
    expect(result.score.parts[0].staves[0].measures[0].voices[0].events).toEqual([expect.objectContaining({type:mode,duration:createDuration('whole'),position:{tick:0}})])
    expect(input!.nextState.target.measureId).toBe('measure-2')
    expect(applyScoreCommand(result.score,result.undo).score).toEqual(before)
    expect(score).toEqual(before)
  })

  it('[note-input.empty-voice] uses existing remainder rests and continues into them',()=>{
    const score=twoMeasureScore();score.parts[0].staves[0].measures[0].voices[0].events=[]
    const state=createNoteInputState({target,tick:0,duration:createDuration('quarter'),mode:'note'}),ids=idSequence()
    const input=buildSequentialInput(score,state,'D',ids)!
    expect(input).toBeDefined()
    const result=applyScoreCommand(score,input.command)
    expect(validateMeasureRhythm(result.score.parts[0].staves[0].measures[0]).isExact).toBe(true)
    expect(input.nextState.tick).toBe(quarter)
    expect(buildSequentialInput(result.score,input.nextState,'E',ids)).toBeDefined()
    expect(applyScoreCommand(result.score,result.undo).score).toEqual(score)
  })

  it('[note-input.empty-voice] preserves last-bar continuation and its exact compound inverse',()=>{
    const score=createScore();score.parts[0].staves[0].measures[0].voices[0].events=[]
    const input=buildSequentialInput(score,createNoteInputState({target,tick:0,duration:createDuration('whole'),mode:'note'}),'G',idSequence())!
    const result=applyScoreCommand(score,input.command)
    expect(result.score.parts[0].staves[0].measures).toHaveLength(2)
    expect(input.nextState.target.measureId).toBe(result.score.parts[0].staves[0].measures[1].id)
    expect(applyScoreCommand(result.score,result.undo).score).toEqual(score)
  })

  it('[note-input.empty-voice] respects pickup capacity and preserves sibling voices',()=>{
    const score=twoMeasureScore(),measure=score.parts[0].staves[0].measures[0]
    measure.timing={type:'pickup',durationTicks:quarter};measure.voices[0].events=[]
    measure.voices.push(createVoice({id:'voice-2',events:[createRest({id:'sibling-rest',duration:createDuration('quarter')})]}))
    const input=buildSequentialInput(score,createNoteInputState({target,tick:0,duration:createDuration('quarter'),mode:'note'}),'D',idSequence())!
    const result=applyScoreCommand(score,input.command)
    expect(validateMeasureRhythm(result.score.parts[0].staves[0].measures[0]).isExact).toBe(true)
    expect(result.score.parts[0].staves[0].measures[0].voices[1]).toEqual(measure.voices[1])
    expect(applyScoreCommand(result.score,result.undo).score).toEqual(score)
  })

  it('[note-input.empty-voice] rejects nonzero gaps, missing pitches and overlong rests before allocating IDs',()=>{
    const score=twoMeasureScore();score.parts[0].staves[0].measures[0].voices[0].events=[]
    const state=createNoteInputState({target,tick:quarter,duration:createDuration('quarter'),mode:'note'}),ids=()=>{throw Error('Rejected entry must not allocate an ID')}
    expect(buildSequentialInput(score,state,'C',ids)).toBeUndefined()
    expect(buildSequentialInput(score,{...state,tick:0},undefined,ids)).toBeUndefined()
    expect(buildSequentialInput(score,{...state,tick:0,mode:'rest',duration:createDuration('whole',1)},undefined,ids)).toBeUndefined()
  })
  it.each([
    { reference: { step: 'B' as const, octave: 9 }, next: 'C' as const },
    { reference: { step: 'C' as const, octave: -1 }, next: 'B' as const }
  ])('[note-input.persistable-range] rejects $next beyond $reference without changing the score or caret', ({reference, next}) => {
    const score = createScore()
    const state = createNoteInputState({target,tick:0,duration:createDuration('quarter'),mode:'note',lastPitch:reference})
    const original = structuredClone({score,state})
    expect(buildSequentialInput(score,state,next,idSequence())).toBeUndefined()
    expect({score,state}).toEqual(original)
  })
  it('[note-input.persistable-range] rejects an out-of-range pending tuplet member before preview or commit', () => {
    const score = createScore()
    const state = beginTupletInput(createNoteInputState({target,tick:0,duration:createDuration('eighth'),mode:'note',lastPitch:{step:'B',octave:9}}),'limit')!
    const original = structuredClone({score,state})
    expect(buildSequentialInput(score,state,'C',idSequence())).toBeUndefined()
    expect({score,state}).toEqual(original)
  })

  it.each([3, 5])('checks inherited accidentals before staging or committing a %i-note group', count => {
    const score = createScore()
    const state = beginTupletInput(createNoteInputState({
      target, tick: 0, duration: createDuration('eighth'), mode: 'note',
      lastPitch: { step: 'F', octave: 9 }
    }), 'upper', count, count === 3 ? 2 : 4)!
    const ids = idSequence()
    const first = buildSequentialInput(score, { ...state, accidental: 1 }, 'F', ids)!
    const second = buildSequentialInput(score, first.nextState, 'F', ids)!
    const before = structuredClone({ score, second })

    // Both Fs sound sharp. C♭10 would be closer than C♭9, but cannot be saved.
    expect(buildSequentialInput(score, { ...second.nextState, accidental: -1 }, 'C', ids)).toBeUndefined()
    expect({ score, second }).toEqual(before)
    const retry = buildSequentialInput(score, { ...second.nextState, accidental: 0 }, 'F', ids)!
    const result = retry.pending
      ? createTupletInputPreviewScore(score, retry.nextState)
      : applyScoreCommand(score, retry.command).score
    expect(readEvents(result).slice(0, 3)).toMatchObject([1, 1, 0].map(alter => ({
      type: 'note', pitch: { step: 'F', octave: 9, alter }
    })))
  })

  it('accepts C♭9 after two staged F naturals in G major', () => {
    const score = scoreWithEvents([createFullMeasureRest({ id: 'span' })], 1)
    const state = beginTupletInput(createNoteInputState({
      target, tick: 0, duration: createDuration('eighth'), mode: 'note',
      lastPitch: { step: 'F', octave: 9, alter: 1 }
    }), 'natural')!
    const ids = idSequence()
    const first = buildSequentialInput(score, { ...state, accidental: 0 }, 'F', ids)!
    const second = buildSequentialInput(score, first.nextState, 'F', ids)!
    const third = buildSequentialInput(score, { ...second.nextState, accidental: -1 }, 'C', ids)

    expect(third?.nextState.lastPitch).toEqual({ step: 'C', octave: 9, alter: -1 })
    const result = applyScoreCommand(score, third!.command)
    expect(applyScoreCommand(result.score, result.undo).score).toEqual(score)
  })

  it.each(['whole', 'half', 'quarter', 'eighth', '16th'] as const)(
    '[note-input.enter-selected-duration] accepts %s duration for sequential input',
    (value) => {
      const score = createScore()
      const state = createNoteInputState({
        target,
        tick: 0,
        duration: createDuration(value),
        mode: 'note'
      })

      const input = buildSequentialInput(score, state, 'C', idSequence())
      const result = applyScoreCommand(score, input!.command)

      expect(readEvents(result.score)[0]).toMatchObject({
        type: 'note',
        duration: { value },
        pitch: { step: 'C' }
      })
      expect(
        validateMeasureRhythm(
          result.score.parts[0].staves[0].measures[0]
        ).isExact
      ).toBe(true)
    }
  )

  it('[note-input.advance-cursor] advances by the selected duration after note and rest input', () => {
    const score = createScore()
    const noteState = createNoteInputState({
      target,
      tick: 0,
      duration: createDuration('quarter'),
      mode: 'note'
    })
    const noteInput = buildSequentialInput(
      score,
      noteState,
      'C',
      idSequence()
    )
    const noteResult = applyScoreCommand(score, noteInput!.command)

    expect(noteInput!.nextState.tick).toBe(quarter)
    expect(readEvents(noteResult.score)[0]).toMatchObject({
      type: 'note',
      pitch: {
        step: 'C'
      }
    })

    const restState = {
      ...noteInput!.nextState,
      duration: createDuration('eighth'),
      mode: 'rest' as const
    }
    const restInput = buildSequentialInput(
      noteResult.score,
      restState,
      undefined,
      idSequence()
    )

    expect(restInput!.nextState.tick).toBe(quarter + quarter / 2)
  })

  it('advances note and rest input by double-dotted durations', () => {
    const score = createScore()
    const duration = createDuration('eighth', 2)
    const noteState = createNoteInputState({
      target,
      tick: 0,
      duration,
      mode: 'note'
    })
    const noteInput = buildSequentialInput(
      score,
      noteState,
      'C',
      idSequence()
    )
    const noteResult = applyScoreCommand(score, noteInput!.command)

    expect(noteInput!.nextState.tick).toBe(quarter * 0.875)
    expect(readEvents(noteResult.score)[0]).toMatchObject({
      type: 'note',
      duration: { value: 'eighth', dots: 2 }
    })

    const restState = {
      ...noteInput!.nextState,
      mode: 'rest' as const
    }
    const restInput = buildSequentialInput(
      noteResult.score,
      restState,
      undefined,
      idSequence()
    )

    expect(restInput!.nextState.tick).toBe(quarter * 1.75)
  })

  it('moves to the next existing measure at a barline', () => {
    const score = twoMeasureScore()
    const state = createNoteInputState({
      target,
      tick: quarter * 3,
      duration: createDuration('quarter'),
      mode: 'note'
    })
    const input = buildSequentialInput(score, state, 'G', idSequence())

    expect(input!.nextState).toMatchObject({
      target: {
        measureId: 'measure-2'
      },
      tick: 0
    })
    expect(input!.command.type).toBe('voice-events.replace')
  })

  it.each(['note', 'triplet'])('checks the destination accidental context at a barline for %s input', kind => {
    const score = twoMeasureScore()
    const measures = score.parts[0].staves[0].measures
    measures[0].voices[0].events = [
      createNote({ id: 'flat', pitch: { step: 'C', octave: 9, alter: -1 }, duration: createDuration('half') }),
      createNote({
        id: 'sharp', position: createTimePosition(2 * quarter),
        pitch: { step: 'F', octave: 9, alter: 1 }, duration: createDuration('half')
      })
    ]
    const state = createNoteInputState({
      target, tick: 4 * quarter, duration: createDuration('eighth'), mode: 'note'
    })
    const start = kind === 'triplet' ? beginTupletInput(state, 'across')! : state

    // Carrying C♭9 into the next bar would incorrectly favour C10 over C♭9.
    const entry = buildSequentialInput(score, start, 'C', idSequence())!
    const result = entry.pending
      ? createTupletInputPreviewScore(score, entry.nextState)
      : applyScoreCommand(score, entry.command).score
    expect(result.parts[0].staves[0].measures[1].voices[0].events[0]).toMatchObject({
      type: 'note', position: { tick: 0 }, pitch: { step: 'C', octave: 9, alter: 0 }
    })
    expect(result.parts[0].staves[0].measures[0]).toEqual(measures[0])
  })

  it('returns the edited address when an input begins at the previous barline', () => {
    const original = twoMeasureScore()
    const measures = original.parts[0].staves[0].measures
    for (const measure of measures) {
      measure.voices.push(createVoice({ id: 'voice-2',
        events: [createFullMeasureRest({ id: measure.id + '-lower' })] }))
    }
    const state = createNoteInputState({
      target: { ...target, voiceId: 'voice-2' },
      tick: 4 * quarter,
      duration: createDuration('whole'),
      mode: 'note'
    })
    const input = buildSequentialInput(original, state, 'G', (kind) => 'qa-next-' + kind)!
    expect(input).toMatchObject({
      eventId: 'measure-2-lower',
      eventAddress: { ...target, measureId: 'measure-2', voiceId: 'voice-2' },
      nextState: { target: { measureId: 'qa-next-measure', voiceId: 'voice-2' }, tick: 0 }
    })
    const edited = applyScoreCommand(original, input.command)
    expect(edited.score.parts[0].staves[0].measures[1].voices[0]).toEqual(measures[1].voices[0])
    expect(applyScoreCommand(edited.score, edited.undo).score).toEqual(original)
  })

  it.each([
    [3, 'quarter', false],
    [4, 'quarter', true],
    [3, 'half', true]
  ] as const)('keeps voice 2 when the next measure lacks it (beat %i, %s)', (beat, value, entersNext) => {
    const original = twoMeasureScore()
    const measures = original.parts[0].staves[0].measures
    measures[0].voices.push(createVoice({ id: 'voice-2', events: [
      createRest({ id: 'lower-open', duration: createDuration('half', 1) }),
      createRest({ id: 'lower-tail', position: createTimePosition(3 * quarter), duration: createDuration('quarter') })
    ] }))
    measures[1].voices[0].events = [createNote({
      id: 'protected-lead', pitch: { step: 'E', octave: 4 }, duration: createDuration('whole')
    })]
    const state = createNoteInputState({
      target: { ...target, voiceId: 'voice-2' },
      tick: beat * quarter,
      duration: createDuration(value),
      mode: 'note'
    })
    let serial = 0
    const input = buildSequentialInput(original, state, 'G', kind => 'barline-' + kind + ++serial)!
    expect(input.nextState.target).toMatchObject({ measureId: 'measure-2', voiceId: 'voice-2' })
    const edited = applyScoreCommand(original, input.command)
    const [first, next] = edited.score.parts[0].staves[0].measures
    expect(next.voices[0]).toEqual(measures[1].voices[0])
    expect(first.voices.find(voice => voice.id === 'voice-2')!.events.at(-1)?.type).toBe(beat === 3 ? 'note' : 'rest')
    expect(next.voices.find(voice => voice.id === 'voice-2')!.events[0].type).toBe(entersNext ? 'note' : 'rest')
    if (value === 'half') {
      expect(first.voices[1].events.at(-1)).toHaveProperty('ties.start', true)
      expect(next.voices[1].events[0]).toHaveProperty('ties.stop', true)
    }
    expect(applyScoreCommand(edited.score, edited.undo).score).toEqual(original)
  })

  it('creates a new inherited measure at the end of the score', () => {
    const score = createScore()
    const state = createNoteInputState({
      target,
      tick: 0,
      duration: createDuration('whole'),
      mode: 'note'
    })
    const input = buildSequentialInput(score, state, 'C', idSequence())
    const result = applyScoreCommand(score, input!.command)
    const measures = result.score.parts[0].staves[0].measures

    expect(input!.command.type).toBe('score.batch')
    expect(measures).toHaveLength(2)
    expect(measures[1]).toMatchObject({
      id: 'measure-2',
      number: 2,
      clef: measures[0].clef,
      keySignature: measures[0].keySignature,
      timeSignature: measures[0].timeSignature
    })
    expect(validateMeasureRhythm(measures[1]).isExact).toBe(true)
    expect(input!.nextState).toMatchObject({
      target: {
        measureId: 'measure-2'
      },
      tick: 0
    })

    const undone = applyScoreCommand(result.score, result.undo)
    expect(undone.score).toEqual(score)
    expect(applyScoreCommand(undone.score, undone.undo).score).toEqual(
      result.score
    )
  })

  it('[note-input.split-across-existing-measure] splits note input across a measure boundary and ties the segments', () => {
    const score = twoMeasureScore()
    const state = createNoteInputState({
      target,
      tick: quarter * 3,
      duration: createDuration('half'),
      mode: 'note'
    })

    const input = buildSequentialInput(score, state, 'C', idSequence())
    const result = applyScoreCommand(score, input!.command)
    const measures = result.score.parts[0].staves[0].measures

    expect(input!.command.type).toBe('score.batch')
    expect(measures[0].voices[0].events[3]).toMatchObject({
      type: 'note',
      duration: { value: 'quarter' },
      pitch: { step: 'C' },
      ties: { start: true }
    })
    expect(measures[1].voices[0].events[0]).toMatchObject({
      type: 'note',
      position: { tick: 0 },
      duration: { value: 'quarter' },
      pitch: { step: 'C' },
      ties: { stop: true }
    })
    expect(validateMeasureRhythm(measures[0]).isExact).toBe(true)
    expect(validateMeasureRhythm(measures[1]).isExact).toBe(true)
    expect(input!.nextState).toMatchObject({
      target: { measureId: 'measure-2' },
      tick: quarter
    })
    expect(applyScoreCommand(result.score, result.undo).score).toEqual(score)
  })

  it('keeps rests from crossing a measure boundary', () => {
    const score = twoMeasureScore()
    const state = createNoteInputState({
      target,
      tick: quarter * 3,
      duration: createDuration('half'),
      mode: 'rest'
    })

    expect(
      buildSequentialInput(score, state, undefined, idSequence())
    ).toBeUndefined()
  })

  it('[note-input.split-into-inherited-measure] creates an inherited measure for a tied overflow segment', () => {
    const score = scoreWithEvents(quarterRests(0), 2)
    const state = createNoteInputState({
      target,
      tick: quarter * 3,
      duration: createDuration('whole'),
      mode: 'note'
    })
    const input = buildSequentialInput(score, state, 'C', idSequence())
    const result = applyScoreCommand(score, input!.command)
    const measures = result.score.parts[0].staves[0].measures

    expect(measures).toHaveLength(2)
    expect(measures[1]).toMatchObject({
      keySignature: measures[0].keySignature,
      timeSignature: measures[0].timeSignature
    })
    expect(measures[0].voices[0].events[3]).toMatchObject({
      type: 'note',
      duration: { value: 'quarter' },
      pitch: { step: 'C' },
      ties: { start: true }
    })
    expect(measures[1].voices[0].events[0]).toMatchObject({
      type: 'note',
      duration: { value: 'half', dots: 1 },
      pitch: { step: 'C' },
      ties: { stop: true }
    })
    expect(input!.nextState).toMatchObject({
      target: { measureId: 'measure-2' },
      tick: quarter * 3
    })
    expect(validateMeasureRhythm(measures[0]).isExact).toBe(true)
    expect(validateMeasureRhythm(measures[1]).isExact).toBe(true)
    expect(applyScoreCommand(result.score, result.undo).score).toEqual(score)
  })

  it.each([
    { fifths: -2, from: 'B', step: 'E', accidental: undefined, octave: 5, alter: -1 },
    { fifths: 1, from: 'F', step: 'C', accidental: -1, octave: 5, alter: -1 },
    // F♯3 and F♯4 are equidistant from C4. Keep the octave chosen for F.
    { fifths: 1, from: 'C', step: 'F', accidental: undefined, octave: 4, alter: 1 }
  ] as const)('chooses the nearest sounding octave from $from to $step', ({
    fifths, from, step, accidental, octave, alter
  }) => {
    const score = scoreWithEvents([
      createNote({ id: 'previous', pitch: { step: from, octave: 4 } }),
      ...quarterRests(1)
    ], fifths)
    const state = createNoteInputState({
      target, tick: quarter, duration: createDuration('quarter'), mode: 'note', accidental
    })
    const input = buildSequentialInput(score, state, step, idSequence())!
    const result = applyScoreCommand(score, input.command)
    const pitch = { step, octave, alter }

    expect(readEvents(result.score)[1]).toMatchObject({ type: 'note', pitch })
    expect(input.nextState.lastPitch).toEqual(pitch)
    expect(applyScoreCommand(result.score, result.undo).score).toEqual(score)
  })

  it('checks accidental memory separately for each candidate octave', () => {
    const score = scoreWithEvents([
      createNote({ id: 'flat', pitch: { step: 'E', octave: 4, alter: -1 } }),
      createNote({
        id: 'reference', position: createTimePosition(quarter),
        pitch: { step: 'B', octave: 4, alter: -1 }
      }),
      ...quarterRests(2)
    ])
    const state = createNoteInputState({
      target, tick: 2 * quarter, duration: createDuration('quarter'), mode: 'note'
    })
    const input = buildSequentialInput(score, state, 'E', idSequence())!

    // E♭4 is seven semitones away. The flat on E4 does not apply to E5.
    expect(input.nextState.lastPitch).toEqual({ step: 'E', octave: 5, alter: 0 })
  })

  it('chooses the nearest octave from the preceding note', () => {
    const score = scoreWithEvents([
      createNote({
        id: 'note-b4',
        position: createTimePosition(0),
        pitch: { step: 'B', octave: 4 }
      }),
      ...quarterRests(1)
    ])
    const state = createNoteInputState({
      target,
      tick: quarter,
      duration: createDuration('quarter'),
      mode: 'note'
    })
    const input = buildSequentialInput(score, state, 'C', idSequence())
    const result = applyScoreCommand(score, input!.command)

    expect(readEvents(result.score)[1]).toMatchObject({
      type: 'note',
      pitch: {
        step: 'C',
        octave: 5,
        alter: 0
      }
    })
  })

  it('chooses the nearest octave from the last input pitch before the cursor fallback', () => {
    const score = scoreWithEvents([
      createNote({
        id: 'note-c4',
        position: createTimePosition(0),
        pitch: { step: 'C', octave: 4 }
      }),
      ...quarterRests(1)
    ])
    const state = createNoteInputState({
      target,
      tick: quarter,
      duration: createDuration('quarter'),
      mode: 'note',
      lastPitch: { step: 'B', octave: 4, alter: 0 }
    })
    const input = buildSequentialInput(score, state, 'C', idSequence())
    const result = applyScoreCommand(score, input!.command)

    expect(readEvents(result.score)[1]).toMatchObject({
      type: 'note',
      pitch: {
        step: 'C',
        octave: 5,
        alter: 0
      }
    })
    expect(input!.nextState.lastPitch).toMatchObject({
      step: 'C',
      octave: 5,
      alter: 0
    })
  })

  it('preserves the last input pitch through rest entry', () => {
    const score = scoreWithEvents([
      createNote({
        id: 'note-c4',
        position: createTimePosition(0),
        pitch: { step: 'C', octave: 4 }
      }),
      ...quarterRests(1)
    ])
    const restInput = buildSequentialInput(
      score,
      createNoteInputState({
        target,
        tick: quarter,
        duration: createDuration('quarter'),
        mode: 'rest',
        lastPitch: { step: 'B', octave: 4, alter: 0 }
      }),
      undefined,
      idSequence()
    )!
    const restResult = applyScoreCommand(score, restInput.command)
    const noteInput = buildSequentialInput(
      restResult.score,
      {
        ...restInput.nextState,
        mode: 'note'
      },
      'C',
      idSequence()
    )!
    const noteResult = applyScoreCommand(restResult.score, noteInput.command)

    expect(readEvents(noteResult.score)[2]).toMatchObject({
      type: 'note',
      pitch: {
        step: 'C',
        octave: 5,
        alter: 0
      }
    })
  })

  it('note-input.accidental-measure-context uses key signatures and same-measure accidental context', () => {
    const score = scoreWithEvents(quarterRests(0), 1)
    const firstState = createNoteInputState({
      target,
      tick: 0,
      duration: createDuration('quarter'),
      mode: 'note',
      accidental: 0
    })
    const firstInput = buildSequentialInput(score, firstState, 'F', idSequence())
    const firstResult = applyScoreCommand(score, firstInput!.command)
    const secondInput = buildSequentialInput(
      firstResult.score,
      firstInput!.nextState,
      'F',
      idSequence()
    )
    const secondResult = applyScoreCommand(firstResult.score, secondInput!.command)

    expect(firstInput!.nextState.accidental).toBeUndefined()
    expect(readEvents(secondResult.score).slice(0, 2)).toMatchObject([
      { type: 'note', pitch: { step: 'F', alter: 0 } },
      { type: 'note', pitch: { step: 'F', alter: 0 } }
    ])
  })

  it('note-input.accidental-measure-context resets accidental context at the next measure', () => {
    const score = twoMeasureScore(1)
    const state = createNoteInputState({
      target,
      tick: quarter * 3,
      duration: createDuration('quarter'),
      mode: 'note',
      accidental: 0
    })
    const firstInput = buildSequentialInput(score, state, 'F', idSequence())
    const firstResult = applyScoreCommand(score, firstInput!.command)
    const secondInput = buildSequentialInput(
      firstResult.score,
      firstInput!.nextState,
      'F',
      idSequence()
    )
    const secondResult = applyScoreCommand(firstResult.score, secondInput!.command)
    const measures = secondResult.score.parts[0].staves[0].measures

    expect(measures[0].voices[0].events[3]).toMatchObject({
      type: 'note',
      pitch: { step: 'F', alter: 0 }
    })
    expect(measures[1].voices[0].events[0]).toMatchObject({
      type: 'note',
      pitch: { step: 'F', alter: 1 }
    })
  })

  it('tuplets.input-at-cursor buffers and commits a mixed eighth-note triplet as one command', () => {
    const score = createScore()
    const tripletState = beginTupletInput(
      createNoteInputState({
        target,
        tick: 0,
        duration: createDuration('eighth'),
        mode: 'note'
      }),
      'tuplet-1'
    )!
    const first = buildSequentialInput(
      score,
      tripletState,
      'C',
      idSequence()
    )!
    const second = buildSequentialInput(
      score,
      { ...first.nextState, mode: 'rest' },
      undefined,
      idSequence()
    )!
    const third = buildSequentialInput(
      score,
      { ...second.nextState, mode: 'note' },
      'E',
      idSequence()
    )!
    const result = applyScoreCommand(score, third.command)
    const voice = result.score.parts[0].staves[0].measures[0].voices[0]

    expect(first.pending).toBe(true)
    expect(second.pending).toBe(true)
    expect(third.pending).toBeUndefined()
    expect(third.command.type).toBe('voice-content.replace')
    expect(voice.events.slice(0, 3)).toMatchObject([
      {
        type: 'note',
        position: { tick: 0 },
        duration: {
          value: 'eighth',
          tuplet: { actualNotes: 3, normalNotes: 2 }
        }
      },
      {
        type: 'rest',
        position: { tick: quarter / 3 }
      },
      {
        type: 'note',
        position: { tick: (quarter * 2) / 3 }
      }
    ])
    expect(voice.tuplets).toEqual([
      {
        id: 'tuplet-1',
        eventIds: voice.events.slice(0, 3).map((event) => event.id),
        actualNotes: 3,
        normalNotes: 2
      }
    ])
    expect(third.nextState).toMatchObject({
      tick: quarter,
      tupletInput: undefined,
      duration: {
        value: 'eighth',
        dots: 0
      }
    })
    expect(third.nextState.duration.tuplet).toBeUndefined()
    expect(
      validateMeasureRhythm(
        result.score.parts[0].staves[0].measures[0]
      ).isExact
    ).toBe(true)
    expect(applyScoreCommand(result.score, result.undo).score).toEqual(score)
  })

  it('starts buffered tuplet input at the end of the final measure', () => {
    const score = createScore()
    const tripletState = beginTupletInput(
      createNoteInputState({
        target,
        tick: quarter * 4,
        duration: createDuration('eighth'),
        mode: 'note'
      }),
      'tuplet-after-end'
    )!
    const first = buildSequentialInput(
      score,
      tripletState,
      'C',
      idSequence()
    )!
    const firstResult = applyScoreCommand(score, first.command)

    expect(first.pending).toBe(true)
    expect(first.nextState).toMatchObject({
      target: {
        measureId: 'measure-2'
      },
      tick: 0,
      tupletInput: {
        members: [
          {
            mode: 'note',
            step: 'C'
          }
        ]
      }
    })
    expect(firstResult.score.parts[0].staves[0].measures).toHaveLength(2)
  })

  it('cancels a buffered tuplet without changing the score', () => {
    const state = beginTupletInput(
      createNoteInputState({
        target,
        tick: 0,
        duration: createDuration('eighth'),
        mode: 'note'
      }),
      'tuplet-1'
    )!
    const pending = buildSequentialInput(
      createScore(),
      state,
      'C',
      idSequence()
    )!
    const cancelled = cancelTupletInput(pending.nextState)

    expect(cancelled.tupletInput).toBeUndefined()
    expect(cancelled.duration.tuplet).toBeUndefined()
    expect(cancelled.tick).toBe(0)
  })

  it('previews staged tuplet members before the group is committed', () => {
    const score = createScore()
    const tripletState = beginTupletInput(
      createNoteInputState({
        target,
        tick: 0,
        duration: createDuration('eighth'),
        mode: 'note'
      }),
      'tuplet-preview'
    )!
    const first = buildSequentialInput(
      score,
      tripletState,
      'C',
      idSequence()
    )!
    const second = buildSequentialInput(
      score,
      { ...first.nextState, mode: 'note' },
      'E',
      idSequence()
    )!
    const preview = createTupletInputPreviewScore(score, second.nextState)
    const previewVoice = preview.parts[0].staves[0].measures[0].voices[0]
    const originalVoice = score.parts[0].staves[0].measures[0].voices[0]

    expect(second.pending).toBe(true)
    expect(originalVoice.tuplets).toBeUndefined()
    expect(originalVoice.events).toHaveLength(1)
    expect(previewVoice.events.slice(0, 3)).toMatchObject([
      {
        id: 'preview-tuplet-preview-1',
        type: 'note',
        position: { tick: 0 },
        duration: {
          value: 'eighth',
          tuplet: { actualNotes: 3, normalNotes: 2 }
        }
      },
      {
        id: 'preview-tuplet-preview-2',
        type: 'note',
        position: { tick: quarter / 3 }
      },
      {
        id: 'preview-tuplet-preview-3',
        type: 'rest',
        position: { tick: (quarter * 2) / 3 }
      }
    ])
    expect(previewVoice.tuplets).toEqual([
      {
        id: 'preview-tuplet-preview',
        eventIds: [
          'preview-tuplet-preview-1',
          'preview-tuplet-preview-2',
          'preview-tuplet-preview-3'
        ],
        actualNotes: 3,
        normalNotes: 2
      }
    ])
    expect(
      validateMeasureRhythm(
        preview.parts[0].staves[0].measures[0]
      ).isExact
    ).toBe(true)
  })

  it('previews tuplet members from the last input pitch reference', () => {
    const score = createScore()
    const tripletState = beginTupletInput(
      createNoteInputState({
        target,
        tick: 0,
        duration: createDuration('eighth'),
        mode: 'note',
        lastPitch: { step: 'B', octave: 4, alter: 0 }
      }),
      'tuplet-preview-last-pitch'
    )!
    const first = buildSequentialInput(
      score,
      tripletState,
      'C',
      idSequence()
    )!
    const preview = createTupletInputPreviewScore(score, first.nextState)
    const previewVoice = preview.parts[0].staves[0].measures[0].voices[0]

    expect(previewVoice.events[0]).toMatchObject({
      id: 'preview-tuplet-preview-last-pitch-1',
      type: 'note',
      pitch: {
        step: 'C',
        octave: 5,
        alter: 0
      }
    })
  })

  it.each(['partial-rest', 'adjacent-rests'] as const)(
    'tuplet input keeps later notes at their authored beats in %s',
    (kind) => {
      const leadingRests = kind === 'partial-rest'
        ? [createRest({ id: 'selected-rest', duration: createDuration('half') })]
        : [
            createRest({ id: 'selected-rest', duration: createDuration('eighth') }),
            createRest({
              id: 'following-rest',
              position: createTimePosition(quarter / 2),
              duration: createDuration('quarter', 1)
            })
          ]
      const following = [
        createNote({
          id: 'later-f',
          position: createTimePosition(quarter * 2),
          duration: createDuration('quarter'),
          pitch: { step: 'F', octave: 4 }
        }),
        createNote({
          id: 'later-g',
          position: createTimePosition(quarter * 3),
          duration: createDuration('quarter'),
          pitch: { step: 'G', octave: 4 }
        })
      ]
      const score = scoreWithEvents([...leadingRests, ...following])
      const firstMeasure = score.parts[0].staves[0].measures[0]
      const otherVoice = createVoice({
        id: 'voice-2',
        events: [createFullMeasureRest({ id: 'other-rest' })]
      })
      firstMeasure.voices.push(otherVoice)
      const original = structuredClone(score)
      const state = beginTupletInput(
        createNoteInputState({ target, tick: 0, duration: createDuration('eighth'), mode: 'note' }),
        'triplet'
      )!
      const createId = idSequence()
      const first = buildSequentialInput(score, state, 'C', createId)!
      const second = buildSequentialInput(score, first.nextState, 'D', createId)!
      expect(first.pending && second.pending).toBe(true)
      const preview = createTupletInputPreviewScore(score, second.nextState)
      const previewVoice = preview.parts[0].staves[0].measures[0].voices[0]
      const commit = buildSequentialInput(score, second.nextState, 'E', createId)!
      const result = applyScoreCommand(score, commit.command)
      const changed = result.score.parts[0].staves[0].measures[0]

      for (const voice of [previewVoice, changed.voices[0]]) {
        expect(voice.events.map(event => event.position.tick)).toEqual([
          0, quarter / 3, (quarter * 2) / 3, quarter, quarter * 2, quarter * 3
        ])
        expect(voice.events[3]).toMatchObject({ type: 'rest', duration: createDuration('quarter') })
        expect(voice.events.slice(4)).toEqual(following)
        expect(validateVoiceTuplets(voice)).toEqual([])
      }

      expect(commit.nextState.tick).toBe(quarter)
      expect(changed.voices[1]).toEqual(otherVoice)
      expect(preview.parts[0].staves[0].measures[0].voices[1]).toEqual(otherVoice)
      expect(validateMeasureRhythm(changed).isExact).toBe(true)
      expect(score).toEqual(original)
      expect(createTupletInputPreviewScore(score, cancelTupletInput(first.nextState))).toEqual(original)
      const undone = applyScoreCommand(result.score, result.undo)
      expect(undone.score).toEqual(original)
      expect(applyScoreCommand(undone.score, undone.undo).score).toEqual(result.score)
    }
  )

  it.each(
    (['start', 'overlap', 'edge'] as const).flatMap(position =>
      (['fermata', 'breath', 'hairpin-start', 'hairpin-end'] as const).map(mark => ({ position, mark })))
  )('respects a protected rest at $position during tuplet input with $mark', ({ position, mark }) => {
    const firstRest = createRest({
      id: 'input-rest',
      position: createTimePosition(quarter),
      duration: createDuration(position === 'start' ? 'half' : position === 'overlap' ? 'eighth' : 'quarter')
    })
    const markedRest = position === 'start' ? firstRest : createRest({
      id: 'following-rest',
      position: createTimePosition(position === 'overlap' ? 1.5 * quarter : 2 * quarter),
      duration: position === 'overlap' ? createDuration('quarter', 1) : createDuration('quarter')
    })
    const leadingNote = createNote({
      id: 'before', pitch: {step: 'F', octave: 4}, duration: createDuration('quarter')
    })
    const trailingNote = createNote({
      id: 'after', pitch: {step: 'G', octave: 4}, position: createTimePosition(3 * quarter),
      duration: createDuration('quarter')
    })
    const score = scoreWithEvents([leadingNote, firstRest, ...(position === 'start' ? [] : [markedRest]), trailingNote])
    const state = createNoteInputState({
      target, tick: quarter, duration: createDuration('eighth'), mode: 'note'
    })
    const createId = idSequence()
    const plain = beginTupletInput(state, 'triplet', 3, 2, score)!
    const first = buildSequentialInput(score, plain, 'C', createId)!
    const second = buildSequentialInput(score, first.nextState, 'D', createId)!
    expect(first.pending && second.pending).toBe(true)

    if (mark === 'fermata') markedRest.fermata = true
    else if (mark === 'breath') markedRest.breathMark = 'breath'
    else score.hairpins = [{
      id: 'hairpin',
      type: 'crescendo',
      startEventId: mark === 'hairpin-start' ? markedRest.id : leadingNote.id,
      endEventId: mark === 'hairpin-start' ? trailingNote.id : markedRest.id
    }]
    const original = structuredClone(score)
    const start = beginTupletInput(state, 'new-triplet', 3, 2, score)
    const preview = createTupletInputPreviewScore(score, first.nextState)
    const last = buildSequentialInput(score, second.nextState, 'E', createId)

    if (position === 'edge') {
      expect(start).toBeDefined()
      expect(preview.parts[0].staves[0].measures[0].voices[0].events.find(event => event.id === markedRest.id)).toEqual(markedRest)
      expect(last).toBeDefined()
      const edited = applyScoreCommand(score, last!.command)
      const measure = edited.score.parts[0].staves[0].measures[0]
      expect(measure.voices[0].events.find(event => event.id === markedRest.id)).toEqual(markedRest)
      expect(edited.score.hairpins).toEqual(score.hairpins)
      expect(validateMeasureRhythm(measure).isExact).toBe(true)
      expect(applyScoreCommand(edited.score, edited.undo).score).toEqual(original)
    } else {
      expect(start).toBeUndefined()
      expect(preview).toBe(score)
      expect(buildSequentialInput(score, first.nextState, 'D', createId)).toBeUndefined()
      expect(last).toBeUndefined()
    }
    expect(score).toEqual(original)
  })

  it('tuplets.reject-insufficient-time requires rest space before committing tuplet input', () => {
    const score = scoreWithEvents([
      createNote({
        id: 'note-1',
        position: createTimePosition(0),
        duration: createDuration('quarter'),
        pitch: { step: 'C', octave: 4 }
      }),
      createRest({
        id: 'rest-1',
        position: createTimePosition(quarter),
        duration: createDuration('half')
      }),
      createRest({
        id: 'rest-2',
        position: createTimePosition(quarter * 3),
        duration: createDuration('quarter')
      })
    ])
    const noteState = beginTupletInput(
      createNoteInputState({
        target,
        tick: 0,
        duration: createDuration('eighth'),
        mode: 'note'
      }),
      'blocked'
    )!
    const restState = beginTupletInput(
      createNoteInputState({
        target,
        tick: quarter,
        duration: createDuration('eighth'),
        mode: 'note'
      }),
      'tuplet-1'
    )!

    expect(buildSequentialInput(score, noteState, 'C', idSequence()))
      .toBeUndefined()
    expect(buildSequentialInput(score, restState, 'C', idSequence()))
      .toBeDefined()
  })

  it('keeps the tuplet model open to other ratios', () => {
    const score = createScore()
    const quintupletState = beginTupletInput(
      createNoteInputState({
        target,
        tick: 0,
        duration: createDuration('16th'),
        mode: 'note'
      }),
      'tuplet-5',
      5,
      4
    )!
    const ids = idSequence()
    const first = buildSequentialInput(score, quintupletState, 'C', ids)!
    const second = buildSequentialInput(score, first.nextState, 'D', ids)!
    const third = buildSequentialInput(score, second.nextState, 'E', ids)!
    const fourth = buildSequentialInput(score, third.nextState, 'F', ids)!
    const fifth = buildSequentialInput(score, fourth.nextState, 'G', ids)!
    const result = applyScoreCommand(score, fifth.command)
    const voice = result.score.parts[0].staves[0].measures[0].voices[0]

    expect(first.pending).toBe(true)
    expect(fourth.pending).toBe(true)
    expect(fifth.pending).toBeUndefined()
    expect(voice.events.slice(0, 5)).toMatchObject(
      Array.from({ length: 5 }, () => ({
        duration: {
          value: '16th',
          tuplet: { actualNotes: 5, normalNotes: 4 }
        }
      }))
    )
    expect(voice.tuplets?.[0]).toMatchObject({
      actualNotes: 5,
      normalNotes: 4
    })
    expect(fifth.nextState).toMatchObject({
      tick: quarter,
      tupletInput: undefined
    })
  })

  it('tuplets.input-mixed-duration completes an eighth triplet as eighth plus quarter', () => {
    const score = scoreWithEighthRests()
    const tripletState = beginTupletInput(
      createNoteInputState({
        target,
        tick: 0,
        duration: createDuration('eighth'),
        mode: 'note'
      }),
      'tuplet-mixed'
    )!
    const ids = idSequence()
    const first = buildSequentialInput(score, tripletState, 'C', ids)!
    const second = buildSequentialInput(
      score,
      {
        ...first.nextState,
        duration: {
          ...createDuration('quarter'),
          tuplet: {
            actualNotes: 3,
            normalNotes: 2
          }
        }
      },
      'D',
      ids
    )!
    const result = applyScoreCommand(score, second.command)
    const voice = result.score.parts[0].staves[0].measures[0].voices[0]

    expect(first.pending).toBe(true)
    expect(second.pending).toBeUndefined()
    expect(voice.events.slice(0, 2)).toMatchObject([
      {
        id: 'eighth-rest-1',
        duration: {
          value: 'eighth',
          tuplet: { actualNotes: 3, normalNotes: 2 }
        }
      },
      {
        id: 'event-1',
        position: { tick: quarter / 3 },
        duration: {
          value: 'quarter',
          tuplet: { actualNotes: 3, normalNotes: 2 }
        }
      }
    ])
    expect(voice.tuplets).toEqual([
      {
        id: 'tuplet-mixed',
        eventIds: ['eighth-rest-1', 'event-1'],
        actualNotes: 3,
        normalNotes: 2
      }
    ])
    expect(validateVoiceTuplets(voice)).toEqual([])
    expect(second.nextState).toMatchObject({
      tick: quarter,
      tupletInput: undefined
    })
  })

  it('tuplets.reject-relation-breaking-edit rejects nested, dotted, and measure-crossing tuplet input', () => {
    const base = createNoteInputState({
      target,
      tick: 0,
      duration: createDuration('eighth'),
      mode: 'note'
    })
    const active = beginTupletInput(base, 'tuplet-1')!

    expect(beginTupletInput(active, 'nested')).toBeUndefined()
    expect(
      beginTupletInput(
        {
          ...base,
          duration: createDuration('eighth', 1)
        },
        'dotted'
      )
    ).toBeUndefined()

    const boundaryState = beginTupletInput(
      {
        ...base,
        tick: quarter * 3.5
      },
      'boundary'
    )!

    expect(
      buildSequentialInput(
        scoreWithEighthRests(),
        boundaryState,
        'C',
        idSequence()
      )
    ).toBeUndefined()
  })
})

function twoMeasureScore(fifths = 0) {
  return createScore({
    parts: [
      createPart({
        staves: [
          createStaff({
            measures: [
              createMeasure({
                id: 'measure-1',
                number: 1,
                keySignature: { fifths },
                voices: [
                  createVoice({
                    id: 'voice-1',
                    events: Array.from({ length: 4 }, (_, index) =>
                      createRest({
                        id: `rest-${index + 1}`,
                        position: createTimePosition(quarter * index),
                        duration: createDuration('quarter')
                      })
                    )
                  })
                ]
              }),
              createMeasure({
                id: 'measure-2',
                number: 2,
                keySignature: { fifths },
                voices: [
                  createVoice({
                    id: 'voice-1',
                    events: quarterRests(0)
                  })
                ]
              })
            ]
          })
        ]
      })
    ]
  })
}

function scoreWithEvents(
  events: VoiceEvent[],
  fifths = 0
) {
  return createScore({
    parts: [
      createPart({
        staves: [
          createStaff({
            measures: [
              createMeasure({
                id: 'measure-1',
                number: 1,
                keySignature: { fifths },
                voices: [
                  createVoice({
                    id: 'voice-1',
                    events
                  })
                ]
              })
            ]
          })
        ]
      })
    ]
  })
}

function quarterRests(startIndex: number) {
  return Array.from({ length: 4 - startIndex }, (_, index) =>
    createRest({
      id: `rest-${startIndex + index + 1}`,
      position: createTimePosition(quarter * (startIndex + index)),
      duration: createDuration('quarter')
    })
  )
}

function scoreWithEighthRests() {
  return scoreWithEvents(
    Array.from({ length: 8 }, (_, index) =>
      createRest({
        id: `eighth-rest-${index + 1}`,
        position: createTimePosition((quarter / 2) * index),
        duration: createDuration('eighth')
      })
    )
  )
}

function readEvents(score: ReturnType<typeof createScore>) {
  return score.parts[0].staves[0].measures[0].voices[0].events
}

function idSequence() {
  let eventIndex = 0
  let measureIndex = 1

  return (kind: 'event' | 'measure') =>
    kind === 'event'
      ? `event-${++eventIndex}`
      : `measure-${++measureIndex}`
}
