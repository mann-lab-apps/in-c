import { createScoreRepeatPlaybackPlan, inspectAlternativeEndingRepeats, scoreRepeatSource, type Measure, type Score } from '../../../score-core'
import { musicXmlBarlineStaff } from '../../../musicxml/barline-scope'
import { createPartOptionLabels } from './part-option-labels'

export class MusicXmlRepeatConflictError extends Error {
  constructor(message: string, readonly technicalMessage: string) {
    super(message)
    this.name = 'MusicXmlRepeatConflictError'
  }
}

// Describe only repeat/volta information the existing part-level XML barline
// cannot retain. The caller must still run the strict complete save signature.
export function createMusicXmlRepeatConflictError(score: Score, diagnostic: string): MusicXmlRepeatConflictError | undefined {
  const canonical = scoreRepeatSource(score)
  if (!canonical) return undefined
  const shape = (measure: Measure) => JSON.stringify({ repeat: measure.repeat ?? null, volta: measure.volta ?? null })
  const labels = createPartOptionLabels(score.parts)
  const locations: { label: string; path: string }[] = []
  for (const [partIndex, part] of score.parts.entries()) {
    if (!part.staves.length) continue
    const source = musicXmlBarlineStaff(score, part)
    for (const [staffIndex, staff] of part.staves.entries()) {
      if (staff === source || !staff.measures.some(measure => measure.repeat?.start || measure.repeat?.end || measure.volta)) continue
      const index = staff.measures.findIndex((measure, index) => shape(measure) !== shape(source.measures[index]))
      if (index < 0) continue
      const measure = staff.measures[index]
      locations.push({
        label: `${labels[partIndex]} · 보표 ${staffIndex + 1} · ${measure.number}마디`,
        path: `parts[${partIndex}].staves[${staffIndex}].measures[${index}] (${part.id}/${staff.id}/${measure.id})`
      })
    }
  }
  if (!locations.length) {
    for (const group of inspectAlternativeEndingRepeats(canonical.measures).groups.values()) {
      const marker = group.legacySecondMarkers[0]
      if (!marker) continue
      return new MusicXmlRepeatConflictError(
        `MusicXML 저장 검증에 실패했습니다. ${marker.number}마디의 기존 2번 볼타는 여러 끝 도돌이표가 있는 반복에서 구조 유지 MusicXML로 저장하면 재생 순서가 달라집니다. 기존 연주 순서는 반복 펼치기 MusicXML 사본을 사용해 주세요.`,
        `${diagnostic}\nLegacy second ending at measure ${marker.number} (${marker.id}) uses different playback from shared-opening alternative repeats in MusicXML.`
      )
    }
    return undefined
  }
  return new MusicXmlRepeatConflictError(
    `MusicXML 저장 검증에 실패했습니다. 보표별 반복·볼타 설정이 달라 MusicXML로 모두 보존할 수 없습니다. 프로젝트로 저장해 원본을 유지해 주세요. 확인할 위치: ${locations[0].label}${locations.length > 1 ? ` 외 ${locations.length - 1}곳` : ''}`,
    `${diagnostic}\n${locations.map(location => location.path).join('\n')}`
  )
}

// Private Studio report context, not a MusicXML serializer warning or project field.
export interface StudioPartRepeatProjectionWarning {
  code: 'studio-part-repeat-projection'
  summary: string
  message: string
  path: string
  measureId: string
  measureNumber: number
}

export interface StudioRepeatPlaybackWarning {
  code: 'studio-repeat-playback'
  summary: string
  message: string
  path: string
  measureId: string
  measureNumber: number
}

