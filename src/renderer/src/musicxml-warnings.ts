import type { MusicXmlExportReport, MusicXmlImportReport } from '../../musicxml'
import type { StudioPartRepeatProjectionWarning, StudioRepeatPlaybackWarning } from './editor/musicxml-repeat-conflicts'
import type { StudioPartSwingProjectionWarning } from './editor/part-swing-export'
import { describeUnsupportedChordTie, warningSamples } from './warning-summary'

type MusicXmlReportWarning =
  | MusicXmlImportReport['warnings'][number]
  | MusicXmlExportReport['warnings'][number]
  | StudioPartRepeatProjectionWarning
  | StudioPartSwingProjectionWarning
  | StudioRepeatPlaybackWarning

export interface MusicXmlReportPanelState {
  snapshotId: number
  fileName: string
  kind: 'import' | 'export'
  warnings: MusicXmlReportWarning[]
}

// A snapshot ID only identifies the current UI report.
let musicXmlReportSequence = 0

export function createMusicXmlReportPanelState(
  kind: MusicXmlReportPanelState['kind'],
  fileName: string,
  report: MusicXmlImportReport | MusicXmlExportReport,
  studioWarnings: readonly MusicXmlReportWarning[] = []
): MusicXmlReportPanelState | undefined {
  if (report.warnings.length + studioWarnings.length === 0) {
    return undefined
  }

  return {
    snapshotId: ++musicXmlReportSequence,
    fileName,
    kind,
    warnings: [...report.warnings, ...studioWarnings]
  }
}

const memberSpecificChordTieImportMessage = '구성음별 타이는 지원하지 않아 원래 연결 범위를 보존하지 못했습니다. 원본 MusicXML을 함께 보관하고 가져온 화음의 타이와 재생을 확인해 주세요.'

const restStaffPlacementWarning = 'Unrepresented rest staff placement '
const restStaffPlacementMessage = '쉼표의 원래 세로 위치는 보존하지 못했습니다. Studio는 쉼표를 자동 배치합니다. 원본 MusicXML을 보관하고 화면과 출력의 쉼표 위치를 비교해 주세요.'

const creatorMetadataMessage = '원본의 일부 저자 이름·역할은 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 저자 목록과 다시 내보낸 파일을 비교해 주세요.'
const barlineFermataMessage = '마디선의 페르마타를 가져오지 못했습니다. 원본 MusicXML을 보관하고 기호·재생·다시 내보낸 파일을 비교해 주세요.'
const barlineNavigationMessage = '마디선의 세뇨·코다 정보를 가져오지 못했습니다. 원본 MusicXML을 보관하고 기호·재생 이동·다시 내보낸 파일을 비교해 주세요.'
const noteLedgerMessage = '음표의 덧줄 숨김 설정은 보존하지 못했습니다. 원본 MusicXML을 보관하고 덧줄과 다시 내보낸 표기를 비교해 주세요.'
const noteDotMessage = '음가 점의 숨김 설정은 보존하지 못했습니다. 원본 MusicXML을 보관하고 점 표시와 다시 내보낸 표기를 비교해 주세요.'
const accidentalAppearanceMessage = '임시표의 원래 기호나 괄호·크기·주의·편집 지정 일부를 보존하지 못했습니다. 원본 MusicXML을 보관하고 임시표 표시와 다시 내보낸 표기를 비교해 주세요.'
const graceTimingMessage = '꾸밈음의 원래 연주 시간 지정은 보존하지 못했습니다. 앞뒤 음에서 차용하거나 추가하는 시간은 현재 재생·사본에 반영되지 않습니다. 원본 MusicXML을 보관하고 꾸밈음 재생과 다시 내보낸 파일을 비교해 주세요.'
const graceAppearanceMessage = '꾸밈음의 원래 기보 음가·점 표기는 보존하지 못했습니다. 현재는 기본 8분 모양으로 표시됩니다. 원본 MusicXML을 보관하고 꾸밈음 모양과 다시 내보낸 표기를 비교해 주세요.'
const cueNoteKindMessage = '원본의 큐 표기 구분은 보존하지 못했습니다. 재생에 포함되는 음과 표기 크기가 원본과 다를 수 있으므로 원본 MusicXML을 보관하고 재생·재출력을 비교해 주세요.'

const barlineNames: Record<string, string> = { 'light-light':'이중 마디선', dashed:'대시 마디선', dotted:'점선 마디선',
  heavy:'굵은 마디선', 'light-heavy':'끝 마디선', 'heavy-light':'굵고 가는 마디선', 'heavy-heavy':'굵은 이중 마디선',
  tick:'짧은 마디선', short:'짧은 마디선', none:'숨긴 마디선', regular:'일반 마디선' }

const navigationNames: Record<string, string> = { dacapo: 'D.C. 재생 이동', dalsegno: 'D.S. 재생 이동',
  segno: '세뇨 재생 위치', coda: '코다 재생 위치', tocoda: '코다로 재생 이동', fine: 'Fine 종료',
  'forward-repeat': '표시 없는 반복 시작' }

const workMovementSubjects: Record<string, string> = { 'work.work-number':'작품번호는', 'movement-number':'악장번호는', 'movement-title':'별도 악장 제목은' }

const tempoBeatNames: Record<string, string> = { whole:'온음표',half:'2분음표',quarter:'4분음표',eighth:'8분음표','16th':'16분음표','32nd':'32분음표','64th':'64분음표' }

const technicalInstructions = 'technical playing instructions are not imported yet.'
const knownMessages: Record<string, string> = {
  'Only single damper pedal start/stop/change playback is imported; other pedal types and line geometry are not represented.':
    '페달의 일부 종류와 선 모양은 가져오지 못했습니다. 지원하는 댐퍼 페달 재생 정보만 가져옵니다. 원본 MusicXML을 보관하고 표기를 비교해 주세요.',
  'Explicit stem hiding is not represented by the current note model. Keep the original MusicXML and compare notation and re-export.':
    '원본의 줄기 숨김 지정은 보존하지 못했습니다. 원본 MusicXML을 보관하고 표기·재출력을 비교해 주세요.',
  '마디 안 음자리표 변경의 위치는 보존하지 못합니다. 가져온 악보의 음자리표를 원본과 비교하세요.':
    '마디 안 음자리표 변경의 위치는 보존하지 못합니다. 원본 MusicXML을 보관하고 음자리표를 비교해 주세요.',
  'let-ring tie notation is not imported yet.':
    '울림 유지 타이 표기를 가져오지 못했습니다. 원본 MusicXML을 보관하고 표기를 비교해 주세요.',
  'Member-specific chord ties are not represented by the event-level tie model. Keep the original MusicXML and compare imported ties and playback.':
    memberSpecificChordTieImportMessage,
  'Staff size and system spacing percentages are preserved in projects, not MusicXML page defaults.':
    '보표 크기와 악보단 간격 비율은 MusicXML에 포함되지 않습니다. 프로젝트 파일을 함께 보관해 주세요.',
  'Physical page settings require a positive millimeters/tenths scale; no scale was inferred.':
    '용지 설정의 실제 단위를 확인할 수 없어 가져오지 못했습니다. 원본의 용지·여백 설정을 확인해 주세요.',
  'Custom or incomplete paper dimensions are not represented by A4/Letter settings.':
    '원본 용지는 지원하는 A4·Letter 규격과 달라 가져오지 못했습니다. 출력 전에 용지 크기를 확인해 주세요.',
  'Asymmetric, incomplete or unsupported page margins were not averaged or clamped.':
    '서로 다르거나 지원 범위를 벗어난 여백은 가져오지 못했습니다. 출력 전에 원본과 여백을 비교해 주세요.',
  'Page-specific page layout is not represented by the score-wide page settings.':
    '페이지마다 다른 용지·여백 설정은 가져오지 못했습니다. 전체 악보의 설정만 적용되므로 출력 결과를 확인해 주세요.',
  'Manual span placement and shape are preserved in Chromatics projects, not MusicXML export.':
    '슬러·헤어핀의 수동 배치는 프로젝트 파일에 보존됩니다. MusicXML에는 수동 배치가 포함되지 않습니다.',
  'PDF page setup is not exported to MusicXML yet; MusicXML consumers may use their own page settings.':
    'PDF 용지·여백 설정은 MusicXML에 포함되지 않습니다. 받는 앱에서 페이지 설정을 확인해 주세요.',
  'system break has no aligned score measure and was not exported to MusicXML.':
    '마디 위치를 찾을 수 없어 시스템 나누기를 내보내지 못했습니다. 악보의 마디 배치를 확인해 주세요.',
  'page break has no aligned score measure and was not exported to MusicXML.':
    '마디 위치를 찾을 수 없어 페이지 나누기를 내보내지 못했습니다. 악보의 마디 배치를 확인해 주세요.',
  [technicalInstructions]:
    '연주 기법 표기를 가져오지 못했습니다. 원본 악보와 비교해 주세요.'
}

