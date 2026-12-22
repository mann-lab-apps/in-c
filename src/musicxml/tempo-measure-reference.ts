import { createAlignedTempoMeasureResolver, createGlobalMeasureResolver, measureDurationTicks, type Score } from '../score-core'

/**
 * MusicXML's global tempo is read from the primary part. Project a concrete
 * reference there only when its ordinal, start time, and measure length agree.
 */
export function tempoEventsForMusicXml(score: Score): NonNullable<Score['tempoEvents']> {
  const events = score.tempoEvents ?? []
  const primaryStaff = score.parts[0]?.staves[0]
  if (!primaryStaff || events.length === 0) return events

  const primaryMeasures = new Map(primaryStaff.measures.map(measure => [measure.id, measure]))
  const resolve = createGlobalMeasureResolver(score)
  if (!events.some(event => {
    const id = resolve(event.measureId)
    return id !== undefined && !primaryMeasures.has(id)
  })) return events
  const resolveTempo = createAlignedTempoMeasureResolver(score, resolve)
  const projected = events.map(event => {
    const measureId = resolveTempo(event.measureId)
    const measure = measureId && primaryMeasures.get(measureId)
    return measure && measureId !== resolve(event.measureId) &&
        Number.isSafeInteger(event.tick) && event.tick >= 0 && event.tick <= measureDurationTicks(measure)
      ? { ...event, measureId: measure.id } : event
  })
  return projected.some((event, index) => event !== events[index]) ? projected : events
}

// An initial direction normally supplies the global rate. When only a local
// marking exists here, preserve that distinction with MusicXML 4.0's optional
// direction ID. The metronome and sound remain usable without this hint.
const localOpeningPrefix = 'ddirori-studio-tempo-event-'
const localOpeningPattern = new RegExp(`^${localOpeningPrefix}[1-9][0-9]*$`)

export function localOpeningTempoId(parts: Score['parts']): string {
  const ids = new Set(parts.map(part => part.id))
  let index = 1
  while (ids.has(localOpeningPrefix + index)) index++
  return localOpeningPrefix + index
}

export function isLocalOpeningTempo(id: string | undefined): boolean {
  return id !== undefined && localOpeningPattern.test(id)
}
