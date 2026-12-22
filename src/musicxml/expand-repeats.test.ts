import {expect,it} from 'vitest'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {expandScoreRepeatsForMusicXml} from './expand-repeats'
import {serializeMusicXml,parseMusicXml} from './index'
import {serializeMidi} from '../renderer/src/midi/serialize-midi'
import {createPlaybackTimeline,beatDeltaToSeconds} from '../renderer/src/playback/timeline'
import {createRepeatTieFixture,type RepeatTieCase} from '../testing/repeat-tie-fixture'
import {createRepeatTempoStateFixture} from '../testing/repeat-tempo-state-fixture'
import {secondaryRepeatFixture} from '../testing/secondary-repeat-fixture'
import {createNativeProject,encodeNativeProject} from '../project/schema'
import {TICKS_PER_QUARTER, validateTieRelations} from '../score-core'

const equivalent=(score:ReturnType<typeof createRepeatTempoStateFixture>,label?:string)=>{
 const before=structuredClone(score),native=encodeNativeProject(createNativeProject(score)),ordinary=serializeMusicXml(score)
 const expanded=expandScoreRepeatsForMusicXml(score),xml=serializeMusicXml(expanded),reopened=parseMusicXml(xml)
 expect(serializeMidi(expanded)).toEqual(serializeMidi(score));expect(serializeMidi(reopened)).toEqual(serializeMidi(score))
 expect(expanded.parts.every(p=>p.staves.every(s=>s.measures.every(m=>!m.repeat&&!m.volta)))).toBe(true)
 expect(validateTieRelations(expanded)).toEqual([]);expect(encodeNativeProject(createNativeProject(score))).toBe(native);expect(serializeMusicXml(score)).toBe(ordinary);expect(score).toEqual(before)
 const events=expanded.parts.flatMap(p=>p.staves.flatMap(s=>s.measures.flatMap(m=>m.voices.flatMap(v=>v.events))));expect(new Set(events.map(e=>e.id)).size).toBe(events.length)
 const qa=process.env.DDIRORI_REPEAT_FLATTEN_FIXTURE_OUT
 if(qa&&label){const dir=join(qa,label);mkdirSync(dir,{recursive:true});writeFileSync(join(dir,'source.chromatics'),native);writeFileSync(join(dir,'source.musicxml'),ordinary);writeFileSync(join(dir,'expanded.musicxml'),xml);writeFileSync(join(dir,'expected.mid'),serializeMidi(score))}
 return expanded
}
it.each(['internal','exit','entry','middle','volta'] as RepeatTieCase[])('expands conditional %s ties without new schemas or changing source',kind=>{
 const {score,expanded:literal}=createRepeatTieFixture(kind,true),expanded=equivalent(score,'tie-'+kind)
 expect(serializeMidi(expanded)).toEqual(serializeMidi(literal))
})
it.each(['primary','lower','other'] as const)('expands the existing %s-owned aligned volta sequence across all staves',owner=>{
 const {score}=secondaryRepeatFixture(owner,'volta'),expanded=equivalent(score,'owner-'+owner)
 expect(expanded.parts.every(p=>p.staves.every(s=>s.measures.length===5))).toBe(true)
 expect(expanded.parts[0].staves[0].measures.map(m=>m.voices[0].events[0].type==='note'?m.voices[0].events[0].pitch.step:'rest')).toEqual(['C','D','C','E','F'])
})
it('restores implicit tempo with unchanged sounding pitches, attacks and source markings',()=>{
 const expanded=equivalent(createRepeatTempoStateFixture(),'tempo'),timeline=createPlaybackTimeline(expanded)
 expect(timeline.events.map(e=>beatDeltaToSeconds(timeline,0,e.startBeat,120))).toEqual([0,.5,1.5,2,3,3.5,4.5])
})

it('positions the change after the opening tempo on every expanded repeat visit', () => {
  const score = createRepeatTempoStateFixture()
  score.tempoEvents!.push({
    id: 'opening-fast', measureId: 'implicit-repeat', tick: 0, bpm: 96, beatUnit: 'quarter'
  })
  const expanded = equivalent(score)
  const xml = serializeMusicXml(expanded)
  const visits = xml.match(/<measure number="[1-3]">[\s\S]*?<\/measure>/g) ?? []
  expect(visits).toHaveLength(3)
  for (const visit of visits) {
    expect(visit).toMatch(/<sound tempo="96"\/>[\s\S]*?<forward>[\s\S]*?<sound tempo="60"\/>[\s\S]*?<backup>/)
  }
  expect(parseMusicXml(xml).tempoEvents?.map(({tick,bpm}) => [tick,bpm]))
    .toEqual(Array.from({length:3}, () => [[0,96],[TICKS_PER_QUARTER,60]]).flat())
})
it('positions both interior tempos when the first expanded visit has no opening tempo event', () => {
  const score = createRepeatTempoStateFixture()
  score.tempoEvents!.push({
    id: 'upbeat-tempo', measureId: 'implicit-repeat', tick: TICKS_PER_QUARTER / 2, bpm: 84, beatUnit: 'quarter'
  })

  const xml = serializeMusicXml(equivalent(score))
  const firstVisit = xml.match(/<measure number="1">[\s\S]*?<\/measure>/)?.[0]
  expect(firstVisit).toMatch(
    /<forward>\s*<duration>6720<\/duration>\s*<\/forward>[\s\S]*?<sound tempo="84"\/>[\s\S]*?<backup>[\s\S]*?<forward>\s*<duration>13440<\/duration>\s*<\/forward>[\s\S]*?<sound tempo="60"\/>/
  )
})