const detailMessages: ReadonlyArray<[string, string | ((message: string) => string)]> = [
  ['Unrepresented part name display ', '별도로 지정된 파트 이름·약칭의 표시 설정은 보존하지 못했습니다. 원본 MusicXML을 보관하고 파트 이름·약칭과 다시 내보낸 파일을 비교해 주세요. 이 안내로 표시 내용이나 서식이 복원되지는 않습니다.'],
  ['Unresolved XML text reference ', '일부 XML 글자 참조를 해석하지 못해 이름이 남았습니다. 원본 MusicXML을 보관하고 제목·파트 이름·가사와 다시 내보낸 파일을 비교해 주세요. 이 안내로 원래 글자가 복원되지는 않습니다.'],
  ['Source measure identifiers normalized ', '문자·0·중복 등이 포함된 원본 마디 번호를 이 파트의 순서 번호로 읽었습니다. 원본 표시번호는 보존하지 못했습니다. 원본 MusicXML을 보관하고 번호와 재내보내기를 비교해 주세요.'],
  ['Unrepresented measure number text ', '원본 마디 번호 문구는 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 번호 문구와 재내보내기를 비교해 주세요.'],
  ['Unrepresented measure numbering setting ', '원본 마디 번호 표시설정은 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 번호 표시와 재내보내기를 비교해 주세요.'],
  ['Unrepresented figured-bass ', '원본 숫자저음 데이터는 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 표기·재내보내기를 비교해 주세요.'],
  ['Unrepresented words components ', '여러 조각으로 작성된 글자는 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 보표·빠르기 글자와 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented dynamic marking ', '복합 또는 미지원 셈여림 표기는 그대로 가져오지 못했습니다. 일부 값만 남거나 기호가 빠질 수 있습니다. 원본 MusicXML을 보관하고 셈여림 표기와 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented hairpin stop position ', '헤어핀의 원래 종료 위치를 보존하지 못해 끝 음표·쉼표의 시작에 연결했습니다. 원본 MusicXML을 보관하고 기술 정보에서 종료 위치를 확인해 주세요.'],
  ['Unrepresented hairpin continuation appearance ', '줄바꿈 헤어핀의 이어지는 조각에 지정된 서식은 보존하지 못했습니다. 시작·끝은 가져왔으며 조각은 자동으로 배치합니다. 원본 MusicXML을 보관하고 출력과 비교해 주세요.'],
  ['Unrepresented note-attached dynamics ', '음표·쉼표에 직접 붙은 셈여림 기호는 가져오지 못했습니다. 원본 MusicXML을 보관하고 해당 음표·쉼표의 셈여림과 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented dynamic scope ', '셈여림의 마디 안 위치·성부 지정은 보존하지 못했습니다. 현재 악보는 마디 단위 값으로 저장하며 첫 번째 값을 표시·재생합니다. 원본 MusicXML을 보관하고 셈여림 적용 범위와 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented rehearsal components ', '여러 조각으로 작성된 연습표 글자는 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 연습표와 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented words font-family ', '글자의 지정 글꼴은 보존하지 못했습니다. 글자 내용과 재생 의미는 유지됩니다. 원본 MusicXML을 보관하고 글자 서식과 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented words font-size ', '글자의 지정 크기는 보존하지 못했습니다. 글자 내용과 재생 의미는 유지됩니다. 원본 MusicXML을 보관하고 글자 서식과 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented words color ', '글자의 지정 색은 보존하지 못했습니다. 글자 내용과 재생 의미는 유지됩니다. 원본 MusicXML을 보관하고 글자 색과 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented words font-style ', '글자의 명시적 기울임 서식은 보존하지 못했습니다. 원본 MusicXML을 보관하고 글자 서식과 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented swing playback scope or ratio.', '원본의 스윙·스트레이트 재생 지시를 보존하지 못했습니다. 모든 파트의 시작에서 일치하는 8분·16분의 2:1·3:2 스윙을 지원합니다. 원래 지시의 값과 위치는 기술 정보에서 확인하세요.'],
  ['Swing playback setting retained but staff meters or lengths differ.', '스윙 설정은 보존했지만 보표별 박자·마디 길이가 달라 직선 리듬으로 재생합니다. 원본 MusicXML을 보관하고 재생을 비교해 주세요.'],
  ['Unrepresented staff text font-weight ', '보표 글자의 굵게 서식은 보존하지 못했습니다. 글자 내용은 유지됩니다. 원본 MusicXML을 보관하고 글자 서식과 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented individual staff size ', '원본의 개별 보표 크기 또는 기보 배율 지정은 보존하지 못했습니다. PDF 전체 보표 크기 설정과는 다릅니다. 원본 MusicXML을 보관하고 보표와 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented staff usage ', '보표의 대체·큐·편집 용도는 보존하지 못했습니다. 일반 보표로 처리되어 재생과 출력이 원본과 다를 수 있습니다. 원본 MusicXML을 보관하고 재생·보표·다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented staff visibility ', '숨김으로 지정된 보표의 표시 설정은 보존하지 못했습니다. 화면과 출력에 나타날 수 있으므로 원본 MusicXML을 보관하고 보표와 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented staff line count ', '원본의 보표 줄 수는 보존하지 못했습니다. 현재는 5선 보표로 표시됩니다. 원본 MusicXML을 보관하고 보표와 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented part-symbol ', '다중 보표의 원본 묶음 모양·범위는 보존하지 못했습니다. 원본 MusicXML을 보관하고 괄호·마디선과 다시 내보낸 파일을 비교해 주세요. 이 안내로 원본 배치가 복원되는 것은 아닙니다.'],
  ['Multiple repeat ends with unresolved ending passes.', '여러 끝 도돌이표에 연결된 볼타의 회차를 확정하지 못했습니다. 가져온 괄호와 도돌이표는 표시됩니다. 원본 MusicXML과 실제 재생 순서를 비교해 주세요.'],
  ['Volta passes outside the repeat count:', '도돌이표의 반복 횟수를 넘는 볼타 회차는 재생되지 않습니다. 괄호는 악보에 남습니다. 반복 횟수와 볼타 회차를 확인해 주세요.'],
  ['Volta with unspecified repeat passes:', '회차 번호가 없는 볼타 괄호는 표시합니다. 재생할 회차가 지정되어 있지 않아 이 볼타에서 회차 제한을 적용하지 않습니다. 원본 MusicXML과 재생을 비교해 주세요.'],
  ['Unrepresented volta appearance ', '볼타의 원래 문구·숨김·열린 끝 설정 중 일부를 보존하지 못했습니다. 원본 MusicXML을 보관하고 화면의 볼타와 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented key signature appearance ', '조표 숨김, 기호의 옥타브 또는 조표를 취소하는 제자리표의 표시나 위치를 보존하지 못했습니다. 원본 MusicXML을 보관하고 화면과 다시 내보낸 파일의 조표를 비교해 주세요.'],
  ['Unrepresented time signature appearance ', '박자표의 표시 숨김이나 기호 모양을 보존하지 못했습니다. 원본 MusicXML을 보관하고 화면과 다시 내보낸 파일의 박자표를 비교해 주세요.'],
  ['Unrepresented positioned time signature ', '마디 안이나 마지막 마디 끝에서 박자표가 바뀌는 위치는 보존하지 못했습니다. 원본 MusicXML을 보관하고 마디 길이와 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented positioned key signature ', '마디 안이나 마지막 마디 끝에서 조표가 바뀌는 위치는 보존하지 못했습니다. 원본 MusicXML을 보관하고 조표와 다시 내보낸 파일을 비교해 주세요.'],
  ['Moved transposition before first pitched content ', '쉼표 뒤 첫 음부터 적용되는 이조를 마디 시작에 배치했습니다. 재생 음높이는 유지됩니다. 기술 정보에서 원래 위치와 값을 확인해 주세요.'],
  ['Unrepresented pickup forward duration ', '시간 이동(forward)으로 남긴 무음 구간을 보존하지 못해 못갖춘마디가 짧아졌습니다. 기술 정보에서 길이를 확인하고 재생 시점과 다시 내보낸 파일을 원본과 비교해 주세요.'],
  ['Unrepresented chord member duration ', '화음 구성음의 개별 길이를 보존하지 못했습니다. 현재는 화음 전체에 같은 길이를 적용합니다. 기술 정보에서 원래 값과 적용된 길이를 확인해 주세요.'],
  ['Unrepresented in-measure transposition ', '마디 안에서 이조가 바뀌는 위치는 보존하지 못했습니다. 원본 MusicXML을 보관하고 재생 음높이와 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented part-group ', '원본 파트 묶음 지정은 보존하지 못했습니다. 원본 MusicXML을 보관하고 묶음·괄호와 다시 내보낸 파일을 비교해 주세요. 이 안내로 괄호가 복원되는 것은 아닙니다.'],
  ['Unrepresented harmony visibility ', '숨김으로 지정된 코드 심벌의 표시 설정은 보존하지 못했습니다. 화면과 출력에 나타날 수 있으므로 원본 MusicXML을 보관하고 사본을 비교해 주세요.'],
  ['Unrepresented stacked harmony ', '한 코드 심벌 안에 쌓은 여러 화음의 구조는 보존하지 못했습니다. 코드 글자도 빠질 수 있습니다. 원본 MusicXML을 보관하고 기술 정보와 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented relative harmony ', '로마 숫자·숫자 코드의 상대 화성 정보는 보존하지 못했습니다. 표시 글자와 원래 화성 구조는 별개입니다. 원본 MusicXML을 보관하고 기술 정보를 확인해 주세요.'],
  ['Unrepresented chord degree ', '코드 심벌의 추가·변경·생략 구성음 정보는 보존하지 못했습니다. 코드 글자가 같아도 구성음 구조는 다를 수 있습니다. 원본 MusicXML을 보관하고 코드와 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented fretboard diagram ', '원본 코드 심벌의 프렛보드 그림은 현재 악보에 보존하지 못했습니다. 코드 글자와 그림은 별개입니다. 원본 MusicXML을 보관하고 그림과 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented concert-score part settings ', '실음 악보에 지정된 파트보의 음자리표·이조 설정을 보존하지 못했습니다. 원본 MusicXML을 보관하고 파트보의 표기와 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented multimeasure rest grouping ', '원본의 쉼표 묶음 지시는 보존하지 못했습니다. 현재는 각 마디의 쉼표로 표시합니다. 원본 MusicXML을 보관하고 총보·파트보와 재출력을 비교해 주세요.'],
  ['Unrepresented measure repeat ', '원본의 마디 반복 기호는 보존하지 못했습니다. 현재는 XML에 명시된 음표를 사용합니다. 원본 MusicXML을 보관하고 반복 기호·재생·재출력을 비교해 주세요.'],
  ['Unrepresented beat repeat ', '원본의 박 반복 기호는 보존하지 못했습니다. 현재는 XML에 명시된 음표를 사용합니다. 원본 MusicXML을 보관하고 박 반복 기호·재생·재출력을 비교해 주세요.'],
  ['Unrepresented slash notation ', '원본의 박·리듬 슬래시 표기는 보존하지 못했습니다. 현재는 XML에 명시된 음표를 사용합니다. 원본 MusicXML을 보관하고 슬래시 표기·재생·재출력을 비교해 주세요.'],
  ['Unrepresented additional notation (accidental-mark', '원본의 독립 임시표는 현재 악보에 보존하지 못했습니다. 음표의 음높이 임시표와는 다른 표기입니다. 원본 MusicXML을 보관하고 표기와 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented additional notation (other-notation', '원본의 사용자 확장 표기는 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 표기와 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented additional notation ', '원본 아르페지오·글리산도 등의 추가 기호는 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 표기·재생·재내보내기를 비교해 주세요.'],
  ['Unrepresented lyric elision ', '가사 음절 사이의 연결 기호는 보존하지 못했습니다. 원본 MusicXML을 보관하고 가사 기호와 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented lyric font-style ', '가사 글자의 기울임 지정은 보존하지 못했습니다. 원본 MusicXML을 보관하고 가사 내용·서식과 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented lyric font-weight ', '가사 글자의 굵게 지정은 보존하지 못했습니다. 원본 MusicXML을 보관하고 가사 내용·서식과 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented lyric visibility ', '가사의 숨김 설정은 보존하지 못했습니다. 화면과 출력에 나타날 수 있으므로 원본 MusicXML을 보관하고 절별 가사와 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented note visibility ', '음표·쉼표의 숨김 설정은 보존하지 못했습니다. 화면과 출력에 나타날 수 있으므로 원본 MusicXML을 보관하고 표기와 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented notation visibility ', '표기 기호의 숨김 설정은 보존하지 못했습니다. 화면과 출력에 기호가 나타날 수 있으므로 원본 MusicXML을 보관하고 표기와 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented notation editorial reference ', '원본의 참고용 편집층 지정은 보존하지 못했습니다. 표기와 재생의 원래 구분이 달라질 수 있으므로 원본 MusicXML을 보관하고 비교해 주세요.'],
  ['Unrepresented notation editorial ', '원본의 편집자 주석·편집층 정보를 보존하지 못했습니다. 표시·재생·다시 내보낸 결과가 달라질 수 있으므로 원본 MusicXML을 보관하고 비교해 주세요.'],
  ['Unrepresented barline editorial reference ', '마디선의 참고용 편집층 지정은 보존하지 못했습니다. 표시·재생의 원래 구분이 달라질 수 있으므로 원본 MusicXML을 보관하고 비교해 주세요.'],
  ['Unrepresented barline editorial ', '마디선의 편집자 주석·편집층 정보를 보존하지 못했습니다. 원본 MusicXML을 보관하고 표기·재생·다시 내보낸 결과를 비교해 주세요.'],
  ['Unrepresented fermata appearance ', '원본 페르마타의 모양·방향·개수는 보존하지 못했습니다. 현재는 기본형 하나로 표시합니다. 원본 MusicXML을 보관하고 표기·재생·다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented barline fermata ', barlineFermataMessage],
  ['Navigation appearance ', '반복 이동 표기를 자동 위치와 기본 서식으로 가져왔습니다. 원본의 위치와 꾸밈은 유지되지 않습니다.'],
  ['Unrepresented barline navigation marker ', barlineNavigationMessage],
  ['Unrepresented note ledger visibility ', noteLedgerMessage],
  ['Unrepresented note dot visibility ', noteDotMessage],
  [restStaffPlacementWarning, restStaffPlacementMessage],
  ['Unrepresented accidental appearance ', message => message.includes('"pitchAlter":')
    ? '원본의 임시표 기호와 음높이 값이 다릅니다. 음높이 값에 따라 가져왔습니다. 기술 정보에서 원래 기호와 값을 확인해 주세요.'
    : accidentalAppearanceMessage],
  ['Unrepresented grace timing ', graceTimingMessage],
  ['Unrepresented grace appearance ', graceAppearanceMessage],
  ['Unrepresented cue note kind ', cueNoteKindMessage],
  ['Unrepresented notehead text ', '원본 음표 머리 안의 글자와 임시표는 보존하지 못했습니다. 원본 MusicXML을 보관하고 음표 모양과 다시 내보낸 파일을 비교해 주세요.'],
  ['Explicit notehead appearance ', '원본 음표 머리의 특수 모양·채움·괄호 지정은 보존하지 못했습니다. 원본 MusicXML을 보관하고 음표 모양과 다시 내보낸 파일을 비교해 주세요.'],
  ['Full-measure rest duration ', '원본 온마디 쉼표의 길이는 현재 마디 길이로 표시·재생됩니다. 원본 MusicXML을 보관하고 박자표·실제 마디 길이와 재생을 비교해 주세요.'],
  ['Unrepresented pedal sign ', '페달 기호는 화면·PDF에 표시되지 않습니다. 지원하는 댐퍼 페달 재생 정보만 가져옵니다. 원본 MusicXML을 보관하고 표기를 비교해 주세요.'],
  ['Unrepresented sound pedal ', '소프트·소스테누토 페달 재생 지시는 보존하지 못했습니다. 지원하는 댐퍼 페달 재생은 유지됩니다. 원본 MusicXML을 보관하고 페달 연주와 다시 내보낸 파일을 비교해 주세요.'],
  ['Converted part identifier ', 'MusicXML 출력용 파트 식별자를 변환했습니다. 원본 프로젝트의 파트와 설정은 유지됩니다. 변환 전후 식별자는 기술 정보에서 확인할 수 있습니다.'],
  ['Unrepresented note instrument ', '음표별 악기 지정은 보존하지 못했습니다. 현재 파트의 재생 방식은 유지됩니다. 원본 MusicXML을 보관하고 음색과 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented MIDI instrument mixer ', '원본의 악기별 음량·공간 배치 값은 보존하지 못했습니다. 현재 믹서 설정과는 별개입니다. 원본 MusicXML을 보관하고 재생과 다시 내보낸 파일을 비교해 주세요.'],
  ['Explicit MIDI instrument program', 'MusicXML의 MIDI 악기 프로그램은 별도로 보존하지 않습니다. MIDI 사본의 악기는 파트 이름으로 정합니다. 원본을 보관하고 음색을 비교해 주세요.'],
  ['Unrepresented MIDI instrument bank ', '원본의 MIDI 뱅크 지정은 보존하지 못했습니다. 현재 파트 이름에 따른 음색과 믹서 설정은 유지합니다. 원본 MusicXML을 보관하고 재생과 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented MIDI instrument channel ', '원본의 MIDI 채널 지정은 보존하지 못했습니다. MIDI 사본은 현재 파트 순서에 따라 채널을 배정합니다. 원본 MusicXML을 보관하고 MIDI 사본의 채널과 재생을 비교해 주세요.'],
  ['Unrepresented MIDI instrument unpitched ', '원본의 MIDI 타악기 음 번호 지정은 보존하지 못했습니다. 현재 재생 방식과 믹서 설정은 유지합니다. 원본 MusicXML을 보관하고 타악기 음 번호와 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented playback technique ', '원본의 재생 연주법 지정은 보존하지 못했습니다. 현재 믹서의 음소거와는 다른 설정입니다. 원본 MusicXML을 보관하고 악기 소리와 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented MIDI instrument name ', '원본의 MIDI 악기 이름은 보존하지 못했습니다. 현재 재생 방식과 믹서 설정은 유지합니다. 원본 MusicXML을 보관하고 악기 이름·음색과 다시 내보낸 파일을 비교해 주세요.'],
  ['Unrepresented MIDI device ', '원본의 MIDI 장치 지정은 보존하지 못했습니다. 현재 재생 방식과 믹서 설정은 유지합니다. 원본 MusicXML을 보관하고 장치·포트와 다시 내보낸 파일을 비교해 주세요.'],
  ['Explicit note dynamics', '음표별로 지정된 재생 시작 세기는 가져오지 못했습니다. 원본 MusicXML을 보관하고 재생 세기를 비교해 주세요.'],
  ['Explicit note end-dynamics', '음표별로 지정된 재생 끝 세기는 가져오지 못했습니다. 원본 MusicXML을 보관하고 재생 세기를 비교해 주세요.'],
  ['Explicit sound dynamics', '별도로 지정된 재생 세기는 가져오지 못했습니다. 표시된 셈여림과 다를 수 있으므로 원본 MusicXML을 보관하고 재생 세기를 비교해 주세요.'],
  ['Direct measure sound tempo', '마디에 직접 기록된 빠르기 정보는 별도로 보존하지 못했습니다. 원본 MusicXML을 보관하고 재생 빠르기를 확인해 주세요.'],
  ['Unrepresented metronome beat unit ', '다른 파트의 기준 음가·빠르기는 총보 공통 빠르기로 적용하지 않습니다. 원본 MusicXML을 보관하고 파트별 표기·재생을 비교해 주세요.'],
  ['Unrepresented metronome tempo text ', message => message.includes('secondary-part tempo')
    ? '다른 파트의 빠르기 문구와 재생 지시는 총보 공통 빠르기로 적용하지 않습니다. 원본 MusicXML을 보관하고 파트별 표기·재생을 비교해 주세요.'
    : '원래 메트로놈 빠르기 문구의 일부 표기는 보존하지 못했습니다. 기존 명시 문구는 유지합니다. 원본 MusicXML을 보관하고 빠르기 표기·재생·다시 내보낸 파일을 비교해 주세요.'],
  ['Independent sound tempo', '표시 빠르기와 별도로 지정된 재생 빠르기는 지원하지 않습니다. 원본 MusicXML을 함께 보관하고 재생 전에 비교해 주세요.'],
  ['Independent tempo offset', '빠르기 기호와 다른 재생 위치는 지원하지 않습니다. 원본 MusicXML과 재생 위치를 비교해 주세요.']
]

