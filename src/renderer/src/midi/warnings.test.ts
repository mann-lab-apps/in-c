import { describe, expect, it } from 'vitest'
import type { MidiExportWarning } from './serialize-midi'
import { describeMidiExportResult, describeMidiWarning } from './warnings'

const grace: MidiExportWarning = {
  code: 'unsupported-midi-grace', path: 'part[2].staff[1]', measureNumber: 4, message: 'Grace'
}
const expression: MidiExportWarning = {
  ...grace, code: 'unsupported-midi-expression', ornament: 'tremolo', ornamentOmission: 'resolution'
}

describe('MIDI warning text', () => {
  it('identifies the affected part, staff, measure and omission reason', () => {
    expect(describeMidiWarning(expression)).toBe(
      '2번째 파트 · 보표 1 · 4마디 · 트레몰로의 반복 음열은 MIDI 시간 해상도에 장식 음열을 담을 수 없어 MIDI에 본음으로 기록했습니다.'
    )
  })

  it('uses the short combined notice for grace and expression warnings', () => {
    expect(describeMidiExportResult('part.mid', [grace, expression])).toBe(
      'part.mid로 MIDI를 내보냈습니다. MIDI 경고 2개: 경고 상세에서 꾸밈음·장식 기호 연주 차이를 확인해 주세요.'
    )
  })

  it('preserves the first two messages in order and counts the rest for mixed categories', () => {
    const navigation: MidiExportWarning = { code: 'unsupported-midi-navigation', path: 'score', message: '이동' }
    const unknown: MidiExportWarning = { code: 'unsupported-midi-clef', path: 'part[1]', message: '' }
    const first = '이동 MIDI에는 악보 순서와 일반 도돌이표를 적용한 연주가 기록됐습니다.'
    const second = 'MIDI 지원 범위를 확인해 주세요. 자세한 내용은 기술 정보에서 볼 수 있습니다.'
    expect(describeMidiExportResult('all.mid', [navigation, unknown, grace, expression])).toBe(
      `all.mid로 MIDI를 내보냈습니다. MIDI 경고 4개: ${first}; ${second} 외 2개`
    )
  })

  it('keeps the plain success message when no warnings were emitted', () => {
    expect(describeMidiExportResult('clean.mid', [])).toBe('clean.mid로 MIDI를 내보냈습니다.')
  })
})
