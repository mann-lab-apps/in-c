import type { Score } from './types'
import { measureDurationTicks } from './timing'

/** Global annotations may use the ordinal aliases accepted by native/XML files.
 * Concrete references keep their owner; aliases belong to the primary staff.
 * This is a read/layout adapter, never a rewrite of the saved score. */
export function createGlobalMeasureResolver(score: Score): (reference: string) => string | undefined {
  const concrete = new Map<string, number>()
  for (const part of score.parts) for (const staff of part.staves) for (const measure of staff.measures) {
    concrete.set(measure.id, (concrete.get(measure.id) ?? 0) + 1)
  }
  const aliases = new Map<string, string | undefined>()
  for (const measure of score.parts[0]?.staves[0]?.measures ?? []) {
    const alias = `measure-${measure.number}`
    aliases.set(alias, aliases.has(alias) ? undefined : measure.id)
  }
  return reference => {
    if (concrete.has(reference)) return concrete.get(reference) === 1 ? reference : undefined
    const target = aliases.get(reference)
    return target && concrete.get(target) === 1 ? target : undefined
  }
}

/** Resolve a common tempo to the primary staff when the measures align. */
export function createAlignedTempoMeasureResolver(score: Score, resolve = createGlobalMeasureResolver(score)) {
  const primaryStaff = score.parts[0]?.staves[0]
  if (!primaryStaff) return resolve

  let primaryStart = 0
  const primaryTiming = primaryStaff.measures.map(measure => {
    const length = measureDurationTicks(measure)
    const timing = { id: measure.id, start: primaryStart, length }
    primaryStart += length
    return timing
  })
  const aligned = new Map<string, string>()
  for (const part of score.parts) {
    for (const staff of part.staves) {
      if (staff === primaryStaff) continue
      let start = 0
      staff.measures.forEach((measure, index) => {
        const length = measureDurationTicks(measure)
        const primary = primaryTiming[index]
        if (primary?.start === start && primary.length === length && resolve(primary.id) === primary.id) {
          aligned.set(measure.id, primary.id)
        }
        start += length
      })
    }
  }

  return (reference: string) => {
    const id = resolve(reference)
    return id === undefined ? undefined : aligned.get(id) ?? id
  }
}