const repeatNotices = [
  ['note', '경고 상세에서 음표의 반복 회차 조건 손실을 확인해 주세요.'],
  ['tie', '경고 상세에서 반복 차수별 타이 조건을 확인해 주세요.'],
  ['lyric', '경고 상세에서 가사의 반복 회차 조건 손실을 확인해 주세요.'],
  ['tempo', '경고 상세에서 빠르기의 반복 회차 조건 손실을 확인해 주세요.'],
  ['damper-pedal', '경고 상세에서 댐퍼 페달의 반복 회차 조건 손실을 확인해 주세요.'],
  ['soft-pedal', '경고 상세에서 소프트 페달의 반복 회차 조건 손실을 확인해 주세요.'],
  ['sostenuto-pedal', '경고 상세에서 소스테누토 페달의 반복 회차 조건 손실을 확인해 주세요.'],
  ['sound-dynamics', '경고 상세에서 재생 셈여림의 반복 회차 조건 손실을 확인해 주세요.'],
  ['sound-pizzicato', '경고 상세에서 피치카토·아르코의 반복 회차 조건 손실을 확인해 주세요.'],
  ['sound-midi', '경고 상세에서 MIDI 악기·장치 설정의 반복 회차 조건 손실을 확인해 주세요.'],
  ['sound-play-technique', '경고 상세에서 재생 연주법의 반복 회차 조건 손실을 확인해 주세요.'],
  ['sound-swing', '경고 상세에서 스윙·스트레이트의 반복 회차 조건 손실을 확인해 주세요.']
] as const

