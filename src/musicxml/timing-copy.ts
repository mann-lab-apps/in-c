import {
  compoundTripletRatio,
  durationToTicks,
  MAX_AUGMENTATION_DOTS,
  MAX_TUPLET_COUNT,
  tupletBaseValue,
  validateVoiceTuplets,
  type Duration,
  type Score,
  type TupletGroup,
  type Voice
} from '../score-core'
import { supportedDurationValues } from './shared'

const writtenDurations = new Map(supportedDurationValues.flatMap(value =>
  Array.from({ length: MAX_AUGMENTATION_DOTS + 1 }, (_, dots) => {
    const duration: Duration = { value, dots }
    return [durationToTicks(duration), duration] as const
  })
))

export function hasNestedTuplets(parts: Score['parts']): boolean {
  return parts.some(part => part.staves.some(staff => staff.measures.some(measure =>
    measure.voices.some(voice => voice.tuplets?.some(group => group.parentId))
  )))
}

export function createMusicXmlTimingCopy(score: Score): Score {
  if (!hasNestedTuplets(score.parts)) {
    throw new Error('내보낼 악보에 중첩 잇단음표가 없습니다.')
  }
  return {
    ...score,
    parts: score.parts.map(part => ({
      ...part,
      staves: part.staves.map((staff, index) => ({
        ...staff,
        measures: staff.measures.map(measure => ({
          ...measure,
          voices: measure.voices.map(voice =>
            flattenVoiceTriplets(voice, `${part.name} · 보표 ${index + 1} · ${measure.number}마디`)
          )
        }))
      }))
    }))
  }
}

function flattenVoiceTriplets(voice: Voice, location: string): Voice {
  const groups = voice.tuplets
  if (!groups?.some(group => group.parentId)) return voice

  const fail = (reason: string): never => {
    throw new Error(`${location}의 재생 길이 사본을 만들 수 없습니다. ${reason} 기본 MusicXML 또는 프로젝트로 저장하세요.`)
  }
  if (validateVoiceTuplets(voice).length) fail('잇단음표 구간과 음가를 확인하세요.')

  const parentIds = new Set(groups.map(group => group.parentId))
  const eventsById = new Map(voice.events.map(event => [event.id, event]))
  const changedDurations = new Map<string, Duration>()
  const flattenedGroups: TupletGroup[] = []
  for (const root of groups) {
    if (root.parentId) continue
    if (!parentIds.has(root.id)) {
      // A nested voice can store an equivalent reduced ratio on an event.
      // The resulting flat voice uses the declared counts on all members.
      const { actualNotes, normalNotes } = root
      for (const id of root.eventIds) {
        const duration = eventsById.get(id)!.duration
        if (duration.tuplet?.actualNotes !== actualNotes || duration.tuplet.normalNotes !== normalNotes) {
          changedDurations.set(id, { ...duration, tuplet: { actualNotes, normalNotes } })
        }
      }
      flattenedGroups.push(root)
      continue
    }
    if (groups.some(group => (group.id === root.id || group.parentId === root.id) &&
      (group.actualNotes !== 3 || group.normalNotes !== 2))) {
      fail('이 사본은 셋잇단음표 안에 셋잇단음표가 있는 경우를 지원합니다.')
    }

    const { actualNotes: compoundActual, normalNotes: compoundNormal } = compoundTripletRatio
    const durations = root.eventIds.map(id => {
      const performedTicks = durationToTicks(eventsById.get(id)!.duration)
      return writtenDurations.get(performedTicks * compoundActual / compoundNormal) ??
        fail('같은 길이를 지원하는 한 음표 또는 쉼표로 표기할 수 없습니다.')
    })
    const lengths = durations.map(durationToTicks)
    const total = lengths.reduce((sum, ticks) => sum + ticks, 0)
    const unitOptions = [
      Math.min(...lengths),
      Math.min(...durations.map(duration => durationToTicks({ ...duration, dots: 0 })))
    ]
    const actualNotes = unitOptions.map(unit => total / unit).find(count =>
      Number.isInteger(count) && count % compoundActual === 0 && count <= MAX_TUPLET_COUNT
    ) ?? (tupletBaseValue(total, compoundActual)
      ? compoundActual
      : fail('한 겹의 잇단음표에 맞는 기준 음가를 찾을 수 없습니다.'))
    const ratio = { actualNotes, normalNotes: actualNotes * compoundNormal / compoundActual }
    root.eventIds.forEach((id, index) => {
      changedDurations.set(id, { ...durations[index], tuplet: ratio })
    })
    flattenedGroups.push({ ...root, ...ratio })
  }

  return {
    ...voice,
    events: voice.events.map(event => {
      const duration = changedDurations.get(event.id)
      return duration ? { ...event, duration } : event
    }),
    tuplets: flattenedGroups
  }
}