export function collectMusicXmlRepeatPlaybackWarnings(score: Score): StudioRepeatPlaybackWarning[] {
  const source = scoreRepeatSource(score)
  if (!source) return []
  const warnings: StudioRepeatPlaybackWarning[] = []
  const hasReturn = score.parts.some(part => part.staves.some(staff => staff.measures.some(measure =>
    measure.navigation?.some(mark => mark.type === 'dacapo' || mark.type === 'dalsegno')
  )))
  if (hasReturn) {
    const plan = createScoreRepeatPlaybackPlan(score)
    const jump = plan?.entries.findIndex(entry => entry.navigationJump) ?? -1
    const departure = jump > 0 ? plan?.entries[jump - 1] : undefined
    if (departure) {
      const measure = source.measures[departure.measureIndex]
      warnings.push({
        code: 'studio-repeat-playback',
        summary: `${measure.number}마디 · 재생 이동 표지는 다른 악보 앱에서 다르게 재생될 수 있습니다. 같은 연주 순서가 필요하면 반복 펼치기 MusicXML 사본을 사용해 주세요.`,
        message: 'The structure contains a performed return jump. Other MusicXML readers may play a different route.',
        path: `measure ${measure.number} (${source.id}/${measure.id})`,
        measureId: measure.id,
        measureNumber: measure.number
      })
    }
  }
  const lastPart = score.parts.at(-1)
  if (score.parts.length < 2 || !lastPart?.staves.length) return warnings
  // Some MusicXML readers derive playback from the last part's barlines.
  const lastStaff = musicXmlBarlineStaff(score, lastPart)
  const index = source.measures.findIndex((measure, index) => {
    const repeat = measure.repeat
    const lastRepeat = lastStaff.measures[index]?.repeat
    // An omitted forward repeat at the start still repeats from measure one.
    const differentStart = index > 0 && Boolean(repeat?.start) !== Boolean(lastRepeat?.start)
    const differentEnd = Boolean(repeat?.end) !== Boolean(lastRepeat?.end)
    const differentCount = repeat?.end && lastRepeat?.end && (repeat.times ?? 2) !== (lastRepeat.times ?? 2)
    return differentStart || differentEnd || differentCount
  })
  if (index < 0) return warnings
  const measure = source.measures[index]
  warnings.push({
    code: 'studio-repeat-playback',
    summary: `${measure.number}마디 · 파트마다 도돌이표 위치나 반복 횟수가 달라 다른 악보 앱에서 반복 재생이 달라질 수 있습니다. 같은 연주 순서가 필요하면 반복 펼치기 MusicXML 사본을 사용해 주세요.`,
    message: 'The last part has repeat positions or counts that differ from the Studio playback source.',
    path: `measure ${measure.number} (${source.id}/${measure.id}); last part ${lastPart.id} (${lastStaff.id})`,
    measureId: measure.id,
    measureNumber: measure.number
  })
  return warnings
}

export function collectPartRepeatProjectionWarnings(original: Score, projected: Score, partId: string): StudioPartRepeatProjectionWarning[] {
  const sources = original.parts.filter(part => part.id === partId)
  const targets = projected.parts.filter(part => part.id === partId)
  if (sources.length !== 1 || targets.length !== 1) return []
  const part = sources[0], target = targets[0], partIndex = original.parts.indexOf(part)
  const label = createPartOptionLabels(original.parts)[partIndex]
  const shape = (measure: Measure) => JSON.stringify({ repeat: measure.repeat ?? null, volta: measure.volta ?? null })
  return part.staves.flatMap((staff, staffIndex) => {
    if (!staff.measures.some(measure => measure.repeat?.start || measure.repeat?.end || measure.volta)) return []
    const matches = target.staves.filter(candidate => candidate.id === staff.id)
    if (matches.length !== 1 || matches[0].measures.length !== staff.measures.length) return []
    const index = staff.measures.findIndex((measure, index) => shape(measure) !== shape(matches[0].measures[index]))
    if (index < 0) return []
    const measure = staff.measures[index]
    return [{
      code: 'studio-part-repeat-projection' as const,
      summary: `${label} · 보표 ${staffIndex + 1} · ${measure.number}마디 · 파트보는 총보 공통 반복으로 내보냈습니다. 보표별로 다른 반복·볼타 설정은 사본에 포함되지 않습니다. 원본 프로젝트를 함께 보관해 주세요.`,
      message: 'Independent staff repeat and volta settings were replaced by the performed full-score sequence in the selected part copy.',
      path: `score.parts[${partIndex}].staves[${staffIndex}].measures[${index}] (${part.id}/${staff.id}/${measure.id})`,
      measureId: measure.id,
      measureNumber: measure.number
    }]
  })
}