interface ImportWarningGroup {
  prefixes: readonly string[]
  notice: string
  summary?: string
  heading?: string
}

// More specific notices precede their broader groups. Only groups with an
// explicit summary can collapse the individual warning instructions.
const importWarningGroups: readonly ImportWarningGroup[] = [
  { prefixes: ['Unrepresented pedal sign '], notice: '페달 기호 손실과 재생 지원 범위를 확인해 주세요.' },
  { prefixes: ['Unrepresented measure repeat '], notice: '마디 반복 기호 손실을 확인해 주세요.' },
  { prefixes: ['Unrepresented beat repeat '], notice: '박 반복 기호 손실을 확인해 주세요.' },
  { prefixes: ['Unrepresented slash notation '], notice: '슬래시 표기 손실을 확인해 주세요.' },
  {
    prefixes: ['Unrepresented note instrument '],
    notice: '음표별 악기 지정 손실을 확인해 주세요.',
    summary: '원본의 음표별 악기 지정은 보존하지 못했습니다. 원본 MusicXML을 보관하고 음색과 다시 내보낸 파일을 비교해 주세요.',
    heading: '악기 지정별'
  },
  { prefixes: ['Unrepresented dynamic scope '], notice: '보존되지 않은 셈여림 적용 범위를 확인해 주세요.' },
  { prefixes: ['Explicit sound dynamics (', 'Explicit note dynamics (', 'Explicit note end-dynamics ('], notice: '보존되지 않은 재생 세기를 확인해 주세요.' },
  { prefixes: ['Source measure identifiers normalized '], notice: '순서 번호로 읽은 파트와 원본 번호를 확인해 주세요.' },
  { prefixes: ['Unrepresented measure number'], notice: '보존되지 않은 마디 번호 문구·표시설정을 확인해 주세요.' },
  { prefixes: ['Unrepresented rights notice '], notice: '보존되지 않은 저작권 고지를 확인해 주세요.' },
  {
    prefixes: ['Unrepresented credit content '],
    notice: '페이지 글자·기호 손실을 확인해 주세요.',
    summary: '원본 페이지의 추가 글자·음악 기호는 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 페이지별 내용과 다시 내보낸 파일을 비교해 주세요.',
    heading: '페이지별'
  },
  {
    prefixes: ['Unrepresented creator metadata '],
    notice: '저자 정보 손실을 확인해 주세요.',
    summary: creatorMetadataMessage,
    heading: '저자별'
  },
  { prefixes: ['Unrepresented credit image '], notice: '보존되지 않은 페이지 이미지를 확인해 주세요.' },
  { prefixes: ['Unrepresented figured-bass '], notice: '보존되지 않은 숫자저음 데이터를 확인해 주세요.' },
  { prefixes: ['Unrepresented words components '], notice: '보존되지 않은 여러 조각의 글자를 확인해 주세요.' },
  { prefixes: ['Unrepresented rehearsal components '], notice: '보존되지 않은 여러 조각의 연습표를 확인해 주세요.' },
  { prefixes: ['Unrepresented words font-family ', 'Unrepresented words font-size '], notice: '글꼴·크기 서식 손실을 확인해 주세요.' },
  { prefixes: ['Unrepresented words font-style '], notice: '글자의 기울임 서식 손실을 확인해 주세요.' },
  { prefixes: ['Unrepresented words color '], notice: '글자의 지정 색 손실을 확인해 주세요.' },
  { prefixes: ['Unrepresented staff text font-weight '], notice: '보표 글자의 굵게 서식 손실을 확인해 주세요. 글자 내용은 유지됩니다.' },
  { prefixes: ['Unrepresented lyric elision '], notice: '가사 연결 기호 손실을 확인해 주세요.' },
  {
    prefixes: ['Unrepresented lyric font-style ', 'Unrepresented lyric font-weight '],
    notice: '가사 글자의 굵게·기울임 서식 손실을 확인해 주세요.',
    summary: '가사 글자의 굵게·기울임 지정은 보존하지 못했습니다. 원본 MusicXML을 보관하고 가사 내용·서식과 다시 내보낸 파일을 비교해 주세요.'
  },
  {
    prefixes: ['Unrepresented lyric visibility '],
    notice: '가사 숨김 설정 손실을 확인해 주세요.',
    summary: '원본의 가사 숨김 설정은 보존하지 못했습니다. 화면과 출력에 나타날 수 있으므로 원본 MusicXML을 보관하고 절별 가사와 다시 내보낸 파일을 비교해 주세요.'
  },
  {
    prefixes: ['Unrepresented note visibility '],
    notice: '음표·쉼표 숨김 설정 손실을 확인해 주세요.',
    summary: '원본의 음표·쉼표 숨김 설정은 보존하지 못했습니다. 화면과 출력에 나타날 수 있으므로 원본 MusicXML을 보관하고 표기와 다시 내보낸 파일을 비교해 주세요.'
  },
  {
    prefixes: ['Unrepresented notation visibility '],
    notice: '표기 기호 숨김 설정 손실을 확인해 주세요.',
    summary: '원본의 표기 기호 숨김 설정은 보존하지 못했습니다. 화면과 출력에 기호가 나타날 수 있으므로 원본 MusicXML을 보관하고 표기와 다시 내보낸 파일을 비교해 주세요.'
  },
  { prefixes: ['Unrepresented notation editorial reference '], notice: '참고용 편집층 지정 손실을 확인해 주세요.' },
  {
    prefixes: ['Unrepresented notation editorial '],
    notice: '편집자 주석·편집층 정보 손실을 확인해 주세요.',
    summary: '원본의 편집자 주석·편집층 정보는 보존하지 못했습니다. 표시·재생·다시 내보낸 결과가 달라질 수 있으므로 원본 MusicXML을 보관하고 비교해 주세요.'
  },
  { prefixes: ['Unrepresented barline editorial reference '], notice: '마디선 참고용 편집층 지정 손실을 확인해 주세요.' },
  {
    prefixes: ['Unrepresented barline editorial '],
    notice: '마디선 편집자 주석·편집층 정보 손실을 확인해 주세요.',
    summary: '마디선의 편집자 주석·편집층 정보는 보존하지 못했습니다. 원본 MusicXML을 보관하고 표기·재생·다시 내보낸 결과를 비교해 주세요.'
  },
  {
    prefixes: ['Unrepresented fermata appearance '],
    notice: '페르마타 모양·방향·개수 손실을 확인해 주세요.',
    summary: '원본의 페르마타 모양·방향·개수는 보존하지 못했습니다. 현재는 기본형 하나로 표시합니다. 원본 MusicXML을 보관하고 표기·재생·다시 내보낸 파일을 비교해 주세요.'
  },
  {
    prefixes: ['Unrepresented barline fermata '],
    notice: '마디선 페르마타 손실을 확인해 주세요.',
    summary: barlineFermataMessage
  },
  {
    prefixes: ['Unrepresented barline navigation marker '],
    notice: '마디선 세뇨·코다 손실을 확인해 주세요.',
    summary: barlineNavigationMessage
  },
  {
    prefixes: ['Unrepresented note ledger visibility '],
    notice: '덧줄 숨김 설정 손실을 확인해 주세요.',
    summary: noteLedgerMessage
  },
  {
    prefixes: ['Unrepresented note dot visibility '],
    notice: '음가 점 숨김 설정 손실을 확인해 주세요.',
    summary: noteDotMessage
  },
  {
    prefixes: [restStaffPlacementWarning],
    notice: '쉼표 세로 위치 지정 손실을 확인해 주세요.',
    summary: restStaffPlacementMessage
  },
  {
    prefixes: ['Unrepresented accidental appearance '],
    notice: '임시표 표시 지정 손실을 확인해 주세요.',
    summary: accidentalAppearanceMessage
  },
  { prefixes: ['Unrepresented work or movement metadata '], notice: '원본 작품·악장 정보 손실을 확인해 주세요.' },
  { prefixes: ['Converted metronome beat unit '], notice: '기준 음가 환산과 원래 표기 변경을 확인해 주세요.' },
  { prefixes: ['Normalized metronome tempo '], notice: '원래 빠르기 수치 변환을 확인해 주세요.' },
  { prefixes: ['Unrepresented metronome tempo text '], notice: '빠르기 표시 문구 손실·적용 범위를 확인해 주세요.' },
  {
    prefixes: ['Unrepresented grace timing '],
    notice: '꾸밈음 연주 시간 지정 손실을 확인해 주세요.',
    summary: graceTimingMessage
  },
  {
    prefixes: ['Unrepresented grace appearance '],
    notice: '꾸밈음 기보 음가·점 손실을 확인해 주세요.',
    summary: graceAppearanceMessage
  },
  {
    prefixes: ['Unrepresented cue note kind '],
    notice: '큐 표기 구분 손실을 확인해 주세요.',
    summary: cueNoteKindMessage
  },
  { prefixes: ['Unrepresented staff usage '], notice: '보표 용도 설정 손실을 확인해 주세요.' },
  {
    prefixes: ['Unrepresented staff visibility '],
    notice: '보표 숨김 설정 손실을 확인해 주세요.',
    summary: '원본의 보표 숨김 설정은 보존하지 못했습니다. 화면과 출력에 보표가 나타날 수 있으므로 원본 MusicXML을 보관하고 보표와 다시 내보낸 파일을 비교해 주세요.'
  },
  { prefixes: ['Unrepresented staff line count ', 'Unrepresented staff visibility ', 'Unrepresented staff usage ', 'Unrepresented individual staff size '], notice: '개별 보표 설정 손실을 확인해 주세요.' },
  { prefixes: ['Unrepresented part-symbol '], notice: '다중 보표의 묶음 모양·범위 손실을 확인해 주세요.' },
  { prefixes: ['Unrepresented part-group '], notice: '보존되지 않은 파트 묶음 지정을 확인해 주세요.' },
  { prefixes: ['Unrepresented harmony visibility '], notice: '코드 숨김 설정 손실을 확인해 주세요.' },
  { prefixes: ['Unrepresented stacked harmony '], notice: '겹친 화음 정보 손실을 확인해 주세요.' },
  { prefixes: ['Unrepresented relative harmony '], notice: '상대 화성 정보 손실을 확인해 주세요.' },
  { prefixes: ['Unrepresented chord degree '], notice: '코드 구성음 정보 손실을 확인해 주세요.' },
  { prefixes: ['Unrepresented fretboard diagram '], notice: '보존되지 않은 프렛보드 그림을 확인해 주세요.' },
  { prefixes: ['Unrepresented additional notation '], notice: '보존되지 않은 추가 기호를 확인해 주세요.' }
]