it('duplicates source key/clef/time/transposition and measure marks on their original owners',()=>{
 const {score}=secondaryRepeatFixture('lower','repeat')
 for(const part of score.parts)for(const staff of part.staves){staff.measures[1].keySignature={fifths:4};staff.measures[1].clef={sign:'C',line:3};staff.measures[1].transposition={chromatic:-2}}
 const id=score.parts[0].staves[1].measures[1].id;score.staffTexts=[{id:'text',measureId:id,text:'dolce'}];score.harmonies=[{id:'chord',measureId:id,tick:0,text:'E'}];score.rehearsalMarks=[{id:'rehearsal',measureId:'measure-2',text:'B'}];score.layout={systemBreakBeforeMeasureIds:[id],pageBreakBeforeMeasureIds:[id]}
 const expanded=equivalent(score,'signatures'),ms=expanded.parts[0].staves[1].measures
 expect([ms[1].keySignature,ms[3].keySignature]).toEqual([{fifths:4},{fifths:4}]);expect(ms[2].keySignature).toEqual({fifths:0,mode:'major'})
 expect(expanded.staffTexts?.map(t=>t.measureId)).toEqual([ms[1].id,ms[3].id]);expect(expanded.layout?.pageBreakBeforeMeasureIds).toEqual([ms[1].id,ms[3].id]);expect(expanded.harmonies).toHaveLength(2);expect(expanded.rehearsalMarks).toHaveLength(2)
})
it.each(['slurs','hairpins','octaveShifts','pedalEvents'] as const)('rejects not-yet-supported %s instead of silently dropping musical meaning',field=>{
 const score=createRepeatTempoStateFixture();Object.assign(score,{[field]:[{id:'unsupported',startEventId:'tempo-a',endEventId:'tempo-c'}]});const before=structuredClone(score)
 expect(()=>expandScoreRepeatsForMusicXml(score)).toThrow(/일반 MusicXML/);expect(score).toEqual(before)
})
it('rejects misaligned repeated staves instead of inventing a shared traversal',()=>{
 const {score}=secondaryRepeatFixture('lower','repeat');score.parts[0].staves[1].measures.pop()
 expect(()=>expandScoreRepeatsForMusicXml(score)).toThrow(/마디/)
})

it('leaves a non-repeated score structurally intact, including spans',()=>{
 const score=createRepeatTempoStateFixture();score.parts[0].staves[0].measures[0].repeat=undefined;score.slurs=[{id:'unchanged',startEventId:'tempo-a',endEventId:'tempo-c',engraving:{offsetY:0}}]
 const before=structuredClone(score),expanded=expandScoreRepeatsForMusicXml(score);expect(expanded).toEqual(before);expect(expanded).not.toBe(score);expect(score).toEqual(before)
})
it('rejects ambiguous or missing annotation anchors and leaves original values untouched',()=>{
 const score=createRepeatTempoStateFixture();score.staffTexts=[{id:'lost',measureId:'absent',text:'keep me'}];const before=structuredClone(score)
 expect(()=>expandScoreRepeatsForMusicXml(score)).toThrow(/일반 MusicXML/);expect(score).toEqual(before)
})
it('blocks a valid repeated slur while retaining the ordinary XML fallback source',()=>{
 const score=createRepeatTempoStateFixture();score.slurs=[{id:'preserve-slur',startEventId:'tempo-a',endEventId:'tempo-c'}]
 expect(()=>expandScoreRepeatsForMusicXml(score)).toThrow(/일반 MusicXML/)
 const qa=process.env.DDIRORI_REPEAT_FLATTEN_FIXTURE_OUT
 if(qa){const dir=join(qa,'unsupported-slur');mkdirSync(dir,{recursive:true});writeFileSync(join(dir,'source.chromatics'),encodeNativeProject(createNativeProject(score)));writeFileSync(join(dir,'source.musicxml'),serializeMusicXml(score));writeFileSync(join(dir,'expected.mid'),serializeMidi(score))}
})

