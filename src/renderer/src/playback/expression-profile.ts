import { parse } from 'zod'
import { z } from 'zod/mini'
import { bpm, expressionProvenance, nonemptyText } from './profile-schema'
import type { Score } from '../../../score-core'
import { createPlaybackTimeline, tempoMarkingToQuarterBpm, type PlaybackTimeline } from './timeline'

const expressionSchema = z.strictObject({
  version: z.literal(1),
  scoreKey: nonemptyText,
  bpm,
  modelId: nonemptyText,
  trainingKind: z.enum(['synthetic', 'human-performance', 'audio-transcribed', 'mixed']),
  provenance: expressionProvenance,
  notes: z.array(z.strictObject({
    noteId: z.string(),
    timingOffsetSeconds: z.number().check(z.gte(-0.150001), z.lte(0.150001)),
    velocity: z.number().check(z.int(), z.gte(1), z.lte(127))
  })).check(z.minLength(1), z.maxLength(50000))
})

export type ExpressionProfile = z.infer<typeof expressionSchema>
export interface ScoreRequest {
  version: 1
  scoreKey: string
  bpm: number
  notes: { noteId: string; onsetBeats: number; durationBeats: number; midiPitch: number }[]
}

export function createScoreRequest(score: Score): ScoreRequest {
  const timeline = createPlaybackTimeline(score)
  const bpm = Math.max(40, Math.min(240,
    score.tempo ? tempoMarkingToQuarterBpm(score.tempo) : 120))
  if (timeline.tempoEvents.some(event => event.quarterBpm !== bpm)) {
    throw new Error('첫 연주 모델은 일정한 템포의 악보만 지원합니다.')
  }
  if (timeline.events.some(event => event.alternatingTremolo || event.tremolo || event.ornaments?.length)) {
    throw new Error('트레몰로와 장식음이 없는 짧은 구간을 선택해 주세요.')
  }
  const notes = timeline.events.flatMap((event, index) =>
    (event.frequencies ?? (event.frequency ? [event.frequency] : [])).map((frequency, pitchIndex) => ({
      noteId: `${index}:${pitchIndex}`,
      onsetBeats: event.startBeat,
      durationBeats: event.durationBeats,
      midiPitch: Math.round(69 + 12 * Math.log2(frequency / 440))
    })))
  if (!notes.length || notes.length > 50000 || notes.some(note => note.durationBeats <= 0)) {
    throw new Error('재생 가능한 음표가 있는 짧은 악보가 필요합니다.')
  }
  // Opaque identity shared with Python; includes event occurrences, rests, dynamics and tempo.
  // Sample automation does not change the prediction request's score identity.
  const scoreKey = JSON.stringify([bpm, timeline], (key, value) => key === 'sampleHairpinVelocity' ? undefined : value)
  return { version: 1, scoreKey, bpm, notes }
}

export function parseExpressionProfile(value: unknown, request: ScoreRequest): ExpressionProfile {
  const profile = parse(expressionSchema, value)
  if (profile.scoreKey !== request.scoreKey || profile.bpm !== request.bpm) {
    throw new Error('현재 악보와 일치하지 않는 예측 파일입니다. 악보를 다시 내보내 주세요.')
  }
  const ids = new Set(profile.notes.map(note => note.noteId))
  if (ids.size !== profile.notes.length || ids.size !== request.notes.length ||
      request.notes.some(note => !ids.has(note.noteId))) {
    throw new Error('예측 파일의 음표 목록이 현재 악보와 다릅니다.')
  }
  return profile
}

export function applyExpressionProfile(
  timeline: PlaybackTimeline, request: ScoreRequest, value?: ExpressionProfile
): PlaybackTimeline {
  if (!value) return timeline
  const profile = parseExpressionProfile(value, request)
  const predictions = new Map(profile.notes.map(note => [note.noteId, note]))
  const events = timeline.events.flatMap((event, index) => {
    const frequencies = event.frequencies ?? (event.frequency ? [event.frequency] : [])
    if (!frequencies.length) return [event]
    return frequencies.map((frequency, pitchIndex) => {
      const prediction = predictions.get(`${index}:${pitchIndex}`)!
      const velocity = (prediction.velocity / 127) * 0.24
      return { ...event, frequency, frequencies: [frequency],
        startBeat: Math.max(0, event.startBeat + prediction.timingOffsetSeconds * request.bpm / 60),
        velocityStart: velocity, velocityEnd: velocity }
    })
  }).sort((a, b) => a.startBeat - b.startBeat)
  return { ...timeline, events,
    totalBeats: Math.max(timeline.totalBeats,
      ...events.map(event => event.startBeat + event.durationBeats)) }
}