function matchingGroup(warnings: readonly MusicXmlReportWarning[], groups: readonly ImportWarningGroup[]) {
  return groups.find(({ prefixes }) =>
    warnings.every(({ message }) => prefixes.some(prefix => message.startsWith(prefix)))
  )
}

const collapsibleGroups = importWarningGroups.filter(group => group.summary)
const memberTies = 'Member-specific chord ties'

export function summarizeMusicXmlWarnings({ kind, warnings }: MusicXmlReportPanelState) {
  if (kind !== 'import' || warnings.length < 2) return undefined

  const group = matchingGroup(warnings, collapsibleGroups)
  if (group?.summary) {
    return { summary: group.summary, title: `${group.heading ?? '마디별'} 경고 상세 ${warnings.length}개` }
  }

  // These two instructions can share a disclosure even in mixed reports.
  let member = false
  let technical = false
  for (const { message } of warnings) {
    if (message.startsWith(memberTies)) member = true
    else if (message === technicalInstructions) technical = true
    else return undefined
  }
  const summary = member && technical
    ? '구성음별 타이와 연주 기법 표기를 보존하지 못했습니다. 원본 MusicXML을 보관하고 타이·재생·연주 기법을 확인해 주세요.'
    : technical
      ? '연주 기법 표기는 가져오지 못했습니다. 원본 MusicXML을 보관하고 연주 기법을 확인해 주세요.'
      : '구성음별 타이는 보존되지 않았습니다. 원본 MusicXML을 보관하고 타이·재생을 확인해 주세요.'
  return { summary, title: `마디별 경고 상세 ${warnings.length}개` }
}