it.each([false, true])('shares the closed nested repeat order across playback and copies with independent endings=%s', withEndings => {
  const separateEndings = withEndings ? `<measure number="5">
      <barline location="left"><repeat direction="forward"/></barline>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
    </measure><measure number="6">
      <barline location="left"><ending number="1" type="start"/></barline>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
      <barline location="right"><ending number="1" type="stop"/><repeat direction="backward" times="2"/></barline>
    </measure><measure number="7">
      <barline location="left"><ending number="2" type="start"/></barline>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
      <barline location="right"><ending number="2" type="stop"/></barline>
    </measure>` : ''

  const input = `<score-partwise version="4.0">
    <part-list><score-part id="P1"><part-name>Flute</part-name></score-part></part-list>
    <part id="P1">${['C', 'D', 'E', 'F'].map((step, index) => `<measure number="${index+1}">
      ${index === 0 ? '<attributes><divisions>1</divisions><time><beats>1</beats><beat-type>4</beat-type></time></attributes>' : ''}
      ${index < 2 ? '<barline location="left"><repeat direction="forward"/></barline>' : ''}
      <note><pitch><step>${step}</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
      ${index >= 2 ? '<barline location="right"><repeat direction="backward" times="2"/></barline>' : ''}
    </measure>`).join('')}${separateEndings}</part>
  </score-partwise>`
  const score = parseMusicXml(input)
  const expanded = equivalent(score, withEndings ? 'closed-nested-independent-endings' : 'closed-nested')
  const expected = ['C','D','E','D','E','F','C','D','E','D','E','F']
  if (withEndings) expected.push('G','A','G','B')
  const steps = expanded.parts[0].staves[0].measures.map(measure => {
    const event = measure.voices[0].events[0]
    return event.type === 'note' ? event.pitch.step : undefined
  })
  const timeline = createPlaybackTimeline(score)
  expect(steps).toEqual(expected)
  expect(timeline.events.map(event => event.startBeat)).toEqual(expected.map((_, index) => index))
  expect(timeline.events.every(event => event.durationBeats === 1)).toBe(true)
  expect(timeline.totalBeats).toBe(expected.length)
})

it.each(['primary', 'lower', 'other'] as const)(
  'keeps a concrete %s tempo when a different bar has its ordinal spelling',
  owner => {
    const { score, staff } = secondaryRepeatFixture(owner, 'repeat')
    staff.measures[0].id = 'measure-2'
    score.tempoEvents = [{
      id: 'hidden', measureId: 'measure-2', tick: TICKS_PER_QUARTER / 2,
      bpm: 152, beatUnit: 'eighth', dots: 1, transparent: true
    }]
    const before = structuredClone(score)
    const changes = (value: typeof score) =>
      createPlaybackTimeline(value).tempoEvents.map(t => [t.startBeat, t.quarterBpm])
    const expected = [[0.5, 114], [8, 120], [8.5, 114]]
    expect(changes(score)).toEqual(expected)
    expect(changes(parseMusicXml(serializeMusicXml(score)))).toEqual(expected)
    const expanded = expandScoreRepeatsForMusicXml(score)
    const reopened = parseMusicXml(serializeMusicXml(expanded))
    expect(changes(expanded)).toEqual(expected)
    expect(changes(reopened)).toEqual(expected)
    expect(reopened.tempoEvents?.filter(t => t.transparent)).toMatchObject([
      { bpm: 152, beatUnit: 'eighth', dots: 1 },
      { bpm: 152, beatUnit: 'eighth', dots: 1 }
    ])
    expect(serializeMidi(reopened)).toEqual(serializeMidi(score))
    expect(score).toEqual(before)
  }
)

it.each([false, true])('positions a lone change after a closing tempo (expanded=%s)', expanded => {
  const score = createRepeatTempoStateFixture()
  const [intro, loop] = score.parts[0].staves[0].measures
  loop.repeat = intro.repeat
  delete intro.repeat
  score.tempoEvents = [{
    id: 'half-beat', measureId: loop.id, tick: TICKS_PER_QUARTER / 2, bpm: 145, beatUnit: 'quarter'
  }]
  const exportScore = () => serializeMusicXml(expanded ? expandScoreRepeatsForMusicXml(score) : score)
  expect(exportScore()).toContain('<offset sound="yes">')
  score.tempoEvents.push({
    id: 'closing', measureId: intro.id, tick: 2 * TICKS_PER_QUARTER,
    bpm: 152, beatUnit: 'eighth', dots: 1, transparent: true
  })
  const xml = exportScore()
  const firstVisit = xml.match(/<measure number="2">[\s\S]*?<\/measure>/)?.[0]
  expect(firstVisit).toMatch(/<forward>[\s\S]*?<sound tempo="145"\/>[\s\S]*?<backup>/)
  const reopened = parseMusicXml(xml)
  expect(reopened.tempoEvents).toMatchObject([
    { bpm: 152, tick: 2 * TICKS_PER_QUARTER, transparent: true },
    { bpm: 145, tick: TICKS_PER_QUARTER / 2 },
    ...(expanded ? Array.from({length: 2}, () => [
      { bpm: 152, tick: 0, transparent: true },
      { bpm: 145, tick: TICKS_PER_QUARTER / 2 }
    ]).flat() : [])
  ])
  expect(serializeMidi(reopened)).toEqual(serializeMidi(score))
})
