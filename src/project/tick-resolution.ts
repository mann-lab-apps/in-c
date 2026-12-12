import { durationToTicks, isCompoundTripletRatio, LEGACY_TICKS_PER_QUARTER, TICKS_PER_QUARTER, validateVoiceTuplets, type Score } from '../score-core'

export const LEGACY_TICK_SCALE = TICKS_PER_QUARTER / LEGACY_TICKS_PER_QUARTER

function tickAnchors(score: Score) {
  const anchors: { tick: number }[] = [
    ...(score.tempoEvents ?? []), ...(score.pedalEvents ?? []),
    ...(score.harmonies ?? []), ...(score.expressionTexts ?? [])
  ]
  for (const hairpin of score.hairpins ?? []) if (hairpin.endTime) anchors.push(hairpin.endTime)
  return anchors
}

export function scoreNeedsExtendedTuplets(score: Score): boolean {
  return score.parts.some(part => part.staves.some(staff => staff.measures.some(measure =>
    measure.voices.some(voice => voice.tuplets?.some(group => group.parentId) ||
      (voice.tuplets?.some(isCompoundTripletRatio) &&
        validateVoiceTuplets(voice, { allowCompoundSlots: false }).length > 0)))))
}

export function scoreNeedsFineTicks(score: Score): boolean {
  if (tickAnchors(score).some(anchor => anchor.tick % LEGACY_TICK_SCALE !== 0)) return true
  return score.parts.some(part => part.staves.some(staff => staff.measures.some(measure =>
    (measure.timing.type === 'pickup' && measure.timing.durationTicks % LEGACY_TICK_SCALE !== 0) ||
    measure.voices.some(voice => voice.events.some(event =>
      event.position.tick % LEGACY_TICK_SCALE !== 0 ||
      (event.duration.tuplet && durationToTicks(event.duration) % LEGACY_TICK_SCALE !== 0))))))
}

// Use on a detached schema result. Tick-bearing fields are explicit so IDs,
// ratios, print geometry and unrelated numbers never change units.
export function rescaleScoreTicks(score: Score, multiplier: number): Score {
  const scale = (tick: number) => {
    const next = multiplier < 1 ? tick / (1 / multiplier) : tick * multiplier
    if (!Number.isSafeInteger(next)) throw new Error('Project tick is outside the supported resolution.')
    return next
  }
  for (const anchor of tickAnchors(score)) anchor.tick = scale(anchor.tick)
  for (const part of score.parts) for (const staff of part.staves) for (const measure of staff.measures) {
    if (measure.timing.type === 'pickup') measure.timing.durationTicks = scale(measure.timing.durationTicks)
    for (const voice of measure.voices) for (const event of voice.events) event.position.tick = scale(event.position.tick)
  }
  return score
}