export function describeMusicXmlWarning(warning: MusicXmlReportWarning): string {
  if (warning.code === 'nested-tuplet-compatibility') {
    const location = /^part\[(\d+)\]\.staff\[(\d+)\]/.exec(warning.path)
    const prefix = location ? `${location[1]}번째 파트 · ${location[2]}번째 보표 · ${warning.measureNumber}마디 · ` : ''
    return `${prefix}다른 앱에서 열면 중첩 잇단음표의 괄호·음가·쉼표가 달라질 수 있습니다. 편집 원본은 Studio 프로젝트(.chromatics)로 보관하고, 상대 앱에서 이 마디의 박자를 확인하세요.`
  }
  if (warning.code === 'native-grace-playback') return 'MusicXML에는 꾸밈음 표기가 들어갑니다. 앞꾸밈음 발음 설정을 보관하려면 프로젝트 파일도 저장해 주세요.'
  if (warning.code === 'converted-volta-passes') return '기존 2번 볼타의 재생을 보존하도록 회차 목록으로 내보냈습니다. 프로젝트의 괄호와 재생은 유지됩니다.'
  if (warning.code === 'unsupported-chord-tie') return describeUnsupportedChordTie(warning)
  if (warning.code === 'ambiguous-trailing-grace') {
    return `${warning.measureNumber}마디의 뒤꾸밈음 위치를 MusicXML에 보존할 수 없어 파일을 쓰지 않았습니다. 악보를 유지하려면 프로젝트 파일로 저장하세요.`
  }
  if (warning.code === 'trailing-grace-placement') {
    return '마디 끝의 뒤꾸밈음은 MusicXML을 여는 앱에 따라 위치가 달라지거나 빠질 수 있습니다. 현재 위치를 보존하려면 프로젝트 파일도 저장하세요.'
  }
  if (warning.code === 'studio-part-repeat-projection' || warning.code === 'studio-part-swing-projection' || warning.code === 'studio-repeat-playback') return warning.summary

  const message = warningDetail(warning)
  const part = 'partNumber' in warning && warning.partNumber !== undefined
    ? String(warning.partNumber) : /^part\[(\d+)\]/.exec(warning.path)?.[1]
  const location = [
    part ? `${part}번째 파트` : undefined,
    'measureNumber' in warning && warning.measureNumber !== undefined ? `${warning.measureNumber}마디` : undefined
  ].filter(Boolean)
  return location.length ? `${location.join(' · ')} · ${message}` : message
}

