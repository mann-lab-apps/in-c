import type { PlaybackEvent } from './timeline'
import { resolveTremoloBeatInterval } from './tremolo-interval'

/** Expand a prepared figure in performed beats before audio or MIDI rounding. */
export function createOrnamentNotes(event: PlaybackEvent) {
  const ornament = event.ornamentPlayback
  if (!ornament) return undefined

  const end = event.startBeat + event.durationBeats
  return ornament.frequencies.flatMap((frequency, index) => {
    const startBeat = event.startBeat + index * ornament.stepBeats
    if (startBeat >= end - 1e-9) return []
    const endBeat = index === ornament.frequencies.length - 1
      ? end : Math.min(event.startBeat + (index + 1) * ornament.stepBeats, end)
    return [{ frequency, startBeat, endBeat }]
  })
}

// Preserve the piano's original 32nd-note interval and detached gate.
export const DEFAULT_TRILL_STEP_BEATS = 1 / 8

export function createTrillNotes(event: PlaybackEvent, principal: number) {
  const auxiliary = event.trillFrequency
  if (!auxiliary || !event.ornaments?.includes('trill')) return undefined

  const end = event.startBeat + event.durationBeats
  if (event.trillStepBeats === null) {
    return [{ frequency: principal, startBeat: event.startBeat, endBeat: end }]
  }

  return createRepeatedPulses(event, event.trillStepBeats ?? DEFAULT_TRILL_STEP_BEATS)
    .map((pulse, index) => ({ ...pulse, frequency: index % 2 ? auxiliary : principal }))
}

export function createTremoloPulses(event: PlaybackEvent) {
  if (event.tremolo?.type !== 'single') return undefined
  const step = event.tremoloIntervalBeats ?? resolveTremoloBeatInterval(event.tremolo.marks)
  return createRepeatedPulses(event, step)
}

function createRepeatedPulses(event: PlaybackEvent, step: number) {
  const end = event.startBeat + event.durationBeats
  const pulses = []
  for (let index = 0; index < Math.ceil(event.durationBeats / step); index++) {
    const startBeat = event.startBeat + index * step
    // Beat warping can round the pulse count up at exact boundaries.
    if (startBeat >= end - 1e-9) break
    pulses.push({ startBeat, endBeat: Math.min(startBeat + step * .88, end) })
  }
  return pulses
}

/** Split the performed figure by onset so both original note locations stay navigable. */
export function createAlternatingTremoloPulses(event: PlaybackEvent, limit = Infinity) {
  const pair = event.alternatingTremolo
  if (!pair) return undefined
  const eventEnd = Math.min(limit, event.startBeat + event.durationBeats)
  const firstPulse = Math.max(0, Math.ceil((event.startBeat - pair.startBeat) / pair.stepBeats - 1e-9))
  const pulses = []
  for (let index = firstPulse; index < pair.count; index++) {
    const startBeat = pair.startBeat + index * pair.stepBeats
    if (startBeat >= eventEnd - 1e-9) break
    pulses.push({
      startBeat,
      endBeat: Math.min(limit, pair.endBeat, startBeat + pair.stepBeats * .88),
      frequencies: pair.frequencies[index % 2]
    })
  }
  return pulses
}
