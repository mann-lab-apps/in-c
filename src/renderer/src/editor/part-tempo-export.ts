import { createGlobalMeasureResolver, measureDurationTicks, type Score } from '../../../score-core'

/** Private part-copy context. Live part view/PDF and the saved score keep their
 * existing owners. For equal measure grids, all score-common tempo directions
 * belong at the same time in a part copy, regardless of their source staff ID.
 */
export function preparePartTempoExport(source: Score, projected: Score): Score {
  if (!source.tempoEvents?.length || projected.parts.length !== 1) return projected
  const reference = source.parts[0]?.staves[0]?.measures
  const target = projected.parts[0].staves[0]?.measures
  if (!reference?.length || !target) return projected
  const durations = reference.map(measureDurationTicks)
  const staves = [...source.parts.flatMap(part => part.staves), ...projected.parts[0].staves]
  const resolve = createGlobalMeasureResolver(source)
  // The live projection may match a printed number on a different staff.
  // On unequal grids retain only the selected part's own anchors, resolving
  // aliases against the full score before detaching the part.
  if (staves.some(staff => staff.measures.length !== durations.length ||
    staff.measures.some((measure, index) => measureDurationTicks(measure) !== durations[index]))) {
    const owned = new Set(projected.parts[0].staves.flatMap(staff => staff.measures.map(measure => measure.id)))
    const tempoEvents = source.tempoEvents.flatMap(event => {
      const measureId = resolve(event.measureId)
      if (!measureId || !owned.has(measureId)) return []
      return [measureId === event.measureId ? event : { ...event, measureId }]
    })
    if (!tempoEvents.length && !projected.tempoEvents?.length) return projected
    return { ...projected, tempoEvents }
  }
  const indices = new Map(source.parts.flatMap(part => part.staves.flatMap(staff =>
    staff.measures.map((measure, index) => [measure.id, index] as const))))
  const tempoEvents = [] as NonNullable<Score['tempoEvents']>
  for (const event of source.tempoEvents) {
    const id = resolve(event.measureId)
    const index = id === undefined ? undefined : indices.get(id)
    if (index === undefined || !target[index]) return projected
    const measureId = target[index].id
    tempoEvents.push(measureId === event.measureId ? event : { ...event, measureId })
  }
  // Preserve the source order, including multiple instructions at the same tick.
  return { ...projected, tempoEvents }
}

export function describePartTempoOmission(source: Score, part: Score | undefined): string {
  return part && (part.tempoEvents?.length ?? 0) < (source.tempoEvents?.length ?? 0)
    ? ' 마디 구성이 달라 다른 파트의 위치별 빠르기는 이 사본에 포함되지 않았습니다.'
    : ''
}