function warningDetail(warning: MusicXmlReportWarning): string {
  if (Object.hasOwn(knownMessages, warning.message)) return knownMessages[warning.message]

  const textPositionScope = /^Unrepresented (staff|system) text position /.exec(warning.message)?.[1]
  if (textPositionScope) {
    return `${textPositionScope === 'system' ? '시스템' : '보표'} 글자의 마디 안 위치는 보존하지 못했습니다. 글자 내용은 가져오지만 현재 표기와 사본에서는 마디 단위 위치로 배치합니다. 원본 MusicXML을 보관하고 글자가 붙는 음표와 다시 내보낸 파일을 비교해 주세요.`
  }
  const pizzicato = /^Unrepresented (note|sound) pizzicato="(yes|no)"/.exec(warning.message)
  if (pizzicato) {
    const scope = pizzicato[1] === 'note' ? '이 음표' : '이후 음표'
    const action = pizzicato[2] === 'yes' ? '피치카토' : pizzicato[1] === 'note' ? '피치카토 해제' : '아르코'
    return 'repeatCondition' in warning && warning.repeatCondition === 'sound-pizzicato'
      ? `${action}의 반복 회차 조건은 보존하지 못했습니다. 현재 재생과 사본에는 이 주법이 적용되지 않습니다. 원본 MusicXML을 보관하고 각 회차의 재생과 악보에 표시된 글자를 비교해 주세요.`
      : `${scope}의 ${action} 지정은 보존하지 못했습니다. 현재 재생과 사본에는 이 지정이 적용되지 않습니다. 글자 표기와 연주 방식은 별개입니다. 원본 MusicXML을 보관하고 연주 지시와 다시 내보낸 파일을 비교해 주세요.`
  }
  const performanceTimeAttribute = /^Unrepresented note performance (attack|release)=/.exec(warning.message)?.[1]
  if (performanceTimeAttribute) {
    return `음표의 연주 ${performanceTimeAttribute === 'attack' ? '시작' : '종료'} 시점 조정은 보존하지 못했습니다. 현재 재생과 사본에는 이 추가 조정이 적용되지 않습니다. 원본 MusicXML을 보관하고 음의 시작·끝과 다시 내보낸 파일을 비교해 주세요.`
  }
  if (warning.message.startsWith('Pass-specific note ')) {
    return '음표를 연주할 반복 회차 조건은 보존하지 못했습니다. 현재 재생과 사본에는 해당 조건이 적용되지 않습니다. 원본 MusicXML을 보관하고 반복 구간의 재생과 다시 내보낸 파일을 비교해 주세요.'
  }

  const metadata = metadataDetail(warning.message)
  if (metadata) return metadata

  const repeatCondition = 'repeatCondition' in warning ? warning.repeatCondition : undefined
  const match = detailMessages.find(([prefix]) => warning.message.startsWith(prefix))?.[1]
  const playbackMessage = typeof match === 'function' ? match(warning.message) : match
  if (repeatCondition === 'sound-midi') {
    return `MIDI 악기·장치 설정의 반복 회차 조건은 보존하지 못했습니다. ${playbackMessage ?? '원래 설정과 회차는 기술 정보에서 확인하세요.'}`
  }
  if (repeatCondition === 'sound-play-technique') {
    return '재생 연주법의 반복 회차 조건은 보존하지 못했습니다. 현재 믹서의 음소거 설정은 유지됩니다. 원래 연주법과 회차는 기술 정보에서 확인하세요.'
  }
  if (repeatCondition === 'sound-swing') {
    return '스윙·스트레이트의 반복 회차 조건은 보존하지 못했습니다. 지원되는 전역 스윙 설정이 있으면 모든 회차에 적용합니다. 원래 설정과 회차는 기술 정보에서 확인하세요.'
  }
  if (playbackMessage) return playbackMessage

  if (warning.message.startsWith('Pass-specific tie ')) {
    return '반복 차수별 타이 조건은 보존하지 못했습니다. 원본 MusicXML을 보관하고 반복 재생을 비교해 주세요.'
  }
  if (repeatCondition === 'lyric') {
    return '가사의 반복 회차 조건은 보존하지 못했습니다. 원래 회차와 가사 위치는 기술 정보에서 확인하세요.'
  }
  if ('lyricExtensionLoss' in warning && warning.lyricExtensionLoss) {
    return '가사 멜리스마의 이어지는 위치를 보존하지 못했습니다. 원래 시작·이어짐·끝은 기술 정보에서 확인하세요.'
  }
  if (repeatCondition === 'tempo') {
    return '빠르기의 반복 회차 조건은 보존하지 못했습니다. 현재 재생과 사본에는 해당 조건이 적용되지 않습니다. 원본 MusicXML을 보관하고 반복 재생을 비교해 주세요.'
  }
  if (repeatCondition === 'damper-pedal') {
    return '댐퍼 페달의 반복 회차 조건은 보존하지 못했습니다. 현재 재생과 사본에서는 회차 구분 없이 페달이 적용됩니다. 원본 MusicXML을 보관하고 반복 재생을 비교해 주세요.'
  }
  const pedalName = repeatCondition === 'soft-pedal' ? '소프트 페달'
    : repeatCondition === 'sostenuto-pedal' ? '소스테누토 페달' : undefined
  if (pedalName) {
    return `${pedalName}의 반복 회차 조건은 보존하지 못했습니다. 현재 재생과 사본에는 지원되는 댐퍼 페달 지시만 적용됩니다. 원본 MusicXML을 보관하고 반복 재생을 비교해 주세요.`
  }
  if (repeatCondition === 'sound-dynamics') {
    return '재생 셈여림의 반복 회차 조건은 보존하지 못했습니다. 현재 재생과 사본은 악보에 표시된 셈여림을 사용합니다. 원본 MusicXML을 보관하고 각 회차의 재생 세기를 비교해 주세요.'
  }
  const barlineStyle = /^Explicit barline style "([^"]*)"/.exec(warning.message)?.[1]
  if (barlineStyle !== undefined) {
    return `원본의 ${barlineNames[barlineStyle] ?? '마디선'} 모양은 가져오지 못했습니다. 원본 MusicXML을 보관하고 표시·재출력을 비교해 주세요.`
  }
  const navigationAttribute = /^Playback navigation sound "([^"]+)"/.exec(warning.message)?.[1]
  if (navigationAttribute) {
    const navigationIssue = 'navigationPlaybackIssue' in warning ? warning.navigationPlaybackIssue : undefined
    const navigationReason = navigationIssue ? ` ${navigationIssue}` : ''
    return `MusicXML의 ${navigationNames[navigationAttribute] ?? '재생 이동'} 지시를 가져오지 못했습니다.${navigationReason} 원래 지시와 위치는 기술 정보에서 확인하세요.`
  }

  return warning.code === 'unsupported-layout'
    ? '일부 배치를 MusicXML에 보존하지 못했습니다. 프로젝트 파일을 함께 보관해 주세요.'
    : warning.code === 'unsupported-direction'
      ? '일부 지시 기호를 가져오지 못했습니다. 원본 악보와 비교해 주세요.'
      : warning.code === 'unsupported-notation'
        ? '일부 표기를 가져오지 못했습니다. 원본 악보와 비교해 주세요.'
        : 'MusicXML 지원 범위를 확인해 주세요. 자세한 내용은 기술 정보에서 볼 수 있습니다.'
}

