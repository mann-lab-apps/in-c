import { studioOrnamentOptions } from '../editor/korean-music-terms'
import { partSwingProjectionMessagePrefix, partSwingProjectionSummary } from '../editor/part-swing-export'
import { describeUnsupportedChordTie, warningSamples } from '../warning-summary'
import type { MidiExportWarning } from './serialize-midi'

function describeMidiWarningPosition(warning: MidiExportWarning): string {
  const owner = /^part\[(\d+)\]\.staff\[(\d+)\]/.exec(warning.path)
  return (owner ? `${owner[1]}번째 파트 · 보표 ${owner[2]} · ` : '') +
    (warning.measureNumber === undefined ? '' : `${warning.measureNumber}마디 · `)
}

export function describeMidiWarning(warning: MidiExportWarning): string {
  if (warning.code === 'unsupported-midi-navigation') {
    return `${warning.message} MIDI에는 악보 순서와 일반 도돌이표를 적용한 연주가 기록됐습니다.`
  }
  if (warning.code === 'unsupported-midi-swing') {
    if (warning.message.startsWith(partSwingProjectionMessagePrefix)) return partSwingProjectionSummary
    return '저장된 전역 스윙 설정을 현재 악보에 적용할 수 없어 MIDI는 직선 리듬으로 내보냈습니다. 보표별 박자와 마디 길이를 확인해 주세요. 설정은 프로젝트 또는 MusicXML에 보관됩니다.'
  }
  if (warning.code === 'unsupported-midi-grace') {
    return `${describeMidiWarningPosition(warning)}꾸밈음의 별도 발음은 MIDI에 포함되지 않았습니다. 본음은 유지됩니다. 표기는 프로젝트 또는 MusicXML로 보관해 주세요.`
  }
  if (warning.code === 'unsupported-midi-expression') {
    const expanded = warning.ornament === 'tremolo' ? '트레몰로의 반복 음열'
      : studioOrnamentOptions.find(option => option.value === warning.ornament)?.label
    if (expanded && warning.ornamentOmission) {
      const reasons = {
        overlap: '같은 MIDI 채널에서 다른 음과 충돌해',
        resolution: 'MIDI 시간 해상도에 장식 음열을 담을 수 없어',
        'pitch-range': '보조음이 MIDI 음역을 벗어나'
      }
      const reason = reasons[warning.ornamentOmission]
      const phrase = warning.ornament === 'tremolo' ? expanded : `${expanded}의 장식 음열`
      return `${describeMidiWarningPosition(warning)}${phrase}은 ${reason} MIDI에 본음으로 기록했습니다.`
    }
    const kind = warning.path.endsWith('.tremolo') ? '트레몰로의 반복 음열'
      : warning.path.endsWith('.ornaments') ? '트릴의 교대 음열' : '장식 기호의 연주 음열'
    return `${describeMidiWarningPosition(warning)}${kind}은 MIDI에 포함되지 않았습니다. 본음은 유지됩니다. 프로젝트 또는 MusicXML을 보관하고 내보낸 재생을 비교해 주세요.`
  }
  if (warning.code === 'unsupported-chord-tie') return describeUnsupportedChordTie(warning)
  if (warning.code === 'shared-midi-channel') {
    const part = /^part\[(\d+)\]/.exec(warning.path)?.[1]
    return `${part ? `${part}번째 파트가` : '일부 파트가'} MIDI 채널을 다른 파트와 공유합니다. 음색·페달·겹치는 음이 서로 영향을 줄 수 있습니다. 파트보를 따로 내보내거나 결과를 비교해 주세요.`
  }
  if (warning.message.startsWith('Percussion notation ')) {
    return '타악기 표기가 있는 마디의 음은 MIDI에 포함되지 않았습니다. 원본은 프로젝트 파일로 보관해 주세요.'
  }
  if (warning.message.startsWith('Tab notation ')) {
    return 'TAB 표기가 있는 마디의 음은 MIDI에 포함되지 않았습니다. 원본은 프로젝트 파일로 보관해 주세요.'
  }
  return 'MIDI 지원 범위를 확인해 주세요. 자세한 내용은 기술 정보에서 볼 수 있습니다.'
}

export function describeMidiExportResult(
  fileName: string,
  warnings: MidiExportWarning[]
): string {
  const baseMessage = `${fileName}로 MIDI를 내보냈습니다.`

  if (warnings.length === 0) {
    return baseMessage
  }

  if (warnings.every(warning => warning.code === 'unsupported-midi-grace')) {
    return `${baseMessage} MIDI 경고 ${warnings.length}개: 경고 상세에서 꾸밈음 발음 누락을 확인해 주세요.`
  }

  if (warnings.every(warning => warning.code === 'unsupported-midi-expression')) {
    const kinds = warnings.some(warning => warning.ornament) ? '장식 기호' : '트릴·트레몰로'
    return `${baseMessage} MIDI 경고 ${warnings.length}개: 경고 상세에서 ${kinds} 연주 차이를 확인해 주세요.`
  }
  if (warnings.every(warning => warning.code === 'unsupported-midi-grace' || warning.code === 'unsupported-midi-expression')) {
    return `${baseMessage} MIDI 경고 ${warnings.length}개: 경고 상세에서 꾸밈음·장식 기호 연주 차이를 확인해 주세요.`
  }

  if (warnings.every(warning => warning.code === 'shared-midi-channel')) {
    return `${baseMessage} MIDI 경고 ${warnings.length}개: 경고 상세에서 파트 간 채널 공유를 확인해 주세요.`
  }

  return warningSamples(baseMessage, warnings, 'MIDI 경고', describeMidiWarning)
}
