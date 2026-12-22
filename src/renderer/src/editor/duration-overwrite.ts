import { applyScoreCommand, buildRhythmEditCommand, createRest, durationToTicks, findTremoloPairForEvent, measureDurationTicks, preserveFollowingPitchSounds, sortVoiceEvents, validateTieRelations, type Duration, type Note, type Score, type ScoreCommand } from '../../../score-core'
import { collectSpanEndpointIds } from '../../../score-core/span-references'
import type { EventLocation } from './editor-state'

// An explicit, confirmed overwrite reuses the existing rhythm transaction.
// It never shifts unaffected notes or writes another bar / voice.
export function buildDurationOverwrite(score:Score, location:EventLocation|undefined, duration:Duration, createId:()=>string):{command?:ScoreCommand;count?:number;reason?:string}{
 if(!location)return{}
 const {measure,address,event}=location,voice=measure.voices.find(v=>v.id===address.voiceId)
 if(!voice || duration.tuplet || voice.tuplets?.length || event.duration.tuplet)return{}
 const end=event.position.tick+durationToTicks(duration)
 if(end>measureDurationTicks(measure))return{}
 const covered=voice.events.filter(e=>e.id!==event.id&&e.type==='note'&&e.position.tick>=event.position.tick&&e.position.tick<end) as Note[]
 if(!covered.length)return{}
 if ([event, ...covered].some(note => findTremoloPairForEvent(voice, note.id))) {
   return { reason: '덮어쓰는 범위에 교대 트레몰로가 연결되어 있습니다. 교대 트레몰로를 먼저 해제한 뒤 다시 시도해 주세요.' }
 }
 const anchors=collectSpanEndpointIds(score)
 if(covered.some(n=>n.ties?.start||n.ties?.stop||anchors.has(n.id)))return{reason:'겹치는 뒤 음표에 타이 또는 구간 기호가 연결되어 있습니다. 연결을 먼저 확인해 주세요.'}
 const removed = new Set(covered.map(note => note.id))
 const replaced = sortVoiceEvents(voice.events).map(note => removed.has(note.id)
   ? createRest({ id: note.id, position: note.position, duration: note.duration }) : note)
 const events = preserveFollowingPitchSounds(measure, voice, replaced, event.position.tick)
 const prepare:ScoreCommand={type:'voice-events.replace',target:address,events,editedEventId:event.id}
 const temporary=applyScoreCommand(score,prepare).score
 const edit=buildRhythmEditCommand(temporary,{target:address,eventId:event.id,event:{...events.find(n=>n.id===event.id)!,duration},createId})
 if(!edit)return{}
 const command:ScoreCommand={type:'score.batch',commands:[prepare,edit]}
 if(validateTieRelations(applyScoreCommand(score,command).score).length)return{reason:'타이 연결을 보존할 수 없어 음가를 바꾸지 않았습니다.'}
 return {command,count:covered.length}
}
