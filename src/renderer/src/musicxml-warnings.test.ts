import { describe, expect, it } from 'vitest'
import type { MusicXmlImportReport } from '../../musicxml'
import {
  createMusicXmlReportPanelState,
  describeMusicXmlImportResult,
  describeMusicXmlWarning,
  describeMusicXmlWriteResult,
  formatMusicXmlWarningMeta,
  summarizeMusicXmlWarnings
} from './musicxml-warnings'

function warning(message: string): MusicXmlImportReport['warnings'][number] {
  return { code: 'unsupported-notation', message, path: 'part[2].measure[7]', measureNumber: 7 }
}

function summary(...messages: string[]) {
  const warnings = messages.map(warning)
  return summarizeMusicXmlWarnings({ kind: 'import', fileName: 'a.mxl', snapshotId: 1, warnings })
}

describe('MusicXML warning reports', () => {
  it('gives reimports distinct snapshots and keeps earlier reports intact', () => {
    const warnings = [warning('unknown')]
    const first = createMusicXmlReportPanelState('import', 'a.mxl', { warnings })
    const next = createMusicXmlReportPanelState('import', 'a.mxl', { warnings })
    expect(first?.snapshotId).not.toBe(next?.snapshotId)
    warnings.length = 0
    expect(first?.warnings).toHaveLength(1)
    expect(createMusicXmlReportPanelState('import', 'a.mxl', { warnings })).toBeUndefined()
  })

  it.each([
    ['note instrument', '악기 지정별'],
    ['credit content', '페이지별'],
    ['creator metadata', '저자별'],
    ['rest staff placement', '마디별']
  ])('groups repeated %s warnings by the appropriate subject', (kind, heading) => {
    const message = `Unrepresented ${kind} `
    expect(summary(message)).toBeUndefined()
    expect(summary(message + '1', message + '2')?.title).toBe(`${heading} 경고 상세 2개`)
    expect(summary(message, 'unknown')).toBeUndefined()
  })

  it('combines lyric style and weight without collapsing unrelated or exported instructions', () => {
    const style = 'Unrepresented lyric font-style italic'
    const weight = 'Unrepresented lyric font-weight bold'
    expect(summary(style, weight)?.summary).toContain('굵게·기울임')
    expect(summary(style, 'Unrepresented lyric visibility hidden')).toBeUndefined()
    expect(summarizeMusicXmlWarnings({
      kind: 'export', snapshotId: 1, fileName: 'a.mxl', warnings: [warning(style), warning(weight)]
    })).toBeUndefined()
  })

  it('only combines member ties with the exact technical instruction message', () => {
    const tie = 'Member-specific chord ties in measure 1'
    const technical = 'technical playing instructions are not imported yet.'
    expect(summary(technical, tie)?.summary).toContain('구성음별 타이와 연주 기법')
    expect(summary(tie, technical + ' new')).toBeUndefined()
  })

  it('prefers a specific notice but still uses the wider group for combined details', () => {
    const reference = warning('Unrepresented notation editorial reference x')
    const general = warning('Unrepresented notation editorial y')
    const result = (warnings: MusicXmlImportReport['warnings']) => describeMusicXmlImportResult('a', { warnings })
    expect(result([reference])).toContain('참고용 편집층')
    expect(result([reference, general])).toContain('편집자 주석')
    expect(summary(reference.message, general.message)?.summary).toContain('편집자 주석')
    expect(result([reference, { ...general, repeatCondition: 'tie' }])).toContain('원본을 보호')
  })

  it('keeps source location, zero-based event index and per-item pitch information', () => {
    const item = { ...warning('Unrepresented accidental appearance {"pitchAlter":1}'), eventIndex: 0 }
    expect(formatMusicXmlWarningMeta(item)).toBe('unsupported-notation · M7 · event 0')
    expect(describeMusicXmlWarning(item)).toContain('2번째 파트 · 7마디 · 원본의 임시표 기호')
    expect(describeMusicXmlWarning(warning('Unrepresented accidental appearance small'))).toContain('괄호·크기')
  })

  it('limits fallback messages to two examples and preserves the operation label', () => {
    const warnings = [1, 2, 3].map(measureNumber => ({
      ...warning('unknown'), code: 'unsupported-layout' as const, measureNumber
    }))
    const reopened = describeMusicXmlImportResult('a', { warnings }, true)
    const saved = describeMusicXmlWriteResult('a', { warnings }, 'save')
    expect(reopened).toContain('다시 열었습니다. MusicXML 경고 3개')
    expect(saved).toContain('저장했습니다. MusicXML 내보내기 경고 3개')
    for (const message of [reopened, saved]) {
      expect(message).toMatch(/1마디.*2마디.*외 1개$/)
      expect(message).not.toContain('3마디')
    }
  })
})