function metadataDetail(message: string): string | undefined {
  const workMovementField = /^Unrepresented work or movement metadata \(field="(work\.work-number|work\.opus|movement-number|movement-title)"/.exec(message)?.[1]
  if (workMovementField === 'work.opus') {
    return '원본의 작품 모음 연결 정보는 현재 악보에 보존하지 못했습니다. 원본 MusicXML과 작품 모음 파일을 함께 보관하고 내보낸 결과를 비교해 주세요.'
  }
  if (workMovementField) {
    return `원본 ${workMovementSubjects[workMovementField]} 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 작품·악장 번호와 제목을 다시 내보낸 파일과 비교해 주세요.`
  }
  const normalizedTempo = /^Normalized metronome tempo \(source="([^"]+)", applied="([^"]+)", beat-unit="([^"]+)", dots="([^"]+)"/.exec(message)
  const convertedTempo = /^Converted metronome beat unit \(source-unit="([^"]+)", source-dots="([^"]+)", per-minute=("(?:[^"\\]|\\.)*"), applied-unit="([^"]+)", applied-dots="([^"]+)", applied-bpm="([^"]+)"/.exec(message)
  if (convertedTempo) {
    return `원래 기준 음가 ${convertedTempo[1]} · 점 ${convertedTempo[2]}개 · 빠르기 ${JSON.parse(convertedTempo[3])}를 ${tempoBeatNames[convertedTempo[4]] ?? convertedTempo[4]} · 점 ${convertedTempo[5]}개 · 빠르기 ${convertedTempo[6]}으로 환산했습니다. 재생 빠르기는 유지되지만 원래 기준 음가 표시는 바뀝니다. 원본 MusicXML을 보관하고 표기와 다시 내보낸 파일을 비교해 주세요.`
  }
  if (normalizedTempo) {
    return `원래 메트로놈 빠르기 ${normalizedTempo[1]}은 현재 프로젝트 범위 밖이어서 기존 변환 규칙에 따라 ${normalizedTempo[2]}으로 적용했습니다. 기준 음가: ${tempoBeatNames[normalizedTempo[3]] ?? normalizedTempo[3]} · 점 ${normalizedTempo[4]}개. 원본 MusicXML을 보관하고 빠르기와 재생·재내보내기를 비교해 주세요.`
  }
  if (message.startsWith('Unrepresented creator metadata ')) {
    return creatorMetadataMessage
  }
  if (message.startsWith('Unrepresented credit content ')) {
    const creditContentPage = /^Unrepresented credit content \(page="([1-9]\d*)"/.exec(message)?.[1]
    return `원본 ${creditContentPage ? `${creditContentPage}쪽의` : '페이지의'} 추가 글자·음악 기호는 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 페이지별 내용과 다시 내보낸 파일을 비교해 주세요.`
  }
  if (message.startsWith('Unrepresented credit image ')) {
    const creditImagePage = /^Unrepresented credit image \(page="(\d+)"/.exec(message)?.[1]
    return `원본 ${creditImagePage ? `${creditImagePage}쪽의` : '페이지'} 이미지 데이터는 현재 악보에 보존하지 못했습니다. 원본 MusicXML과 이미지 파일을 함께 보관하고 표기·재내보내기를 비교해 주세요.`
  }
  if (message.startsWith('Unrepresented rights notice ')) {
    const rightsPage = /^Unrepresented rights notice \(scope="credit", page="([1-9]\d*)"/.exec(message)?.[1]
    const rightsScope = message.includes('scope="identification"') ? '파일 메타데이터'
      : rightsPage && Number.isSafeInteger(Number(rightsPage)) ? `${rightsPage}쪽 크레디트` : '페이지 크레디트'
    return `원본 저작권 고지(${rightsScope})는 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 고지 내용과 다시 내보낸 파일을 비교해 주세요.`
  }
}

export function formatMusicXmlWarningMeta(warning: MusicXmlReportWarning): string {
  const details: string[] = [warning.code]

  if ('measureNumber' in warning && warning.measureNumber !== undefined) {
    details.push(`M${warning.measureNumber}`)
  }

  if ('eventIndex' in warning && warning.eventIndex !== undefined) {
    details.push(`event ${warning.eventIndex}`)
  }

  if ('measureId' in warning && warning.measureId) {
    details.push(warning.measureId)
  }

  return details.join(' · ')
}

export function describeMusicXmlImportResult(
  fileName: string,
  report: MusicXmlImportReport,
  reopened = false
): string {
  const baseMessage = reopened
    ? `${fileName}을 다시 열었습니다.`
    : `${fileName}을 가져왔습니다.`

  if (report.warnings.length === 0) {
    return baseMessage
  }

  const repeatNotice = repeatNotices.find(([condition]) =>
    report.warnings.some(warning => warning.repeatCondition === condition))
  if (repeatNotice) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개. ${repeatNotice[1]} 원본을 보호하기 위해 다른 경로에 저장합니다.`
  }

  if (report.warnings.some(warning => warning.swingPlaybackLoss)) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개. 경고 상세에서 지원 범위를 벗어난 스윙·스트레이트 지시를 확인해 주세요. 원본을 보호하기 위해 다른 경로에 저장합니다.`
  }

  if (report.warnings.some(warning => warning.navigationPlaybackLoss)) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개. 경고 상세에서 가져오지 못한 반복·재생 이동 지시를 확인해 주세요. 원본을 보호하기 위해 다른 경로에 저장합니다.`
  }

  if (report.warnings.some(warning => warning.lyricExtensionLoss)) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개. 경고 상세에서 가사 멜리스마의 이어지는 위치를 확인해 주세요. 원본을 보호하기 위해 다른 경로에 저장합니다.`
  }

  if (report.warnings.some(warning => warning.message.startsWith(memberTies))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 보존되지 않은 타이를 확인해 주세요.`
  }

  if (report.warnings.some(warning => /^Unrepresented (note|sound) pizzicato=/.test(warning.message))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 피치카토·아르코 지정 손실을 확인해 주세요.`
  }

  if (report.warnings.some(warning => /^Unrepresented (staff|system) text position /.test(warning.message))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 보표·시스템 글자의 위치 손실을 확인해 주세요.`
  }

  if (report.warnings.some(warning => warning.message.startsWith('Unrepresented note performance '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 음표의 연주 시점 조정 손실을 확인해 주세요.`
  }

  if (report.warnings.some(warning => warning.message === 'let-ring tie notation is not imported yet.')) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 보존되지 않은 울림 유지 표기를 확인해 주세요.`
  }

  const dynamicMarkingLoss = (warning: MusicXmlReportWarning) =>
    warning.message.startsWith('Unrepresented dynamic marking ') ||
    warning.message.startsWith('Unrepresented note-attached dynamics ')
  if (report.warnings.some(dynamicMarkingLoss) && report.warnings.every(warning => dynamicMarkingLoss(warning) ||
    warning.message.startsWith('Explicit note dynamics (') || warning.message.startsWith('Explicit note end-dynamics (') ||
    warning.message.startsWith('Explicit sound dynamics ('))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 셈여림 지원 범위와 원본 표기를 확인해 주세요.`
  }

  const group = matchingGroup(report.warnings, importWarningGroups)
  if (group) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 ${group.notice}`
  }

  if (report.warnings.every(warning => warning.message === technicalInstructions)) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 보존되지 않은 연주 기법 표기를 확인해 주세요.`
  }

  return warningSamples(baseMessage, report.warnings, 'MusicXML 경고', describeMusicXmlWarning)
}

export function describeMusicXmlWriteResult(
  fileName: string,
  report: MusicXmlExportReport,
  operation: 'save' | 'export'
): string {
  const baseMessage = operation === 'save'
    ? `${fileName}에 저장했습니다.`
    : `${fileName}을 MusicXML로 내보냈습니다.`

  if (report.warnings.length === 0) {
    return baseMessage
  }

  if (report.warnings.some(warning => warning.code === 'nested-tuplet-compatibility')) {
    return `${baseMessage} MusicXML 내보내기 경고 ${report.warnings.length}개. 중첩 잇단음표의 교환 안내는 경고 상세를 확인하세요.`
  }

  return warningSamples(baseMessage, report.warnings, 'MusicXML 내보내기 경고', describeMusicXmlWarning)
}
