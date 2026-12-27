export function describeUnsupportedChordTie(warning: { measureNumber?: number }, context: 'current' | 'export' = 'export'): string {
  const position = warning.measureNumber === undefined ? '' : `${warning.measureNumber}마디 · `
  return context === 'current'
    ? `${position}서로 다른 화음을 잇는 타이는 지원하지 않습니다. 재생과 MusicXML 결과가 다를 수 있습니다. 원본 프로젝트는 보존됩니다. 음표를 선택하고 T로 타이를 해제해 주세요.`
    : `${position}서로 다른 화음을 잇는 타이는 지원하지 않습니다. 내보낸 파일에는 기존 타이가 포함되어 재생과 MusicXML 결과가 다를 수 있습니다. 원본 프로젝트를 보관하고, 수정한 내용은 다시 내보내 주세요.`
}

export function warningSamples<T>(
  baseMessage: string,
  warnings: readonly T[],
  label: string,
  describe: (warning: T) => string
): string {
  const samples = warnings.slice(0, 2).map(describe)
  const remainingCount = warnings.length - samples.length
  const remainingMessage = remainingCount > 0 ? ` 외 ${remainingCount}개` : ''

  return `${baseMessage} ${label} ${warnings.length}개: ${samples.join('; ')}${remainingMessage}`
}
