import { resolveNotePointerOwner } from './notation/note-pointer-owner'
import type { MusicXmlOrigin, SavedScoreFile, ScoreFile } from '../../preload'
import { ZodError } from 'zod'
import { readPaletteEventInk } from './notation/palette-event-ink'
import { tupletInputLabel } from './editor/tuplet-labels'
import { restoreMeasureTextHistoryRequest } from './editor/measure-text-history-focus'
import { buildDurationOverwrite } from './editor/duration-overwrite'
import { studioShortcutSections as shortcutReferenceSections } from './studio-shortcuts'
import { useEditShortcutBindings, describeEditShortcut, ariaEditShortcut, type EditShortcutAction } from './studio-shortcut-bindings'
import { StudioShortcutSettings } from './StudioShortcutSettings'
import { StudioManual } from './StudioManual'
import { buildGraceConversion } from './editor/grace-conversion'
import { buildEmptyVoiceMove } from './editor/empty-voice-move'
import { StudioVoiceMoveProperties } from './StudioVoiceMoveProperties'
import { studioWindowTitle } from '../../desktop-identity'
import { savedScoreFileUnavailableMessage } from '../../desktop-save-status'
import {
  invalidRecentIndexMessage, invalidRecentRegistrationTargetMessage, recentRegistrationRevisionMismatchMessage
} from '../../desktop-recent-index'
import { readScoreVoiceNumber, sortScoreVoices } from '../../score-core/voice-order'
import { resolveSameStaffVoicePresentation } from './notation/visual-state'
import { expandScoreRepeatsForMusicXml } from '../../musicxml/expand-repeats'
import { buildMusicXmlPageDefaults } from '../../musicxml/page-layout'
import { musicXmlPrintBreaksKey } from '../../musicxml/serialize'
import { tempoEventsForMusicXml } from '../../musicxml/tempo-measure-reference'
import { createAlignedTempoMeasureResolver } from '../../score-core/measure-reference'
import {
  collectMusicXmlRepeatPlaybackWarnings, collectPartRepeatProjectionWarnings,
  createMusicXmlRepeatConflictError, MusicXmlRepeatConflictError,
  type StudioPartRepeatProjectionWarning, type StudioRepeatPlaybackWarning
} from './editor/musicxml-repeat-conflicts'
import { preparePartSwingExport, partSwingProjectionSummary, partSwingProjectionMessagePrefix, type StudioPartSwingProjectionWarning } from './editor/part-swing-export'
import { describePartTempoOmission, preparePartTempoExport } from './editor/part-tempo-export'
import { describeEmptyMusicXmlMeasure } from './editor/musicxml-empty-measure'
import { createMusicXmlMetadataConflictError,MusicXmlMetadataConflictError } from './editor/musicxml-metadata-conflicts'
import { createMusicXmlSignatureConflictError,MusicXmlSignatureConflictError } from './editor/musicxml-signature-conflicts'
import { MusicXmlTextOutputError } from '../../musicxml/xml-output-characters'
import { resolveRepeatEditScope, toggleMeasureVolta, updateVoltaPassEdit } from './editor/repeat-scope'
import { hasAmbiguousLyricVerses, ambiguousLyricMessage } from './editor/lyric-editing'
import { parseHarmonyText, inferHarmonyStructure } from '../../musicxml/harmony-text'
import { createGlobalMeasureResolver, resolveGlobalAnnotationMeasures } from './editor/global-measure-reference'
import { orderMeasureMarkingSignatures } from './editor/marking-save-order'
import { buildSingleMeasureTextClipboard, buildMeasureObjectDeleteCommand, buildMeasureMarkingClipboard, buildMeasureMarkingPasteCommand, getMeasureMarkingPasteBlock, type MeasureMarkingClipboard, type SelectionObjectTypeFilter } from './editor/measure-markings'
import { createPartOptionLabels } from './editor/part-option-labels'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent
} from 'react'
import { createRoot } from 'react-dom/client'
import { NativeBackupsDialog } from './NativeBackupsDialog'
import { SpanProperties } from './SpanProperties'
import { StudioNoteToolbar } from './StudioNoteToolbar'
import { StudioTempoEventInput } from './StudioTempoEventInput'
import { parseAuthoredTempoBpm } from './editor/authored-tempo'
import { articulationTermOptions, studioOrnamentOptions } from './editor/korean-music-terms'
import { StudioPartLabels } from './StudioPartLabels'
import { createDocumentDraftRegistry, DocumentDraftContext, type PendingDocumentDraft } from './editor/document-drafts'
import { draftDeleteGuidance, draftHistoryGuidance, draftSaveGuidance, draftSelectGuidance, draftStructureGuidance, draftTempoPointGuidance, isDocumentSaveShortcut, isWindowDeactivation } from './editor/draft-save'
import { StudioStructureActions } from './StudioStructureActions'
import { StudioScoreView } from './StudioScoreView'
import { StudioWarningReport, StudioWarningTechnicalDetails as WarningTechnicalDetails, StudioOperationDetails, type StudioOperationDiagnostic } from './StudioWarningReport'
import { StudioLyricTools } from './StudioLyricTools'
import { StudioMeasureNotation } from './StudioMeasureNotation'
import { StudioRepeatTools } from './StudioRepeatTools'
import { resolveNavigationEditScope } from './editor/navigation-edit-scope'
import { remapRemovedStaffNavigation } from './editor/navigation-staff-removal'
import { StudioRangeTools } from './StudioRangeTools'
import { StudioPartSetup } from './StudioPartSetup'
import { StudioTempoTools } from './StudioTempoTools'
import { swingPlaybackUnavailableReason } from './playback/swing'
import { getSwingNotationHint } from './editor/swing-notation-hint'
import { StudioMeasureTools } from './StudioMeasureTools'
import { StudioDockLayoutDialog } from './StudioDockLayoutDialog'
import { StudioPrintProfilesDialog } from './StudioPrintProfilesDialog'
import { usePrintPageProfiles } from './print-page-profiles'
import { useDockLayoutProfiles } from './dock-layout-profiles'
import { StudioPickupDialog } from './StudioPickupDialog'
import { buildEmptyFirstMeasurePickupCommand } from './editor/existing-pickup'
import { StudioInputTarget } from './StudioInputTarget'
import { StudioStatusBar } from './StudioStatusBar'
import { describeInputPosition } from './editor/input-position'
import { usePlaybackViewport } from './playback/usePlaybackViewport'
import { createViewportScrollTracker, observeDocumentScrollbarIntent } from './editor/viewport-scroll'
import { isRestoringNotationFocus, isSameNotationFocus } from './notation/focus-viewport'
import { readInputViewportInk } from './notation/input-viewport-ink'
import { StudioMetadataInput } from './StudioMetadataInput'
import { StudioMetadataActions } from './StudioMetadataActions'
import { StudioDockHeader } from './StudioDockHeader'
import { StudioDockResizeHandle } from './StudioDockResizeHandle'
import { StudioFileTools } from './StudioFileTools'
import { StudioExportTools } from './StudioExportTools'
import { StudioPageSetup } from './StudioPageSetup'
import { StudioMeasureContextMenu } from './StudioMeasureContextMenu'
import { StudioApplicationMenu, type StudioMenuDefinition } from './StudioApplicationMenu'
import { createConcertPitchView } from './editor/concert-pitch'
import { StudioCommandSearch } from './StudioCommandSearch'
import { StudioNotationPalette, StudioPaletteSettings, useStudioPaletteWorkspace } from './StudioNotationPalette'
import { StudioPlayback, StudioPartMixer } from './StudioPlayback'
import { metronomeUnavailableReason } from './playback/metronome'
import {createPracticeLoopPlan,type PracticeLoopRange} from './playback/practice-loop'
import { withNativeInputModeNotice } from './editor/native-input-notice'
import { StudioPiano } from './StudioPiano'
import { createPianoStressScore } from '../../testing/piano-stress-fixture'
import { usePianoExpression } from './playback/usePianoExpression'
import {comparableMusicXmlBarlines} from '../../musicxml/barline-scope'
import { StudioSelectedProperties } from './StudioSelectedProperties'
import { StudioEventMarks } from './StudioEventMarks'
import { StudioNoteDecorations } from './StudioNoteDecorations'
import { StudioChordProperties } from './StudioChordProperties'
import { PerformanceLab } from './playback/PerformanceLab'
import type { AnyExpressionProfile as ExpressionProfile } from './playback/voicing-profile'
import { Bach, Banner, Button, Checkbox, SegmentedControl, Dialog, IconButton, Input, Item, ProductSignature, Select, Text, Tooltip, ddiroriTokens } from '@ddirori/ui'
import { buildSpanDeleteCommand, buildSpanEndpointCommand, buildSpanEngravingCommand, describeHairpinTimeEnd, findSpan, type SpanReference } from './editor/span-editing'
import { hairpinEndTick } from '../../score-core/span-references'
import { nudgeManualSpanOffset } from './editor/manual-span-nudge'
import { isManualSpanTranslation, type BeginManualSpanDrag } from './editor/manual-span-drag'
import { equalSpanEngraving, hasManualSpanEngraving } from '../../project/span-engraving'
import { applyPortablePartLayout, remapRemovedStaffLayoutAnchors, unresolvedRemovedStaffLayoutAnchors } from '../../project/part-layout'
import {createLayoutMeasureIndexResolver} from '../../project/layout-measure-reference'
import { createNativeProject, decodeNativeProject, encodeNativeProject, MAX_PROJECT_BYTES, NATIVE_PROJECT_SIZE_LIMIT_ERROR, nativeProjectVersion, validateNativeProject, type NativeProject } from '../../project/schema'
import {
  ChevronsDown,
  ChevronsUp,
  ClipboardPaste,
  Clock3,
  Copy,
  Eraser,
  FileDown,
  FileMusic,
  FilePlus2,
  FileUp,
  FileVolume,
  Keyboard,
  Minus,
  PanelLeft,
  PanelRight,
  Plus,
  RotateCcw,
  RotateCw,
  Scissors,
  X
} from 'lucide-react'

import {
  applyScoreCommand,
  buildTieCommandResult,
  collectMeasureNavigation,
  collectNavigationRepeatSettings,
  createScoreRepeatPlaybackPlan,
  scoreNavigationPlaybackIssue,
  collectUnsupportedChordTieWarnings,
  createFullMeasureRest,
  createMeasure,
  createPart,
  createStaff,
  createVoice,
  durationToTicks,
  isFlatCompoundTupletMember,
  MAX_AUGMENTATION_DOTS,
  measureDurationTicks,
  resolveNotePitch,
  scoreRepeatSource,
  sortVoiceEvents,
  voiceEventDurationTicks,
  type Duration,
  type DurationValue,
  type DynamicValue,
  type BreathMark,
  type VoiceEvent,
  type Clef,
  type HairpinType,
  type HarmonyMark,
  type LyricSyllable,
  type Measure,
  type Note,
  type OctaveShiftType,
  type Ornament,
  type Part,
  type Pitch,
  type PitchStep,
  type RhythmFeelMarking,
  type Score,
  type SpanEngraving,
  type ScoreCommand,
  type ScorePageSetup,
  type Staff,
  type Articulation,
  type TempoEvent,
  type TempoMarking,
  type TimeSignature,
  type VoiceAddress,
  TICKS_PER_QUARTER
} from '../../score-core'
import {
  createMusicXmlTimingCopy,
  hasNestedTuplets,
  inexactPositionedTranspositionPrefix,
  MusicXmlHairpinEndAnchorError,
  MusicXmlTremoloImportError,
  parseMusicXml,
  parseMusicXmlWithReport,
  serializeMusicXml,
  serializeMusicXmlWithReport,
  type MusicXmlExportReport,
  type MusicXmlImportReport
} from '../../musicxml'
import { createPlaybackTimeline } from './playback/timeline'
import {
  MidiTempoRangeError,
  MidiPitchRangeError,
  serializeMidiWithReport,
  type MidiExportWarning
} from './midi/serialize-midi'
import {
  createReleaseTestScore,
  createSingleVoiceMvpScore
} from '../../testing/single-voice-mvp-fixture'
import './styles.css'
import './studio-r1.css'
import './studio-r2.css'
import './studio-r3.css'
import './studio-pdf.css'
import './studio-workspace-tools.css'
import './studio-metadata-editor.css'
import { PdfSnapshot, pdfLayoutExceedsTarget, samePdfSource, type PdfRenderSnapshot } from './PdfSnapshot'
import { planPartMultimeasureRests } from './notation/part-multimeasure-rests'
import { assertPrintPageInk, PrintPageInkError } from './notation/print-page-ink'
import { rasterizePngPages } from './image-export/raster'
import { PngPageRangeError, type PngDpi } from './image-export/pages'
import {
  buildDeleteCommand,
  buildDotCommand,
  buildDurationCommand,
  durationChangeTouchesTremolo,
  findAlternatingTremoloAt,
  isNestedTupletMember,
  isNestedOrCompoundTupletMember,
  buildCompleteMeasureCutResult,
  buildCutWithContainedHairpins,
  buildCutWithContainedNotation,
  buildFilteredDeleteResult,
  buildFilteredRangeCopyResult,
  planSelectedTremoloPair,
  buildFilteredRangePasteResult,
  buildRangeRestResult,
  captureCutClipboard,
  buildRestEntryCommand,
  buildTupletGroupCommandResult,
  createEventSelection,
  createMeasureSelection,
  extendSelectionToMeasure,
  createRangeSelection,
  createDuration,
  durationLabels,
  getAdjacentEventId,
  getFilteredSelectedEventIds,
  getSelectedEventIds,
  getSelectionFocusEventId,
  locateEvent,
  locateMeasure,
  type EditorMode,
  type EditorSelection,
  type EventLocation,
  type RangeClipboard,
  type SelectionEventTypeFilter
} from './editor/editor-state'
import {
  buildClearMeasureContents,
  buildInsertMeasureAfter,
  buildInsertMeasureBefore,
  buildRemoveMeasure,
  timeEndInRemovedMeasure,
  resolveActiveMeasureId
} from './editor/measure-management'
import {
  markBeforeUnloadWhenUnsaved,
  shouldReplaceCurrentScore,
  toFileName,
  type OpenScoreOptions
} from './editor/file-lifecycle'
import { adjacentNotationTarget, eventMarkLabel, hasEventMark, type EventMarkReference, type NotationReference } from './editor/notation-navigation'
import { buildKeySignatureCommand } from './editor/key-signature'
import {
  createNewScore,
  parsePickupCount,
  parsePickupDuration,
  pickupUnitOptions,
  formatTempoMarkingText,
  keySignaturePresets,
  partPresets,
  resolveDefaultTempoBeatForTimeSignature,
  resolveKeySignaturePreset,
  resolveKeySignaturePresetId,
  resolvePartPreset,
  scoreStructurePresets,
  resolveTimeSignaturePreset,
  resolveTimeSignaturePresetId,
  timeSignaturePresets
} from './editor/new-score'
import { buildStaffContentCommand } from './editor/staff-content-command'
import { buildScoreMeasureTimeSignatureCommand, buildTimeSignatureCommand, timeEndBeyondNewMeter } from './editor/time-signature'
import { customMeterDenominators, parseCustomTimeSignature } from './editor/custom-time-signature'
import {
  buildPartTranspositionCommand,
  instrumentTranspositionPresets,
  resolveInstrumentTranspositionId
} from './editor/instrument-transposition'
import {
  koreanMusicTerms, breathMarkTermOptions
} from './editor/korean-music-terms'
import {
  buildAccidentalCommand,
  buildChordPitchEditCommand,
  buildEnharmonicRespellCommand,
  buildPitchMovementCommand,
  buildPitchStepCommand,
  type PitchMovement
} from './editor/pitch-editing'
import { describeTupletToggleFailure } from './editor/tuplet-feedback'
import {
  isNoteInputToggleShortcut,
  isRestShortcut,
  isSlurShortcut,
  isTextEditingTarget,
  isTieShortcut,
  isTupletShortcut,
  resolveDotShortcut,
  resolveDurationShortcut,
  resolvePitchKeyboardAction,
  resolvePitchShortcut
} from './editor/keyboard-input'
import {
  isReportNavigationKey,
  ownsReportTextSelection,
  visibleReportTextOffset
} from './editor/report-text-selection'
import {
  beginTupletInput,
  buildSequentialInput,
  cancelTupletInput,
  createNoteInputState,
  currentCompoundInputRest,
  currentInputTremoloPair,
  hasTieAtInput,
  createTupletInputPreviewScore,
  type NoteInputState
} from './editor/note-input-state'
import { demoScore } from './notation/demo-score'
import { NotationPreview } from './notation/NotationPreview'
import { hasClippedLyricInk, hasClippedNotationText, hasOverlappingLyricInk, readHarmonyInk, readLyricInk } from './notation/lyric-overlap'
import { harmonySpacingByMeasure } from './notation/harmony-spacing'
import { useMinimumTextScoreWidths, supportsAutomaticLyricSpacing, useLyricWidths, useHarmonyWidths } from './notation/use-lyric-layout'
import { refreshPrintSnapshotWidths } from './prepare-print-snapshot'
import {
  normalizePrintPageSetup,
  resolvePrintLayoutPlan
} from './notation/print-layout'
import {
  useScorePlayback,
  type PlaybackPartMixer,
  type PlaybackPartMixerMap
} from './playback/useScorePlayback'

const durations: DurationValue[] = [
  '64th',
  '32nd',
  '16th',
  'eighth',
  'quarter',
  'half',
  'whole'
]
const durationShortcuts: Partial<Record<DurationValue, string>> = {
  '64th': '1',
  '32nd': '2',
  '16th': '3',
  eighth: '4',
  quarter: '5',
  half: '6',
  whole: '7'
}
const tripletPreset = {
  actualNotes: 3,
  durationValue: 'eighth',
  label: '셋잇단음표',
  normalNotes: 2,
  shortcut: '⌘/Ctrl+3'
} satisfies {
  actualNotes: number
  durationValue: DurationValue
  label: string
  normalNotes: number
  shortcut: string
}

const eventTypeLabels = {
  note: '음표',
  rest: '쉼표'
} as const
const playbackStatusLabels = {
  paused: '일시정지',
  playing: '재생 중',
  stopped: '정지'
} as const

type EditorCommand = (ScoreCommand & { partLayoutState?: NativeProject['partLayouts'] }) | {
  type: 'part-layout.replace'
  partId: string
  value?: NativeProject['partLayouts'][number]
  pageSetupChange?: { value?: Required<ScorePageSetup> }
}

type MeasureTextFamily='rehearsalMarks'|'systemTexts'|'staffTexts'|'expressionTexts'|'harmonies'|'dynamics'
const measureTextLabels={rehearsalMarks:'연습표',systemTexts:'시스템 텍스트',staffTexts:'보표 글자',expressionTexts:'표현 텍스트',harmonies:'코드 심벌',dynamics:'셈여림'} as const

interface MeasureTextPropertySelection {
  focus?:boolean
  family:MeasureTextFamily
  id:string
  sequence:number
  baseSelection:EditorSelection
  returnSelection:EditorSelection
  generation:number
  viewKey:string
}

function isTempoDraft(draft: PendingDocumentDraft) {
  return !!draft.input.closest('.studio-tempo-event')
}

function changesTempoEvents(command: EditorCommand): boolean {
  return command.type === 'score-tempo-events.update' ||
    (command.type === 'score.batch' && command.commands.some(changesTempoEvents))
}

interface EditorHistoryEntry {
  command: EditorCommand
  inputState?: NoteInputState
  selection: EditorSelection
  measureTextSelection?:MeasureTextPropertySelection
}

type MetadataField = 'title' | 'composer' | 'partTitle'

interface MetadataEdit {
  field: MetadataField
  value: string
  partId?: string
  documentKey: number
  session: number
}


const toolbarCategories = [
  { id: 'file', label: '파일' },
  { id: 'measure', label: '악보' },
  { id: 'view', label: '보기' },
  { id: 'note', label: '음표' },
  { id: 'notation', label: '표기 객체' },
  { id: 'palette', label: '표기 팔레트' },
  { id: 'span-properties', label: '선택 속성' },
  { id: 'lyrics', label: '가사' },
  { id: 'export', label: '내보내기' },
  { id: 'playback', label: '재생' }
] as const

type ToolbarCategory = (typeof toolbarCategories)[number]['id']
type TempoBeatDots = 0 | 1 | 2 | 3
type TempoBeatSelectorValue = `${DurationValue}:${TempoBeatDots}`
type PdfTargetPagesValue = string
type MusicXmlReportWarning =
  | MusicXmlImportReport['warnings'][number]
  | MusicXmlExportReport['warnings'][number]
  | StudioPartRepeatProjectionWarning
  | StudioPartSwingProjectionWarning
  | StudioRepeatPlaybackWarning

interface MusicXmlReportPanelState {
  snapshotId: number
  fileName: string
  kind: 'import' | 'export'
  warnings: MusicXmlReportWarning[]
}

interface MidiReportPanelState {
  generation: number
  requestId: number
  fileName: string
  warnings: MidiExportWarning[]
}

interface StudioFileStatus {
  tone: 'neutral' | 'error'
  message: string
  details?: StudioOperationDiagnostic
  autosaveFailure?: StudioOperationDiagnostic
  documentAction?: Pick<StudioFileStatus, 'message' | 'details'>
  recentRegistrationComplete?: true
  recentRegistration?: {
    file: Pick<RecentMusicXmlFile, 'filePath' | 'fileName' | 'format'>
    expectedRevision?: string
    archivedPath?: string
  }
}

type DraftSaveOwner =
  | { kind: 'metadata'; session: number }
  | { kind: 'lyric'; eventId: string; verse: number }
  | { kind: 'tempo'; session: symbol }

interface BlockedDraftSave {
  documentKey: number
  owner: DraftSaveOwner
  writeSequenceAtBlock: number
  status: StudioFileStatus
}

const pngDiagnosticSelector = '[aria-label="PNG 출력 기술 정보"]'
const pngStatusDiagnosticSelector = `.studio-status__technical ${pngDiagnosticSelector}`
type DiagnosticTextPoint = { part: 'meta' | 'message'; offset: number }
const midiExportFailureMessage = 'MIDI 내보내기를 완료하지 못했습니다. 다시 시도하거나 기술 정보를 확인해 주세요.'
const autosaveFailureMessage = '자동저장에 실패했습니다. 편집 내용은 유지됩니다. 프로젝트 파일로 저장해 주세요.'

// Closed pickers and global tempo checkboxes/sliders commit immediately.
// Open choices and editable fields keep local keyboard ownership.
function scoreShortcutControl(target: EventTarget | null) {
  if (!(target instanceof Element)) return null
  if (target instanceof HTMLElement && target.matches('.studio-tempo-event')) return target
  const control = target.closest<HTMLButtonElement | HTMLInputElement>(
    'button[role="combobox"][aria-expanded="false"], .studio-tempo-tools input[type="checkbox"], .studio-tempo-tools input[type="range"]'
  )
  return control?.disabled ? null : control
}

function isReadingFileStatus(message: string): boolean {
  const details = document.querySelector('.studio-status__technical')
  if (details?.contains(document.activeElement)) return true
  if (!ownsReportTextSelection(document.activeElement)) return false

  const selection = document.getSelection()
  const result = document.querySelector('.studio-status__result')
  const summary = result?.textContent === message ? result : null
  return [selection?.anchorNode, selection?.focusNode].some(node => node &&
    (details?.contains(node) || summary?.contains(node)))
}
const quintupletPreset = {actualNotes:5,normalNotes:4,durationValue:'16th' as const,label:'다섯잇단음표'}
const dupletPreset = {actualNotes:2,normalNotes:3,durationValue:'eighth' as const,label:'2연음'}
const septupletPreset = {actualNotes:7,normalNotes:4,durationValue:'16th' as const,label:'7연음'}
const pendingTupletCopyHint = '확정된 악보만 포함합니다. 입력을 마친 뒤 다시 출력하세요.'

function describeUnsupportedTabMusicXml(error: unknown, operation: 'import' | 'export') {
  const technicalMessage = getErrorMessage(error)
  if (!/^지원하지 않는 clef sign입니다: (?:TAB|tab)$/.test(technicalMessage)) return undefined
  return {
    message: operation === 'import'
      ? '이 MusicXML의 TAB 보표는 현재 가져오기에서 지원하지 않습니다. 현재 악보는 유지됩니다. 원본 MusicXML을 보관하고 지원 범위를 확인해 주세요.'
      : 'TAB 보표가 포함되어 있어 현재 MusicXML로 저장하거나 내보낼 수 없습니다. 악보와 변경 사항은 유지됩니다. 프로젝트 파일로 보관해 주세요.',
    technicalMessage
  }
}

function describeMusicXmlImportFailure(error: unknown) {
  const message = getErrorMessage(error)
  if (error instanceof MusicXmlTremoloImportError) {
    return {
      tone: 'error' as const,
      message: `${error.summary} 현재 악보는 유지됩니다. 원본을 보관하고 해당 위치의 표기를 바로잡은 사본을 열어 주세요.`,
      details: { operation: 'MusicXML 가져오기' as const, message }
    }
  }
  if (message.startsWith(inexactPositionedTranspositionPrefix)) {
    return {
      tone: 'error' as const,
      message: `${message}. 현재 악보는 유지됩니다. 원본을 보관하고 이조가 바뀌는 지점에서 마디를 나눈 사본을 열어 주세요.`
    }
  }
  if (error instanceof MusicXmlHairpinEndAnchorError) {
    return {
      tone: 'error' as const,
      message: '이 MusicXML의 헤어핀 끝 위치에 연결할 음표나 쉼표가 없습니다. 현재 악보는 유지됩니다. 기술 정보에서 위치를 확인하고, 원본을 보관한 뒤 사본의 끝점을 해당 성부의 음표나 쉼표에 연결해 주세요.',
      details: { operation: 'MusicXML 가져오기' as const, message }
    }
  }
  const overlongMeasure = /^MusicXML measure (\d+)의 리듬 정합성이 올바르지 않습니다: overflow$/.exec(message)?.[1]
  if (overlongMeasure) {
    return {
      tone: 'error' as const,
      message: `MusicXML ${overlongMeasure}마디의 음표와 쉼표가 박자표에 정해진 길이를 넘습니다. 현재 악보는 유지됩니다. 원본을 보관하고 파일을 만든 앱에서 이 마디의 박자와 잇단음표를 확인해 주세요.`,
      details: { operation: 'MusicXML 가져오기' as const, message }
    }
  }
  const unsupportedTab = describeUnsupportedTabMusicXml(error, 'import')
  const unsupportedKey = message.startsWith('지원하지 않는 key mode입니다:') ||
    message.startsWith('현재 가져오기에서 지원하지 않는 비전통 조표입니다:')
  return {
    tone: 'error' as const,
    message: unsupportedTab ? unsupportedTab.message : unsupportedKey
      ? '이 MusicXML의 조표 방식은 현재 가져오기에서 지원하지 않습니다. 장조·단조 이외의 선법이나 비전통 조표가 포함되어 있습니다. 현재 악보는 유지됩니다. 원본 파일을 보관하고 지원되는 조표를 사용한 사본을 확인해 주세요.'
      : message.startsWith('현재 가져오기에서 지원하지 않는 조표 범위입니다:')
      ? '이 MusicXML의 조표는 Studio가 지원하는 범위(플랫 7개부터 샤프 7개까지)를 벗어납니다. 현재 악보는 유지됩니다. 원본 파일을 보관하고 기술 정보에서 원래 값을 확인해 주세요.'
      : message.startsWith('현재 가져오기에서 지원하지 않는 미분음입니다:')
      ? '이 MusicXML에는 현재 가져오기에서 지원하지 않는 미분음 음높이 또는 이조가 있습니다. 현재 악보는 유지됩니다. 원본 파일을 보관하고 기술 정보에서 값을 확인해 주세요.'
      : message.startsWith('현재 가져오기에서 지원하지 않는 묶음 박자표입니다:')
      ? '이 MusicXML의 묶음 박자표는 현재 가져오기에서 지원하지 않습니다. 현재 악보는 유지됩니다. 원본 파일을 보관하고 사용설명서의 박자표 가져오기 범위를 확인해 주세요.'
      : message.startsWith('MusicXML forward가 있는 마디의 성부 길이를 맞출 수 없습니다:')
      ? '이 MusicXML은 시간 이동(forward)이 있는 마디의 성부 길이를 맞출 수 없어 열지 못했습니다. 현재 악보는 유지됩니다. 원본을 보관하고 기술 정보에 나온 마디의 쉼표를 명시한 사본을 확인해 주세요.'
      : message === '현재 가져오기에서 지원하지 않는 MusicXML 형식입니다: score-timewise'
      ? '이 MusicXML의 마디 우선(score-timewise) 구조는 현재 가져오기에서 지원하지 않습니다. 현재 악보는 유지됩니다. 원본 MusicXML을 보관하고 파트 우선(score-partwise) 구조로 저장한 사본을 확인해 주세요.'
      : message.startsWith('현재 가져오기에서 지원하지 않는 무음정 음표입니다:')
      ? '이 MusicXML의 무음정 음표(타악기 등)는 현재 가져오기에서 지원하지 않습니다. 현재 악보는 유지됩니다. 원본 MusicXML을 보관하고 지원 범위를 확인해 주세요.'
      : message.startsWith('한 음표에만 연결된 타이 표기는 현재 가져오기에서 지원하지 않습니다.')
      ? '한 음표에만 연결된 타이 표기는 현재 가져오기에서 지원하지 않습니다. 현재 악보는 유지됩니다. 원본 MusicXML을 보관하고 다른 표기 방식의 사본을 사용해 주세요.'
      : message.startsWith('MusicXML 메트로놈 기준 음가를 정확히 환산할 수 없습니다:')
      ? '이 MusicXML의 빠르기를 현재 프로젝트에 정확히 표현할 수 없습니다. 현재 악보는 유지됩니다. 원본 MusicXML을 보관하고 지원하는 기준 음가·빠르기로 변환한 사본을 확인해 주세요.'
      : message === 'MusicXML 숫자 값이 올바르지 않습니다: per-minute'
      ? '이 MusicXML의 빠르기 문구에서 사용할 재생값을 확인하지 못했습니다. 현재 악보는 유지됩니다. 원본 MusicXML을 보관하고 숫자 빠르기나 재생 빠르기가 지정된 사본을 확인해 주세요.'
      : message.includes('최근 파일을 찾을 수 없습니다')
        ? '최근 MusicXML 파일을 찾지 못했습니다. 원래 위치를 확인하거나 목록에서 지워 주세요.'
        : 'MusicXML을 가져오지 못했습니다. 현재 악보는 유지됩니다. 파일을 확인한 뒤 다시 시도하거나 기술 정보를 확인해 주세요.',
    details: { operation: 'MusicXML 가져오기' as const, message }
  }
}

function describeMusicXmlRecentUpdateFailure(error: unknown) {
  return {
    tone: 'error' as const,
    message: '악보는 열었지만 최근 악보 목록을 갱신하지 못했습니다. 열린 악보는 사용할 수 있습니다. 기술 정보를 확인해 주세요.',
    details: { operation: '최근 악보 목록' as const, message: getErrorMessage(error) }
  }
}

type ScoreViewMode = 'score' | 'part'
const concertPitchDraftMessage = '편집 중인 입력을 완료하거나 취소한 뒤 실음 보기를 켜 주세요.'
const draftActionMessage = (instruction: string) => `미확정 입력을 확정하거나 취소한 뒤 ${instruction}`
const paletteClefMime = 'application/x-ddirori-studio-clef'
const paletteKeyMime = 'application/x-ddirori-studio-key'
const paletteMeasureMimes = { clef: paletteClefMime, key: paletteKeyMime, time: 'application/x-ddirori-studio-time', dynamic: 'application/x-ddirori-studio-dynamic', articulation: 'application/x-ddirori-studio-articulation', ornament: 'application/x-ddirori-studio-ornament', pause: 'application/x-ddirori-studio-pause' } as const
type PalettePause = 'fermata' | BreathMark
const palettePauseOptions = [{ value: 'fermata' as const, label: koreanMusicTerms.fermata }, ...breathMarkTermOptions]
const tremoloMarkConflict = '교대 트레몰로를 먼저 해제한 뒤 이 기호를 추가하세요.'
const tremoloTieConflict = '교대 트레몰로를 먼저 해제한 뒤 타이를 연결하세요.'
const tremoloDurationConflict = '교대 트레몰로를 먼저 해제한 뒤 음가나 점을 바꿔 주세요.'

const inputTieConflict = '타이로 연결된 음입니다. 연결을 해제한 뒤 다시 시도해 주세요.'
const inputNoteTremoloConflict = '교대 트레몰로를 먼저 해제한 뒤 다른 음가나 타이로 입력해 주세요.'
const inputRestTremoloConflict = '교대 트레몰로를 먼저 해제한 뒤 쉼표를 넣어 주세요.'
const openTremoloEditConflict = '교대 트레몰로를 먼저 해제하거나 연결된 두 음표를 함께 선택해 주세요.'

interface StoredMusicXmlViewState {
  mode: ScoreViewMode
  partId?: string
}

interface MusicXmlSaveContext {
  filePath?: string
  revision?: string
  origin?: MusicXmlOrigin
  preserveSource?: boolean
}

type PartPageSetupPreferences = Record<string, Required<ScorePageSetup>>

interface AppOpenScoreOptions extends OpenScoreOptions {
  viewState?: StoredMusicXmlViewState
  partPageSetupPreferences?: PartPageSetupPreferences
}

interface NewScoreDraft {
  title: string
  composer: string
  templateId: (typeof scoreStructurePresets)[number]['id']
  keySignatureId: string
  timeSignatureId: string
  customMeterBeats: string
  customMeterBeatType: string
  measureCount: string
  pickupEnabled: boolean
  pickupCount: string
  pickupUnit: string
  tempo: string
}

interface AutosaveRecoverySnapshot {
  score: Score
  project?: NativeProject
  musicXmlOrigin?: MusicXmlOrigin
  recoveryId?: string
  recoveryDocumentId?: string
  metadata: {
    title: string
    updatedAt: string
    version: string
  }
}

interface RecentMusicXmlFile {
  filePath: string
  fileName: string
  openedAt: string
  format?: 'native'
}

type MeasureContextAction =
  | 'clear-contents'
  | 'insert-before'
  | 'insert-after'
  | 'remove'
  | 'toggle-repeat-start'
  | 'toggle-repeat-end'
  | 'toggle-volta-1'
  | 'toggle-volta-2'

interface MeasureContextMenuState {
  measureId: string
  x: number
  y: number
}

interface StaffTargetOption {
  value: string
  label: string
  partId: string
  staffId: string
}

const metadataMaxLength: Record<MetadataField, number> = {
  title: 120,
  composer: 80,
  partTitle: 120
}

const DEFAULT_TEMPO_BPM = 120
const MIN_TEMPO_BPM = 40
const MAX_TEMPO_BPM = 240
const dynamicValues = [
  'ppp',
  'pp',
  'p',
  'mp',
  'mf',
  'f',
  'ff',
  'fff',
  'sfz'
] as const satisfies readonly DynamicValue[]
const voiceNumbers = [1, 2, 3, 4] as const
const pageSizeOptions = [
  { label: 'A4', value: 'a4' },
  { label: 'Letter', value: 'letter' }
] as const
const pageOrientationOptions = [
  { label: '세로', value: 'portrait' },
  { label: '가로', value: 'landscape' }
] as const
const pageSetupPresets = [
  {
    id: 'default-a4',
    label: '기본 A4',
    value: {
      pageSize: 'a4',
      orientation: 'portrait',
      pageMarginMm: 8,
      staffSizePercent: 100,
      systemSpacingPercent: 100
    }
  },
  {
    id: 'rehearsal-letter',
    label: '리허설 Letter',
    value: {
      pageSize: 'letter',
      orientation: 'portrait',
      pageMarginMm: 10,
      staffSizePercent: 105,
      systemSpacingPercent: 115
    }
  },
  {
    id: 'publication-a4',
    label: '출판 A4',
    value: {
      pageSize: 'a4',
      orientation: 'portrait',
      pageMarginMm: 12,
      staffSizePercent: 95,
      systemSpacingPercent: 125
    }
  },
  {
    id: 'compact-parts',
    label: '컴팩트 파트보',
    value: {
      pageSize: 'a4',
      orientation: 'portrait',
      pageMarginMm: 6,
      staffSizePercent: 90,
      systemSpacingPercent: 90
    }
  }
] as const satisfies ReadonlyArray<{
  id: string
  label: string
  value: Required<ScorePageSetup>
}>
const clefPresets = [
  { id: 'treble', label: '높은음자리표', value: { sign: 'G', line: 2 } },
  { id: 'bass', label: '낮은음자리표', value: { sign: 'F', line: 4 } },
  { id: 'alto', label: '가온음자리표', value: { sign: 'C', line: 3 } },
  { id: 'tenor', label: '테너음자리표', value: { sign: 'C', line: 4 } }
] as const satisfies ReadonlyArray<{ id: string; label: string; value: Clef }>
const tempoBeatUnitOptions = [
  'whole',
  'half',
  'quarter',
  'eighth',
  '16th'
].flatMap((beatUnit) =>
  ([0, 1, 2] as const).map((dots) => ({
    beatUnit: beatUnit as DurationValue,
    dots,
    label: formatTempoBeatOptionLabel(beatUnit as DurationValue, dots),
    value: tempoBeatSelectorValue(beatUnit as DurationValue, dots)
  }))
)
const rhythmFeelOptions = [
  { label: '없음', value: 'none' },
  { label: '8분 셋잇단 느낌', value: 'eighth' },
  { label: '16분 셋잇단 느낌', value: '16th' }
] as const satisfies ReadonlyArray<{
  label: string
  value: 'none' | RhythmFeelMarking['unit']
}>
const lyricVerseOptions = [1, 2, 3, 4] as const
const selectionFilterOptions = [
  ['notes-and-rests', '전체'],
  ['notes', '음표만'],
  ['rests', '쉼표만']
] as const satisfies ReadonlyArray<readonly [SelectionEventTypeFilter, string]>
const selectionObjectFilterOptions = [
  ['none', '없음'],
  ['dynamics', '셈여림'],
  ['harmonies', '코드'],
  ['staff-texts', '보표 글자'],
  ['system-texts', '시스템 텍스트'],
  ['rehearsal-marks', '연습표'],
  ['expression-texts', '표현 텍스트']
] as const satisfies ReadonlyArray<
  readonly [SelectionObjectTypeFilter, string]
>
const musicXmlViewStateStorageKey = 'chromatics.musicxml-view-state.v1'
const partPageSetupStorageKey = 'chromatics.part-page-setup.v1'
const partMixerStorageKey = 'chromatics.part-mixer.v1'
const dockVisibilityStorageKey = 'chromatics.dock-visibility.v1'
const dockWidthsStorageKey = 'chromatics.dock-widths.v1'
const dockActiveStorageKey = 'chromatics.dock-active.v1'
type DockKind = 'palette' | 'properties'
const notationViewStorageKey = 'chromatics.notation-view.v1'
const notationZoomOptions = ['75', '100', '125', '150', '200'].map(value => ({value, label:`${value}%`}))

function readNotationView(): {mode:'fit-width' | 'fixed'; zoom:number} {
  try {
    const stored=JSON.parse(localStorage.getItem(notationViewStorageKey) ?? '{}')
    return {mode:stored?.mode === 'fixed' ? 'fixed' : 'fit-width',
      zoom:notationZoomOptions.some(option=>Number(option.value) === stored?.zoom) ? stored.zoom : 100}
  } catch { return {mode:'fit-width', zoom:100} }
}

function readDockWidths() {
  try {
    const stored = JSON.parse(localStorage.getItem(dockWidthsStorageKey) ?? '{}')
    const width = (value: unknown) => typeof value === 'number' && Number.isFinite(value)
      ? Math.min(360, Math.max(200, value)) : 280
    return { palette: width(stored?.palette), properties: width(stored?.properties) }
  } catch { return { palette: 280, properties: 280 } }
}

function revealWorkspaceTarget(target: Element) {
  if(document.activeElement!==target)return
  scrollWorkspaceTargetIntoView(target)
}

function scrollWorkspaceTargetIntoView(target: Element, readingPosition?: Range) {
  if(!target.isConnected || target.closest('[hidden]') || target.checkVisibility?.()===false)return
  const popup=target.closest<HTMLElement>('[popover]')
  const popupBoundary=popup?.matches(':popover-open')?popup:undefined
  const readBounds=()=>{
    if(readingPosition?.getBoundingClientRect) return readingPosition.getBoundingClientRect()
    if(target instanceof SVGElement&&target.matches('.notation-note-input-cursor'))return readInputViewportInk(target)
    const field=(target.matches('.notation-rehearsal-mark[role="button"],.notation-system-text-target[role="button"],.notation-staff-text-target[role="button"],.notation-expression-text-target[role="button"],.notation-dynamic-target[role="button"],.notation-harmony-target[role="button"]')?target.querySelector('rect'):target)?.getBoundingClientRect()??target.getBoundingClientRect()
    if(!(target instanceof HTMLInputElement) && !(target instanceof HTMLButtonElement &&
      target.closest('.studio-export-tools,.studio-tempo-tools,.studio-input-target') && target.getAttribute('role')==='combobox'))return field
    // A Checkbox label is its full touch target. A Slider label sits above
    // the range. Selected-object text fields also need their name in view.
    // Reveal both without moving keyboard focus off the input or
    // depending on the common component's private DOM/CSS classes.
    const invalid=target.getAttribute('aria-invalid')==='true'
    const labels=invalid||target.closest('.studio-part-mixer,.studio-selected-properties,.studio-span-properties,.studio-export-tools,.studio-page-setup,.studio-tempo-event,.studio-tempo-tools,.studio-part-labels,.studio-repeat-tools,.studio-input-target')?[...(target.labels??[])]:[]
    // Use the public input association, not the shared component's private
    // markup. New validation text can extend below the already-visible field.
    const descriptions=invalid||target.closest('.studio-page-setup,.studio-span-properties,.studio-tempo-event,.studio-tempo-tools,.studio-part-labels,.studio-selected-properties,.studio-repeat-tools')?(target.getAttribute('aria-describedby')??'').split(/\s+/)
      .flatMap(id=>{const node=document.getElementById(id);return node?[node]:[]}):[]
    const associated=[...labels,...descriptions].filter(node=>node.isConnected&&node.checkVisibility?.()!==false)
      .map(node=>node.getBoundingClientRect()).filter(rect=>rect.width>0&&rect.height>0)
    if(!associated.length)return field
    const boxes=[field,...associated]
    const left=Math.min(...boxes.map(rect=>rect.left)),top=Math.min(...boxes.map(rect=>rect.top))
    return new DOMRect(left,top,Math.max(...boxes.map(rect=>rect.right))-left,Math.max(...boxes.map(rect=>rect.bottom))-top)
  }
  let box=readBounds()
  if((box.width===0 && !readingPosition && !(target instanceof SVGElement)) || box.height===0)return
  target.scrollIntoView({block:'nearest',inline:'nearest'})
  const style=window.getComputedStyle(target)
  const ring=Math.max(0,(parseFloat(style.outlineWidth)||0)+(parseFloat(style.outlineOffset)||0))
  const margin=ddiroriTokens.spacing.sm+ring
  if(target instanceof SVGElement&&target.matches('.notation-note-input-cursor')) {
    const canvas=target.closest<HTMLElement>('.score-canvas')
    if(canvas&&canvas.clientWidth>0&&canvas.scrollWidth>canvas.clientWidth&&
      /(auto|scroll)/.test(window.getComputedStyle(canvas).overflowX)) {
      const port=canvas.getBoundingClientRect(),left=Math.max(0,port.left+canvas.clientLeft)
      const right=Math.min(window.innerWidth,port.left+canvas.clientLeft+canvas.clientWidth)
      box=readBounds()
      // Native nearest scrolling uses the cue's box, not the current note ink.
      // Keep both inside the actual canvas clip at fixed zoom. Round outward
      // because native scrolling may otherwise leave a fractional tip clipped.
      if(right>left) {
        if(box.right>right-margin)canvas.scrollLeft+=Math.ceil(box.right-right+margin)
        else if(box.left<left+margin)canvas.scrollLeft+=Math.floor(box.left-left-margin)
      }
    }
  }
  // Sticky docks have their own scrollport. Native nearest scrolling can leave
  // a field below that port after the document/sticky position changes.
  for(let parent=target.parentElement;parent && parent!==document.body;parent=parent.parentElement) {
    // An open native popover lives in the top layer, outside the clipping of
    // its DOM ancestors. Its background dock/footer must not own this reveal.
    if(popupBoundary && !popupBoundary.contains(parent))break
    if(parent.clientHeight<=0 || parent.scrollHeight<=parent.clientHeight ||
      !/(auto|scroll)/.test(window.getComputedStyle(parent).overflowY))continue
    const port=parent.getBoundingClientRect()
    if(parent.matches('.studio-properties-dock')&&box.height+2*margin>parent.clientHeight&&port.top>margin) {
      // Enlarged validation can exceed the current sticky pane. First free
      // document space so its existing height observer can grow the scrollport;
      // correct the inner scroll only after that geometry has settled.
      const before=window.scrollY
      window.scrollBy(0,Math.min(box.height+2*margin-parent.clientHeight,port.top-margin))
      if(window.scrollY>before)return true
    }
    const top=port.top+parent.clientTop
    const bottom=top+parent.clientHeight
    box=readBounds()
    if(box.bottom>bottom-margin)parent.scrollTop+=box.bottom-bottom+margin
    else if(box.top<top+margin)parent.scrollTop+=box.top-top-margin
  }
  if(popupBoundary || target.closest('.studio-status'))return
  box=readBounds()
  const footer=target.closest('main')?.querySelector('.studio-status')?.getBoundingClientRect()
  const limit=Math.min(window.innerHeight,footer?.top ?? window.innerHeight)
  // Native focus scrolling does not account for the sticky status surface.
  // Native scroll positions can round a subpixel correction back to zero.
  // Round outward so the requested focus gutter survives that quantization.
  if(box.bottom>limit-margin)window.scrollBy(0,Math.ceil(box.bottom-limit+margin))
  else if(box.top<margin)window.scrollBy(0,Math.floor(box.top-margin))
}

export const App = () => {
  const [documentDrafts] = useState(createDocumentDraftRegistry)
  const revealPendingDraft = useRef<(pending: PendingDocumentDraft) => void>(() => {})
  const allowConfirmedDocumentInput = useCallback((
    reveal = revealPendingDraft.current,
    options?: { matches: (draft: PendingDocumentDraft) => boolean; guidance: string }
  ) => {
    const pending = documentDrafts.findPending(options?.matches)
    if (!pending) return true
    // An explicit command may reveal its pending field; ending an IME session
    // by moving focus is not a substitute for the user's confirmation.
    if (!pending.isComposing()) {
      pending.onBlocked(options?.guidance)
      reveal(pending)
    }
    return false
  }, [documentDrafts])
  const allowDeferredDraftAction = useCallback((guidance: string) => allowConfirmedDocumentInput(undefined, {
    matches: draft => draft.wasDeferredForCommand?.() === true,
    guidance
  }), [allowConfirmedDocumentInput])
  const allowScoreSelection = useCallback(() => allowDeferredDraftAction(draftSelectGuidance), [allowDeferredDraftAction])
  const allowStructureChange = useCallback(() => allowDeferredDraftAction(draftStructureGuidance), [allowDeferredDraftAction])
  const describeDocumentWriteCompletion = useCallback((message: string, retryAction = '저장하세요.') =>
    documentDrafts.findPending()
      ? `${message} 입력 중인 미확정 값은 포함되지 않았습니다. 변경 내용을 반영하려면 다시 ${retryAction}`
      : message, [documentDrafts])
  const [studioTheme, setStudioTheme] = useState<'light' | 'dark'>(() =>
    window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    const update = () => setStudioTheme(media?.matches ? 'dark' : 'light')
    media?.addEventListener('change', update)
    return () => media?.removeEventListener('change', update)
  }, [])
  const printPageProfiles = usePrintPageProfiles()
  const [printProfilesOwner, setPrintProfilesOwner] = useState<{generation:number;viewKey:string}>()
  const dockLayoutProfiles = useDockLayoutProfiles()
  const [dockLayoutDialogOpen, setDockLayoutDialogOpen] = useState(false)
  const [dockWidths, setDockWidths] = useState(readDockWidths)
  const dockWorkspace = useRef<HTMLDivElement>(null)
  const [activeDock, setActiveDock] = useState<DockKind>(() => {
    try { return JSON.parse(localStorage.getItem(dockActiveStorageKey) ?? 'null') === 'properties' ? 'properties' : 'palette' }
    catch { return 'palette' }
  })
  const [sharedDocks, setSharedDocks] = useState(() =>
    window.matchMedia?.('(min-width: 761px)').matches ?? false)
  useEffect(() => {
    const media=window.matchMedia?.('(min-width: 761px)')
    const update=()=>setSharedDocks(media?.matches ?? false)
    media?.addEventListener('change',update)
    return ()=>media?.removeEventListener('change',update)
  },[])
  useEffect(() => {
    try {localStorage.setItem(dockActiveStorageKey,JSON.stringify(activeDock))} catch { /* Keep the session choice. */ }
  },[activeDock])
  const [notationView, setNotationView] = useState(readNotationView)
  useEffect(() => {
    try { localStorage.setItem(notationViewStorageKey,JSON.stringify(notationView)) } catch { /* Keep the session preference. */ }
  },[notationView])
  const paletteToggle = useRef<HTMLButtonElement>(null)
  const propertiesToggle = useRef<HTMLButtonElement>(null)
  const scoreCanvas = useRef<HTMLDivElement>(null)
  const scoreViewportFollowing = useRef(true)
  const playbackViewportRunning = useRef(false)
  const workspaceViewportIntent = useRef(0)
  const pngManualReader = useRef<{ group: Element; intent: number; insideDiagnostic: boolean } | undefined>(undefined)
  const isPngManualReader = (target: Element) => {
    const reader = pngManualReader.current
    return reader?.intent === workspaceViewportIntent.current && reader.group.contains(target)
  }
  const paletteMeasureDrag = useRef<{ owner: object; token: string; kind: keyof typeof paletteMeasureMimes; presetId: string } | undefined>(undefined)
  const [paletteDropHighlight, setPaletteDropHighlight] = useState<{ rect?: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>; label: string; kind: keyof typeof paletteMeasureMimes }>()
  const clearPaletteMeasureDrag = useCallback(() => {
    paletteMeasureDrag.current = undefined
    setPaletteDropHighlight(undefined)
  }, [])
  useEffect(() => {
    window.addEventListener('blur', clearPaletteMeasureDrag)
    return () => window.removeEventListener('blur', clearPaletteMeasureDrag)
  }, [clearPaletteMeasureDrag])
  const focusScore = () => {
    const canvas = scoreCanvas.current
    if (!canvas) return
    const inputCursor = findNoteInputCursor(canvas, inputPosition)
    if (inputCursor) {
      scoreViewportFollowing.current = true
      // Keyboard input belongs to the stable canvas; the selected event still
      // owns edit/copy commands when insertion has advanced to another system.
      canvas.focus({ preventScroll: true })
      scrollWorkspaceTargetIntoView(inputCursor)
      return
    }
    if (noteInputState?.tupletInput) {
      const anchor = findTupletInputPreview(canvas, noteInputState)
      if (anchor) {
        scoreViewportFollowing.current = true
        // Preview notes are readonly: keep keyboard input on the existing canvas.
        canvas.focus({ preventScroll: true })
        anchor.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
        return
      }
    }
    const events = [...canvas.querySelectorAll<SVGElement>('.notation-event[tabindex="0"]')]
    const focusEventId = getSelectionFocusEventId(selection)
    // A range's DOM selection includes its anchor as well as its active end.
    // Return to the logical end (or selected measure), without changing selection.
    const selectedTarget = selection.type === 'measure'
      ? events.find(node => node.dataset.measureId === selection.measureId &&
          (!selection.address || (node.dataset.partId === selection.address.partId &&
            node.dataset.staffId === selection.address.staffId && node.dataset.voiceId === selection.address.voiceId)))
      : events.find(node => node.dataset.eventId === focusEventId &&
          (!selection.address || (node.dataset.partId === selection.address.partId &&
            node.dataset.staffId === selection.address.staffId && node.dataset.voiceId === selection.address.voiceId)))
    const measureTextTarget=activeMeasureTextRequest?[...canvas.querySelectorAll<SVGElement>('.notation-rehearsal-mark,.notation-system-text-target,.notation-staff-text-target,.notation-expression-text-target,.notation-harmony-target,.notation-dynamic-target')].find(node=>(activeMeasureTextRequest.family==='rehearsalMarks'?node.dataset.rehearsalId:activeMeasureTextRequest.family==='staffTexts'?node.dataset.staffTextId:activeMeasureTextRequest.family==='expressionTexts'?node.dataset.expressionTextId:activeMeasureTextRequest.family==='harmonies'?node.dataset.harmonyId:activeMeasureTextRequest.family==='dynamics'?node.dataset.dynamicId:node.dataset.systemTextId)===activeMeasureTextRequest.id):undefined
    const target = measureTextTarget??canvas.querySelector<SVGElement>('.notation-span-target.is-selected')
      ?? selectedTarget
      ?? canvas.querySelector<SVGElement>('.notation-event.is-selected')
      ?? events[0]
      ?? canvas
    target.focus({ preventScroll: true })
    const scrollTarget=measureTextTarget?.querySelector('rect')??target
    scrollTarget.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
  }
  const focusScoreLatest = useRef(focusScore)
  focusScoreLatest.current = focusScore
  const isWorkspaceNavigationKey = (event: ReactKeyboardEvent) => event.key === 'F6' &&
    !event.ctrlKey && !event.metaKey && !event.altKey && !event.nativeEvent.isComposing && event.keyCode !== 229
  const isWorkspaceNavigation = (event: ReactKeyboardEvent, allowClosedSelect = false) => isWorkspaceNavigationKey(event) &&
    (!isTextEditingTarget(event.target) || (allowClosedSelect && event.target instanceof HTMLElement &&
      !!event.target.closest('button[role="combobox"][aria-expanded="false"]:not(:disabled)')))
  const returnToScoreOnF6 = (event: ReactKeyboardEvent) => {
    const pianoToggle = event.target instanceof HTMLInputElement && event.target.type === 'checkbox' &&
      !event.target.disabled && event.currentTarget.classList.contains('studio-piano')
    if (event.defaultPrevented || !(pianoToggle ? isWorkspaceNavigationKey(event) : isWorkspaceNavigation(event, true))) return
    event.preventDefault()
    event.stopPropagation()
    focusScore()
  }
  useEffect(() => {
    try { localStorage.setItem(dockWidthsStorageKey, JSON.stringify(dockWidths)) } catch { /* Session state remains usable. */ }
  }, [dockWidths])
  const [score, setScore] = useState(createInitialScore)
  const [concertPreview, setConcertPreview] = useState<{ written: Score; display: Score }>()
  const concertSource = useRef<Score | undefined>(undefined)
  const concertPitchScore = concertPreview?.written === score ? concertPreview.display : undefined
  const concertReadOnly = Boolean(concertPitchScore)
  useLayoutEffect(() => {
    if (!concertPreview || concertPitchScore) return
    concertSource.current = undefined
    setConcertPreview(undefined)
  }, [concertPreview, concertPitchScore])
  const unsupportedChordTies = useMemo(() => collectUnsupportedChordTieWarnings(score), [score])
  const [selection, setSelection] = useState<EditorSelection>(() =>
    createInitialSelection(score)
  )
  const [mode, setMode] = useState<EditorMode>('select')
  const [noteInputState, setNoteInputState] = useState<NoteInputState>()
  const shouldRestoreFocusViewport=useCallback(()=>scoreViewportFollowing.current,[])
  // Stable UI address, not a new playback-clock object. Pending tuplets expose
  // their group anchor in the existing readout, not a fabricated next slot.
  const inputPosition=useMemo(()=>noteInputState&&!noteInputState.tupletInput
    ?{address:noteInputState.target,tick:noteInputState.tick}:undefined,
    [noteInputState?.target.partId,noteInputState?.target.staffId,noteInputState?.target.measureId,
      noteInputState?.target.voiceId,noteInputState?.tick,Boolean(noteInputState?.tupletInput)])
  const pendingInputPosition = noteInputState?.tupletInput ? noteInputState : undefined

  const [durationValue, setDurationValue] = useState<DurationValue>('quarter')
  const [activeLyricVerse, setActiveLyricVerse] = useState(1)
  const [lyricFocusRequest,setLyricFocusRequest]=useState(0)
  const [selectionEventTypeFilter, setSelectionEventTypeFilter] =
    useState<SelectionEventTypeFilter>('notes-and-rests')
  const [selectionObjectTypeFilter, setSelectionObjectTypeFilter] =
    useState<SelectionObjectTypeFilter>('none')
  const [rangeClipboardEntry, setRangeClipboard] = useState<{ clipboard: RangeClipboard; generation: number }>()
  const rangeClipboard = rangeClipboardEntry?.clipboard
  const [measureMarkingClipboard, setMeasureMarkingClipboard] =
    useState<MeasureMarkingClipboard>()
  const [pendingSlurAnchorEventId, setPendingSlurAnchorEventId] =
    useState<string>()
  const [measureContextMenu, setMeasureContextMenu] =
    useState<MeasureContextMenuState>()
  const [undoStack, setUndoStack] = useState<EditorHistoryEntry[]>([])
  const [redoStack, setRedoStack] = useState<EditorHistoryEntry[]>([])
  const [metadataEdit, setMetadataEdit] = useState<MetadataEdit>()
  const [metadataActionsOpen, setMetadataActionsOpen] = useState(false)
  const metadataEditOrigin = useRef<HTMLButtonElement | undefined>(undefined)
  const metadataSession = useRef(0)
  const workspaceFocusRequest = useRef(0)
  // Menu focus can return to a score element only while its document is open.
  const menuScoreFocusOrigin = useRef<Element | null>(null)
  const metadataFocusReturn = useRef<(Pick<MetadataEdit, 'field' | 'documentKey' | 'session' | 'partId'> & { input: HTMLInputElement; returnTarget?: HTMLButtonElement }) | undefined>(undefined)
  useEffect(() => { setMetadataActionsOpen(false) }, [score])
  const [newScoreDraft, setNewScoreDraft] = useState<NewScoreDraft>()
  const currentNewScoreDraft = useRef(newScoreDraft)
  currentNewScoreDraft.current = newScoreDraft
  const [showWizardSaveNotice, setShowWizardSaveNotice] = useState(false)
  const [wizardTabCommit, setWizardTabCommit] = useState(false)
  const newScoreTempoInput = useRef<HTMLInputElement>(null)
  // After rejection, validate the current values on every edit. A valid prefix
  // (e.g. 13 while typing 130) must not end validation for the rest of the draft.
  const [checkWizardCount, setCheckWizardCount] = useState(false)
  const [checkWizardTempo, setCheckWizardTempo] = useState(false)
  const [checkWizardMeter, setCheckWizardMeter] = useState(false)
  const [checkWizardPickup, setCheckWizardPickup] = useState(false)
  const wizardTiming = useMemo(() => newScoreDraft && parseWizardTiming(newScoreDraft), [newScoreDraft])
  const newScoreCountError = checkWizardCount && wizardTiming?.measureCount === undefined
    ? wizardMeasureCountHelp : undefined
  const newScoreTempoError = checkWizardTempo && wizardTiming?.tempo === undefined
    ? '40–240 bpm 사이의 정수를 입력해 주세요. 입력한 값은 자동으로 바뀌지 않습니다.' : undefined
  const newScoreMeterError = checkWizardMeter && !wizardTiming?.timeSignature
    ? '분자는 1–128 사이의 정수로 입력하세요. 입력값은 자동으로 바뀌지 않습니다.' : undefined
  const newScorePickupError = checkWizardPickup && wizardTiming?.invalidPickup
    ? '1–128 사이의 정수 개수를 입력하고, 현재 박자표의 한 마디보다 짧은 길이를 지정하세요. 입력값은 자동으로 바뀌지 않습니다.' : undefined
  const newScoreMeterInput = useRef<HTMLInputElement>(null)
  const newScoreCountInput = useRef<HTMLInputElement>(null)
  const confirmedWizardTempo = useRef('120')
  const [selectedPartPresetId, setSelectedPartPresetId] = useState('violin')
  const [scoreViewMode, setScoreViewMode] = useState<ScoreViewMode>('score')
  const [selectedScoreViewPartId, setSelectedScoreViewPartId] =
    useState<string>()
  const [partPageSetupPreferences, setPartPageSetupPreferences] =
    useState<PartPageSetupPreferences>({})
  const [toolbarCategory, setToolbarCategory] =
    useState<ToolbarCategory>('note')
  const [metronomeEnabled,setMetronomeEnabled]=useState(()=>{try{return JSON.parse(localStorage.getItem('studio.metronome.v1')??'false')===true}catch{return false}})
  useEffect(()=>{try{localStorage.setItem('studio.metronome.v1',JSON.stringify(metronomeEnabled))}catch{/* Practice settings never change project state. */}},[metronomeEnabled])
  const metronomeReason=useMemo(()=>metronomeUnavailableReason(score),[score])
  const [practiceLoopSession,setPracticeLoopSession]=useState<{score:Score;range:PracticeLoopRange}>()
  const practiceLoopRange=practiceLoopSession?.score===score&&scoreViewMode==='score'?practiceLoopSession.range:undefined
  useEffect(()=>{
    if(practiceLoopSession&&(practiceLoopSession.score!==score||scoreViewMode!=='score'))setPracticeLoopSession(undefined)
  },[practiceLoopSession,score,scoreViewMode])
  const [mixerOpen,setMixerOpen]=useState(()=>{try{return JSON.parse(localStorage.getItem('studio.mixer-open.v1')??'false')===true}catch{return false}})
  useEffect(()=>{try{localStorage.setItem('studio.mixer-open.v1',JSON.stringify(mixerOpen))}catch{/* Local workspace failures do not affect playback. */}},[mixerOpen])
  const [pdfExporting, setPdfExporting] = useState(false)
  const [pdfTargetPages, setPdfTargetPages] =
    useState<PdfTargetPagesValue>('2')
  const [showPageMarginGuides, setShowPageMarginGuides] = useState(false)
  const [shortcutHelpOpen, setShortcutHelpOpen] = useState(false)
  const [shortcutSettingsOpen, setShortcutSettingsOpen] = useState(false)
  const editShortcuts = useEditShortcutBindings()
  const matchesEditKey = editShortcuts.matches
  const shortcutLabel = (action: EditShortcutAction) => describeEditShortcut(editShortcuts.overrides, action)
  const shortcutAria = (action: EditShortcutAction) => ariaEditShortcut(editShortcuts.overrides, action)
  const historyUndoKey = useCallback((event: KeyboardEvent) => matchesEditKey('undo', event), [matchesEditKey])
  const historyRedoKey = useCallback((event: KeyboardEvent) => matchesEditKey('redo', event), [matchesEditKey])
  const [manualOpen, setManualOpen] = useState(false)
  const [durationOverwrite, setDurationOverwrite] = useState<{score: Score;selection:EditorSelection;generation:number;command:ScoreCommand;count:number;value:DurationValue}>()
  useEffect(() => {
    if (durationOverwrite && (durationOverwrite.score !== score || durationOverwrite.selection !== selection || durationOverwrite.generation !== documentGeneration.current)) setDurationOverwrite(undefined)
  }, [durationOverwrite, score, selection])
  const [commandSearchOpen, setCommandSearchOpen] = useState(false)
  const commandSearchActive = useRef(false)
  const commandSearchOwner = useRef<{ generation: number; workspace: number; origin?: HTMLElement }>(undefined)
  const commandSearchRequest = useRef(0)
  const applicationMenusRef = useRef<readonly StudioMenuDefinition[]>([])
  const [nativeBackupsOpen, setNativeBackupsOpen] = useState(false)
  const backupRequest = useRef(0)
  const backupDraftFocus = useRef<{
    input: HTMLInputElement
    generation: number
    request: number
    viewportIntent: number
  }>(undefined)
  const [partMixer, setPartMixer] =
    useState<PlaybackPartMixerMap>(readStoredPartMixer)
  const paletteWorkspace=useStudioPaletteWorkspace()
  const [dockVisibility, setDockVisibility] = useState(() => {
    try {
      const value = JSON.parse(window.localStorage.getItem(dockVisibilityStorageKey) ?? '{}')
      return { palette: value?.palette !== false, properties: value?.properties !== false }
    } catch {
      return { palette: true, properties: true }
    }
  })
  useEffect(() => {
    try {
      window.localStorage.setItem(dockVisibilityStorageKey, JSON.stringify(dockVisibility))
    } catch {
      // Workspace controls remain usable when browser storage is unavailable.
    }
  }, [dockVisibility])
  const shownDock: DockKind = dockVisibility[activeDock] ? activeDock : dockVisibility.palette ? 'palette' : 'properties'
  const dockShown = (name: DockKind) => dockVisibility[name] && (!sharedDocks || shownDock === name)
  const toggleDock = (name: DockKind) => {
    setActiveDock(name)
    setDockVisibility(previous => sharedDocks && previous[name] && shownDock !== name
      ? previous : {...previous,[name]:!previous[name]})
  }
  const focusDock = (name: DockKind, event: ReactFocusEvent<HTMLElement>) => {
    setActiveDock(name)
    if(!sharedDocks)return
    const target=event.target
    const intent=workspaceViewportIntent.current
    window.requestAnimationFrame(()=>{if(intent===workspaceViewportIntent.current)revealWorkspaceTarget(target)})
  }
  const revealWorkspaceValidation = (event: ReactFocusEvent<HTMLElement>) => {
    const target=event.target
    if(!(target instanceof HTMLInputElement)||!target.closest('.studio-span-properties,.studio-page-setup')||event.relatedTarget)return
    const generation=documentGeneration.current
    const request=workspaceFocusRequest.current
    const intent=workspaceViewportIntent.current
    // Let the adapter render its error first. Never move focus or override a
    // subsequent selection, document replacement, or explicit focus destination.
    window.requestAnimationFrame(()=>{
      if(generation!==documentGeneration.current||request!==workspaceFocusRequest.current||intent!==workspaceViewportIntent.current||!target.isConnected||!document.hasFocus()||
        (document.activeElement!==document.body&&document.activeElement!==target)||
        target.getAttribute('aria-invalid')!=='true')return
      scrollWorkspaceTargetIntoView(target)
      validationReveal.current={target,generation,request}
    })
  }
  const [startScreenVisible, setStartScreenVisible] = useState(
    () => !isFixtureMode()
  )
  useEffect(()=>{
    let frame=0
    let following=true
    let selectedReader:Element|null=null
    let releasedReader:Element|null=null
    const update=()=>{
      window.cancelAnimationFrame(frame)
      frame=window.requestAnimationFrame(()=>{
        if(!following)return
        const validation=validationReveal.current
        if(validation){
          const {target,generation,request}=validation
          if(generation===documentGeneration.current&&request===workspaceFocusRequest.current&&document.hasFocus()&&target.isConnected&&
            target.getAttribute('aria-invalid')==='true'&&
            (document.activeElement===document.body||document.activeElement===target)) {
            scrollWorkspaceTargetIntoView(target)
          }else validationReveal.current=undefined
        }
        const target=document.activeElement
        // A cleared reading selection resumes cursor following. Do not let a
        // later dock/footer resize pull that same old reader back into view.
        const cursorOwnsReader=playbackViewportRunning.current&&releasedReader===target&&!ownsReportTextSelection(target)
        if(target instanceof Element && !cursorOwnsReader && !isPngManualReader(target) && (
          (dockWorkspace.current?.contains(target) && (target.closest('aside') || target.matches('.notation-event,.notation-span-target,.notation-rehearsal-mark[role="button"],.notation-system-text-target[role="button"],.notation-staff-text-target[role="button"],.notation-expression-text-target[role="button"],.notation-dynamic-target[role="button"],.notation-harmony-target[role="button"]'))) ||
          target.closest(`.studio-part-mixer,.studio-warning-report,.studio-export-tools,.studio-page-setup,.studio-tempo-event,.studio-tempo-tools,.studio-part-labels,.studio-repeat-tools,.studio-metadata-editor,.studio-input-target,.studio-score-view,${pngStatusDiagnosticSelector}`)))
          revealWorkspaceTarget(target)
      })
    }
    const observer=typeof ResizeObserver==='undefined'?undefined:new ResizeObserver(update)
    const shell=dockWorkspace.current?.closest('main')
    const footer=shell?.querySelector('.studio-status')
    if(footer)observer?.observe(footer)
    // Reports and export fields can move after native focus scrolling finishes.
    // Observe only the surface that still owns focus.
    let focusedSurface:Element|null=null
    const trackSurfaceFocus=()=>{
      if(isRestoringNotationFocus(document.activeElement))return
      selectedReader=null;releasedReader=null
      pngManualReader.current = undefined
      following=true
      scoreViewportFollowing.current=true
      const target=document.activeElement
      if(validationReveal.current && validationReveal.current.target!==target)validationReveal.current=undefined
      const next=target instanceof Element?target.closest(`.studio-warning-report,.studio-export-tools,.studio-page-setup,.studio-span-properties,.studio-tempo-event,.studio-tempo-tools,.studio-part-labels,.studio-selected-properties,.studio-repeat-tools,.studio-metadata-editor,.studio-input-target,.studio-score-view,${pngStatusDiagnosticSelector}`):null
      if(next===focusedSurface)return
      if(focusedSurface)observer?.unobserve(focusedSurface)
      focusedSurface=next
      if(focusedSurface)observer?.observe(focusedSurface)
    }
    shell?.addEventListener('focusin',trackSurfaceFocus)
    trackSurfaceFocus()
    const trackReadingSelection=()=>{
      const root=startupScreen.current
      const reading=window.getSelection()
      // Starting to read owns the startup viewport even after that range is
      // cleared. A later list insertion must not revive the old error request.
      if(root&&reading&&!reading.isCollapsed&&reading.toString().length>0&&
        Array.from({length:reading.rangeCount},(_,index)=>reading.getRangeAt(index)).some(range=>range.intersectsNode(root)))
        workspaceViewportIntent.current+=1
      const target=document.activeElement
      if(ownsReportTextSelection(target)){selectedReader=target;releasedReader=null}
      else{if(selectedReader===target)releasedReader=selectedReader;selectedReader=null}
    }
    document.addEventListener('selectionchange',trackReadingSelection)
    trackReadingSelection()
    const mixer=shell?.querySelector('.studio-part-mixer')
    if(mixer)observer?.observe(mixer)
    // A validation message or sticky-height update can shrink the scrollport
    // after focus scrolling. Recheck the still-owned target at its final size.
    dockWorkspace.current?.querySelectorAll('aside').forEach(pane=>observer?.observe(pane))
    // A manual inspection owns the viewport until the next explicit focus
    // destination. Sticky-pane resizing is not a request to scroll back to
    // the old focused field/note. Keep input/playback following independent.
    const suspend=()=>{workspaceViewportIntent.current+=1;following=false;window.cancelAnimationFrame(frame);validationReveal.current=undefined}
    const rememberPngScroll = (target: EventTarget | null) => {
      const origin = target instanceof Element ? target.closest(pngDiagnosticSelector) : null
      const group = origin ?? document.activeElement?.closest(pngDiagnosticSelector) ?? pngManualReader.current?.group
      pngManualReader.current = group
        ? { group, intent: workspaceViewportIntent.current, insideDiagnostic: origin === group } : undefined
    }
    const scrollTracker=createViewportScrollTracker()
    const wheel=(event:WheelEvent|TouchEvent)=>{
      if(event instanceof WheelEvent&&!event.deltaX&&!event.deltaY)return
      const canvas=scoreCanvas.current
      if(!canvas||!scrollTracker.isInternalScroll(event,canvas))scoreViewportFollowing.current=false
      suspend()
      if (!(event instanceof WheelEvent) || event.deltaY) rememberPngScroll(event.target)
    }
    const navigation=(event:KeyboardEvent)=>{
      // A pending field's explicit Save requests its confirmation guidance,
      // even after manual inspection suspended resize-following. A later
      // wheel/focus still owns the viewport and may cancel this frame.
      if (isDocumentSaveShortcut(event) && !event.isComposing && event.keyCode !== 229 && event.key !== 'Process') {
        const pending = documentDrafts.findPending()
        if (pending?.input === event.target && !pending.isComposing()) { following = true; update() }
      }
      if(!event.isComposing&&event.keyCode!==229&&!isTextEditingTarget(event.target)&&
        ['PageUp','PageDown','Home','End'].includes(event.key)){
        const canvas=scoreCanvas.current
        if(event.target===document.body||event.target===canvas||event.target instanceof Element&&canvas?.contains(event.target))scoreViewportFollowing.current=false
        suspend()
        rememberPngScroll(event.target)
      }
    }
    const stopScrollbarObservation=observeDocumentScrollbarIntent(()=>{
      scoreViewportFollowing.current=false
      suspend()
      rememberPngScroll(null)
    })
    window.addEventListener('wheel',wheel,{capture:true,passive:true})
    window.addEventListener('touchstart',scrollTracker.touchStart,{capture:true,passive:true})
    window.addEventListener('touchmove',wheel,{capture:true,passive:true})
    window.addEventListener('keydown',navigation,true)
    window.addEventListener('resize',update);update()
    return ()=>{
      window.cancelAnimationFrame(frame);observer?.disconnect();shell?.removeEventListener('focusin',trackSurfaceFocus);window.removeEventListener('resize',update)
      document.removeEventListener('selectionchange',trackReadingSelection)
      window.removeEventListener('wheel',wheel,true);window.removeEventListener('touchstart',scrollTracker.touchStart,true)
      window.removeEventListener('touchmove',wheel,true);window.removeEventListener('keydown',navigation,true)
      stopScrollbarObservation()
    }
  },[documentDrafts,sharedDocks,shownDock,startScreenVisible])
  useEffect(() => {
    const root=dockWorkspace.current
    if(!root || !sharedDocks)return
    const shell=root.closest('main')
    let frame=0
    const update=()=>{
      window.cancelAnimationFrame(frame)
      frame=window.requestAnimationFrame(()=>{
        const pane=root.querySelector<HTMLElement>('aside:not([hidden])')
        if(!pane)return
        const top=Math.max(0,pane.getBoundingClientRect().top)
        const footer=shell?.querySelector('.studio-status')?.getBoundingClientRect().height ?? 0
        const height=`${Math.max(160,Math.floor(window.innerHeight-footer-top))}px`
        if(root.style.getPropertyValue('--studio-shared-dock-height')!==height)
          root.style.setProperty('--studio-shared-dock-height',height)
      })
    }
    const observer=typeof ResizeObserver==='undefined'?undefined:new ResizeObserver(update)
    if(shell)observer?.observe(shell)
    const footer=shell?.querySelector('.studio-status')
    if(footer)observer?.observe(footer)
    window.addEventListener('resize',update)
    window.addEventListener('scroll',update,{capture:true,passive:true})
    update()
    return ()=>{
      window.cancelAnimationFrame(frame);observer?.disconnect()
      window.removeEventListener('resize',update)
      window.removeEventListener('scroll',update,true)
      root.style.removeProperty('--studio-shared-dock-height')
    }
  },[sharedDocks,shownDock,dockVisibility,startScreenVisible])
  const [fileStatus, setFileStatus] = useState<StudioFileStatus & {
    notice?: string
    autosaveAfterReading?: { next: StudioFileStatus | undefined }
  }>()
  const currentFileStatus = useRef(fileStatus)
  currentFileStatus.current = fileStatus
  const showDocumentActionResult = useCallback((result: Pick<StudioFileStatus, 'tone' | 'message' | 'details'>, beforeDraftGuard?: typeof fileStatus) => {
    setFileStatus(current => {
      // A draft field may synchronously report its own guidance before returning to the document command.
      const registration = current?.recentRegistration || current?.recentRegistrationComplete ? current : beforeDraftGuard
      if (!registration?.recentRegistration && !registration?.recentRegistrationComplete) return result
      const deferred = registration.autosaveAfterReading?.next
      return {
        ...registration,
        documentAction: result,
        autosaveAfterReading: deferred ? { next: { ...deferred, documentAction: result } } : registration.autosaveAfterReading
      }
    })
  }, [])
  const clearDocumentAction = useCallback((message: string) => {
    setFileStatus(current => {
      if (current?.message === message) return undefined
      if (current?.documentAction?.message !== message) return current
      const deferred = current.autosaveAfterReading?.next
      return {
        ...current,
        documentAction: undefined,
        autosaveAfterReading: deferred?.documentAction?.message === message
          ? { next: { ...deferred, documentAction: undefined } }
          : current.autosaveAfterReading
      }
    })
  }, [])
  const [musicXmlReport, setMusicXmlReport] =
    useState<MusicXmlReportPanelState>()
  const [autosaveRevision, setAutosaveRevision] = useState(0)
  useEffect(() => {
    document.title = studioWindowTitle(score.title, autosaveRevision > 0, startScreenVisible)
  }, [score.title, autosaveRevision, startScreenVisible])
  const documentGeneration = useRef(0)
  const [tempoPointRequest, setTempoPointRequest] = useState<{
    generation: number; owner: string; measureId: string; tick: number
  }>()
  // Starting a wizard supersedes older read requests without replacing the
  // current document, dirty state, or history. Cancellation does not revive it.
  const documentOpenIntent = useRef(0)
  const startupScreen = useRef<HTMLElement>(null)
  const startupFeedbackBanner = useRef<HTMLDivElement>(null)
  const startupFeedbackStatus = useRef(fileStatus)
  startupFeedbackStatus.current = fileStatus
  const startupFeedbackOwner = useRef<{
    generation: number; openIntent: number; request: number; viewportIntent: number; focus: Element | null; priorStatus?: typeof fileStatus
  } | undefined>({ generation: 0, openIntent: 0, request: 0, viewportIntent: 0, focus: document.activeElement })
  const validationReveal = useRef<{target:HTMLInputElement;generation:number;request:number} | undefined>(undefined)
  const selectionReveal = useRef<{selection: EditorSelection; generation: number; focus: Element | null} | undefined>(undefined)
  const pendingInputReveal = useRef<{state: NoteInputState; generation: number; focus: Element | null; viewportIntent: number; sourceEvent: boolean} | undefined>(undefined)
  const requestPendingInputReveal = useCallback((state: NoteInputState) => {
    const focus = document.activeElement
    const sourceEvent = focus instanceof SVGElement && focus.matches('.notation-event') &&
      Boolean(scoreCanvas.current?.contains(focus)) && Number(focus.dataset.eventTick) === state.tick &&
      (['partId','staffId','measureId','voiceId'] as const).every(key => focus.dataset[key] === state.target[key])
    pendingInputReveal.current = {state, generation: documentGeneration.current,
      focus, viewportIntent: workspaceViewportIntent.current, sourceEvent}
  }, [])
  useEffect(() => {
    const intent = pendingInputReveal.current
    pendingInputReveal.current = undefined
    if (!intent || intent.state !== noteInputState || !noteInputState?.tupletInput) return
    const frame = window.requestAnimationFrame(() => {
      if (intent.generation !== documentGeneration.current || intent.viewportIntent !== workspaceViewportIntent.current ||
        !(intent.focus?.isConnected && document.activeElement === intent.focus ||
          // A rest replaced by a pending preview has a new event id. The
          // renderer returns its keyboard owner to the stable canvas.
          intent.sourceEvent && !intent.focus?.isConnected && document.activeElement === scoreCanvas.current ||
          isRedrawnScoreOrigin(intent.focus, document.activeElement))) return
      const anchor = findTupletInputPreview(scoreCanvas.current, noteInputState)
      if (anchor) scrollWorkspaceTargetIntoView(anchor)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [noteInputState])
  const selectAndReveal = useCallback((next: EditorSelection) => {
    scoreViewportFollowing.current = true
    selectionReveal.current = {selection: next, generation: documentGeneration.current, focus: document.activeElement}
    setSelection(next)
  }, [])
  useEffect(() => {
    const intent = selectionReveal.current ?? (inputPosition && scoreViewportFollowing.current && scoreCanvas.current?.contains(document.activeElement)
      ? {selection, generation: documentGeneration.current, focus: document.activeElement} : undefined)
    selectionReveal.current = undefined
    if (!intent || intent.selection !== selection) return
    const eventId = getSelectionFocusEventId(selection)
    const address = selection.type === 'range'
      ? locateEvent(score, selection.focusEventId, selection.address)?.address
      : selection.address
    const frame = window.requestAnimationFrame(() => {
      if(!scoreViewportFollowing.current || intent.generation !== documentGeneration.current ||
        !(document.activeElement === intent.focus && intent.focus?.isConnected ||
          isRedrawnScoreOrigin(intent.focus, document.activeElement)))return
      const target = selection.type === 'measure'
        ? [...(scoreCanvas.current?.querySelectorAll<SVGElement>('.notation-measure') ?? [])].find(node =>
          node.dataset.measureId === selection.measureId)
        : findNoteInputCursor(scoreCanvas.current, inputPosition) ?? [...(scoreCanvas.current?.querySelectorAll<SVGElement>('.notation-event') ?? [])].find(node =>
          node.dataset.eventId === eventId && (!address ||
            (node.dataset.partId === address.partId && node.dataset.staffId === address.staffId &&
              node.dataset.measureId === address.measureId && node.dataset.voiceId === address.voiceId)))
      if(target)scrollWorkspaceTargetIntoView(target)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [selection, score, inputPosition])
  useEffect(() => {
    const canvas = scoreCanvas.current
    if (!canvas || (!inputPosition && !pendingInputPosition)) return
    scoreViewportFollowing.current = true
    const generation = documentGeneration.current
    let frame = 0
    const revealInput = () => {
      const origin = document.activeElement
      if (!scoreViewportFollowing.current || !canvas.contains(origin)) return
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => {
        if (!scoreViewportFollowing.current || generation !== documentGeneration.current ||
          !(origin?.isConnected && document.activeElement === origin ||
            isRedrawnScoreOrigin(origin, document.activeElement))) return
        // Pending tuplets own a preview member rather than an ordinary cursor.
        // Keep the same resize, inspection and focus ownership as normal input.
        const cursor = pendingInputPosition
          ? findTupletInputPreview(canvas, pendingInputPosition)
          : findNoteInputCursor(canvas, inputPosition)
        if (cursor) scrollWorkspaceTargetIntoView(cursor)
      })
    }
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(revealInput)
    const suspend = () => {
      scoreViewportFollowing.current = false
      window.cancelAnimationFrame(frame)
    }
    const scrollTracker = createViewportScrollTracker()
    const wheel = (event: WheelEvent | TouchEvent) => {
      if (event instanceof WheelEvent && !event.deltaX && !event.deltaY) return
      if (scrollTracker.isInternalScroll(event, canvas)) return
      suspend()
    }
    const keyboard = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229 || isTextEditingTarget(event.target)) return
      if (['PageUp','PageDown','Home','End'].includes(event.key) &&
        (event.target === document.body || event.target === canvas || event.target instanceof Element && canvas.contains(event.target))) suspend()
    }
    const stopScrollbarObservation = observeDocumentScrollbarIntent(suspend)
    observer?.observe(canvas)
    // Copy feedback can move the canvas without resizing it. Keep the next
    // input position above the status surface using the same ownership guards.
    const shell = canvas.closest('main')
    if (shell) observer?.observe(shell)
    const footer = shell?.querySelector('.studio-status')
    if (footer) observer?.observe(footer)
    window.addEventListener('resize', revealInput)
    window.addEventListener('wheel', wheel, {capture: true, passive: true})
    window.addEventListener('touchstart',scrollTracker.touchStart,{capture:true,passive:true})
    window.addEventListener('touchmove', wheel, {capture: true, passive: true})
    window.addEventListener('keydown', keyboard, true)
    return () => {
      window.cancelAnimationFrame(frame)
      observer?.disconnect()
      window.removeEventListener('resize', revealInput)
      window.removeEventListener('wheel', wheel, true)
      window.removeEventListener('touchstart',scrollTracker.touchStart,true)
      window.removeEventListener('touchmove', wheel, true)
      window.removeEventListener('keydown', keyboard, true)
      stopScrollbarObservation()
    }
  }, [inputPosition, pendingInputPosition])
  const midiRequest = useRef(0)
  const firstSessionGeneration = useRef<number | undefined>(undefined)
  const firstProjectSaved = useRef(false)
  const [firstAchievement, setFirstAchievement] = useState<{generation:number;score:Score}>()
  const achievementDocumentGeneration = documentGeneration.current
  const [pickupDialogOwner, setPickupDialogOwner] = useState<{ generation: number; score: Score }>()
  useEffect(() => {
    if (pickupDialogOwner && (pickupDialogOwner.generation !== achievementDocumentGeneration || pickupDialogOwner.score !== score)) {
      setPickupDialogOwner(undefined)
    }
  }, [pickupDialogOwner, achievementDocumentGeneration, score])
  useEffect(() => {
    // Keep the first real save visible while the user reads or navigates tools.
    // Once editing resumes, dismiss it permanently rather than resurrecting it
    // when undo happens to restore the saved immutable score reference.
    if (firstAchievement && (firstAchievement.generation !== achievementDocumentGeneration || firstAchievement.score !== score)) {
      setFirstAchievement(undefined)
    }
  }, [firstAchievement, achievementDocumentGeneration, score])
  const [midiReport, setMidiReport] = useState<MidiReportPanelState>()
  const [midiFailure, setMidiFailure] = useState<{generation:number;requestId:number;message:string;summary?:string}>()
  const [pdfResult, setPdfResult] = useState<{generation:number;fileName:string;source:PdfRenderSnapshot;lyricOverlap?:boolean;lyricClipped?:boolean;harmonyClipped?:boolean;pageTargetExceeded?:boolean}>()
  const currentPdfContext = useRef<PdfRenderSnapshot | undefined>(undefined)
  const pdfSnapshotRoot = useRef<HTMLDivElement>(null)
  const [pdfSnapshot, setPdfSnapshot] = useState<PdfRenderSnapshot>()
  const pngSnapshotRoot = useRef<HTMLDivElement>(null)
  const [pngSnapshot, setPngSnapshot] = useState<PdfRenderSnapshot>()
  const pngOwner = useRef<{generation:number;id:number} | undefined>(undefined)
  const pngRequest = useRef(0)
  const [pngJob, setPngJob] = useState<{generation:number;id:number;done:number;total:number}>()
  const [pngNotice, setPngNotice] = useState<{generation:number;message:string;details?:StudioOperationDiagnostic;detailsOpen?:boolean}>()
  const [pngScope, setPngScope] = useState<'all'|'page'>('all')
  const [pngPage, setPngPage] = useState('1')
  const [pngDpi, setPngDpi] = useState<PngDpi>(300)
  const pngBusy = pngJob?.generation === documentGeneration.current
  const [scoreGuideOpen, setScoreGuideOpen] = useState(false)
  const pdfInFlight = useRef(false)
  const wizardTrigger = useRef<HTMLElement | null>(null)
  const wizardComposing = useRef(false)
  const newScoreInputFocus = useRef<{ generation: number; request: number; origin: Element | null } | undefined>(undefined)
  useEffect(() => {
    try { firstProjectSaved.current = localStorage.getItem('chromatics.studio-first-project.v1') === 'saved' } catch { /* Session-only feedback when storage is unavailable. */ }
  }, [])
  const firstSession = firstSessionGeneration.current === documentGeneration.current
  const hasFirstNote = scoreHasNotes(score)
  const currentPdfResult = pdfResult?.generation === documentGeneration.current ? pdfResult : undefined
  const currentMidiReport = midiReport?.generation === documentGeneration.current ? midiReport : undefined
  const currentMidiFailure = midiFailure?.generation === documentGeneration.current ? midiFailure : undefined
  const [spanSelection, setSpanSelection] = useState<{
    reference: SpanReference
    baseSelection: EditorSelection
    generation: number
    viewKey: string
  }>()
  const spanViewKey = `${scoreViewMode}:${selectedScoreViewPartId ?? ''}`
  useEffect(() => {
    if (printProfilesOwner && (printProfilesOwner.generation !== documentGeneration.current || printProfilesOwner.viewKey !== spanViewKey)) setPrintProfilesOwner(undefined)
  }, [printProfilesOwner, spanViewKey, score])
  const activeSpanReference = spanSelection?.baseSelection === selection &&
    spanSelection.generation === documentGeneration.current && spanSelection.viewKey === spanViewKey
    ? spanSelection.reference : undefined
  const [eventMarkSelection, setEventMarkSelection] = useState<{
    reference: EventMarkReference
    baseSelection: EditorSelection
    generation: number
    viewKey: string
  }>()
  const [measureTextSelection,setMeasureTextSelection]=useState<MeasureTextPropertySelection>()
  const measureTextFocusSequence=useRef(0)
  const activeMeasureTextRequest=measureTextSelection?.baseSelection===selection&&
    measureTextSelection.generation===documentGeneration.current&&measureTextSelection.viewKey===spanViewKey
    ?measureTextSelection:undefined
  const currentScoreRef = useRef(score)
  currentScoreRef.current = score
  const isConcertReadOnly = useCallback(() => concertSource.current === currentScoreRef.current, [])
  const spanDragContext = useMemo(() => ({ score, selection, reference: activeSpanReference, viewKey: spanViewKey, generation: documentGeneration.current }),
    [score, selection, activeSpanReference, spanViewKey, documentGeneration.current])
  const liveSpanDragContext = useRef(spanDragContext)
  liveSpanDragContext.current = spanDragContext
  const fileWriteSequence = useRef(0)
  const displayedFileWrite = useRef(0)
  const displayedRegistrationExport = useRef(0)
  const canShowFileWriteFeedback = useCallback((request: number, generation: number) =>
    generation === documentGeneration.current && request >= displayedFileWrite.current, [])
  const claimFileWriteFeedback = useCallback((request: number, generation: number) => {
    // Keep the newer write result visible when an earlier request settles later.
    if (!canShowFileWriteFeedback(request, generation)) return false
    displayedFileWrite.current = request
    return true
  }, [canShowFileWriteFeedback])
  const blockedDraftSave = useRef<BlockedDraftSave | undefined>(undefined)
  const showBlockedDraftSave = useCallback((owner: DraftSaveOwner, message: string, guidance = draftSaveGuidance) => {
    const status = { tone: 'neutral' as const, message: `${message} ${guidance}` }
    blockedDraftSave.current = {
      documentKey: documentGeneration.current,
      owner,
      writeSequenceAtBlock: fileWriteSequence.current,
      status
    }
    showDocumentActionResult(status)
  }, [showDocumentActionResult])
  const allowConfirmedInputForAction = useCallback((message: string, reveal?: (pending: PendingDocumentDraft) => void) => {
    const beforeDraftGuard = currentFileStatus.current
    const beforeBlocked = blockedDraftSave.current
    if (allowConfirmedDocumentInput(reveal)) return true
    const status = { tone: 'neutral' as const, message }
    const blocked = blockedDraftSave.current
    // When this command revealed a tracked draft, resolving it also clears
    // the command-specific instruction displayed in place of the Save notice.
    if (blocked && blocked !== beforeBlocked) blockedDraftSave.current = { ...blocked, status }
    showDocumentActionResult(status, beforeDraftGuard)
    return false
  }, [allowConfirmedDocumentInput, showDocumentActionResult])
  const claimExportFeedback = useCallback((request: number, generation: number, options?: { preserveFileWrite?: boolean }) => {
    // Keep a later blocked Save's guidance until its draft is resolved.
    const guidance = blockedDraftSave.current
    if (guidance?.documentKey === generation && guidance.writeSequenceAtBlock >= request) return false
    if (!canShowFileWriteFeedback(request, generation)) return false
    const shown = currentFileStatus.current
    if (shown?.recentRegistration || shown?.recentRegistrationComplete) {
      // Order the accompanying export notices without invalidating the save
      // sequence that owns the outstanding registration.
      if (request < displayedRegistrationExport.current) return false
      displayedRegistrationExport.current = request
    } else if (!options?.preserveFileWrite) {
      displayedFileWrite.current = request
    }
    return true
  }, [canShowFileWriteFeedback])
  const activeFileSave = useRef<{ generation: number; kind: 'project' | 'musicxml'; previousStatus: typeof fileStatus } | undefined>(undefined)
  const [fileSave, setFileSave] = useState<typeof activeFileSave.current>()
  const activeMusicXmlCopy = useRef<{ generation: number; previousStatus: typeof fileStatus } | undefined>(undefined)
  const [musicXmlCopy, setMusicXmlCopy] = useState<typeof activeMusicXmlCopy.current>()
  // Controlled busy belongs to the live open intent, not an obsolete Button
  // promise that may remain pending after the user starts a new wizard.
  const [openingNative, setOpeningNative] = useState(false)
  const [openingMusicXml, setOpeningMusicXml] = useState(false)
  const [readingRecentMusicXml, setReadingRecentMusicXml] = useState<{
    filePath: string; fileName: string; generation: number; intent: number
  }>()
  const [fileOperationFocus, setFileOperationFocus] = useState<{trigger: HTMLButtonElement; generation: number; viewportIntent: number; request: number; cancelledDiagnostic?: typeof fileStatus}>()
  const fileOperationDocumentGeneration = documentGeneration.current
  const canRestoreFileFocus = useCallback((trigger: HTMLButtonElement, generation: number, viewportIntent: number, request: number) =>
    request === workspaceFocusRequest.current && generation === documentGeneration.current && viewportIntent === workspaceViewportIntent.current && trigger.isConnected &&
    !trigger.closest('[hidden]') && trigger.checkVisibility?.() !== false &&
    (document.activeElement === document.body || document.activeElement === trigger), [])
  const returnFileOperationFocus = useCallback((trigger: HTMLButtonElement | null, generation: number, viewportIntent: number, request: number, cancelledDiagnostic?: typeof fileStatus) => {
    // An older completion must not replace the latest request, even when both
    // buttons remain connected in the same workspace/React batch. Recheck the
    // explicit request and manual viewport intent on unlock and before reveal.
    if (trigger && canRestoreFileFocus(trigger, generation, viewportIntent, request)) {
      setFileOperationFocus({ trigger, generation, viewportIntent, request })
    } else if (trigger && !trigger.isConnected && trigger.closest('.studio-status__technical') &&
      cancelledDiagnostic?.details && currentFileStatus.current === cancelledDiagnostic &&
      request === workspaceFocusRequest.current && generation === documentGeneration.current &&
      viewportIntent === workspaceViewportIntent.current && document.activeElement === document.body) {
      // Busy presentation intentionally unmounts operation details. A cancelled
      // retry restores the same result, with a new collapsed disclosure button.
      // Resolve that logical destination only after the restored result renders.
      setFileOperationFocus({ trigger, generation, viewportIntent, request, cancelledDiagnostic })
    }
  }, [canRestoreFileFocus])
  useEffect(() => {
    if (!fileOperationFocus) return
    const { generation, viewportIntent, request, cancelledDiagnostic } = fileOperationFocus
    const trigger = cancelledDiagnostic
      ? currentFileStatus.current === cancelledDiagnostic
        ? document.querySelector<HTMLButtonElement>('.studio-status__technical .studio-warning-technical button')
        : null
      : fileOperationFocus.trigger
    if (!trigger) return
    let frame = 0
    // The shared Button's own promise lock can outlive the parent's busy state.
    const restore = () => {
      if (!canRestoreFileFocus(trigger, generation, viewportIntent, request)) {
        observer.disconnect()
      } else if (!trigger.disabled) {
        observer.disconnect()
        trigger.focus()
        frame = window.requestAnimationFrame(() => {
          if (canRestoreFileFocus(trigger, generation, viewportIntent, request)) revealWorkspaceTarget(trigger)
        })
      }
    }
    const observer = new MutationObserver(restore)
    observer.observe(trigger, { attributes: true, attributeFilter: ['disabled'] })
    restore()
    return () => { observer.disconnect(); window.cancelAnimationFrame(frame) }
  }, [fileOperationFocus, fileOperationDocumentGeneration, canRestoreFileFocus])
  const nativeFile = useRef<ScoreFile | undefined>(undefined)
  const nativeEnvelope = useRef<NativeProject | undefined>(undefined)
  // Dirty counts reset on save; native-only layout edits need an independent
  // monotonic token so an old read cannot mistake reused counts for its snapshot.
  const partLayoutRevision = useRef(0)
  const nativeOpenInFlight = useRef(false)
  const musicXmlOpenInFlight = useRef(false)
  const currentNativeContext = useRef({ score, partPageSetupPreferences, scoreViewMode, selectedScoreViewPartId, autosaveRevision, noteInputState, livePartViewPartId: selectedScoreViewPartId, partLayoutRevision: partLayoutRevision.current })
  currentNativeContext.current = { score, partPageSetupPreferences, scoreViewMode, selectedScoreViewPartId, autosaveRevision, noteInputState, livePartViewPartId: selectedScoreViewPartId, partLayoutRevision: partLayoutRevision.current }
  type RecoveryContext = typeof currentNativeContext.current
  const recoveryDocument = useRef<{ generation: number; id: string } | undefined>(undefined)
  const recoveryDocumentFor = useCallback((generation: number) => {
    const current = recoveryDocument.current
    if (current?.generation === generation) return current.id
    const id = crypto.randomUUID()
    recoveryDocument.current = { generation, id }
    return id
  }, [])
  const currentRecoveryWrite = useRef<{ id: string; generation: number; context: RecoveryContext; submitted: boolean } | undefined>(undefined)
  const recoveryWriteFor = useCallback((context: RecoveryContext, generation: number) => {
    const write = currentRecoveryWrite.current
    if (write?.generation === generation &&
        write.context.score === context.score &&
        write.context.autosaveRevision === context.autosaveRevision &&
        write.context.partPageSetupPreferences === context.partPageSetupPreferences &&
        write.context.partLayoutRevision === context.partLayoutRevision &&
        write.context.scoreViewMode === context.scoreViewMode &&
        write.context.livePartViewPartId === context.livePartViewPartId) return write
    const owner = { id: crypto.randomUUID(), generation, context, submitted: false }
    currentRecoveryWrite.current = owner
    return owner
  }, [])
  const writeRecovery = useCallback((context: RecoveryContext, generation: number, envelope: NativeProject | undefined, origin?: MusicXmlOrigin) => {
    const input = createRecoveryWriteInput(
      context.score, envelope, context.partPageSetupPreferences, context.scoreViewMode, context.livePartViewPartId, origin
    )
    const owner = recoveryWriteFor(context, generation)
    owner.submitted = true
    return window.inC.autosave.write({
      ...input, recoveryId: owner.id, recoveryDocumentId: recoveryDocumentFor(generation)
    })
  }, [recoveryDocumentFor, recoveryWriteFor])
  const prepareDetachedRecoveryCleanup = useCallback((generation: number, saved: RecoveryContext) => {
    // A matching autosave can first be submitted while this save is awaiting its reply.
    const owner = recoveryWriteFor(saved, generation)
    return async ({ filePath, revision }: ScoreFile, format?: 'native') => {
      if (owner.submitted && revision) {
        await window.inC.autosave.clear({
          expectedRecoveryId: owner.id,
          savedFile: { filePath, revision, ...(format ? { format } : {}) }
        })
      }
    }
  }, [recoveryWriteFor])
  const savedRecoverySnapshot = useRef<{ matches: () => boolean; resumeAutosave?: () => void } | undefined>(undefined)
  const clearSavedRecovery = useCallback(async (isCurrentSnapshot: () => boolean, { filePath, revision }: ScoreFile, format?: 'native') => {
    // Recovery cleanup can wait behind an earlier write. Suppress the timer for
    // the saved snapshot while still allowing later edits to write recovery.
    const pendingCleanup: NonNullable<typeof savedRecoverySnapshot.current> = { matches: isCurrentSnapshot }
    savedRecoverySnapshot.current = pendingCleanup
    try {
      await window.inC.autosave.clear({
        expectedRecoveryDocumentId: recoveryDocumentFor(documentGeneration.current),
        ...(revision ? { savedFile: { filePath, revision, ...(format ? { format } : {}) } } : {})
      })
    } catch (error) {
      if (savedRecoverySnapshot.current === pendingCleanup) {
        savedRecoverySnapshot.current = undefined
        pendingCleanup.resumeAutosave?.()
      }
      throw error
    }
  }, [recoveryDocumentFor])
  const writeLatestDirtyRecovery = useCallback(async () => {
    const latest = currentNativeContext.current
    if (latest.autosaveRevision === 0 || savedRecoverySnapshot.current?.matches()) return
    await writeRecovery(latest, documentGeneration.current, nativeEnvelope.current, currentMusicXmlFileRef.current?.origin)
  }, [writeRecovery])
  useEffect(() => () => { documentGeneration.current += 1 }, [])
  const [recoverySnapshot, setRecoverySnapshot] =
    useState<AutosaveRecoverySnapshot>()
  const [recentMusicXmlFiles, setRecentMusicXmlFiles] = useState<
    RecentMusicXmlFile[]
  >([])
  const [recentIndexRepair, setRecentIndexRepair] = useState<'available' | 'busy'>()
  useEffect(() => {
    const owner = startupFeedbackOwner.current
    const banner = startupFeedbackBanner.current
    // A new request cannot inherit the previous result's automatic reveal.
    if (!startScreenVisible || fileStatus?.tone !== 'error' || !owner || !banner || fileStatus === owner.priorStatus) return
    const frame = window.requestAnimationFrame(() => {
      // Reveal the owned result without moving keyboard focus. New reading,
      // navigation, dialogs and document requests take precedence, including
      // a manual move after the result rendered but before this frame runs.
      if (startupFeedbackOwner.current !== owner || owner.generation !== documentGeneration.current ||
        owner.openIntent !== documentOpenIntent.current || owner.request !== workspaceFocusRequest.current ||
        owner.viewportIntent !== workspaceViewportIntent.current || !banner.isConnected ||
        document.querySelector('dialog[open],[role="dialog"][aria-modal="true"]') || window.getSelection()?.isCollapsed === false ||
        (document.activeElement !== owner.focus && document.activeElement !== document.body)) return
      scrollWorkspaceTargetIntoView(banner)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [fileStatus, startScreenVisible, recentMusicXmlFiles])
  const currentMusicXmlFileRef = useRef<MusicXmlSaveContext | undefined>(undefined)
  const [missingRecentFilePath, setMissingRecentFilePath] = useState<string>()
  const autosaveHasLoaded = useRef(false)
  const startupRecoveryRead = useRef<Promise<void> | undefined>(undefined)
  const pendingStartupRecovery = useRef(false)
  const confirmReplacingStartupRecovery = useCallback(() =>
    !pendingStartupRecovery.current || window.confirm(
      '아직 파일로 저장하지 않은 자동저장 복구본이 있습니다. 다른 악보에서 작업을 시작하면 이 복구본이 바뀔 수 있습니다. 계속할까요?'
    ), [])
  const [expressionProfile, setExpressionProfile] = useState<ExpressionProfile>()
  const performanceLabEnabled = new URLSearchParams(window.location.search).get('performanceLab') === '1'
  const [naturalPiano, setNaturalPiano] = useState(false)
  const pianoExpression = usePianoExpression(score, naturalPiano)
  const practiceLoopPlan=useMemo(()=>createPracticeLoopPlan(score,selection),[score,selection])
  const practiceLoopReason=practiceLoopRange?undefined:scoreViewMode!=='score'?'총보 보기에서 연습 구간을 설정해 주세요.':noteInputState?'음표 입력을 완료하거나 취소한 뒤 연습 구간을 선택해 주세요.':activeSpanReference?'음표·쉼표 또는 연속 범위를 선택해 주세요.':practiceLoopPlan.unavailableReason
  const playback = useScorePlayback(score, partMixer, performanceLabEnabled ? expressionProfile : undefined,
    performanceLabEnabled ? undefined : pianoExpression.timeline, metronomeEnabled,practiceLoopRange)
  playbackViewportRunning.current=playback.status==='playing'
  const playbackViewport = usePlaybackViewport(scoreCanvas,playback.status,scrollWorkspaceTargetIntoView)
  const [rewindSelection,setRewindSelection] = useState<EditorSelection | undefined>(undefined)
  const playFromSelection = useCallback(() => {
    // Tuplet members are an uncommitted preview. Playback-selection sync exits
    // input mode, so do not start a clock that would silently discard them.
    if (noteInputState?.tupletInput) {
      setFileStatus({tone:'neutral',message:`${tupletInputLabel(noteInputState.tupletInput)} 입력을 완료하거나 취소한 뒤 재생해 주세요.`})
      return
    }
    if(!practiceLoopRange && playback.status !== 'paused' && rewindSelection !== selection && !activeSpanReference && selection.type === 'event') {
      playback.playFromEvent(selection.eventId,selection.address)
    } else playback.play()
    setRewindSelection(undefined)
  },[selection,activeSpanReference,playback.status,playback.play,playback.playFromEvent,rewindSelection,noteInputState?.tupletInput,practiceLoopRange])
  const rewindPlayback = () => {
    // Preserve the editing selection while making the next Play honor Rewind.
    setRewindSelection(selection)
    playback.jumpToStart()
  }
  const stopPlayback = () => { setRewindSelection(selection); playback.stop() }
  const scoreTempo = score.tempo?.bpm ?? DEFAULT_TEMPO_BPM
  const currentSwingUnavailableReason = useMemo(
    () => score.swingPlayback ? swingPlaybackUnavailableReason(score) : undefined,
    [score]
  )
  const updatePartMixer = useCallback(
    (
      partId: string,
      update: (settings: PlaybackPartMixer) => PlaybackPartMixer
    ) => {
      setPartMixer((currentMixer) => {
        const nextMixer = {
          ...currentMixer,
          [partId]: update(resolvePartMixerSettings(currentMixer[partId]))
        }

        writeStoredPartMixer(nextMixer)
        return nextMixer
      })
    },
    []
  )
  const togglePartMute = useCallback(
    (partId: string) => {
      updatePartMixer(partId, (settings) => ({
        ...settings,
        muted: !settings.muted
      }))
    },
    [updatePartMixer]
  )
  const togglePartSolo = useCallback(
    (partId: string) => {
      updatePartMixer(partId, (settings) => ({
        ...settings,
        solo: !settings.solo
      }))
    },
    [updatePartMixer]
  )
  const changePartVolume = useCallback(
    (partId: string, value: string) => {
      const volume = Number(value) / 100

      updatePartMixer(partId, (settings) => ({
        ...settings,
        volume: Number.isFinite(volume) ? volume : settings.volume
      }))
    },
    [updatePartMixer]
  )
  const eventLocation = useMemo(
    () => {
      if (activeSpanReference) return undefined
      const eventId = getSelectionFocusEventId(selection)

      return eventId
        ? locateEvent(
            score,
            eventId,
            selection.type === 'measure' ? undefined : selection.address
          )
        : undefined
    },
    [activeSpanReference, score, selection]
  )
  // A range focus is a navigation/anchor context, not one selected object.
  const selectedEventLocation = selection.type === 'event' ? eventLocation : undefined
  const selectedTremoloPair = findAlternatingTremoloAt(selectedEventLocation)
  const selectedCompoundTupletNote = selectedEventLocation?.event.type === 'note' &&
    Boolean(selectedEventLocation.event.duration.tuplet) &&
    isFlatCompoundTupletMember(selectedEventLocation.measure.voices.find(
      voice => voice.id === selectedEventLocation.address.voiceId), selectedEventLocation.event.id)
  const measureMarkingPlan = useMemo(() => {
    if (selectionObjectTypeFilter === 'none') return undefined
    if (selection.type !== 'measure') return { needsMeasure: true }
    return {
      deleteCommand: buildMeasureObjectDeleteCommand(score, selection.measureId, selectionObjectTypeFilter),
      clipboard: buildMeasureMarkingClipboard(score, selection.measureId, selectionObjectTypeFilter)
    }
  }, [score, selection, selectionObjectTypeFilter])
  const markingTargetReason = measureMarkingPlan?.needsMeasure ? markingFilterNeedsMeasure : undefined
  const markingDeleteReason = measureMarkingPlan && !measureMarkingPlan.deleteCommand
    ? markingTargetReason ?? markingFilterNoMatch : undefined
  const markingCopyReason = measureMarkingPlan && !measureMarkingPlan.clipboard
    ? markingTargetReason ?? markingFilterNoMatch : undefined
  const eventDeleteResult = useMemo(
    () => selectionObjectTypeFilter === 'none' && eventLocation && selection.type !== 'measure'
      ? buildFilteredDeleteResult(score, selection, { eventTypes: selectionEventTypeFilter })
      : undefined,
    [eventLocation, score, selection, selectionEventTypeFilter, selectionObjectTypeFilter]
  )
  const eventDeleteReason = eventDeleteResult && !eventDeleteResult.command && eventLocation && selection.type !== 'measure'
    ? describeEventDeleteFailure(score, eventLocation.event, selection.type, selectionEventTypeFilter,
        selectedCompoundTupletNote, eventDeleteResult)
    : undefined
  const activeEventMark = mode === 'select' && !noteInputState && !pendingSlurAnchorEventId &&
    eventMarkSelection?.baseSelection === selection &&
    eventMarkSelection.generation === documentGeneration.current && eventMarkSelection.viewKey === spanViewKey &&
    selectedEventLocation && hasEventMark(selectedEventLocation.event, eventMarkSelection.reference)
    ? eventMarkSelection.reference : undefined
  const measureLocation = useMemo(
    () =>
      selection.type === 'measure'
        ? locateMeasure(score, selection.measureId, selection.address)
        : undefined,
    [score, selection]
  )
  const activeMeasureId = useMemo(
    () => resolveActiveMeasureId(score, selection, noteInputState),
    [noteInputState, score, selection]
  )
  const activeRepeatScope = useMemo(() => activeMeasureId ? resolveRepeatEditScope(score, activeMeasureId) : undefined, [score, activeMeasureId])
  const activeNavigationScope = useMemo(() => activeMeasureId && selection.type !== 'range' && !activeSpanReference
    ? resolveNavigationEditScope(score, activeMeasureId) : undefined, [score, activeMeasureId, selection.type, activeSpanReference])
  const resolveGlobalMeasure = useMemo(() => createGlobalMeasureResolver(score), [score.parts])
  const resolveTempoMeasure = useMemo(() => createAlignedTempoMeasureResolver(score, resolveGlobalMeasure), [score.parts, resolveGlobalMeasure])
  const globalAnnotationScore = useMemo(() => resolveGlobalAnnotationMeasures(score, resolveGlobalMeasure), [score, resolveGlobalMeasure])
  // Match the same global marks that are actually projected into the current part.
  // This changes only the read/edit address adapter, never the authored anchor.
  const globalTextPropertyScore=useMemo(()=>scoreViewMode==='part'&&selectedScoreViewPartId
    ?createLivePartViewScore(score,selectedScoreViewPartId):score,[score,scoreViewMode,selectedScoreViewPartId])
  const resolveVisibleGlobalTextMeasure=useMemo(()=>createGlobalMeasureResolver(globalTextPropertyScore),[globalTextPropertyScore.parts])
  const measures = score.parts[0]?.staves[0]?.measures ?? []
  const measureCount = measures.length
  const activeMeasureRehearsalMarks = useMemo(()=>activeMeasureId
    ? globalTextPropertyScore.rehearsalMarks?.filter(mark=>resolveVisibleGlobalTextMeasure(mark.measureId)===activeMeasureId)??[]
    :[],[activeMeasureId,globalTextPropertyScore.rehearsalMarks,resolveVisibleGlobalTextMeasure])
  const activeMeasureRehearsalMark = activeMeasureRehearsalMarks[0]
  const activeMeasureStaffTexts = activeMeasureId
    ? score.staffTexts?.filter((text) => text.measureId === activeMeasureId) ?? []
    : []
  const activeMeasureStaffText = activeMeasureStaffTexts[0]
  const activeMeasureSystemTexts = useMemo(()=>activeMeasureId
    ?globalTextPropertyScore.systemTexts?.filter(text=>resolveVisibleGlobalTextMeasure(text.measureId)===activeMeasureId)??[]
    :[],[activeMeasureId,globalTextPropertyScore.systemTexts,resolveVisibleGlobalTextMeasure])
  const activeMeasureSystemText = activeMeasureSystemTexts[0]
  const activeMeasureDynamics = activeMeasureId
    ? score.dynamics?.filter(dynamic => dynamic.measureId === activeMeasureId) ?? []
    : []
  const activeMeasureDynamic = activeMeasureDynamics[0]
  const selectedMeasureDynamic = activeMeasureTextRequest?.family === 'dynamics'
    ? activeMeasureDynamics.find(mark => mark.id === activeMeasureTextRequest.id) : undefined
  const selectedDynamicIsStored = Boolean(selectedMeasureDynamic && selectedMeasureDynamic.id !== activeMeasureDynamic?.id)
  const activeMeasureExpressionTexts=score.expressionTexts?.filter(text=>text.measureId===activeMeasureId)??[]
  const activeMeasureHarmonies=score.harmonies?.filter(mark=>mark.measureId===activeMeasureId)??[]
  const selectedAnnotationTick=activeMeasureTextRequest?.family==='expressionTexts'?activeMeasureExpressionTexts.find(text=>text.id===activeMeasureTextRequest.id)?.tick:activeMeasureTextRequest?.family==='harmonies'?activeMeasureHarmonies.find(mark=>mark.id===activeMeasureTextRequest.id)?.tick:undefined
  const activeLocationMeasureId = eventLocation?.measure.id ?? activeMeasureId
  const tempoPointOwner = JSON.stringify({ selection, annotation: activeMeasureTextRequest,
    span: activeSpanReference, input: noteInputState ? { target: noteInputState.target, tick: noteInputState.tick } : undefined })
  useEffect(() => {
    // Returning to a note must not revive an override from its earlier selection.
    if (tempoPointRequest && tempoPointRequest.owner !== tempoPointOwner) {
      setTempoPointRequest(undefined)
    }
  }, [tempoPointOwner, tempoPointRequest])
  const requestedTempoLocation = tempoPointRequest?.generation === documentGeneration.current && tempoPointRequest.owner === tempoPointOwner
    ? locateMeasure(score, tempoPointRequest.measureId) : undefined
  const requestedTempoPoint = requestedTempoLocation && tempoPointRequest && tempoPointRequest.tick >= 0 &&
    tempoPointRequest.tick <= measureDurationTicks(requestedTempoLocation.measure) ? tempoPointRequest : undefined
  const tempoTargetMeasureId = requestedTempoPoint?.measureId ?? activeLocationMeasureId
  const tempoTargetTick = requestedTempoPoint?.tick ?? eventLocation?.event.position.tick ?? selectedAnnotationTick ?? noteInputState?.tick ?? 0
  const tempoTargetReference = tempoTargetMeasureId ? resolveTempoMeasure(tempoTargetMeasureId) : undefined
  const activeTempoCandidates = tempoTargetReference
    ? score.tempoEvents?.filter(event =>
        resolveTempoMeasure(event.measureId) === tempoTargetReference && event.tick === tempoTargetTick
      ) ?? []
    : []
  const activeTempoEvent = activeTempoCandidates.at(-1)
  const focusedMeasureTextObject=activeMeasureTextRequest&&(activeMeasureTextRequest.family==='rehearsalMarks'?activeMeasureRehearsalMarks:activeMeasureTextRequest.family==='staffTexts'?activeMeasureStaffTexts:activeMeasureTextRequest.family==='expressionTexts'?activeMeasureExpressionTexts:activeMeasureTextRequest.family==='harmonies'?activeMeasureHarmonies:activeMeasureTextRequest.family==='dynamics'?activeMeasureDynamics:activeMeasureSystemTexts).find(mark=>mark.id===activeMeasureTextRequest.id)
  const compoundInputRest = currentCompoundInputRest(score, noteInputState)
  const inputTremoloPair = currentInputTremoloPair(score, noteInputState)
  const activeDots =
    compoundInputRest?.duration.dots ??
    noteInputState?.duration.dots ??
    eventLocation?.event.duration.dots ??
    0
  const activeDurationValue =
    compoundInputRest?.duration.value ??
    noteInputState?.duration.value ??
    eventLocation?.event.duration.value ??
    durationValue
  const activeVoiceId =
    noteInputState?.target.voiceId ??
    eventLocation?.address.voiceId ??
    measureLocation?.address.voiceId
  const activeVoiceNumber = parseVoiceNumber(activeVoiceId)
  const activeAddress =
    noteInputState?.target ??
    eventLocation?.address ??
    measureLocation?.address ??
    selection.address
  const staffTargetOptions = useMemo(
    () => createStaffTargetOptions(score),
    [score]
  )
  const activeStaffTargetValue = resolveActiveStaffTargetValue(
    activeAddress,
    staffTargetOptions
  )
  const activeStructureTarget = resolveActiveStructureTarget(
    score,
    activeAddress
  )
  const activeStructurePart = score.parts.find(
    (part) => part.id === activeStructureTarget?.partId
  )
  const activeStructureStaff = activeStructurePart?.staves.find(
    (staff) => staff.id === activeStructureTarget?.staffId
  )
  const livePartViewPartId = useMemo(() => {
    if (
      selectedScoreViewPartId &&
      score.parts.some((part) => part.id === selectedScoreViewPartId)
    ) {
      return selectedScoreViewPartId
    }

    return activeStructureTarget?.partId ?? score.parts[0]?.id
  }, [activeStructureTarget?.partId, score.parts, selectedScoreViewPartId])
  currentNativeContext.current.livePartViewPartId = livePartViewPartId
  const livePartViewPart = score.parts.find(
    (part) => part.id === livePartViewPartId
  )
  const livePartViewPartLabel = livePartViewPart
    ? createPartOptionLabels(score.parts)[score.parts.findIndex(part=>part.id===livePartViewPart.id)]
    : undefined
  const livePartLayout = nativeEnvelope.current?.partLayouts.find(part => part.partId === livePartViewPartId)
  const automaticLyricSpacingSupported = supportsAutomaticLyricSpacing(score)
  const measuredLyrics = useLyricWidths(score, `${scoreViewMode}:${scoreViewMode==='part'?livePartViewPartId??'':''}`,automaticLyricSpacingSupported)
  const measuredHarmonies = useHarmonyWidths(score, `${scoreViewMode}:${scoreViewMode==='part'?livePartViewPartId??'':''}`)
  const livePartViewTitle = livePartLayout?.title ?? livePartViewPart?.name
  const visiblePlaybackEvent = scoreViewMode === 'part' && livePartViewPartId
    ? playback.getActiveEventForPart(livePartViewPartId) : playback.activeEvent
  // The clock advances every frame. A stable address must not replace the SVG
  // (and its focused lyric target) when the played event has not moved.
  const visiblePlaybackAddress = useMemo(() => visiblePlaybackEvent ? {
    partId:visiblePlaybackEvent.partId,staffId:visiblePlaybackEvent.staffId,
    measureId:visiblePlaybackEvent.measureId,voiceId:visiblePlaybackEvent.voiceId
  } : undefined,[visiblePlaybackEvent?.partId,visiblePlaybackEvent?.staffId,visiblePlaybackEvent?.measureId,visiblePlaybackEvent?.voiceId])
  const changeScoreView = (viewMode: ScoreViewMode, partId = livePartViewPartId) => {
    if (viewMode === 'part' && partId && score.parts.some(part => part.id === partId)) {
      if (activeAddress?.partId !== partId) {
        setSelection(createInitialSelection(score, partId))
        setSpanSelection(undefined)
        setPendingSlurAnchorEventId(undefined)
        setMeasureContextMenu(undefined)
      }
      if (noteInputState && noteInputState.target.partId !== partId) {
        setMode('select')
        setNoteInputState(undefined)
      }
      setSelectedScoreViewPartId(partId)
    }
    setScoreViewMode(viewMode)
  }
  // MusicXML measure numbers can restart at 1 partway through the score.
  const canRewindSelection = rewindSelection !== selection && selection.type === 'event' &&
    Boolean(eventLocation && (eventLocation.event.position.tick > 0 || findMeasureIndex(score, eventLocation.address) > 0))
  const activeMeasureIndex = activeMeasureId
    ? (activeStructureStaff?.measures ?? measures).findIndex(measure => measure.id === activeMeasureId)
    : -1
  const layoutMeasureId = scoreViewMode === 'part'
    ? activeStructurePart?.id === livePartViewPartId ? livePartViewPart?.staves[0]?.measures[activeMeasureIndex]?.id : undefined
    : measures[activeMeasureIndex]?.id
  const activeLayout = useMemo(() => scoreViewMode === 'part' && livePartViewPartId
    ? applyPortablePartLayout(createLivePartViewScore(score, livePartViewPartId), livePartLayout).layout
    : score.layout, [score, scoreViewMode, livePartViewPartId, livePartLayout])
  const layoutIndexOf=useMemo(()=>createLayoutMeasureIndexResolver({parts:score.parts}),[score.parts])
  const matchesActiveLayoutBreak=useCallback((id:string)=>id===layoutMeasureId ||
    (scoreViewMode!=='part'&&layoutIndexOf(id)===activeMeasureIndex),[layoutMeasureId,scoreViewMode,layoutIndexOf,activeMeasureIndex])
  const activeMeasureHasSystemBreak = Boolean(layoutMeasureId && activeLayout?.systemBreakBeforeMeasureIds?.some(matchesActiveLayoutBreak))
  const activeMeasureHasPageBreak = Boolean(layoutMeasureId && activeLayout?.pageBreakBeforeMeasureIds?.some(matchesActiveLayoutBreak))
  const pageSetup = useMemo(() => {
    const partPageSetup =
      scoreViewMode === 'part' && livePartViewPartId
        ? getOwnPartPageSetup(partPageSetupPreferences, livePartViewPartId)
        : undefined

    return normalizePrintPageSetup(partPageSetup ?? score.layout?.pageSetup)
  }, [
    livePartViewPartId,
    partPageSetupPreferences,
    score.layout?.pageSetup,
    scoreViewMode
  ])
  const activeKeySignature =
    eventLocation?.measure.keySignature ??
    measureLocation?.measure.keySignature ??
    score.parts[0]?.staves[0]?.measures[0]?.keySignature
  const activeKeySignatureId = activeKeySignature
    ? resolveKeySignaturePresetId(activeKeySignature)
    : keySignaturePresets[0].id
  const activeTimeSignature =
    eventLocation?.measure.timeSignature ??
    measureLocation?.measure.timeSignature ??
    score.parts[0]?.staves[0]?.measures[0]?.timeSignature
  const activeTimeSignatureId = activeTimeSignature
    ? timeSignaturePresets.some(preset=>preset.value.beats===activeTimeSignature.beats&&preset.value.beatType===activeTimeSignature.beatType)
      ? resolveTimeSignaturePresetId(activeTimeSignature) : 'current-custom'
    : timeSignaturePresets[2].id
  const activeToolbarCategoryLabel =
    toolbarCategories.find((category) => category.id === toolbarCategory)
      ?.label ?? '음표'
  const selectedSpanObject = activeSpanReference && findSpan(score, activeSpanReference)
  const activeScopeLabel = resolveActiveScopeLabel(score, activeSpanReference
    ? selectedSpanObject && locateEvent(score, selectedSpanObject.startEventId)?.address
    : activeAddress)
  const inputModeLabel = noteInputState
    ? noteInputState.mode === 'rest'
      ? '쉼표 입력'
      : '음표 입력'
    : mode === 'rest'
      ? '쉼표 준비'
      : mode === 'note'
        ? '음표 준비'
        : '선택'
  const playbackWasPlaying = useRef(false)
  // Commit the editor selection before the browser can present the new playhead.
  useLayoutEffect(() => {
    const isPlaying = playback.status === 'playing'
    const justPaused = playbackWasPlaying.current && playback.status === 'paused'
    playbackWasPlaying.current = isPlaying
    const activePlaybackEvent = visiblePlaybackEvent

    if ((!isPlaying && !justPaused) || !activePlaybackEvent) {
      return
    }

    if (isPlaying) {
      setMode('select')
      setNoteInputState(undefined)
    }
    // Pausing can observe a newer audio beat than the last animation frame.
    setSelection({
      type: 'event',
      eventId: activePlaybackEvent.eventId,
      address: {
        partId: activePlaybackEvent.partId,
        staffId: activePlaybackEvent.staffId,
        measureId: activePlaybackEvent.measureId,
        voiceId: activePlaybackEvent.voiceId
      }
    })
  }, [visiblePlaybackEvent, playback.status])
  const dotTremoloConflict = !noteInputState && selectedTremoloPair
    ? tremoloDurationConflict : undefined
  const addDotCommand =
    noteInputState || selection.type !== 'event'
      ? undefined
      : buildDotCommand(score, selection, 1)
  const removeDotCommand =
    noteInputState || selection.type !== 'event'
      ? undefined
      : buildDotCommand(score, selection, -1)
  const canAddDot = noteInputState
    ? !noteInputState.tupletInput?.nested && activeDots < MAX_AUGMENTATION_DOTS
    : Boolean(addDotCommand)
  const canRemoveDot = noteInputState
    ? !noteInputState.tupletInput?.nested && activeDots > 0
    : Boolean(removeDotCommand)
  const isTupletInput = Boolean(noteInputState?.tupletInput)
  const showTimingCopy = useMemo(() => {
    const parts = scoreViewMode === 'part' ? (livePartViewPart ? [livePartViewPart] : []) : score.parts
    return hasNestedTuplets(parts)
  }, [score.parts, scoreViewMode, livePartViewPart])
  const selectedTupletForAction = !noteInputState && eventLocation && !isNestedTupletMember(eventLocation)
    ? eventLocation.event.duration.tuplet : undefined
  const visibleTupletNumber = (noteInputState?.tupletInput ?? selectedTupletForAction)?.actualNotes
  const toolbarTupletNumber = visibleTupletNumber === 2 || visibleTupletNumber === 5 || visibleTupletNumber === 7 ? visibleTupletNumber : 3
  const tupletMemberCount =
    noteInputState?.tupletInput
      ? countTupletInputSlots(noteInputState.tupletInput)
      : 0
  const tupletProgress = noteInputState?.tupletInput
    ? `${tupletMemberCount}/${noteInputState.tupletInput.actualNotes}`
    : undefined
  const tieSelected =
    selectedEventLocation?.event.type === 'note' &&
    Boolean(selectedEventLocation.event.ties?.start || selectedEventLocation.event.ties?.stop)
  const { command: tieCommand, blockedByAlternatingTremolo: tieBlockedByTremolo } = useMemo(
    () =>
      selectedEventLocation?.event.type === 'note'
        ? buildTieCommandResult(score, selectedEventLocation.event.id, !tieSelected)
        : {},
    [selectedEventLocation, score, tieSelected]
  )

  const applyEditorCommand = useCallback((command: EditorCommand): EditorCommand => {
    if (command.type === 'part-layout.replace') {
      partLayoutRevision.current += 1
      const project = nativeEnvelope.current ?? createNativeProject(score)
      const previous = project.partLayouts.find(part => part.partId === command.partId)
      nativeEnvelope.current = { ...project, partLayouts: [
        ...project.partLayouts.filter(part => part.partId !== command.partId),
        ...(command.value ? [command.value] : [])
      ] }
      if (command.pageSetupChange) {
        const value = command.pageSetupChange.value
        const preferences = value
          ? { ...partPageSetupPreferences, [command.partId]: value }
          : { ...partPageSetupPreferences }
        if (!value) delete preferences[command.partId]
        setPartPageSetupPreferences(preferences)
        const filePath = currentMusicXmlFileRef.current?.filePath
        if (filePath) writeStoredPartPageSetups(filePath, preferences)
      }
      return { type: 'part-layout.replace', partId: command.partId, value: previous,
        ...(command.pageSetupChange ? { pageSetupChange: { value: getOwnPartPageSetup(partPageSetupPreferences, command.partId) } } : {}) }
    }
    const result = applyScoreCommand(score, command)
    const previousLayouts = nativeEnvelope.current?.partLayouts ?? []
    if (command.partLayoutState) {
      nativeEnvelope.current = { ...(nativeEnvelope.current ?? createNativeProject(score)), partLayouts: command.partLayoutState }
    }
    setScore(result.score)
    return command.partLayoutState ? { ...result.undo, partLayoutState: previousLayouts } : result.undo
  }, [score, partPageSetupPreferences])

  const executeCommand = useCallback(
    (command: EditorCommand | undefined) => {
      if (!command || isConcertReadOnly()) {
        return false
      }

      const inverse = applyEditorCommand(command)
      if (currentFileStatus.current?.message === inputTieConflict ||
          currentFileStatus.current?.documentAction?.message === inputTieConflict) {
        clearDocumentAction(inputTieConflict)
      }
      const draft = noteInputState?.tupletInput
      const commitsNestedInput = draft?.nested && command.type === 'voice-content.replace' &&
        command.tuplets?.some(group => group.id === draft.id)
      setAutosaveRevision((revision) => revision + 1)
      setUndoStack((entries) => [
        ...entries,
        {
          command: inverse,
          inputState: commitsNestedInput ? undefined : noteInputState,
          selection,
          measureTextSelection:activeMeasureTextRequest
        }
      ])
      setRedoStack([])
      setPendingSlurAnchorEventId(undefined)
      return true
    },
    [applyEditorCommand, clearDocumentAction, noteInputState, selection,activeMeasureTextRequest,isConcertReadOnly]
  )

  const deleteSelectedMeasureText=useCallback(()=>{
    if(!activeMeasureTextRequest)return false
    // A property target must never fall through to the containing measure delete.
    if(!focusedMeasureTextObject)return true
    function remaining<T extends {id:string}>(items:readonly T[]|undefined){
      const next=items?.filter(item=>item.id!==focusedMeasureTextObject!.id)
      return next?.length?next:undefined
    }
    const command:ScoreCommand=activeMeasureTextRequest.family==='dynamics'
      ?{type:'score-dynamics.update',dynamics:remaining(score.dynamics)}
      :activeMeasureTextRequest.family==='harmonies'?{type:'score-harmonies.update',harmonies:remaining(score.harmonies)}
      :activeMeasureTextRequest.family==='expressionTexts'?{type:'score-expression-texts.update',expressionTexts:remaining(score.expressionTexts)}
      :activeMeasureTextRequest.family==='rehearsalMarks'?{type:'score-rehearsal-marks.update',rehearsalMarks:remaining(score.rehearsalMarks)}
      :activeMeasureTextRequest.family==='staffTexts'?{type:'score-staff-texts.update',staffTexts:remaining(score.staffTexts)}
      :{type:'score-system-texts.update',systemTexts:remaining(score.systemTexts)}
    if(executeCommand(command)){
      setMeasureTextSelection(undefined);setSelection(activeMeasureTextRequest.returnSelection)
      const promoted=activeMeasureTextRequest.family==='dynamics'&&
        score.dynamics?.find(mark=>mark.measureId===focusedMeasureTextObject.measureId)?.id===focusedMeasureTextObject.id
        ?score.dynamics?.find(mark=>mark.measureId===focusedMeasureTextObject.measureId&&mark.id!==focusedMeasureTextObject.id):undefined
      showDocumentActionResult({tone:'neutral',message:activeMeasureTextRequest.family==='dynamics'
        ?`선택한 셈여림을 지웠습니다.${promoted?` 이 마디의 다음 셈여림(${promoted.value})을 표시·재생합니다.`:''}`
        :`선택한 ${measureTextLabels[activeMeasureTextRequest.family]}를 지웠습니다.`})
    }
    return true
  },[activeMeasureTextRequest,focusedMeasureTextObject,score.rehearsalMarks,score.systemTexts,score.staffTexts,score.expressionTexts,score.harmonies,score.dynamics,executeCommand,showDocumentActionResult])

  const selectSpan = useCallback((reference?: SpanReference) => {
    if (!reference) {
      setSpanSelection(undefined)
      return
    }
    if (!findSpan(score, reference) || !allowScoreSelection()) return
    setMeasureTextSelection(undefined)
    setMode('select')
    setNoteInputState(undefined)
    setPendingSlurAnchorEventId(undefined)
    setToolbarCategory('span-properties')
    setDockVisibility(current => ({ ...current, properties: true }))
    setActiveDock('properties')
    setSpanSelection({ reference, baseSelection: selection, generation: documentGeneration.current, viewKey: spanViewKey })
  }, [allowScoreSelection, score, selection, spanViewKey])

  const updateSpanEndpoint = useCallback((patch: Partial<{ startEventId: string; endEventId: string }>) => {
    if (!activeSpanReference || !allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return
    try {
      executeCommand(buildSpanEndpointCommand(score, activeSpanReference, patch))
      showDocumentActionResult({ tone: 'neutral', message: '표기 끝점을 수정했습니다.' })
    } catch (error) {
      showDocumentActionResult({ tone: 'error', message: getErrorMessage(error) })
    }
  }, [activeSpanReference, allowConfirmedInputForAction, executeCommand, score, showDocumentActionResult])

  const deleteSpan = useCallback(() => {
    if (!activeSpanReference || !allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return
    const command = buildSpanDeleteCommand(score, activeSpanReference)
    if (command) executeCommand(command)
  }, [activeSpanReference, allowConfirmedInputForAction, executeCommand, score])

  const updateSpanEngraving = useCallback((engraving?: SpanEngraving) => {
    if (!activeSpanReference || !allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return false
    try {
      const command = buildSpanEngravingCommand(score, activeSpanReference, engraving)
      const project = nativeEnvelope.current ?? createNativeProject(score)
      const changed = executeCommand(command)
      if (changed) nativeEnvelope.current = project
      return changed
    } catch (error) {
      showDocumentActionResult({ tone: 'error', message: getErrorMessage(error) })
      return false
    }
  }, [activeSpanReference, allowConfirmedInputForAction, executeCommand, score, showDocumentActionResult])

  const beginManualSpanDrag = useCallback<BeginManualSpanDrag>((reference, base, onBlocked) => {
    const owner = spanDragContext
    const owns = () => liveSpanDragContext.current === owner && currentScoreRef.current === owner.score && documentGeneration.current === owner.generation
    const span = findSpan(score, reference)
    if (!owns() || owner.reference?.kind !== reference.kind || owner.reference.id !== reference.id ||
      !span || !hasManualSpanEngraving(span.engraving) || !equalSpanEngraving(span.engraving, base)) return
    if (!allowConfirmedInputForAction(draftActionMessage('표기를 끌어 이동하세요.'))) {
      onBlocked?.()
      return
    }
    let finished = false
    return {
      commit(next) {
        if (finished) return false
        finished = true
        if (!owns() || !isManualSpanTranslation(base, next)) return false
        return updateSpanEngraving(next)
      },
      reject() {
        if (finished) return
        finished = true
        if (owns()) showDocumentActionResult({ tone: 'neutral', message: '표기 이동은 -8~8 sp 범위에서 사용할 수 있습니다. 이번 드래그는 저장하지 않았습니다.' })
      }
    }
  }, [spanDragContext, score, allowConfirmedInputForAction, showDocumentActionResult, updateSpanEngraving])

  const nudgeManualSpan = useCallback((target: Element, key: string, large: boolean) => {
    const node = target.closest<SVGElement>('.notation-span-target')
    if (!node || !scoreCanvas.current?.contains(node) || !activeSpanReference ||
      node.dataset.spanId !== activeSpanReference.id || node.dataset.spanKind !== activeSpanReference.kind ||
      !(node === document.activeElement || node.contains(document.activeElement))) return false
    const span = findSpan(score, activeSpanReference)
    if (!span) return false
    if (!hasManualSpanEngraving(span.engraving)) {
      showDocumentActionResult({tone: 'neutral', message: '직접 이동은 수동 배치 표기에서 사용할 수 있습니다. 속성의 배치 · 형상에서 먼저 설정해 주세요.'})
      return true
    }
    const field = key === 'ArrowLeft' || key === 'ArrowRight' ? 'offsetX' : 'offsetY'
    const direction = key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1
    const engraving = nudgeManualSpanOffset(span.engraving, field, direction, large)
    if (engraving) updateSpanEngraving(engraving)
    else showDocumentActionResult({tone: 'neutral', message: '표기 이동은 -8~8 sp 범위에서 사용할 수 있습니다. 현재 위치는 유지합니다.'})
    return true
  }, [activeSpanReference, score, showDocumentActionResult, updateSpanEngraving])

  const switchActiveVoice = useCallback(
    (voiceNumber: (typeof voiceNumbers)[number]) => {
      const targetVoiceId = `voice-${voiceNumber}`
      const location = resolveVoiceSwitchLocation(
        score,
        selection,
        noteInputState
      )

      if (!location) {
        setFileStatus({
          tone: 'error',
          message: '성부를 전환할 마디를 선택해 주세요.'
        })
        return
      }

      let targetVoice = location.measure.voices.find(
        (voice) => voice.id === targetVoiceId
      )
      const targetAddress = {
        ...location.address,
        voiceId: targetVoiceId
      }

      if (!targetVoice) {
        if (location.staffMeasures.length === 0) {
          setFileStatus({
            tone: 'error',
            message: '성부를 추가할 보표를 찾지 못했습니다.'
          })
          return
        }

        targetVoice = createVoice({
          id: targetVoiceId,
          events: [
            createFullMeasureRest({
              id: `${location.measure.id}-${targetVoiceId}-full-measure-rest`
            })
          ]
        })

        const command: ScoreCommand = buildStaffContentCommand(score.parts, {
            partId: location.address.partId,
            staffId: location.address.staffId
          }, location.staffMeasures.map((measure) =>
            measure.id === location.measure.id
              ? {
                  ...measure,
                  voices: [...measure.voices, targetVoice!]
                }
              : measure
          ))

        if (!executeCommand(command)) {
          return
        }
      }

      const targetEvents = sortVoiceEvents(targetVoice.events)
      const activeTick = noteInputState?.tick ?? location.tick
      const targetEvent =
        targetEvents.find((event) => event.position.tick === activeTick) ??
        targetEvents[0]

      if (noteInputState) {
        setNoteInputState({
          ...noteInputState,
          target: targetAddress,
          tick: targetEvent?.position.tick ?? 0
        })
      }

      setSelection(
        targetEvent
          ? {
              type: 'event',
              eventId: targetEvent.id,
              address: targetAddress
            }
          : {
              type: 'measure',
              measureId: location.measure.id,
              address: targetAddress
            }
      )
      setMeasureContextMenu(undefined)
      setToolbarCategory('note')
      setFileStatus({
        tone: 'neutral',
        message: `${voiceNumber}성부로 전환했습니다.`
      })
    },
    [executeCommand, noteInputState, score, selection]
  )

  const switchActiveStaff = useCallback(
    (value: string) => {
      const target = parseStaffTargetValue(value)
      const location = resolveVoiceSwitchLocation(
        score,
        selection,
        noteInputState
      )

      if (!target || !location) {
        setFileStatus({
          tone: 'error',
          message: '입력 보표를 전환할 위치를 선택해 주세요.'
        })
        return
      }

      const targetPart = score.parts.find((part) => part.id === target.partId)
      const targetStaff = targetPart?.staves.find(
        (staff) => staff.id === target.staffId
      )

      if (!targetPart || !targetStaff) {
        setFileStatus({
          tone: 'error',
          message: '전환할 보표를 찾지 못했습니다.'
        })
        return
      }

      const targetMeasure =
        targetStaff.measures[location.measureIndex] ??
        targetStaff.measures.find(
          (measure) => measure.number === location.measure.number
        ) ??
        targetStaff.measures[0]

      if (!targetMeasure) {
        setFileStatus({
          tone: 'error',
          message: '전환할 마디를 찾지 못했습니다.'
        })
        return
      }

      const targetVoiceId = location.address.voiceId
      const targetAddress: VoiceAddress = {
        partId: target.partId,
        staffId: target.staffId,
        measureId: targetMeasure.id,
        voiceId: targetVoiceId
      }
      let targetVoice = targetMeasure.voices.find(
        (voice) => voice.id === targetVoiceId
      )

      if (!targetVoice) {
        targetVoice = createVoice({
          id: targetVoiceId,
          events: [
            createFullMeasureRest({
              id: `${targetMeasure.id}-${targetVoiceId}-full-measure-rest`
            })
          ]
        })

        const command: ScoreCommand = buildStaffContentCommand(score.parts, {
            partId: target.partId,
            staffId: target.staffId
          }, targetStaff.measures.map((measure) =>
            measure.id === targetMeasure.id
              ? {
                  ...measure,
                  voices: [...measure.voices, targetVoice!]
                }
              : measure
          ))

        if (!executeCommand(command)) {
          return
        }
      }

      const targetEvents = sortVoiceEvents(targetVoice.events)
      const activeTick = noteInputState?.tick ?? location.tick
      const targetEvent =
        targetEvents.find((event) => event.position.tick === activeTick) ??
        targetEvents[0]

      if (noteInputState) {
        setNoteInputState({
          ...noteInputState,
          target: targetAddress,
          tick: activeTick
        })
      }

      setSelection(
        targetEvent
          ? {
              type: 'event',
              eventId: targetEvent.id,
              address: targetAddress
            }
          : {
              type: 'measure',
              measureId: targetMeasure.id,
              address: targetAddress
            }
      )
      setMeasureContextMenu(undefined)
      setToolbarCategory('note')
      setFileStatus({
        tone: 'neutral',
        message: `${describeStaffTarget(score, target)}로 전환했습니다.`
      })
      if (scoreViewMode === 'part') setSelectedScoreViewPartId(target.partId)
    },
    [executeCommand, noteInputState, score, selection, scoreViewMode]
  )

  const updateActivePartLabel = useCallback(
    (field: 'name' | 'abbreviation', value: string) => {
      if (!activeStructurePart) {
        return
      }

      const nextValue = value.trim()
      const fallbackName = activeStructurePart.name.trim() || 'Part'
      const nextPart: Part =
        field === 'name'
          ? {
              ...activeStructurePart,
              name: nextValue || fallbackName
            }
          : {
              ...activeStructurePart,
              abbreviation: nextValue || undefined
            }

      if (
        nextPart.name === activeStructurePart.name &&
        nextPart.abbreviation === activeStructurePart.abbreviation
      ) {
        return
      }

      const command = buildScorePartsReplaceCommand(
        score,
        score.parts.map((part) =>
          part.id === activeStructurePart.id ? nextPart : part
        )
      )

      if (!executeCommand(command)) {
        return
      }

      setFileStatus({
        tone: 'neutral',
        message: `${nextPart.name} 파트 정보를 수정했습니다.`
      })
    },
    [activeStructurePart, executeCommand, score]
  )

  const moveActivePart = useCallback((direction: -1 | 1) => {
    const index = score.parts.findIndex((part) => part.id === activeStructurePart?.id)
    const targetIndex = index + direction
    if (index < 0 || targetIndex < 0 || targetIndex >= score.parts.length) return
    if (!allowStructureChange()) return
    const parts = [...score.parts]
    const [part] = parts.splice(index, 1)
    parts.splice(targetIndex, 0, part)
    executeCommand(buildScorePartsReplaceCommand(score, parts))
  }, [activeStructurePart, allowStructureChange, executeCommand, score])

  const addPartToScore = useCallback(() => {
    if (!allowStructureChange()) return
    const partPreset = resolvePartPreset(selectedPartPresetId)
    const partId = createUniqueIdFromBase(
      partPreset.id,
      new Set([
        ...score.parts.map(part => part.id),
        ...(nativeEnvelope.current?.partLayouts.map(layout => layout.partId) ?? []),
        ...Object.keys(partPageSetupPreferences)
      ])
    )
    const duplicateCount = countExistingPartNames(score, partPreset.label)
    const suffix = duplicateCount > 0 ? ` ${duplicateCount + 1}` : ''
    const partName = `${partPreset.label}${suffix}`
    const abbreviation = `${partPreset.abbreviation}${suffix}`
    const staves = partPreset.staves.map((staffPreset) =>
      createEmptyStaffFromScore(
        score,
        partId,
        staffPreset.id,
        staffPreset.clef,
        'transposition' in partPreset ? partPreset.transposition : undefined
      )
    )
    const nextPart = createPart({
      id: partId,
      name: partName,
      abbreviation,
      staves
    })
    const nextParts = [...score.parts, nextPart]
    const command = buildScorePartsReplaceCommand(score, nextParts)

    if (!executeCommand(command)) {
      return
    }

    setNoteInputState(undefined)
    setSelection(createStaffStartSelection(partId, staves[0]))
    if (scoreViewMode === 'part') setSelectedScoreViewPartId(partId)
    setToolbarCategory('note')
    setFileStatus({
      tone: 'neutral',
      message: `${partName} 파트를 악기 라이브러리에서 추가했습니다.`
    })
  }, [allowStructureChange, executeCommand, score, selectedPartPresetId, partPageSetupPreferences, scoreViewMode])

  const removeActivePart = useCallback(() => {
    if (!activeStructurePart || score.parts.length <= 1) {
      setFileStatus({
        tone: 'error',
        message: '마지막 남은 파트는 삭제할 수 없습니다.'
      })
      return
    }

    if (!allowStructureChange()) return
    const nextParts = score.parts.filter(
      (part) => part.id !== activeStructurePart.id
    )
    const retained = remapRemovedStaffNavigation(score, nextParts)
    if (!retained) {
      setFileStatus({ tone: 'error', message: '총보의 이동 표지를 남은 보표에 옮길 수 없습니다. 이동 표지를 정리한 뒤 파트를 삭제해 주세요.' })
      return
    }
    const nextScore = {
      ...score,
      parts: nextParts
    }
    const command = buildScorePartsReplaceCommand(score, retained)

    if (!executeCommand(command)) {
      return
    }

    const nextPartIds = new Set(nextParts.map((part) => part.id))
    setPartMixer((currentMixer) =>
      Object.fromEntries(
        Object.entries(currentMixer).filter(([partId]) =>
          nextPartIds.has(partId)
        )
      )
    )
    setNoteInputState(undefined)
    setSelection(createInitialSelection(nextScore))
    setToolbarCategory('note')
    setFileStatus({
      tone: 'neutral',
      message: `${activeStructurePart.name} 파트를 삭제했습니다.`
    })
  }, [activeStructurePart, allowStructureChange, executeCommand, score])

  const addStaffToActivePart = useCallback(() => {
    if (!activeStructurePart) {
      return
    }

    if (!allowStructureChange()) return
    const staffId = createUniqueNumberedId(
      'staff',
      new Set(activeStructurePart.staves.map((staff) => staff.id))
    )
    const clef =
      activeStructurePart.staves.length === 1
        ? ({ sign: 'F', line: 4 } as const)
        : ({ sign: 'G', line: 2 } as const)
    const staff = createEmptyStaffFromScore(
      score,
      activeStructurePart.id,
      staffId,
      clef
    )
    const nextParts = score.parts.map((part) =>
      part.id === activeStructurePart.id
        ? {
            ...part,
            staves: [...part.staves, staff]
          }
        : part
    )
    const command = buildScorePartsReplaceCommand(score, nextParts)

    if (!executeCommand(command)) {
      return
    }

    setNoteInputState(undefined)
    setSelection(createStaffStartSelection(activeStructurePart.id, staff))
    setToolbarCategory('note')
    setFileStatus({
      tone: 'neutral',
      message: `${activeStructurePart.name}에 보표를 추가했습니다.`
    })
  }, [activeStructurePart, allowStructureChange, executeCommand, score])

  const removeActiveStaff = useCallback(() => {
    if (!activeStructurePart || !activeStructureStaff) {
      return
    }

    if (activeStructurePart.staves.length <= 1) {
      setFileStatus({
        tone: 'error',
        message: '파트에는 보표가 하나 이상 필요합니다.'
      })
      return
    }

    if (!allowStructureChange()) return
    const nextParts = score.parts.map((part) =>
      part.id === activeStructurePart.id
        ? {
            ...part,
            staves: part.staves.filter(
              (staff) => staff.id !== activeStructureStaff.id
            )
          }
        : part
    )
    const retained = remapRemovedStaffNavigation(score, nextParts)
    if (!retained) {
      setFileStatus({ tone: 'error', message: '총보의 이동 표지를 남은 보표에 옮길 수 없습니다. 이동 표지를 정리한 뒤 보표를 삭제해 주세요.' })
      return
    }
    const partLayouts = nativeEnvelope.current?.partLayouts
    const unresolved = unresolvedRemovedStaffLayoutAnchors(score.layout, score.parts, nextParts)
    const unresolvedPart = partLayouts?.some(layout => {
      const previous = score.parts.filter(part => part.id === layout.partId)
      const next = nextParts.filter(part => part.id === layout.partId)
      return unresolvedRemovedStaffLayoutAnchors(layout.layout, previous, next).length > 0
    })
    if (unresolved.length || unresolvedPart) {
      setFileStatus({ tone: 'error', message: '저장된 줄·페이지 나누기를 다른 보표로 옮길 수 없습니다. 해당 나누기를 해제한 뒤 보표를 삭제해 주세요.' })
      return
    }
    const command: EditorCommand = {
      ...buildScorePartsReplaceCommand(score, retained),
      ...(partLayouts ? { partLayoutState: partLayouts.map(layout => {
        const previousPart = score.parts.find(part => part.id === layout.partId)
        const nextPart = nextParts.find(part => part.id === layout.partId)
        return previousPart && nextPart ? { ...layout,
          layout: remapRemovedStaffLayoutAnchors(layout.layout, [previousPart], [nextPart]) ?? {}
        } : layout
      }) } : {})
    }

    if (!executeCommand(command)) {
      return
    }

    const nextPart = nextParts.find((part) => part.id === activeStructurePart.id)
    const nextStaff = nextPart?.staves[0]
    const nextScore = {
      ...score,
      parts: nextParts
    }

    setNoteInputState(undefined)
    setSelection(
      nextPart && nextStaff
        ? createStaffStartSelection(nextPart.id, nextStaff)
        : createInitialSelection(nextScore)
    )
    setToolbarCategory('note')
    setFileStatus({
      tone: 'neutral',
      message: `${activeStructurePart.name} 보표를 삭제했습니다.`
    })
  }, [activeStructurePart, activeStructureStaff, allowStructureChange, executeCommand, score])

  const changeActiveStaffClef = useCallback(
    (clefId: string) => {
      const preset = clefPresets.find((candidate) => candidate.id === clefId)

      if (!preset || !activeStructureTarget || !activeStructureStaff) {
        return
      }

      const command: ScoreCommand = buildStaffContentCommand(score.parts, {
          partId: activeStructureTarget.partId,
          staffId: activeStructureTarget.staffId
        }, activeStructureStaff.measures.map((measure) => ({
          ...measure,
          clef: preset.value
        })))

      if (!executeCommand(command)) {
        return
      }

      setFileStatus({
        tone: 'neutral',
        message: `${describeStaffTarget(score, activeStructureTarget)} 음자리표를 바꿨습니다.`
      })
    },
    [activeStructureStaff, activeStructureTarget, executeCommand, score]
  )

  useEffect(() => {
    if (isFixtureMode() || autosaveHasLoaded.current) {
      return
    }

    autosaveHasLoaded.current = true
    let isActive = true
    const generation = documentGeneration.current
    const intent = documentOpenIntent.current

    startupRecoveryRead.current = window.inC.autosave
      .read()
      .then((snapshot) => {
        if (!isActive || generation !== documentGeneration.current || !snapshot || !isAutosaveRecoverySnapshot(snapshot)) {
          return
        }

        pendingStartupRecovery.current = true
        setRecoverySnapshot(snapshot)
      })
      .catch((error) => {
        if (!isActive || generation !== documentGeneration.current || intent !== documentOpenIntent.current) {
          return
        }

        setFileStatus({
          tone: 'error',
          message: '자동저장 복구본을 읽지 못했습니다. 프로젝트 파일을 직접 열거나 새 악보로 시작할 수 있습니다.',
          details: { operation: '자동저장 복구', message: getErrorMessage(error) }
        })
      })
      .finally(() => {
        startupRecoveryRead.current = undefined
      })

    return () => {
      isActive = false
    }
  }, [])

  useEffect(() => {
    if (isFixtureMode()) {
      return
    }

    let cancelled = false
    const generation = documentGeneration.current
    const intent = documentOpenIntent.current

    window.inC.recentMusicXml
      .list()
      .then((files) => {
        if (!cancelled) {
          setRecentMusicXmlFiles(files)
        }
      })
      .catch((error) => {
        if (!cancelled && generation === documentGeneration.current && intent === documentOpenIntent.current) {
          const message = getErrorMessage(error)
          const repairable = message.includes(invalidRecentIndexMessage)
          if (repairable) setRecentIndexRepair('available')
          setFileStatus({
            tone: 'error',
            message: repairable
              ? '최근 악보 목록을 불러오지 못했습니다. 손상된 파일을 보관한 뒤 새 목록을 시작할 수 있습니다.'
              : '최근 악보 목록을 불러오지 못했습니다. 프로젝트 파일을 직접 열거나 새 악보로 시작해 주세요.',
            details: { operation: '최근 악보 목록', message }
          })
        }
      })

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (autosaveRevision === 0 || !savedRecoverySnapshot.current?.matches()) {
      savedRecoverySnapshot.current = undefined
    }
    if (isFixtureMode() || autosaveRevision === 0 || recoverySnapshot) {
      return
    }

    let active = true
    const generation = documentGeneration.current
    const isCurrent = () => active && generation === documentGeneration.current
    const envelope = nativeEnvelope.current
    const context = currentNativeContext.current
    const publishAutosaveStatus = (next?: StudioFileStatus) => {
      if (!isCurrent()) return
      const shown = currentFileStatus.current
      const reader = shown && isReadingFileStatus(shown.message) ? shown : undefined
      setFileStatus(status => {
        if (status?.recentRegistration || status?.recentRegistrationComplete) {
          const autosaveFailure = next?.details
          if (status.autosaveFailure === autosaveFailure) return status
          const updated = { ...status, autosaveFailure, notice: undefined, autosaveAfterReading: undefined }
          if (status.autosaveFailure && status === reader) {
            return {
              ...status,
              notice: next
                ? '자동저장에 다시 실패했습니다. 이전 오류 안내를 보고 있습니다.'
                : '자동저장 복구본을 갱신했습니다. 이전 오류 안내를 보고 있습니다.',
              autosaveAfterReading: { next: updated }
            }
          }
          return updated
        }
        const showingAutosave = status?.details?.operation === '자동저장'
        if (!next && !showingAutosave) {
          if (!status?.autosaveAfterReading) return status
          return { tone: status.tone, message: status.message, details: status.details }
        }
        // Keep the original text node while browser shortcuts still belong to its reader.
        if (reader && status === reader) {
          const notice = next
            ? showingAutosave
              ? '자동저장에 다시 실패했습니다. 이전 오류 안내를 보고 있습니다.'
              : '자동저장에 실패했습니다. 이전 작업 결과를 보고 있습니다.'
            : '자동저장 복구본을 갱신했습니다. 이전 오류 안내를 보고 있습니다.'
          return {
            ...reader,
            tone: showingAutosave ? next?.tone ?? 'neutral' : reader.tone,
            notice,
            autosaveAfterReading: { next }
          }
        }
        return next
      })
    }
    const autosave = () => {
      Promise.resolve().then(async () => {
        if (!isCurrent()) return
        const pendingCleanup = savedRecoverySnapshot.current
        if (pendingCleanup?.matches()) {
          pendingCleanup.resumeAutosave = autosave
          return
        }
        await writeRecovery(context, generation, envelope, currentMusicXmlFileRef.current?.origin)
        publishAutosaveStatus()
      }).catch((error) => publishAutosaveStatus({
        tone: 'error',
        message: autosaveFailureMessage,
        details: { operation: '자동저장', message: getErrorMessage(error) }
      }))
    }
    const timeoutId = window.setTimeout(autosave, 1200)

    return () => {
      active = false
      window.clearTimeout(timeoutId)
    }
  }, [autosaveRevision, recoverySnapshot, score, partPageSetupPreferences, scoreViewMode, livePartViewPartId, writeRecovery])

  useEffect(() => {
    const pending = fileStatus?.autosaveAfterReading
    if (!pending) return
    let active = true
    const release = () => {
      if (!active || isReadingFileStatus(fileStatus.message)) return
      setFileStatus(status => status === fileStatus ? pending.next : status)
    }
    // Focus leaves the disclosure before the browser assigns its next target.
    const afterFocusChange = () => queueMicrotask(release)
    document.addEventListener('selectionchange', release)
    document.addEventListener('focusin', afterFocusChange)
    document.addEventListener('focusout', afterFocusChange)
    release()
    return () => {
      active = false
      document.removeEventListener('selectionchange', release)
      document.removeEventListener('focusin', afterFocusChange)
      document.removeEventListener('focusout', afterFocusChange)
    }
  }, [fileStatus])

  useEffect(() => {
    if (isFixtureMode()) {
      return
    }

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      markBeforeUnloadWhenUnsaved(event, {
        autosaveRevision
      })
    }

    window.addEventListener('beforeunload', handleBeforeUnload)

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
    }
  }, [autosaveRevision])

  const beginDocumentOpen = useCallback((kind?: 'native' | 'musicxml', recentMusicXml?: Pick<RecentMusicXmlFile, 'filePath' | 'fileName'>) => {
    // An accepted open owns focus before it has replaced the document, too.
    workspaceFocusRequest.current += 1
    const intent = ++documentOpenIntent.current
    startupFeedbackOwner.current = startupScreen.current?.isConnected ? {
      generation: documentGeneration.current, openIntent: intent, request: workspaceFocusRequest.current,
      viewportIntent: workspaceViewportIntent.current, focus: document.activeElement, priorStatus: startupFeedbackStatus.current
    } : undefined
    nativeOpenInFlight.current = kind === 'native'
    musicXmlOpenInFlight.current = kind === 'musicxml'
    setOpeningNative(kind === 'native')
    setOpeningMusicXml(kind === 'musicxml')
    setReadingRecentMusicXml(recentMusicXml ? {
      filePath: recentMusicXml.filePath, fileName: recentMusicXml.fileName, generation: documentGeneration.current, intent
    } : undefined)
    return intent
  }, [])

  const recoverAutosave = useCallback(() => {
    if (!recoverySnapshot) {
      return
    }

    const { project, musicXmlOrigin, recoveryId, recoveryDocumentId } = recoverySnapshot
    const mode = project?.view.mode ?? 'score'
    const partId = project?.view.mode === 'part' ? project.view.partId : undefined
    const preferences: PartPageSetupPreferences = Object.fromEntries((project?.partLayouts ?? [])
      .filter(part => part.layout.pageSetup)
      .map(part => [part.partId, normalizePrintPageSetup(part.layout.pageSetup)]))
    const revision = currentNativeContext.current.autosaveRevision + 1
    beginDocumentOpen()
    playback.stop()
    documentGeneration.current += 1
    menuScoreFocusOrigin.current = null
    nativeFile.current = undefined
    nativeEnvelope.current = project
    if (recoveryId) {
      recoveryDocument.current = { generation: documentGeneration.current, id: recoveryDocumentId ?? recoveryId }
      currentRecoveryWrite.current = {
        id: recoveryId,
        generation: documentGeneration.current,
        context: {
          ...currentNativeContext.current,
          score: recoverySnapshot.score,
          scoreViewMode: mode,
          selectedScoreViewPartId: partId,
          livePartViewPartId: partId ?? recoverySnapshot.score.parts[0]?.id,
          partPageSetupPreferences: preferences,
          autosaveRevision: revision
        },
        submitted: true
      }
    }
    setScore(recoverySnapshot.score)
    setScoreViewMode(mode)
    setSelectedScoreViewPartId(partId)
    setPartPageSetupPreferences(preferences)
    setAutosaveRevision(revision)
    setUndoStack([])
    setRedoStack([])
    setMode('select')
    setNoteInputState(undefined)
    setMetadataEdit(undefined)
    setNewScoreDraft(undefined)
    setPendingSlurAnchorEventId(undefined)
    setSelection(createInitialSelection(recoverySnapshot.score,
      recoverySnapshot.project?.view.mode === 'part' ? recoverySnapshot.project.view.partId : undefined))
    pendingStartupRecovery.current = false
    setRecoverySnapshot(undefined)
    currentMusicXmlFileRef.current = musicXmlOrigin ? { origin: musicXmlOrigin, preserveSource: true } : undefined
    setStartScreenVisible(false)
    let message = project
      ? '프로젝트 복구본을 열었습니다. 새 파일로 저장해 주세요.'
      : '복구본을 열었습니다. 필요한 경우 MusicXML로 내보내 주세요.'
    if (musicXmlOrigin) {
      message = project
        ? '프로젝트 복구본을 열었습니다. 새 프로젝트 파일로 저장해 주세요.'
        : '복구본을 열었습니다.'
      message += ' MusicXML 원본은 보호됩니다. MusicXML을 저장하거나 내보낼 때는 별도 경로를 선택해 주세요.'
    }
    setFileStatus({
      tone: 'neutral',
      message: withNativeInputModeNotice(message, project)
    })
  }, [beginDocumentOpen, playback, recoverySnapshot])

  const tempoFocusRegion = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const region = tempoFocusRegion.current
    tempoFocusRegion.current = null
    if (!region?.isConnected || region.closest('[hidden]')) return
    if (document.activeElement !== document.body && document.activeElement !== region) return
    const picker = region.querySelector<HTMLElement>('button[role="combobox"]')
    const destination = picker ?? region
    destination.focus()
  }, [score])

  const allowHistory = useCallback((entry: EditorHistoryEntry) => {
    // A change of selection can remount the BPM field even when the command
    // itself does not touch tempo. Keep independent edits here available.
    const movesTarget = entry.selection !== selection || entry.inputState !== noteInputState ||
      entry.measureTextSelection !== activeMeasureTextRequest
    const allowed = allowConfirmedDocumentInput(undefined, {
      matches: draft => draft.wasDeferredForCommand?.() === true ||
        (isTempoDraft(draft) && (movesTarget || changesTempoEvents(entry.command))),
      guidance: draftHistoryGuidance
    })
    if (allowed) {
      tempoFocusRegion.current = scoreShortcutControl(document.activeElement)?.closest<HTMLElement>('.studio-tempo-event') ?? null
    }
    return allowed
  }, [allowConfirmedDocumentInput, selection, noteInputState, activeMeasureTextRequest])

  const undo = useCallback(() => {
    if (isConcertReadOnly()) return
    const entry = undoStack.at(-1)

    if (!entry || !allowHistory(entry)) {
      return
    }

    const restoredText = restoreMeasureTextHistoryRequest(entry.measureTextSelection, activeMeasureTextRequest, document.activeElement)
    const inverse = applyEditorCommand(entry.command)
    setAutosaveRevision((revision) => revision + 1)
    setUndoStack((entries) => entries.slice(0, -1))
    setRedoStack((entries) => [
      ...entries,
      {
        command: inverse,
        inputState: noteInputState,
        selection,
        measureTextSelection:activeMeasureTextRequest
      }
    ])
    setNoteInputState(entry.inputState)
    setPendingSlurAnchorEventId(undefined)
    setSelection(entry.selection)
    setMeasureTextSelection(restoredText)
    const partId = entry.inputState?.target.partId ?? entry.selection.address?.partId
    if (scoreViewMode === 'part' && partId) setSelectedScoreViewPartId(partId)
  }, [allowHistory, applyEditorCommand, noteInputState, selection, undoStack, scoreViewMode,activeMeasureTextRequest,isConcertReadOnly])

  const redo = useCallback(() => {
    if (isConcertReadOnly()) return
    const entry = redoStack.at(-1)

    if (!entry || !allowHistory(entry)) {
      return
    }

    const restoredText = restoreMeasureTextHistoryRequest(entry.measureTextSelection, activeMeasureTextRequest, document.activeElement)
    const inverse = applyEditorCommand(entry.command)
    setAutosaveRevision((revision) => revision + 1)
    setRedoStack((entries) => entries.slice(0, -1))
    setUndoStack((entries) => [
      ...entries,
      {
        command: inverse,
        inputState: noteInputState,
        selection,
        measureTextSelection:activeMeasureTextRequest
      }
    ])
    setNoteInputState(entry.inputState)
    setPendingSlurAnchorEventId(undefined)
    setSelection(entry.selection)
    setMeasureTextSelection(restoredText)
    const partId = entry.inputState?.target.partId ?? entry.selection.address?.partId
    if (scoreViewMode === 'part' && partId) setSelectedScoreViewPartId(partId)
  }, [allowHistory, applyEditorCommand, noteInputState, redoStack, selection, scoreViewMode,activeMeasureTextRequest,isConcertReadOnly])

  const resolveBlockedDraftSave = useCallback((blocked: BlockedDraftSave, message: string) => {
    if (blocked !== blockedDraftSave.current || blocked.documentKey !== documentGeneration.current) return
    blockedDraftSave.current = undefined
    // A later IO result can contain the same instruction as a historical
    // snapshot advisory. Only replace this exact draft-owned status object.
    // The updater also handles block + Escape in the same React batch.
    const result = { tone: 'neutral' as const, message }
    setFileStatus(current => {
      if (current === blocked.status) return result
      if (current?.documentAction !== blocked.status) return current
      const deferred = current.autosaveAfterReading?.next
      return {
        ...current,
        documentAction: result,
        autosaveAfterReading: deferred?.documentAction === blocked.status
          ? { next: { ...deferred, documentAction: result } }
          : current.autosaveAfterReading
      }
    })
  }, [])

  const resolveMetadataSaveGuidance = useCallback((draft: MetadataEdit | undefined, message: string) => {
    const blocked = blockedDraftSave.current
    if (!draft || blocked?.owner.kind !== 'metadata' ||
      blocked.documentKey !== draft.documentKey || blocked.owner.session !== draft.session) return
    resolveBlockedDraftSave(blocked, message)
  }, [resolveBlockedDraftSave])

  const resolveLyricSaveGuidance = useCallback((eventId: string, verse: number, message: string) => {
    const blocked = blockedDraftSave.current
    if (blocked?.owner.kind !== 'lyric' || blocked.owner.eventId !== eventId || blocked.owner.verse !== verse) return
    resolveBlockedDraftSave(blocked, message)
  }, [resolveBlockedDraftSave])

  const resolveTempoSaveGuidance = useCallback((session: symbol, result: 'confirm' | 'cancel') => {
    const blocked = blockedDraftSave.current
    if (blocked?.owner.kind !== 'tempo' || blocked.owner.session !== session) return
    resolveBlockedDraftSave(blocked, result === 'confirm' ? '빠르기 입력을 확인했습니다.' : '빠르기 입력을 취소했습니다.')
  }, [resolveBlockedDraftSave])

  const beginMetadataEdit = useCallback(
    (field: MetadataField, returnTarget?: HTMLButtonElement) => {
      resolveMetadataSaveGuidance(metadataEdit, '악보 정보 입력을 확인했습니다.')
      metadataFocusReturn.current = undefined
      metadataEditOrigin.current = returnTarget
      setMode('select')
      setNoteInputState(undefined)
      setMetadataEdit({
        field,
        documentKey: documentGeneration.current,
        session: ++metadataSession.current,
        value: field === 'title' ? score.title : field === 'partTitle' ? livePartViewTitle ?? '' : score.composer ?? '',
        ...(field === 'partTitle' ? { partId: livePartViewPartId } : {})
      })
    },
    [score.composer, score.title, livePartViewPartId, livePartViewTitle, metadataEdit, resolveMetadataSaveGuidance]
  )

  const cancelMetadataEdit = useCallback(() => {
    resolveMetadataSaveGuidance(metadataEdit, '악보 정보 입력을 취소했습니다.')
    metadataSession.current += 1
    setMetadataEdit(undefined)
  }, [metadataEdit, resolveMetadataSaveGuidance])

  const updateMetadataDraft = (draft: MetadataEdit, value: string) => {
    if (draft.documentKey !== documentGeneration.current || draft.session !== metadataSession.current) return
    setMetadataEdit({ ...draft, value })
  }

  const commitMetadataEdit = useCallback(
    (field: MetadataField, value: string, unchangedBlur = false) => {
      if (!metadataEdit || metadataEdit.field !== field || metadataEdit.documentKey !== documentGeneration.current || metadataEdit.session !== metadataSession.current) return
      resolveMetadataSaveGuidance(metadataEdit, '악보 정보 입력을 확인했습니다.')
      // Consume before state flush: Enter can synchronously be followed by blur.
      metadataSession.current += 1
      // Inspection is not a metadata command. Explicit Enter and a real text
      // edit retain their existing normalization/part-title override contract.
      if (unchangedBlur) { setMetadataEdit(undefined); return }
      const trimmed = value.trim()
      if (field === 'partTitle') {
        const partId = metadataEdit?.partId
        setMetadataEdit(undefined)
        if (!partId || !score.parts.some(part => part.id === partId)) return
        const previous = nativeEnvelope.current?.partLayouts.find(part => part.partId === partId)
        const title = trimmed || undefined
        if (previous?.title === title) return
        executeCommand({ type: 'part-layout.replace', partId, value: { ...previous, partId, title, layout: previous?.layout ?? {} } })
        return
      }
      const title = field === 'title'
        ? trimmed || '제목 없는 악보'
        : score.title
      const composer = field === 'composer'
        ? trimmed || undefined
        : score.composer

      setMetadataEdit(undefined)

      if (title === score.title && composer === score.composer) {
        return
      }

      if (
        executeCommand({
          type: 'score-metadata.update',
          title,
          composer
        })
      ) {
        showDocumentActionResult({
          tone: 'neutral',
          message: '악보 정보를 수정했습니다.'
        })
      }
    },
    [executeCommand, score.composer, score.title, score.parts, metadataEdit, resolveMetadataSaveGuidance, showDocumentActionResult]
  )

  const metadataSaveGuard = {
    hasPendingValue: (input: HTMLInputElement) => {
      if (!metadataEdit || metadataEdit.documentKey !== documentGeneration.current || metadataEdit.session !== metadataSession.current) return false
      const value = input.value.trim()
      if (metadataEdit.field === 'partTitle') {
        if (!score.parts.some(part => part.id === metadataEdit.partId)) return false
        return (value || undefined) !== nativeEnvelope.current?.partLayouts.find(part => part.partId === metadataEdit.partId)?.title
      }
      return metadataEdit.field === 'title' ? (value || '제목 없는 악보') !== score.title : (value || undefined) !== score.composer
    },
    onBlocked: () => {
      if (!metadataEdit || metadataEdit.documentKey !== documentGeneration.current || metadataEdit.session !== metadataSession.current) return
      showBlockedDraftSave({ kind: 'metadata', session: metadataEdit.session }, '악보 정보 입력을 확인해 주세요.')
    }
  }

  const handleMetadataTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229 || event.key === 'Process') {
      event.preventDefault()
      event.stopPropagation()
      return
    }
    // Preserve native button activation without also running the document's Space playback command.
    if (!event.metaKey && !event.ctrlKey && !event.altKey && (event.key === 'Enter' || event.key === ' '))
      event.stopPropagation()
  }

  const restoreMetadataTriggerFocus = (node: HTMLButtonElement | null, field: MetadataField) => {
    const request = metadataFocusReturn.current
    if (!node || !request || request.field !== field) return
    metadataFocusReturn.current = undefined
    if (request.documentKey !== documentGeneration.current || request.session !== metadataSession.current ||
      (field === 'partTitle' && request.partId !== livePartViewPartId)) return
    // Keyboard completion owns this return only while the old field (or its removal) owns focus.
    // A blur commit must leave the user's next control alone.
    if (document.activeElement !== document.body && document.activeElement !== request.input) return
    const target = request.returnTarget?.isConnected && !request.returnTarget.disabled ? request.returnTarget : node
    target.focus({ preventScroll: true })
    revealWorkspaceTarget(target)
  }

  const handleMetadataKeyDown = useCallback(
    (
      event: ReactKeyboardEvent<HTMLInputElement>,
      field: MetadataField,
      value: string
    ) => {
      if (!metadataEdit || metadataEdit.documentKey !== documentGeneration.current || metadataEdit.field !== field || metadataEdit.session !== metadataSession.current) {
        event.stopPropagation()
        return
      }
      if (event.nativeEvent.isComposing || event.keyCode === 229 || event.key === 'Process') {
        event.stopPropagation()
        return
      }
      if (event.key === 'Enter' || event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        metadataFocusReturn.current = { ...metadataEdit, session: metadataSession.current + 1, input: event.currentTarget, returnTarget: metadataEditOrigin.current }
        if (event.key === 'Enter') commitMetadataEdit(field, value)
        else cancelMetadataEdit()
      }
    },
    [cancelMetadataEdit, commitMetadataEdit, metadataEdit]
  )

  const openNewScoreWizard = useCallback(() => {
    if (!allowConfirmedInputForAction(draftActionMessage('새 악보를 만들어 주세요.'))) return
    if (
      !isFixtureMode() &&
      !shouldReplaceCurrentScore(
        { autosaveRevision },
        window.confirm.bind(window)
      )
    ) {
      return
    }

    beginDocumentOpen()
    setMetadataEdit(undefined)
    wizardTrigger.current = document.activeElement as HTMLElement | null
    wizardComposing.current = false
    const draft = createDefaultNewScoreDraft(playback.tempo)
    confirmedWizardTempo.current = draft.tempo
    setShowWizardSaveNotice(false)
    setCheckWizardTempo(false)
    setCheckWizardPickup(false)
    setCheckWizardMeter(false)
    setCheckWizardCount(false)
    setNewScoreDraft(draft)
  }, [allowConfirmedInputForAction, autosaveRevision, playback.tempo, beginDocumentOpen])

  useLayoutEffect(() => {
    // Validation can grow the field below a focused input. The save notice
    // also reduces the visible height of the form.
    const target = document.activeElement
    if (!target?.closest('.studio-new-score-form')) return
    if (target.matches('[aria-invalid="true"]')) revealWizardError(target)
    else if (showWizardSaveNotice) target.scrollIntoView?.({ block: 'nearest' })
  }, [showWizardSaveNotice, newScoreMeterError, newScorePickupError, newScoreTempoError, newScoreCountError])

  // Select and template buttons commit drafts without a native form change event.
  const editNewScoreDraft = (draft: NewScoreDraft) => {
    setShowWizardSaveNotice(false)
    setNewScoreDraft(draft)
  }

  const cancelNewScoreWizard = useCallback(() => {
    const root = document.querySelector('.app-shell')
    const generation = documentGeneration.current
    const request = ++workspaceFocusRequest.current
    const trigger = wizardTrigger.current
    const origin = document.activeElement
    setNewScoreDraft(undefined)
    requestAnimationFrame(() => {
      if (!root?.isConnected || generation !== documentGeneration.current || request !== workspaceFocusRequest.current) return
      // Dialog cleanup may already restore its origin. A newer user destination
      // owns focus even when it remains inside the same workspace.
      if (document.activeElement !== document.body && document.activeElement !== origin && document.activeElement !== trigger) return
      if (trigger?.isConnected) trigger.focus()
    })
  }, [])

  const submitNewScoreWizard = useCallback(async (form: HTMLFormElement) => {
    if (!newScoreDraft || !wizardTiming) {
      return
    }

    const { measureCount, tempo } = wizardTiming
    if (measureCount === undefined) {
      setCheckWizardCount(true)
      newScoreCountInput.current?.focus()
      return
    }
    if (tempo === undefined) {
      setCheckWizardTempo(true)
      newScoreTempoInput.current?.focus()
      return
    }
    const keySignature = resolveKeySignaturePreset(
      newScoreDraft.keySignatureId
    ).value
    const { timeSignature, pickupDurationTicks } = wizardTiming
    if (!timeSignature) {
      setCheckWizardMeter(true)
      newScoreMeterInput.current?.focus()
      return
    }
    if (wizardTiming.invalidPickup) {
      setCheckWizardPickup(true)
      // The count may be untouched, or freshly mounted after toggling the pickup.
      const count = form.elements.namedItem('pickupCount')
      if (count instanceof HTMLInputElement) count.focus()
      return
    }
    const nextScore = createNewScore({
      title: newScoreDraft.title,
      composer: newScoreDraft.composer,
      templateId: newScoreDraft.templateId,
      partName: '멜로디',
      partAbbreviation: 'Mel.',
      keySignature,
      timeSignature,
      measureCount,
      pickupDurationTicks,
      tempo
    })

    if (startupRecoveryRead.current) {
      const generation = documentGeneration.current
      const intent = documentOpenIntent.current
      await startupRecoveryRead.current
      if (generation !== documentGeneration.current || intent !== documentOpenIntent.current ||
        currentNewScoreDraft.current !== newScoreDraft) return
    }
    if (!confirmReplacingStartupRecovery()) return

    playback.stop()
    documentGeneration.current += 1
    menuScoreFocusOrigin.current = null
    newScoreInputFocus.current = {
      generation: documentGeneration.current,
      request: ++workspaceFocusRequest.current,
      origin: document.activeElement
    }
    firstSessionGeneration.current = documentGeneration.current
    setMusicXmlReport(undefined)
    nativeFile.current = undefined
    nativeEnvelope.current = undefined
    setScore(nextScore)
    setScoreViewMode('score')
    setSelectedScoreViewPartId(undefined)
    setPartPageSetupPreferences({})
    setAutosaveRevision((revision) => revision + 1)
    setUndoStack([])
    setRedoStack([])
    setMode('select')
    setNoteInputState(undefined)
    setMetadataEdit(undefined)
    setNewScoreDraft(undefined)
    setPendingSlurAnchorEventId(undefined)
    setDurationValue('quarter')
    setSelection(createInitialSelection(nextScore))
    pendingStartupRecovery.current = false
    setRecoverySnapshot(undefined)
    currentMusicXmlFileRef.current = undefined
    setStartScreenVisible(false)
    setFileStatus({
      tone: 'neutral',
      message: '새 악보를 만들었습니다.'
    })
  }, [newScoreDraft, wizardTiming, playback, confirmReplacingStartupRecovery])

  useLayoutEffect(() => {
    const focus = newScoreInputFocus.current
    if (!focus || newScoreDraft || startScreenVisible) return
    newScoreInputFocus.current = undefined
    const trigger = wizardTrigger.current
    // The editor's input control must be mounted before requesting its first frame.
    const target = document.querySelector<HTMLButtonElement>('.app-shell [aria-label="음표 입력 전환, 단축키 N"]')
    const frame = window.requestAnimationFrame(() => {
      if (!target?.isConnected || focus.generation !== documentGeneration.current || focus.request !== workspaceFocusRequest.current) return
      // Closing the dialog restores its launcher in an existing workspace.
      // Only a newer focus choice should interrupt the handoff to note input.
      const active = document.activeElement
      if (active !== document.body && active !== focus.origin && active !== trigger) return
      target.focus()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [newScoreDraft, startScreenVisible])

  const changeScoreTempo = useCallback(
    (nextTempo: number) => {
      const tempo = normalizeNumberInput(
        nextTempo,
        MIN_TEMPO_BPM,
        MAX_TEMPO_BPM,
        scoreTempo
      )

      executeCommand({
        type: 'score-tempo.update',
        tempo: createUpdatedTempoMarking(score.tempo, tempo)
      })
    },
    [executeCommand, score.tempo, scoreTempo]
  )

  const changeScoreTempoBeat = useCallback(
    (value: string) => {
      const option = resolveTempoBeatOption(value, score.tempo)
      if (option.beatUnit === (score.tempo?.beatUnit ?? 'quarter') && option.dots === (score.tempo?.dots ?? 0)) return

      executeCommand({
        type: 'score-tempo.update',
        tempo: createUpdatedTempoMarking(score.tempo, scoreTempo, {
          beatUnit: option.beatUnit,
          dots: option.dots
        })
      })
    },
    [executeCommand, score.tempo, scoreTempo]
  )

  const changeScoreTempoTransparency = useCallback(
    (transparent: boolean) => {
      executeCommand({
        type: 'score-tempo.update',
        tempo: createUpdatedTempoMarking(score.tempo, scoreTempo, {
          transparent
        })
      })
    },
    [executeCommand, score.tempo, scoreTempo]
  )

  const changeScoreRhythmFeel = useCallback(
    (value: string) => {
      const rhythmFeel = resolveRhythmFeelOption(value)

      executeCommand({
        type: 'score-rhythm-feel.update',
        rhythmFeel
      })
      setFileStatus({
        tone: 'neutral',
        message: rhythmFeel
          ? '리듬 해석 표기를 갱신했습니다.'
          : '리듬 해석 표기를 삭제했습니다.'
      })
    },
    [executeCommand]
  )

  const changeScoreSwingPlayback = useCallback((value: string) => {
    const setting = ['eighth:2:1', 'eighth:3:2', '16th:2:1', '16th:3:2'].includes(value)
      ? { unit: value.startsWith('16th:') ? '16th' as const : 'eighth' as const, ratio: value.endsWith('2:1') ? '2:1' as const : '3:2' as const }
      : undefined
    executeCommand({ type: 'score-swing-playback.update', swingPlayback: setting })
    setFileStatus({ tone: 'neutral', message: setting
      ? `전역 스윙 재생을 ${setting.unit === 'eighth' ? '8분' : '16분'} ${setting.ratio}로 설정했습니다. 리듬 해석 표기는 별도로 유지됩니다.`
      : '전역 스윙 재생을 껐습니다. 리듬 해석 표기는 유지됩니다.' })
  }, [executeCommand])

  const changeScoreGracePlayback = useCallback((enabled: boolean) => {
    executeCommand({ type: 'score-grace-playback.update', enabled: enabled || undefined })
  }, [executeCommand])

  const changeDuration = useCallback(
    (value: DurationValue) => {
      if (compoundInputRest) return
      if (noteInputState?.tupletInput) {
        if (noteInputState.tupletInput.nested) return
        setDurationValue(value)
        setNoteInputState({
          ...noteInputState,
          duration: {
            ...createDuration(value),
            tuplet: {
              actualNotes: noteInputState.tupletInput.actualNotes,
              normalNotes: noteInputState.tupletInput.normalNotes
            }
          }
        })
        return
      }

      if (noteInputState) {
        setDurationValue(value)
        setNoteInputState({
          ...noteInputState,
          duration: createDuration(value)
        })
      } else if (selection.type === 'event') {
        if (!allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return
        const duration = createDuration(value)
        if (durationChangeTouchesTremolo(eventLocation, duration)) {
          showDocumentActionResult({ tone: 'neutral', message: tremoloDurationConflict })
          return
        }
        const command = buildDurationCommand(score, selection, duration)

        if (executeCommand(command)) {
          setDurationValue(value)
          showDocumentActionResult({
            tone: 'neutral',
            message: describeDurationEditSuccess(
              score,
              selection,
              duration,
              durationLabels[value]
            )
          })
        } else {
          const overwrite = buildDurationOverwrite(score, eventLocation, duration, () => previewInputId())
          if (overwrite.command && overwrite.count) {
            setDurationOverwrite({score,selection,generation:documentGeneration.current,command:overwrite.command,count:overwrite.count,value})
          } else showDocumentActionResult({ tone: 'error', message: overwrite.reason ?? describeDurationEditFailure(score, selection, duration) })
        }
      } else {
        setDurationValue(value)
      }
    },
    [allowConfirmedInputForAction, compoundInputRest, eventLocation, executeCommand, noteInputState, score, selection, showDocumentActionResult]
  )

  const toggleNoteInputMode = useCallback(() => {
    if (noteInputState) {
      setMode('select')
      setNoteInputState(undefined)
      setFileStatus({
        tone: 'neutral',
        message: '음표 입력을 종료했습니다.'
      })
      return
    }

    const inputState = createInputState(
      score,
      selection,
      createDuration(durationValue),
      'note'
    )

    if (!inputState) {
      setFileStatus({
        tone: 'error',
        message: '음표 입력을 시작할 위치를 선택해 주세요.'
      })
      return
    }

    setMode('note')
    setMeasureTextSelection(undefined)
    setNoteInputState(inputState)
    setFileStatus({
      tone: 'neutral',
      message: '음표 입력'
    })
  }, [durationValue, noteInputState, score, selection])

  const changeDots = useCallback(
    (direction: -1 | 1) => {
      if (noteInputState) {
        if (noteInputState.tupletInput || compoundInputRest) {
          return
        }

        const dots = noteInputState.duration.dots + direction

        if (dots < 0 || dots > MAX_AUGMENTATION_DOTS) {
          return
        }

        setNoteInputState({
          ...noteInputState,
          duration: {
            ...noteInputState.duration,
            dots
          }
        })
        return
      }

      if (dotTremoloConflict) {
        if (allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) {
          showDocumentActionResult({ tone: 'neutral', message: dotTremoloConflict })
        }
        return
      }
      const command = direction === 1 ? addDotCommand : removeDotCommand
      if (!command || !allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return
      executeCommand(command)
    },
    [addDotCommand, allowConfirmedInputForAction, compoundInputRest, dotTremoloConflict, executeCommand, noteInputState, removeDotCommand, showDocumentActionResult]
  )

  const changeAccidental = useCallback(
    (alter: NonNullable<Pitch['alter']>) => {
      if (noteInputState) {
        setNoteInputState({
          ...noteInputState,
          accidental: alter
        })
        return
      }

      const command = buildAccidentalCommand(score, selection, alter)
      if (!command && tieSelected) {
        showDocumentActionResult({ tone: 'error', message: inputTieConflict })
        return
      }
      if (!command || !allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return
      if (executeCommand(command) && eventLocation?.event.type === 'note' && (eventLocation.event.pitches?.length ?? 0) > 1) {
        showDocumentActionResult({ tone: 'neutral', message: '선택한 화음 전체의 임시표를 바꿨습니다.' })
      }
    },
    [allowConfirmedInputForAction, executeCommand, noteInputState, score, selection, eventLocation, tieSelected, showDocumentActionResult]
  )

  const changeKeySignature = useCallback(
    (presetId: string, targetSelection: EditorSelection = selection) => {
      const preset = keySignaturePresets.find(candidate => candidate.id === presetId)
      if (!preset) return
      const command = buildKeySignatureCommand(score, targetSelection, preset.value)

      if (executeCommand(command)) {
        setMode('select')
        setNoteInputState(undefined)
        setFileStatus({
          tone: 'neutral',
          message: '선택한 마디부터 조표를 바꿨습니다.'
        })
      }
    },
    [executeCommand, score, selection]
  )

  const applyTimeSignature = useCallback(
    (timeSignature: TimeSignature, targetSelection: EditorSelection = selection) => {
      const targetEventId = getSelectionFocusEventId(targetSelection)
      const targetMeasure = targetSelection.type === 'measure'
        ? locateMeasure(score, targetSelection.measureId, targetSelection.address)?.measure
        : targetEventId ? locateEvent(score, targetEventId)?.measure : undefined
      const previousTimeSignature = targetMeasure?.timeSignature ?? activeTimeSignature ?? timeSignaturePresets[2].value
      const timeSignatureCommand = buildTimeSignatureCommand(
        score,
        targetSelection,
        timeSignature
      )
      const nextTempoBeat = resolveDefaultTempoBeatForTimeSignature(timeSignature)
      const tempoCommand =
        shouldFollowTimeSignatureTempoBeat(
          score.tempo,
          scoreTempo,
          previousTimeSignature
        ) &&
        ((score.tempo?.beatUnit ?? 'quarter') !== nextTempoBeat.beatUnit ||
          (score.tempo?.dots ?? 0) !== nextTempoBeat.dots)
          ? {
              type: 'score-tempo.update' as const,
              tempo: createUpdatedTempoMarking(
                score.tempo,
                scoreTempo,
                nextTempoBeat
              )
            }
          : undefined
      const command =
        timeSignatureCommand && tempoCommand
          ? {
              type: 'score.batch' as const,
              commands: [timeSignatureCommand, tempoCommand]
            }
          : timeSignatureCommand

      // Reapplying the same meter/tempo is feedback, not an empty undo step.
      const unchanged = Boolean(timeSignatureCommand && !tempoCommand && targetMeasure &&
        targetMeasure.timeSignature.beats === timeSignature.beats && targetMeasure.timeSignature.beatType === timeSignature.beatType)
      const applied = unchanged || Boolean(executeCommand(command))
      if (applied) {
        setMode('select')
        setNoteInputState(undefined)
        setFileStatus({
          tone: 'neutral',
          message: unchanged ? '선택한 마디에는 이미 같은 박자표가 적용되어 있습니다.' : '선택한 마디의 박자표를 바꿨습니다.'
        })
      } else {
        const timeEnd = targetMeasure && timeEndBeyondNewMeter(score, targetMeasure, timeSignature)
        setFileStatus({
          tone: 'error',
          message: timeEnd ? `박자표를 적용할 수 없습니다. 헤어핀 끝점(${describeHairpinTimeEnd(score, timeEnd)})이 새 마디 길이를 벗어납니다.`
            : '선택한 마디의 리듬이 새 박자표에 맞지 않습니다.'
        })
      }
      return applied
    },
    [activeTimeSignature, executeCommand, score, scoreTempo, selection]
  )

  const applyScoreMeasureTimeSignature = useCallback((timeSignature: TimeSignature) => {
    const result = buildScoreMeasureTimeSignatureCommand(score, selection, timeSignature)
    if (result.kind === 'unaligned') return '모든 보표에서 이 마디의 시작과 실제 길이가 맞아야 합니다.'
    if (result.kind === 'blocked') return result.timeEnd
      ? `${result.partName} 보표 ${result.staffNumber}의 헤어핀 끝점(${describeHairpinTimeEnd(score, result.timeEnd)})이 새 마디 길이를 벗어납니다.`
      : `${result.partName} 보표 ${result.staffNumber}의 음표·표기 또는 실제 마디 길이가 새 박자표에 맞지 않습니다.`
    if (result.kind === 'change' && !executeCommand(result.command)) return '총보 박자표를 적용할 수 없습니다.'
    setMode('select')
    setNoteInputState(undefined)
    setFileStatus({ tone: 'neutral', message: result.kind === 'unchanged'
      ? '총보의 이 마디에 이미 같은 박자표가 적용되어 있습니다.'
      : '총보의 모든 보표에서 이 마디의 박자표를 바꿨습니다.' })
  }, [executeCommand, score, selection])

  const changeTimeSignature = useCallback((presetId: string, targetSelection: EditorSelection = selection) => {
    const preset = timeSignaturePresets.find(candidate => candidate.id === presetId)
    // The existing custom meter is a selectable current value, not a request
    // to resolve an unknown ID to a different authored preset.
    if (!preset) return false
    return applyTimeSignature(preset.value, targetSelection)
  }, [applyTimeSignature, selection])

  const movePitch = useCallback(
    (movement: PitchMovement, direction: -1 | 1) => {
      const command = buildPitchMovementCommand(score, selection, movement, direction)
      if (!command) {
        showDocumentActionResult({ tone: 'error', message: tieSelected ? inputTieConflict : '선택한 음표 또는 화음을 이동할 수 없습니다. 음높이 범위를 확인해 주세요.' })
        return
      }
      if (!allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return
      if (executeCommand(command) && eventLocation?.event.type === 'note' && (eventLocation.event.pitches?.length ?? 0) > 1) {
        showDocumentActionResult({ tone: 'neutral', message: '선택한 화음의 모든 음을 이동했습니다.' })
      }
    },
    [allowConfirmedInputForAction, executeCommand, score, selection, eventLocation, tieSelected, showDocumentActionResult]
  )

  const respellEnharmonically = useCallback(() => {
    const command = buildEnharmonicRespellCommand(score, selection)
    if (command && !allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return
    if (executeCommand(command)) {
      showDocumentActionResult({
        tone: 'neutral',
        message: eventLocation?.event.type === 'note' && (eventLocation.event.pitches?.length ?? 0) > 1 ? '선택한 화음 전체를 같은 소리의 이명동음으로 바꿨습니다.' : '이명동음으로 바꿨습니다.'
      })
    } else {
      showDocumentActionResult({
        tone: 'error',
        message: '이명동음으로 바꿀 음표를 선택해 주세요.'
      })
    }
  }, [allowConfirmedInputForAction, executeCommand, score, selection, eventLocation, showDocumentActionResult])

  const changePitchStep = useCallback(
    (step: PitchStep) => {
      const command = buildPitchStepCommand(score, selection, step)
      if (command && !allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return
      if (!executeCommand(command)) {
        showDocumentActionResult({
          tone: 'error',
          message: tieSelected ? inputTieConflict : '음표로 바꿀 수 없습니다. 선택 대상과 음높이 범위를 확인해 주세요.'
        })
      } else if (eventLocation?.event.type === 'note' && (eventLocation.event.pitches?.length ?? 0) > 1) {
        showDocumentActionResult({ tone: 'neutral', message: '선택한 화음을 단음으로 바꿨습니다. 가사와 부착 기호는 유지했습니다.' })
      }
    },
    [allowConfirmedInputForAction, executeCommand, score, selection, eventLocation, tieSelected, showDocumentActionResult]
  )

  const toggleTie = useCallback(() => {
    if ((tieCommand || tieBlockedByTremolo) && !allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return
    if (tieBlockedByTremolo) {
      showDocumentActionResult({ tone: 'neutral', message: tremoloTieConflict })
      return
    }
    if (executeCommand(tieCommand)) {
      showDocumentActionResult({
        tone: 'neutral',
        message: tieSelected ? '타이를 해제했습니다.' : '타이를 추가했습니다.'
      })
      return
    }

    showDocumentActionResult({
      tone: 'error',
      message:
        selectedEventLocation?.event.type === 'note'
          ? '타이는 인접한 같은 음높이의 음표 또는 같은 구성음의 화음과 연결할 수 있습니다.'
          : '타이를 추가하거나 해제할 음표를 선택해 주세요.'
    })
  }, [allowConfirmedInputForAction, executeCommand, selectedEventLocation, showDocumentActionResult, tieBlockedByTremolo, tieCommand, tieSelected])

  const startFixedTupletInput = useCallback((preset: {actualNotes:number;normalNotes:number;durationValue:DurationValue;label:string}) => {
    if (noteInputState?.tupletInput) return false
    const duration=createDuration(preset.durationValue)
    const inputState=noteInputState
      ? {...noteInputState,duration,mode:'note' as const,tupletInput:undefined}
      : eventLocation?.event.type==='rest' && eventLocation.event.duration.dots===0
        ? createInputState(score,selection,duration,'note') : undefined
    const next=inputState ? beginTupletInput(inputState,`tuplet-${crypto.randomUUID()}`,preset.actualNotes,preset.normalNotes,score) : undefined
    if (!next) return false
    if (playback.status==='playing') playback.pause()
    setDurationValue(next.duration.value);setNoteInputState(next)
    showDocumentActionResult({tone:'neutral',message:next.tupletInput?.nested
      ? `안쪽 셋잇단 입력을 시작했습니다. A-G와 R로 ${durationLabels[next.duration.value]} 세 칸을 입력하고 Esc로 취소하세요.`
      : preset.actualNotes===3&&preset.normalNotes===2
      ? '8분음표 셋잇단 입력을 시작했습니다. A-G와 R로 세 음표 또는 쉼표를 입력해 주세요.'
      : `${durationLabels[preset.durationValue]} ${preset.actualNotes}개를 ${preset.normalNotes}개 길이로 입력합니다. A-G와 R로 입력하고 Esc로 취소하세요.`})
    return true
  },[eventLocation,noteInputState,playback.status,playback.pause,score,selection,showDocumentActionResult])

  const startFixedTupletFromMenu = (preset: Parameters<typeof startFixedTupletInput>[0], refusedMessage: string) => {
    if (!allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return
    if (!startFixedTupletInput(preset)) showDocumentActionResult({ tone: 'error', message: refusedMessage })
    focusScore()
  }

  const toggleTuplet = useCallback(() => {
    if (noteInputState?.tupletInput) {
      const name=tupletInputLabel(noteInputState.tupletInput)
      setNoteInputState(cancelTupletInput(noteInputState))
      showDocumentActionResult({tone:'neutral',message:`${name} 입력을 취소했습니다.`})
      return
    }
    if (!allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return
    if (!noteInputState) {
      const removesExistingTuplet=Boolean(eventLocation?.event.duration.tuplet)
      const {command,blockedByRestNotation,blockedBySpanAnchor,blockedByTremoloPair}=buildTupletGroupCommandResult(score,selection,()=>createInputId('event'),tripletPreset.actualNotes,tripletPreset.normalNotes)
      if(blockedByRestNotation){showDocumentActionResult({tone:'error',message:'쉼표에 붙은 표기를 보존할 수 없어 잇단음표를 변경하지 않았습니다. 해당 쉼표의 표기와 선택 구간을 확인해 주세요.'});return}
      if(blockedBySpanAnchor){showDocumentActionResult({tone:'error',message:'구간 기호의 연결 위치를 보존할 수 없어 잇단음표를 변경하지 않았습니다. 연결된 기호와 선택 구간을 확인해 주세요.'});return}
      if (blockedByTremoloPair) {
        showDocumentActionResult({ tone: 'error', message: '교대 트레몰로를 먼저 해제하거나 두 음을 같은 잇단음표 그룹에 포함해 주세요.' })
        return
      }
      if(command&&executeCommand(command)){
        setDurationValue(tripletPreset.durationValue)
        showDocumentActionResult({tone:'neutral',message:removesExistingTuplet?`선택한 ${tupletInputLabel(eventLocation?.event.duration.tuplet)}를 해제했습니다.`:'선택한 구간에 셋잇단음표를 적용했습니다.'});return
      }
      if(startFixedTupletInput(tripletPreset))return
      showDocumentActionResult({tone:'error',message:describeTupletToggleFailure(score,selection,tripletPreset.actualNotes,tripletPreset.normalNotes)})
      return
    }
    if(!startFixedTupletInput(tripletPreset))showDocumentActionResult({tone:'error',message:'현재 위치에서는 셋잇단음표 입력을 시작할 수 없습니다.'})
  },[allowConfirmedInputForAction,eventLocation,executeCommand,noteInputState,score,selection,showDocumentActionResult,startFixedTupletInput])

  const enterNote = useCallback(
    (step: PitchStep) => {
      const inputState =
        noteInputState ??
        createInputState(score, selection, createDuration(durationValue), 'note')

      if (!inputState) {
        return
      }
      if (inputState.tupletInput && !allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return

      let tremoloConflict = false
      const input = buildSequentialInput(
        score,
        {
          ...inputState,
          mode: 'note'
        },
        step,
        createInputId,
        () => { tremoloConflict = true }
      )

      if (!input) {
        if (tremoloConflict) {
          showDocumentActionResult({ tone: 'error', message: inputNoteTremoloConflict })
          return
        }
        showDocumentActionResult({
          tone: 'error',
          message: hasTieAtInput(score, inputState)
            ? inputTieConflict
            : '현재 위치에 음표를 입력할 수 없습니다. 남은 박자와 음높이 범위를 확인해 주세요.'
        })
        return
      }

      if (input.pending) {
        if (commandHasEffects(input.command) && !executeCommand(input.command)) {
          return
        }

        requestPendingInputReveal(input.nextState)
        setNoteInputState(input.nextState)
        showDocumentActionResult({
          tone: 'neutral',
          message: describeTupletProgress(input.nextState)
        })
        return
      }

      if (executeCommand(input.command)) {
        setNoteInputState(input.nextState)

        selectAndReveal({ type: 'event', eventId: input.eventId, address: input.eventAddress ?? inputState.target })
        if (inputState.tupletInput) {
          showDocumentActionResult({
            tone: 'neutral',
            message: `${tupletInputLabel(inputState.tupletInput)} 입력을 완료했습니다.`
          })
        }
      }
    },
    [allowConfirmedInputForAction, durationValue, executeCommand, noteInputState, score, selection, selectAndReveal, requestPendingInputReveal, showDocumentActionResult]
  )

  const enterRest = useCallback(() => {
    const inputState =
      noteInputState ??
      createInputState(score, selection, createDuration(durationValue), 'rest')

    if (!inputState) {
      setFileStatus({
        tone: 'error',
        message: '쉼표를 입력할 음표나 쉼표를 먼저 선택해 주세요.'
      })
      return
    }
    if (inputState.tupletInput && !allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return
    if (inputTremoloPair) {
      showDocumentActionResult({ tone: 'error', message: inputRestTremoloConflict })
      return
    }


    const input = buildSequentialInput(
      score,
      {
        ...inputState,
        mode: 'rest'
      },
      undefined,
      createInputId
    )

    if (!input) {
      if (hasTieAtInput(score, inputState)) {
        showDocumentActionResult({ tone: 'error', message: inputTieConflict })
        return
      }
      setFileStatus({
        tone: 'error',
        message: noteInputState?.tupletInput
          ? `이 위치에는 ${tupletInputLabel(noteInputState.tupletInput)}가 들어갈 수 없습니다. 현재 마디 안의 이어진 빈 박자에서 시작해 주세요.`
          : `${durationLabels[durationValue]} 쉼표가 들어갈 빈 박자가 부족합니다.`
      })
      return
    }

    if (input.pending) {
      if (commandHasEffects(input.command) && !executeCommand(input.command)) {
        return
      }

      requestPendingInputReveal(input.nextState)
      setNoteInputState(input.nextState)
      showDocumentActionResult({
        tone: 'neutral',
        message: describeTupletProgress(input.nextState)
      })
      return
    }

    const keptRest = !commandHasEffects(input.command)
    if (keptRest || executeCommand(input.command)) {
      setNoteInputState(input.nextState)

      selectAndReveal({ type: 'event', eventId: input.eventId, address: input.eventAddress ?? inputState.target })
      if (keptRest) {
        setFileStatus({ tone: 'neutral', message: '기존 쉼표를 유지하고 다음 입력 위치로 이동했습니다.' })
      } else if (inputState.tupletInput) {
        showDocumentActionResult({
            tone: 'neutral',
            message: `${tupletInputLabel(inputState.tupletInput)} 입력을 완료했습니다.`
          })
      }
    }
  }, [allowConfirmedInputForAction, durationValue, executeCommand, inputTremoloPair, noteInputState, score, selection, selectAndReveal, requestPendingInputReveal, showDocumentActionResult])

  const convertSelectionToRest = useCallback(() => {
    if (selection.type === 'range') {
      const result = buildRangeRestResult(score, selection)
      if (result.command && !allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return
      if (executeCommand(result.command)) {
        setMode('select')
        setNoteInputState(undefined)
        showDocumentActionResult({
          tone: 'neutral',
          message: result.convertedNoteCount
            ? `${result.convertedNoteCount}개 음표를 쉼표로 바꿨습니다.`
            : `${selection.eventIds.length}개 선택 범위를 쉼표로 바꿨습니다.`
        })
        return
      }

      showDocumentActionResult({
        tone: 'error',
        message: result.blockedByOpenTremolo ? openTremoloEditConflict :
          result.blockedByOctaveEndpoint ? octaveRestConflictMessage() :
          result.blockedByLinkedNote ? linkedRangeRestConflict :
            '같은 마디에서 쉼표로 바꿀 수 있는 음표 범위를 선택하세요.'
      })
      return
    }

    if (selection.type !== 'event' || !eventLocation) {
      showDocumentActionResult({
        tone: 'error',
        message: '쉼표로 바꿀 음표를 선택해 주세요.'
      })
      return
    }

    if (eventLocation.event.type === 'rest') {
      showDocumentActionResult({
        tone: 'neutral',
        message: '이미 쉼표가 선택되어 있습니다.'
      })
      return
    }

    if (selectedTremoloPair) {
      showDocumentActionResult({ tone: 'error', message: openTremoloEditConflict })
      return
    }

    const octaveConflict = describeOctaveRestConflict(score, eventLocation.event.id)
    if (octaveConflict) {
      showDocumentActionResult({ tone: 'error', message: octaveConflict })
      return
    }

    const command = buildRestEntryCommand(
      score, selection, eventLocation.event.duration, () => createInputId('event')
    )
    if (command && !allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return
    if (executeCommand(command)) {
      setMode('select')
      setNoteInputState(undefined)
      showDocumentActionResult({
        tone: 'neutral',
        message: '음표를 쉼표로 바꿨습니다.'
      })
    } else if (selectedCompoundTupletNote) {
      showDocumentActionResult({ tone: 'error', message: compoundTupletRestConflict })
    }
  }, [allowConfirmedInputForAction, eventLocation, executeCommand, score, selectedCompoundTupletNote, selectedTremoloPair, selection, showDocumentActionResult])

  const clearMeasureContents = useCallback((measureId: string) => {
    const result = buildClearMeasureContents(score, measureId, () => createInputId('event'))
    if (result.kind === 'empty') {
      setFileStatus({ tone: 'neutral', message: '이 보표의 마디가 이미 비어 있습니다.' })
    } else if (result.kind === 'protected') {
      setFileStatus({ tone: 'error', message: '연결된 타이·선 기호 또는 잇단음표가 있습니다. 해당 표기를 확인한 뒤 다시 시도하세요.' })
    } else if (result.kind === 'change' && executeCommand(result.command)) {
      setMode('select')
      setNoteInputState(undefined)
      setFileStatus({ tone: 'neutral', message: '이 보표의 마디 내용을 온마디 쉼표로 바꿨습니다.' })
    }
  }, [executeCommand, score])

  const deleteSelectedEventMark = useCallback(() => {
    if (!activeEventMark || !selectedEventLocation) return false
    if (!allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return true
    const { address, event } = selectedEventLocation
    let updated: VoiceEvent
    if (activeEventMark.kind === 'articulation') {
      if (event.type !== 'note') return true
      const articulations = event.articulations?.filter((_, index) => index !== activeEventMark.index)
      updated = { ...event, articulations: articulations?.length ? articulations : undefined }
    } else if (activeEventMark.kind === 'ornament') {
      if (event.type !== 'note') return true
      const ornaments = event.ornaments?.filter((_, index) => index !== activeEventMark.index)
      updated = { ...event, ornaments: ornaments?.length ? ornaments : undefined }
    } else {
      updated = activeEventMark.pause === 'fermata'
        ? { ...event, fermata: undefined }
        : { ...event, breathMark: undefined }
    }
    if (executeCommand({
      type: 'voice-event.replace', target: address, eventId: event.id, event: updated
    })) {
      setEventMarkSelection(undefined)
      showDocumentActionResult({ tone: 'neutral', message: `선택한 ${eventMarkLabel(activeEventMark)} 기호를 지웠습니다.` })
    }
    return true
  }, [activeEventMark, selectedEventLocation, allowConfirmedInputForAction, executeCommand, showDocumentActionResult])

  const applyEventClear = useCallback((command: ScoreCommand, target: Exclude<EditorSelection, { type: 'measure' }>,
    clearedEventId = target.type === 'range' ? target.eventIds[target.eventIds.length - 1] : target.eventId) => {
    const result = applyScoreCommand(score, command)
    setScore(result.score)
    setAutosaveRevision((revision) => revision + 1)
    setUndoStack((entries) => [
      ...entries,
      { command: result.undo, inputState: noteInputState, selection: target }
    ])
    setRedoStack([])
    setNoteInputState(undefined)
    setSelection(resolveSelectionAfterClear(
      score,
      result.score,
      clearedEventId,
      target.address
    ))
  }, [score, noteInputState])

  const clearSelection = useCallback(() => {
    if (isConcertReadOnly()) return
    // Committing an empty text field calls deleteSelectedMeasureText directly.
    if (activeMeasureTextRequest && !allowDeferredDraftAction(draftDeleteGuidance)) return
    if (deleteSelectedEventMark() || deleteSelectedMeasureText()) return
    if (measureMarkingPlan) {
      if (!measureMarkingPlan.deleteCommand) {
        if (markingDeleteReason) showDocumentActionResult({
          tone: markingTargetReason ? 'neutral' : 'error',
          message: markingDeleteReason
        })
        return
      }

      if (executeCommand(measureMarkingPlan.deleteCommand)) {
        showDocumentActionResult({
          tone: 'neutral',
          message: `${describeSelectionObjectFilter(selectionObjectTypeFilter)} 표기를 지웠습니다.`
        })
      }
      return
    }

    if (selection.type === 'measure') {
      clearMeasureContents(selection.measureId)
      return
    }

    if (!eventLocation || !eventDeleteResult) return

    const { command, convertedNoteCount, filteredEventCount, deleteBlockedBy } = eventDeleteResult
    if (!command) {
      if (eventDeleteReason) showDocumentActionResult({
        tone: deleteBlockedBy === 'unchanged-rest' ? 'neutral' : 'error',
        message: eventDeleteReason
      })
      return
    }

    if (!allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return
    applyEventClear(command, selection)
    showDocumentActionResult({
      tone: 'neutral',
      message: convertedNoteCount
        ? `${convertedNoteCount}개 음표를 쉼표로 바꿨습니다.`
        : selection.type === 'range'
          ? `${filteredEventCount ?? selection.eventIds.length}개 이벤트를 지웠습니다.`
          : selectedCompoundTupletNote
          ? '음표를 쉼표로 바꿨습니다.'
          : eventLocation.event.type === 'rest'
          ? '쉼표를 지웠습니다.'
          : '음표를 지웠습니다.'
    })
  }, [
    activeMeasureTextRequest,
    allowDeferredDraftAction,
    allowConfirmedInputForAction,
    eventLocation,
    eventDeleteResult,
    eventDeleteReason,
    measureMarkingPlan,
    markingDeleteReason,
    markingTargetReason,
    clearMeasureContents,
    deleteSelectedEventMark,
    deleteSelectedMeasureText,
    executeCommand,
    applyEventClear,
    showDocumentActionResult,
    isConcertReadOnly,
    selectedCompoundTupletNote,
    selection,
    selectionObjectTypeFilter
  ])

  const markingPaste = useMemo(() => {
    if (!measureMarkingClipboard) return undefined
    const single = Boolean(measureMarkingClipboard.pasteMode)
    const measureId = selection.type === 'measure' ? selection.measureId
      : single && selection.type === 'event' ? eventLocation?.measure.id : undefined
    const tick = single && selection.type === 'event' ? eventLocation?.event.position.tick ?? 0 : 0
    const block = measureId ? getMeasureMarkingPasteBlock(score, measureId, measureMarkingClipboard, tick)
      : 'needs-target' as const
    return { measureId, tick, block }
  }, [score, selection, eventLocation, measureMarkingClipboard])
  const markingPasteBlock = activeMeasureTextRequest ? 'needs-target' : markingPaste?.block
  const markingPasteReason = markingPasteBlock && measureMarkingClipboard
    ? describeMarkingPasteBlock(measureMarkingClipboard, markingPasteBlock)
    : undefined
  const pendingPasteReason = noteInputState?.tupletInput
    ? `${tupletInputLabel(noteInputState.tupletInput)} 입력을 완료하거나 취소한 뒤 붙여넣어 주세요.`
    : undefined
  const selectedFullMeasureRest = selection.type === 'event' &&
    eventLocation?.event.type === 'rest' && eventLocation.event.fullMeasure === true
  const pendingCopyTarget = selection.type === 'measure' ? '선택 마디' : selectedFullMeasureRest ? '온마디 쉼표' : undefined
  const pendingMeasureCopyReason = pendingCopyTarget && selectionObjectTypeFilter === 'none' && noteInputState?.tupletInput
    ? `${tupletInputLabel(noteInputState.tupletInput)} 입력을 완료하거나 취소한 뒤 ${pendingCopyTarget}를 복사해 주세요.`
    : undefined
  const filteredSelectedEventIds = useMemo(
    () => getFilteredSelectedEventIds(score, selection, { eventTypes: selectionEventTypeFilter }),
    [score, selection, selectionEventTypeFilter]
  )
  const rangeCopyResult = useMemo(
    () => buildFilteredRangeCopyResult(score, selection, { eventTypes: selectionEventTypeFilter }),
    [score, selection, selectionEventTypeFilter]
  )
  const filteredGapReason = rangeCopyResult.blockedBy === 'filtered-gap'
    ? selectionEventTypeFilter === 'notes'
      ? '선택 필터에서 쉼표가 제외되어 음표 사이가 끊겼습니다. 이어진 음표만 선택해 주세요.'
      : '선택 필터에서 음표가 제외되어 쉼표 사이가 끊겼습니다. 이어진 쉼표만 선택해 주세요.'
    : undefined
  const tupletSelectionReason = rangeCopyResult.blockedBy === 'tuplet-boundary'
    ? '잇단음표를 옮기려면 바깥 묶음까지 전체를 선택해 주세요.'
    : undefined
  const rangeCopyReason = tupletSelectionReason ?? (rangeCopyResult.blockedBy === 'measure-span-anchor'
    ? '슬러와 헤어핀은 같은 보표·성부에서 양쪽 끝을 모두 선택해 주세요. 다른 구간 기호의 끝점은 범위에서 제외해 주세요.'
    : rangeCopyResult.blockedBy === 'tie-boundary'
      ? '타이로 이어진 음을 모두 선택해 주세요. 재생 음높이가 같은 단음이나 같은 화음의 타이를 복사할 수 있습니다.'
      : rangeCopyResult.blockedBy === 'filter-mismatch' && selection.type !== 'measure' && eventLocation
        ? '선택 범위에 현재 선택 필터와 일치하는 음표·쉼표가 없습니다.'
        : rangeCopyResult.blockedBy === 'filtered-measure-run'
          ? selection.type === 'measure'
            ? '선택 필터가 마디의 일부 음표·쉼표를 제외합니다. 선택 필터를 ‘전체’로 바꿔 다시 복사해 주세요.'
            : '선택 필터가 여러 마디의 일부 음표·쉼표를 제외합니다. 선택 필터를 ‘전체’로 바꿔 다시 복사해 주세요.'
          : filteredGapReason)
  const rangePasteSelectionReason = rangeClipboard
    ? selectionObjectTypeFilter !== 'none'
      ? '음표·쉼표를 붙여넣으려면 표기 필터를 끄고 대상 범위를 선택해 주세요.'
      : !rangeClipboard.measureDurations ? filteredGapReason : undefined
    : undefined
  const pasteAcrossDocuments = Boolean(rangeClipboardEntry && rangeClipboardEntry.generation !== documentGeneration.current)
  const rangePastePreview = useMemo(() => rangeClipboard && !rangePasteSelectionReason
    ? buildFilteredRangePasteResult(score, selection, rangeClipboard, previewInputId,
      { eventTypes: selectionEventTypeFilter }, { acrossDocuments: pasteAcrossDocuments })
    : undefined, [score, selection, rangeClipboard, rangePasteSelectionReason, selectionEventTypeFilter, pasteAcrossDocuments])
  const rangePasteReason = rangePasteSelectionReason ??
    describeRangePasteBlock(rangePastePreview, Boolean(rangeClipboard?.measureStartTicks))
  const rangePasteBlockedByNotation = Boolean(rangePastePreview?.blockedByOctaveEndpoint || rangePastePreview?.blockedBySpanAnchor ||
    rangePastePreview?.pasteBlockedBy === 'destination-tie' || rangePastePreview?.pasteBlockedBy === 'pasted-tie' ||
    rangePastePreview?.pasteBlockedBy === 'destination-tremolo' || rangePastePreview?.pasteBlockedBy === 'tremolo-tie' ||
    rangePastePreview?.pasteBlockedBy === 'octave-staff-tie' ||
    rangePastePreview?.pasteBlockedBy === 'octave-staff-pitch' || rangePastePreview?.pasteBlockedBy === 'cut-octave-pitch' ||
    rangePastePreview?.pasteBlockedBy === 'cut-transposition' || rangePastePreview?.pasteBlockedBy === 'tuplet-boundary')
  const canConsiderCut = !noteInputState && !activeSpanReference && !activeMeasureTextRequest && !activeEventMark &&
    selectionObjectTypeFilter === 'none' && selection.type !== 'measure' && Boolean(eventLocation) &&
    !selectedFullMeasureRest
  const cutResult = useMemo(() => {
    if (!canConsiderCut) return undefined
    const clipboard = rangeCopyResult.clipboard
    if (clipboard?.measureDurations) {
      return selectionEventTypeFilter === 'notes-and-rests' ? buildCompleteMeasureCutResult(score, selection, clipboard) : undefined
    }
    const spanCut = clipboard && buildCutWithContainedNotation(score, selection, clipboard, { eventTypes: selectionEventTypeFilter })
    if (spanCut) return spanCut
    return selectionEventTypeFilter === 'notes-and-rests' && clipboard?.hairpins?.length
      ? buildCutWithContainedHairpins(score, selection, clipboard.hairpins)
      : eventDeleteResult
  }, [canConsiderCut, eventDeleteResult, rangeCopyResult, score, selection, selectionEventTypeFilter])
  const cutCommand = cutResult?.command
  const cutClipboard = cutCommand ? rangeCopyResult.clipboard : undefined
  const cutSpanReason = cutResult?.cutBlockedByOctavePitch
    ? '옥타브선을 잘라내면 선택 밖 음의 재생 음높이가 달라집니다. 옥타브선이 적용되는 다른 성부를 확인해 주세요.'
    : cutResult?.blockedByOctaveEndpoint
      ? '옥타브선의 연결 위치를 보호하기 위해 잘라낼 수 없습니다. 옥타브선의 끝점을 범위에서 제외해 주세요.'
      : cutResult?.blockedBySpanAnchor
        ? '헤어핀의 연결 위치를 보호하기 위해 잘라낼 수 없습니다. 복사하거나 헤어핀의 끝점을 먼저 조정해 주세요.'
        : cutResult?.cutBlockedByOpenSpan
          ? '대상 음에 연결된 슬러나 헤어핀이 선택 범위를 벗어납니다. 구간 기호의 양쪽 끝을 모두 선택해 주세요.'
          : cutResult?.cutBlockedByOpenTremolo
            ? '교대 트레몰로의 두 음을 모두 선택해 주세요.'
            : cutResult?.blockedByLinkedNote && rangeCopyResult.clipboard?.tuplets?.length ? linkedRangeRestConflict : undefined
  const cutAcrossMeasures = selection.type === 'range' && eventLocation &&
    (selection.address?.measureId ?? locateEvent(score, selection.anchorEventId)?.address.measureId) !== eventLocation.address.measureId
  const cutSelectionReason = canConsiderCut && !concertReadOnly
    ? tupletSelectionReason ?? (rangeCopyResult.blockedBy === 'tie-boundary'
      ? '타이로 이어진 음을 모두 선택해 주세요. 재생 음높이가 같은 단음이나 같은 화음의 타이를 잘라낼 수 있습니다.'
      : cutAcrossMeasures ? rangeCopyReason : filteredGapReason) ??
      (rangeCopyResult.clipboard ? cutSpanReason : undefined) ??
      (rangeCopyResult.clipboard?.measureDurations && selectionEventTypeFilter !== 'notes-and-rests'
        ? '여러 마디를 잘라내려면 선택 필터를 ‘전체’로 바꿔 주세요.'
        : cutResult?.deleteBlockedBy === 'unchanged-rest' && rangeCopyResult.clipboard?.measureDurations
          ? '선택한 성부의 마디가 이미 비어 있습니다.'
          : cutAcrossMeasures && !rangeCopyResult.clipboard
            ? cutRangeSelectionMessage
            : undefined)
    : undefined
  const copySelection = useCallback(() => {
    if(activeMeasureTextRequest){
      const clipboard=focusedMeasureTextObject&&buildSingleMeasureTextClipboard(score,activeMeasureTextRequest.family,focusedMeasureTextObject.id)
      if(!clipboard)return
      setMeasureMarkingClipboard(clipboard);setRangeClipboard(undefined)
      showDocumentActionResult({tone:'neutral',message:activeMeasureTextRequest.family==='dynamics'?'셈여림 1개를 복사했습니다. 붙여넣으면 선택한 보표의 마디 전체 셈여림을 교체합니다.':`선택한 ${measureTextLabels[activeMeasureTextRequest.family]} 1개를 복사했습니다. 대상 마디나 음표를 선택해 추가하세요.`});return
    }
    if (measureMarkingPlan) {
      if (!measureMarkingPlan.clipboard) {
        if (markingCopyReason) showDocumentActionResult({
          tone: markingTargetReason ? 'neutral' : 'error',
          message: markingCopyReason
        })
        return
      }

      setMeasureMarkingClipboard(measureMarkingPlan.clipboard)
      setRangeClipboard(undefined)
      showDocumentActionResult({
        tone: 'neutral',
        message: `${describeSelectionObjectFilter(selectionObjectTypeFilter)} 표기를 복사했습니다.`
      })
      return
    }

    if (pendingMeasureCopyReason) {
      showDocumentActionResult({ tone: 'neutral', message: pendingMeasureCopyReason })
      return
    }

    const clipboard = rangeCopyResult.clipboard

    if (!clipboard) {
      showDocumentActionResult({
        tone: 'error',
        message: rangeCopyReason ?? '같은 보표·성부에서 이어진 음표와 쉼표를 선택해 주세요.'
      })
      return
    }

    setRangeClipboard({ clipboard, generation: documentGeneration.current })
    setMeasureMarkingClipboard(undefined)
    const copiedSlurCount = clipboard.slurs?.length
    const copiedHairpinCount = clipboard.hairpins?.length
    const copiedOctaveShiftCount = clipboard.octaveShifts?.length
    const copiedEventLabel = selectionEventTypeFilter === 'notes-and-rests' ? '이벤트' : '필터된 이벤트'
    showDocumentActionResult({
      tone: 'neutral',
      message: [
        `${clipboard.eventCount}개 ${copiedEventLabel}를 복사했습니다.`,
        copiedSlurCount && `슬러 ${copiedSlurCount}개를 함께 복사했습니다.`,
        copiedHairpinCount && `헤어핀 ${copiedHairpinCount}개를 함께 복사했습니다.`,
        copiedOctaveShiftCount && `옥타브선 ${copiedOctaveShiftCount}개를 함께 복사했습니다.`
      ].filter(Boolean).join(' ')
    })
  }, [score, selectionEventTypeFilter, selectionObjectTypeFilter, measureMarkingPlan, rangeCopyResult,
    markingCopyReason, markingTargetReason, rangeCopyReason, activeMeasureTextRequest, focusedMeasureTextObject, pendingMeasureCopyReason, showDocumentActionResult])

  const cutSelection = useCallback(() => {
    if (isConcertReadOnly()) return
    if (!cutClipboard || !cutCommand || selection.type === 'measure') {
      showDocumentActionResult({
        tone: 'neutral',
        message: cutSelectionReason ?? cutRangeSelectionMessage
      })
      return
    }
    if (!allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return
    applyEventClear(cutCommand, selection, cutClipboard.measureDurations ? cutClipboard.events[0]?.event.id : undefined)
    setRangeClipboard({ clipboard: captureCutClipboard(score, cutClipboard), generation: documentGeneration.current })
    setMeasureMarkingClipboard(undefined)
    const copiedSlurCount = cutClipboard.slurs?.length
    const copiedHairpinCount = cutClipboard.hairpins?.length
    const copiedOctaveShiftCount = cutClipboard.octaveShifts?.length
    showDocumentActionResult({
      tone: 'neutral',
      message: [
        `${cutClipboard.eventCount}개 이벤트를 잘라냈습니다.`,
        copiedSlurCount && `슬러 ${copiedSlurCount}개를 클립보드에 담았습니다.`,
        copiedHairpinCount && `헤어핀 ${copiedHairpinCount}개를 클립보드에 담았습니다.`,
        copiedOctaveShiftCount && `옥타브선 ${copiedOctaveShiftCount}개를 클립보드에 담았습니다.`,
        '원래 자리는 리듬을 보존하는 쉼표로 남습니다. 같은 길이의 범위를 선택해 붙여넣으세요.'
      ].filter(Boolean).join(' ')
    })
  }, [allowConfirmedInputForAction, applyEventClear, cutClipboard, cutCommand, cutSelectionReason, isConcertReadOnly, score, selection, showDocumentActionResult])

  const pasteSelection = useCallback(() => {
    if (isConcertReadOnly()) return
    if (pendingPasteReason) {
      showDocumentActionResult({ tone: 'neutral', message: pendingPasteReason })
      return
    }
    if (activeMeasureTextRequest) {
      showDocumentActionResult({ tone: 'neutral', message: markingPasteReason ?? '붙여넣을 마디나 음표를 먼저 선택해 주세요.' })
      return
    }

    if (measureMarkingClipboard && markingPaste) {
      if (markingPasteReason) {
        showDocumentActionResult({ tone: markingPaste.block === 'needs-target' ? 'neutral' : 'error', message: markingPasteReason })
        return
      }
      const command = markingPaste.measureId && buildMeasureMarkingPasteCommand(
        score, markingPaste.measureId, measureMarkingClipboard, () => crypto.randomUUID(), markingPaste.tick
      )
      if (!command || !allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return
      if (executeCommand(command)) {
        const label = describeSelectionObjectFilter(measureMarkingClipboard.type)
        const mode = measureMarkingClipboard.pasteMode
        const message = mode === 'replace-measure' ? '선택한 보표의 마디 전체 셈여림을 복사한 값으로 교체했습니다.'
          : mode === 'append-single' ? `${label} 1개를 추가했습니다. 기존 표기는 유지했습니다.`
            : `${label} 표기를 붙여넣었습니다.`
        showDocumentActionResult({ tone: 'neutral', message })
      }
      return
    }

    if (rangePasteReason) {
      showDocumentActionResult({ tone: rangePasteBlockedByNotation ? 'error' : 'neutral', message: rangePasteReason })
      return
    }
    if (selectionObjectTypeFilter !== 'none' && selection.type !== 'measure') {
      showDocumentActionResult({ tone: 'neutral', message: markingFilterNeedsMeasure })
      return
    }

    if (!rangeClipboard) {
      showDocumentActionResult({
        tone: 'error',
        message: '먼저 음표·쉼표 범위를 복사해 주세요.'
      })
      return
    }

    const { command, pastedEventCount, pastedSelection, removedSlurCount, addedSlurCount, reconnectedSlurCount, reusedSlurCount,
      addedHairpinCount, reusedHairpinCount, reconnectedHairpinCount, addedOctaveShiftCount, reusedOctaveShiftCount } = buildFilteredRangePasteResult(
      score,
      selection,
      rangeClipboard,
      () => createInputId('event'),
      { eventTypes: selectionEventTypeFilter },
      { acrossDocuments: pasteAcrossDocuments }
    )

    if (!command) {
      showDocumentActionResult({
        tone: 'error',
        message: rangeClipboard.measureStartTicks
          ? crossbarPasteSelectionMessage
          : rangeClipboard.measureDurations
            ? '마디별 길이가 같은 연속 구간을 선택하거나 전체 필터에서 대상 첫 마디의 배경 또는 첫 음표·쉼표를 선택하세요.'
            : '복사한 범위와 길이가 같고 잇단음표가 있으면 묶음 전체가 들어 있는 범위를 선택해 주세요.'
      })
      return
    }

    if (!allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return

    const result = applyScoreCommand(score, command)
    setScore(result.score)
    setAutosaveRevision((revision) => revision + 1)
    setUndoStack((entries) => [
      ...entries,
      {
        command: result.undo,
        inputState: noteInputState,
        selection
      }
    ])
    setRedoStack([])
    setNoteInputState(undefined)

    if (pastedSelection) {
      setSelection(pastedSelection)
    } else {
      const firstEdit = command.type === 'score.batch' ? command.commands[0] : command
      if ((firstEdit?.type === 'voice-events.replace' || firstEdit?.type === 'voice-content.replace') && firstEdit.editedEventId) {
        const pastedLocation = locateEvent(result.score, firstEdit.editedEventId, firstEdit.target)
        setSelection({
          type: 'event',
          eventId: firstEdit.editedEventId,
          address: pastedLocation?.address ?? firstEdit.target
        })
      }
    }

    showDocumentActionResult({
      tone: 'neutral',
      message: [
        `${pastedEventCount ?? rangeClipboard.eventCount}개 이벤트를 붙여넣었습니다.`,
        removedSlurCount && `슬러 ${removedSlurCount}개를 제거했습니다.`,
        reconnectedSlurCount && `기존 슬러 ${reconnectedSlurCount}개의 연결을 유지했습니다.`,
        reusedSlurCount && `같은 슬러 ${reusedSlurCount}개를 재사용했습니다.`,
        addedSlurCount && `슬러 ${addedSlurCount}개를 추가했습니다.`,
        reconnectedHairpinCount && `기존 헤어핀 ${reconnectedHairpinCount}개의 연결을 유지했습니다.`,
        reusedHairpinCount && `같은 헤어핀 ${reusedHairpinCount}개를 재사용했습니다.`,
        addedHairpinCount && `헤어핀 ${addedHairpinCount}개를 추가했습니다.`,
        reusedOctaveShiftCount && `같은 옥타브선 ${reusedOctaveShiftCount}개를 재사용했습니다.`,
        addedOctaveShiftCount && `옥타브선 ${addedOctaveShiftCount}개를 추가했습니다.`
      ].filter(Boolean).join(' ')
    })
  }, [
    allowConfirmedInputForAction,
    executeCommand,
    activeMeasureTextRequest,
    markingPaste,
    markingPasteReason,
    isConcertReadOnly,
    measureMarkingClipboard,
    noteInputState,
    pendingPasteReason,
    rangeClipboard,
    pasteAcrossDocuments,
    rangePasteBlockedByNotation,
    rangePasteReason,
    score,
    selection,
    selectionEventTypeFilter,
    selectionObjectTypeFilter,
    showDocumentActionResult
  ])

  const insertMeasure = useCallback((
    measureId: string,
    placement: 'before' | 'after'
  ) => {
    if (!allowStructureChange()) return false
    const editBuilder =
      placement === 'before' ? buildInsertMeasureBefore : buildInsertMeasureAfter
    const edit = editBuilder(
      score,
      measureId,
      createInputId,
      noteInputState
    )

    if (edit && executeCommand(edit.command)) {
      setSelection(edit.selection)
      setNoteInputState(edit.inputState)
      setMode('select')
      setFileStatus({
        tone: 'neutral',
        message:
          placement === 'before'
            ? '선택한 마디 앞에 새 마디를 추가했습니다.'
            : '선택한 마디 뒤에 새 마디를 추가했습니다.'
      })
      return true
    }

    setFileStatus({ tone: 'error', message: '마디를 추가할 수 없습니다. 선택 위치와 보표별 마디 수를 확인해 주세요.' })
    return false
  }, [allowStructureChange, executeCommand, noteInputState, score])

  const addMeasure = useCallback(() => {
    if (!activeMeasureId) {
      return
    }

    insertMeasure(activeMeasureId, 'after')
  }, [activeMeasureId, insertMeasure])

  const removeMeasureById = useCallback((measureId: string) => {
    if (measureCount <= 1) {
      setFileStatus({
        tone: 'error',
        message: '마지막 남은 마디는 삭제할 수 없습니다.'
      })
      return
    }

    const timeEnd = timeEndInRemovedMeasure(score, measureId)
    if (timeEnd) {
      setFileStatus({ tone: 'error', message: `마디를 삭제할 수 없습니다. 헤어핀 끝점(${describeHairpinTimeEnd(score, timeEnd)})을 먼저 삭제해 주세요.` })
      return false
    }
    if (!allowStructureChange()) return false
    const edit = buildRemoveMeasure(score, measureId, noteInputState)

    if (edit && executeCommand(edit.command)) {
      setSelection(edit.selection)
      setNoteInputState(edit.inputState)
      setMode('select')
      setFileStatus({
        tone: 'neutral',
        message: '마디를 삭제했습니다.'
      })
      return true
    }

    setFileStatus({ tone: 'error', message: '마디를 삭제할 수 없습니다. 선택 위치와 보표별 마디 수를 확인해 주세요.' })
    return false
  }, [allowStructureChange, executeCommand, measureCount, noteInputState, score])

  const removeMeasure = useCallback(() => {
    if (!activeMeasureId) {
      setFileStatus({
        tone: 'error',
        message: '삭제할 마디를 선택해 주세요.'
      })
      return
    }

    removeMeasureById(activeMeasureId)
  }, [activeMeasureId, removeMeasureById])

  const updateMeasureById = useCallback(
    (
      measureId: string,
      update: (measure: Measure) => Measure,
      message: string
    ) => {
      for (const part of score.parts) {
        for (const staff of part.staves) {
          if (!staff.measures.some((measure) => measure.id === measureId)) {
            continue
          }

          if (
            executeCommand(buildStaffContentCommand(score.parts, {
                partId: part.id,
                staffId: staff.id
              }, staff.measures.map((measure) =>
                measure.id === measureId ? update(measure) : measure
              )))
          ) {
            setFileStatus({
              tone: 'neutral',
              message
            })
            return true
          }

          return false
        }
      }
      return false
    },
    [executeCommand, score.parts]
  )

  const applyVoltaRange = useCallback(
    (measureId: string, number: 1 | 2) => {
      const scope = resolveRepeatEditScope(score, measureId)
      if (!scope) return
      const edit = toggleMeasureVolta(scope.measures, scope.index, number)
      if (edit.kind !== 'change') {
        setFileStatus({
          tone: 'error',
          message: edit.kind === 'saved-passes'
            ? '회차 목록이 저장된 볼타입니다. 기존 볼타를 유지했습니다.'
            : '다른 볼타 괄호와 범위가 겹칩니다. 기존 볼타의 마디를 선택해 주세요.'
        })
        return
      }

      if (executeCommand(buildStaffContentCommand(score.parts, scope.location.address, edit.measures))) {
        setFileStatus({ tone: 'neutral', message: `${number}번 볼타 괄호를 갱신했습니다.` })
      }
    },
    [executeCommand, score]
  )

  const openMeasureContextMenu = useCallback((
    measureId: string,
    position: { x: number; y: number }
  ) => {
    if (isConcertReadOnly() || !allowScoreSelection()) return
    setMode('select')
    setNoteInputState(undefined)
    setPendingSlurAnchorEventId(undefined)
    setSelection(createMeasureSelection(score, measureId))
    setMeasureContextMenu({
      measureId,
      x: position.x,
      y: position.y
    })
  }, [allowScoreSelection, isConcertReadOnly, score])

  const closeMeasureContextMenu = useCallback(() => {
    setMeasureContextMenu(undefined)
  }, [])

  const applyMeasureContextAction = useCallback((action: MeasureContextAction) => {
    if (!measureContextMenu) {
      return
    }

    const { measureId } = measureContextMenu
    setMeasureContextMenu(undefined)

    if (action === 'insert-before') {
      insertMeasure(measureId, 'before')
    } else if (action === 'insert-after') {
      insertMeasure(measureId, 'after')
    } else if (action === 'remove') {
      removeMeasureById(measureId)
    } else if (action === 'clear-contents') {
      clearMeasureContents(measureId)
    } else if (action === 'toggle-repeat-start') {
      const scope = resolveRepeatEditScope(score, measureId)
      if (!scope) return
      updateMeasureById(
        scope.location.measure.id,
        (measure) => ({
          ...measure,
          repeat: normalizeRepeatMark({
            ...measure.repeat,
            start: measure.repeat?.start ? undefined : true
          })
        }),
        '도돌이표 시작을 갱신했습니다.'
      )
    } else if (action === 'toggle-repeat-end') {
      const scope = resolveRepeatEditScope(score, measureId)
      if (!scope) return
      updateMeasureById(
        scope.location.measure.id,
        (measure) => ({
          ...measure,
          repeat: normalizeRepeatMark({
            ...measure.repeat,
            end: measure.repeat?.end ? undefined : true,
            times: measure.repeat?.end ? undefined : measure.repeat?.times ?? 2
          })
        }),
        '도돌이표 끝을 갱신했습니다.'
      )
    } else {
      const number = action === 'toggle-volta-1' ? 1 : 2

      applyVoltaRange(measureId, number)
    }
  }, [
    applyVoltaRange,
    clearMeasureContents,
    insertMeasure,
    measureContextMenu,
    removeMeasureById,
    updateMeasureById,
    score
  ])

  const toggleLayoutBreak = useCallback((kind: 'system' | 'page') => {
    if (!layoutMeasureId || activeMeasureIndex <= 0) return
    const key = kind === 'system' ? 'systemBreakBeforeMeasureIds' : 'pageBreakBeforeMeasureIds'
    const current = activeLayout?.[key] ?? []
    const removing = current.some(matchesActiveLayoutBreak)
    const next = removing ? current.filter(id => !matchesActiveLayoutBreak(id)) : [...current, layoutMeasureId]
    if (scoreViewMode === 'part' && livePartViewPartId) {
      executeCommand({ type: 'part-layout.replace', partId: livePartViewPartId, value: {
        ...livePartLayout, partId: livePartViewPartId,
        layout: { ...livePartLayout?.layout, [key]: next }
      } })
    } else {
      executeCommand({ type: 'score-layout.update', layout: { ...score.layout, [key]: next.length ? next : undefined } })
    }
    const label = kind === 'system' ? '시스템' : '페이지'
    setFileStatus({ tone: 'neutral', message: removing ? `${label} 나누기를 해제했습니다.` : `선택한 마디 앞에 ${label} 나누기를 추가했습니다.` })
  }, [layoutMeasureId, activeMeasureIndex, activeLayout, scoreViewMode, livePartViewPartId, livePartLayout, score.layout, matchesActiveLayoutBreak, executeCommand])
  const toggleSystemBreak = useCallback(() => toggleLayoutBreak('system'), [toggleLayoutBreak])
  const togglePageBreak = useCallback(() => toggleLayoutBreak('page'), [toggleLayoutBreak])

  const updatePageSetup = useCallback(
    (patch: Partial<Required<ScorePageSetup>>) => {
      const nextPageSetup = normalizePrintPageSetup({
        ...pageSetup,
        ...patch
      })

      if (scoreViewMode === 'part' && livePartViewPartId) {
        if (samePageSetup(nextPageSetup, pageSetup)) return
        executeCommand({ type: 'part-layout.replace', partId: livePartViewPartId,
          value: { ...livePartLayout, partId: livePartViewPartId, layout: { ...livePartLayout?.layout, pageSetup: nextPageSetup } },
          pageSetupChange: { value: nextPageSetup }
        })
        setFileStatus({
          tone: 'neutral',
          message: `${livePartViewPart?.name ?? '선택 파트'} 파트보 PDF 페이지 설정을 갱신했습니다.`
        })
        return
      }

      const layout = {
        ...score.layout,
        pageSetup: nextPageSetup
      }

      if (
        executeCommand({
          type: 'score-layout.update',
          layout
        })
      ) {
        setFileStatus({
          tone: 'neutral',
          message: 'PDF 페이지 설정을 갱신했습니다.'
        })
      }
    },
    [
      executeCommand,
      livePartLayout,
      livePartViewPart?.name,
      livePartViewPartId,
      pageSetup,
      score.layout,
      scoreViewMode
    ]
  )

  const applyPageSetupPreset = useCallback(
    (presetId: string) => {
      const preset = pageSetupPresets.find(
        (candidate) => candidate.id === presetId
      )

      if (!preset) {
        return
      }

      updatePageSetup(preset.value)
    },
    [updatePageSetup]
  )

  const updateActiveRehearsalMark = useCallback(
    (value: string, annotationId?: string) => {
      if (!activeMeasureId) {
        return
      }

      const text = value.trim()
      if(!text&&activeMeasureTextRequest?.family==='rehearsalMarks'&&annotationId===activeMeasureTextRequest.id){
        deleteSelectedMeasureText();return
      }
      const currentMarks = score.rehearsalMarks ?? []
      const existingMark = currentMarks.find(
        (mark) => resolveVisibleGlobalTextMeasure(mark.measureId) === activeMeasureId &&
          (annotationId === undefined || mark.id === annotationId)
      )

      if (annotationId !== undefined && !existingMark) {
        setFileStatus({ tone: 'error', message: '선택한 표기가 현재 위치에 없습니다. 다시 선택해 주세요.' })
        return
      }

      if ((existingMark?.text ?? '') === text) {
        return
      }

      const otherMarks = currentMarks.filter(
        (mark) => mark.id !== existingMark?.id
      )
      const rehearsalMarks =
        text.length > 0
          ? existingMark
            ? currentMarks.map(mark => mark.id === existingMark.id ? { ...mark, text } : mark)
            : [...currentMarks, {
                id: `rehearsal-${crypto.randomUUID()}`,
                measureId: activeMeasureId,
                text
              }]
          : otherMarks

      executeCommand({
        type: 'score-rehearsal-marks.update',
        rehearsalMarks: rehearsalMarks.length > 0 ? rehearsalMarks : undefined
      })
    },
    [activeMeasureId, executeCommand, score.rehearsalMarks, resolveVisibleGlobalTextMeasure, activeMeasureTextRequest, deleteSelectedMeasureText]
  )

  const updateActiveStaffText = useCallback(
    (value: string, annotationId?: string) => {
      if (!activeMeasureId) {
        return
      }

      const text = value.trim()
      if(!text&&activeMeasureTextRequest?.family==='staffTexts'&&annotationId===activeMeasureTextRequest.id){
        deleteSelectedMeasureText();return
      }
      const currentTexts = score.staffTexts ?? []
      const existingText = currentTexts.find(
        (staffText) => staffText.measureId === activeMeasureId &&
          (annotationId === undefined || staffText.id === annotationId)
      )
      if (annotationId !== undefined && !existingText) {
        setFileStatus({ tone: 'error', message: '선택한 표기가 현재 위치에 없습니다. 다시 선택해 주세요.' })
        return
      }

      if ((existingText?.text ?? '') === text) {
        return
      }

      const otherTexts = currentTexts.filter(
        (staffText) => staffText.id !== existingText?.id
      )
      const staffTexts =
        text.length > 0
          ? existingText
            ? currentTexts.map(item => item.id === existingText.id ? { ...item, text } : item)
            : [...currentTexts, {
                id: `staff-text-${crypto.randomUUID()}`,
                measureId: activeMeasureId,
                text
              }]
          : otherTexts

      executeCommand({
        type: 'score-staff-texts.update',
        staffTexts: staffTexts.length > 0 ? staffTexts : undefined
      })
    },
    [activeMeasureId, executeCommand, score.staffTexts, activeMeasureTextRequest, deleteSelectedMeasureText]
  )

  const updateActiveSystemText = useCallback(
    (value: string, annotationId?: string) => {
      if (!activeMeasureId) {
        return
      }

      const text = value.trim()
      if(!text&&activeMeasureTextRequest?.family==='systemTexts'&&annotationId===activeMeasureTextRequest.id){
        deleteSelectedMeasureText();return
      }
      const currentTexts = score.systemTexts ?? []
      const existingText = currentTexts.find(
        (systemText) => resolveVisibleGlobalTextMeasure(systemText.measureId) === activeMeasureId &&
          (annotationId === undefined || systemText.id === annotationId)
      )
      if (annotationId !== undefined && !existingText) {
        setFileStatus({ tone: 'error', message: '선택한 표기가 현재 위치에 없습니다. 다시 선택해 주세요.' })
        return
      }

      if ((existingText?.text ?? '') === text) {
        return
      }

      const otherTexts = currentTexts.filter(
        (systemText) => systemText.id !== existingText?.id
      )
      const systemTexts =
        text.length > 0
          ? existingText
            ? currentTexts.map(item => item.id === existingText.id ? { ...item, text } : item)
            : [...currentTexts, {
                id: `system-text-${crypto.randomUUID()}`,
                measureId: activeMeasureId,
                text
              }]
          : otherTexts

      executeCommand({
        type: 'score-system-texts.update',
        systemTexts: systemTexts.length > 0 ? systemTexts : undefined
      })
      setFileStatus({
        tone: 'neutral',
        message: text.length > 0 ? '시스템 텍스트를 갱신했습니다.' : '시스템 텍스트를 삭제했습니다.'
      })
    },
    [activeMeasureId, executeCommand, score.systemTexts, resolveVisibleGlobalTextMeasure, activeMeasureTextRequest, deleteSelectedMeasureText]
  )

  const updateActiveExpressionText = useCallback(
    (value: string, annotationId?: string) => {
      const targetMeasureId = eventLocation?.measure.id ?? activeMeasureId
      const targetTick =
        eventLocation?.event.position.tick ?? selectedAnnotationTick ?? noteInputState?.tick ?? 0

      if (!targetMeasureId) {
        return
      }

      const text = value.trim()
      if(!text&&activeMeasureTextRequest?.family==='expressionTexts'&&annotationId===activeMeasureTextRequest.id){deleteSelectedMeasureText();return}
      const currentTexts = score.expressionTexts ?? []
      const existingText = currentTexts.find(
        (expressionText) =>
          expressionText.measureId === targetMeasureId &&
          expressionText.tick === targetTick &&
          (annotationId === undefined || expressionText.id === annotationId)
      )
      if (annotationId !== undefined && !existingText) {
        setFileStatus({ tone: 'error', message: '선택한 표기가 현재 위치에 없습니다. 다시 선택해 주세요.' })
        return
      }

      if ((existingText?.text ?? '') === text) {
        return
      }

      const otherTexts = currentTexts.filter(
        (expressionText) => expressionText.id !== existingText?.id
      )
      const expressionTexts =
        text.length > 0
          ? existingText
            ? currentTexts.map(item => item.id === existingText.id ? { ...item, text } : item)
            : [...currentTexts, {
                id: `expression-text-${crypto.randomUUID()}`,
                measureId: targetMeasureId,
                tick: targetTick,
                text
              }]
          : otherTexts

      executeCommand({
        type: 'score-expression-texts.update',
        expressionTexts: expressionTexts.length > 0 ? expressionTexts : undefined
      })
      setFileStatus({
        tone: 'neutral',
        message: text.length > 0 ? '표현 텍스트를 갱신했습니다.' : '표현 텍스트를 삭제했습니다.'
      })
    },
    [
      selectedAnnotationTick,
      activeMeasureId,
      eventLocation,
      executeCommand,
      noteInputState?.tick,
      score.expressionTexts, activeMeasureTextRequest, deleteSelectedMeasureText
    ]
  )

  const updateActiveDynamic = useCallback(
    (value: string, destinationMeasureId?: string) => {
      const measureId = destinationMeasureId ?? activeMeasureId
      if (!measureId || selection.type === 'range' || (destinationMeasureId && !locateMeasure(score, destinationMeasureId))) {
        return false
      }

      const dynamic = dynamicValues.find((candidate) => candidate === value)
      const currentDynamics = score.dynamics ?? []
      if (destinationMeasureId && !dynamic) return false
      // New dragging never consolidates stored duplicates implicitly. The
      // existing explicit whole-measure and individual editors stay unchanged.
      if (destinationMeasureId && currentDynamics.filter(mark => mark.measureId === measureId).length > 1) {
        setFileStatus({ tone: 'error', message: '셈여림이 여러 개 있는 마디는 끌어 바꾸지 않습니다. 속성에서 대상 값을 먼저 선택·정리하세요.' })
        return false
      }
      if(!destinationMeasureId && activeMeasureTextRequest?.family==='dynamics'){
        const matches=currentDynamics.filter(item=>item.id===activeMeasureTextRequest.id)
        const mark=matches.length===1?matches[0]:undefined
        if(!mark||mark.measureId!==activeMeasureId)return
        if(!dynamic){if(value==='')deleteSelectedMeasureText();return}
        if(mark.value===dynamic)return
        executeCommand({type:'score-dynamics.update',dynamics:currentDynamics.map(item=>item.id===mark.id?{...item,value:dynamic}:item)})
        setFileStatus({tone:'neutral',message:currentDynamics.find(item=>item.measureId===activeMeasureId)?.id===mark.id?'선택한 셈여림만 수정했습니다. 선택한 보표의 마디 전체에 적용합니다.':'선택한 원본 보관 셈여림만 수정했습니다. 표시·재생 중인 첫 번째 값은 유지합니다.'})
        return
      }
      const existingDynamic = currentDynamics.find(
        (mark) => mark.measureId === measureId
      )

      if ((existingDynamic?.value ?? '') === (dynamic ?? '')) {
        return true
      }

      const otherDynamics = currentDynamics.filter(
        (mark) => mark.measureId !== measureId
      )
      const dynamics = dynamic
        ? [
            ...otherDynamics,
            {
              id: existingDynamic?.id ?? `dynamic-${crypto.randomUUID()}`,
              measureId,
              value: dynamic
            }
          ]
        : otherDynamics

      return Boolean(executeCommand({
        type: 'score-dynamics.update',
        dynamics: dynamics.length > 0 ? dynamics : undefined
      }))
    },
    [activeMeasureTextRequest,deleteSelectedMeasureText,activeMeasureId, executeCommand, score, selection.type]
  )

  const changeClef = useCallback(
    (clefId: string, measureId = measureLocation?.measure.id) => {
      const preset = clefPresets.find((candidate) => candidate.id === clefId)
      const location = measureId ? locateMeasure(score, measureId) : undefined
      if (!preset || !location || activeSpanReference) return false
      if (location.measure.clef.sign === preset.value.sign && location.measure.clef.line === preset.value.line &&
        (location.measure.clef.octaveChange ?? 0) === 0) return false
      return updateMeasureById(location.measure.id, measure => ({...measure, clef: preset.value}), '선택한 마디의 음자리표를 바꿨습니다.')
    },
    [measureLocation, activeSpanReference, score, updateMeasureById]
  )

  const updateActiveRepeat = useCallback(
    (repeat: Measure['repeat']) => {
      if (!measureLocation || !activeRepeatScope) return
      updateMeasureById(activeRepeatScope.location.measure.id,
        measure => ({ ...measure, repeat }),
        repeat ? '도돌이표를 갱신했습니다.' : '도돌이표를 해제했습니다.')
    },
    [measureLocation, activeRepeatScope, updateMeasureById]
  )

  const toggleRepeatStart = useCallback(() => {
    const current = activeRepeatScope?.location.measure.repeat
    updateActiveRepeat({
      ...current,
      start: current?.start ? undefined : true
    })
  }, [activeRepeatScope?.location.measure.repeat, updateActiveRepeat])

  const toggleRepeatEnd = useCallback(() => {
    const current = activeRepeatScope?.location.measure.repeat
    updateActiveRepeat({
      ...current,
      end: current?.end ? undefined : true,
      times: current?.end ? undefined : current?.times ?? 2
    })
  }, [activeRepeatScope?.location.measure.repeat, updateActiveRepeat])

  const changeRepeatTimes = useCallback(
    (times: number) => {
      const current = activeRepeatScope?.location.measure.repeat
      const repeatTimes = Number.isNaN(times)
        ? current?.times ?? 2
        : Math.max(2, Math.min(8, Math.round(times)))

      updateActiveRepeat({
        ...current,
        end: true,
        times: repeatTimes
      })
    },
    [activeRepeatScope?.location.measure.repeat, updateActiveRepeat]
  )

  const toggleArticulation = useCallback(
    (articulation: Articulation, location = selectedEventLocation, addOnly = false) => {
      if (!location || location.event.type !== 'note') return false
      if (!allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return false
      const currentArticulations = new Set(location.event.articulations ?? [])
      const label = articulationTermOptions.find(option => option.value === articulation)?.label ?? '표현 기호'
      if (addOnly && currentArticulations.has(articulation)) {
        showDocumentActionResult({tone:'neutral',message:`놓은 음표에 ${label}가 이미 있습니다. 악보는 변경하지 않았습니다.`})
        return true
      }
      if (currentArticulations.has(articulation)) currentArticulations.delete(articulation)
      else currentArticulations.add(articulation)
      const articulations = Array.from(currentArticulations)
      const changed = executeCommand({
        type: 'voice-event.replace', target: location.address, eventId: location.event.id,
        event: {...location.event, articulations: articulations.length > 0 ? articulations : undefined}
      })
      if (changed && addOnly) showDocumentActionResult({tone:'neutral',message:`놓은 음표에 ${label}를 추가했습니다.`})
      return changed
    },
    [selectedEventLocation, allowConfirmedInputForAction, executeCommand, showDocumentActionResult]
  )

  const replaceSelectedNote = useCallback(
    (
      update: (note: Note) => Note,
      message: string,
      location = selectedEventLocation,
      reportResult: (result: Pick<StudioFileStatus, 'tone' | 'message'>) => void = setFileStatus
    ) => {
      if (!location || location.event.type !== 'note') {
        reportResult({
          tone: 'error',
          message: '음표를 선택해 주세요.'
        })
        return false
      }

      const next = update(location.event)
      // Duplicate chord members return the original note. Do not add an empty
      // undo command or make a clean document dirty when no edit occurred.
      if (next === location.event) return false
      const editsChordPitches = next.pitch !== location.event.pitch || next.pitches !== location.event.pitches
      const command = editsChordPitches
        ? buildChordPitchEditCommand(score, location, next)
        : { type: 'voice-event.replace' as const, target: location.address,
          eventId: location.event.id, event: next }
      if (!command) {
        reportResult({ tone: 'error', message: '선택한 화음의 구성음을 바꿀 수 없습니다. 음높이 범위와 마디 구성을 확인해 주세요.' })
        return false
      }
      if (editsChordPitches && !allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return false
      if (executeCommand(command)) {
        const showResult = editsChordPitches ? showDocumentActionResult : reportResult
        showResult({
          tone: 'neutral',
          message
        })
        return true
      }

      return false
    },
    [allowConfirmedInputForAction, executeCommand, score, selectedEventLocation, showDocumentActionResult]
  )

  const addChordTone = useCallback(
    (stepsAbove: 2 | 4) => {
      replaceSelectedNote((note) => {
        const pitches = normalizeChordPitches(note)
        const pitch = transposeChordPitch(note.pitch, stepsAbove)

        if (pitches.some((candidate) => samePitch(candidate, pitch))) {
          return note
        }

        return {
          ...note,
          pitches: [...pitches, pitch].sort(comparePitch)
        }
      }, '화음 구성음을 추가했습니다.')
    },
    [replaceSelectedNote]
  )

  const addChordPitchStep = useCallback(
    (step: PitchStep) => {
      replaceSelectedNote((note) => {
        const pitches = normalizeChordPitches(note)
        const pitch: Pitch = {
          step,
          octave: note.pitch.octave
        }

        if (pitches.some((candidate) => samePitch(candidate, pitch))) {
          return note
        }

        return {
          ...note,
          pitches: [...pitches, pitch].sort(comparePitch)
        }
      }, '화음 구성음을 추가했습니다.')
    },
    [replaceSelectedNote]
  )

  const removeChordTone = useCallback(
    (pitchLabel: string) => {
      replaceSelectedNote((note) => {
        const pitches = normalizeChordPitches(note)
        const nextPitches = pitches.filter(
          (pitch) => pitchToLabel(pitch) !== pitchLabel
        )
        const [primaryPitch] = nextPitches.length > 0 ? nextPitches : [note.pitch]

        return {
          ...note,
          pitch: primaryPitch,
          pitches: nextPitches.length > 1 ? nextPitches : undefined
        }
      }, '화음 구성음을 제거했습니다.')
    },
    [replaceSelectedNote]
  )

  const selectedTremoloVoice = selectedEventLocation?.measure.voices.find(voice => voice.id === selectedEventLocation.address.voiceId)
  const toggleTremoloMarks = useCallback(
    (marks: 0 | 1 | 2 | 3) => {
      if (selectedEventLocation?.event.type === 'note' && !allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return
      if (selectedTremoloPair && selectedTremoloVoice && selectedEventLocation) {
        if (marks === selectedTremoloPair.marks) return
        const pairs = (selectedTremoloVoice.tremoloPairs ?? []).flatMap(pair =>
          pair !== selectedTremoloPair ? [pair] : marks === 0 ? [] : [{ ...pair, marks }])
        if (executeCommand({ type: 'voice-tremolos.replace', target: selectedEventLocation.address, tremoloPairs: pairs })) {
          showDocumentActionResult({ tone: 'neutral', message: marks ? '교대 트레몰로의 획을 변경했습니다.' : '교대 트레몰로를 해제했습니다.' })
        }
        return
      }
      replaceSelectedNote(
        (note) => ({
          ...note,
          tremolo: marks === 0 ? undefined : { type: 'single', marks }
        }),
        marks === 0 ? '트레몰로를 해제했습니다.' : '트레몰로를 추가했습니다.',
        selectedEventLocation, showDocumentActionResult
      )
    },
    [allowConfirmedInputForAction, executeCommand, replaceSelectedNote, selectedEventLocation, selectedTremoloPair, selectedTremoloVoice, showDocumentActionResult]
  )

  const toggleOrnament = useCallback(
    (ornament: Ornament, location = selectedEventLocation, addOnly = false) => {
      if (location?.event.type === 'note' && !allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return false
      if (findAlternatingTremoloAt(location)) {
        showDocumentActionResult({ tone: 'neutral', message: tremoloMarkConflict })
        return false
      }
      if (addOnly && location?.event.type === 'note' && location.event.ornaments?.includes(ornament)) {
        const label = studioOrnamentOptions.find(option => option.value === ornament)?.label ?? '장식음'
        showDocumentActionResult({tone:'neutral',message:`놓은 음표에 ${label}가 이미 있습니다. 악보는 변경하지 않았습니다.`})
        return true
      }
      return replaceSelectedNote((note) => {
        const ornaments = new Set(note.ornaments ?? [])
        if (ornaments.has(ornament)) ornaments.delete(ornament)
        else ornaments.add(ornament)
        const nextOrnaments = Array.from(ornaments)
        return { ...note, ornaments: nextOrnaments.length > 0 ? nextOrnaments : undefined }
      }, addOnly ? '놓은 음표에 장식음을 추가했습니다.' : '장식음을 갱신했습니다.', location, showDocumentActionResult)
    },
    [allowConfirmedInputForAction, replaceSelectedNote, selectedEventLocation, showDocumentActionResult]
  )

  const voiceMovePlans = useMemo(() => voiceNumbers.map(number => {
    const result = buildEmptyVoiceMove(score,
      !noteInputState && !activeSpanReference && !activeMeasureTextRequest && selection.type === 'event' ? eventLocation : undefined,
      `voice-${number}`, () => `voice-move-rest-${crypto.randomUUID()}`)
    return { value: `voice-${number}`, label: `${number}성부`, ...result,
      reason: noteInputState ? '음표 입력을 마친 뒤 선택한 음표를 옮기세요.' : result.reason }
  }), [score, selection, eventLocation, noteInputState, activeSpanReference, activeMeasureTextRequest])
  const moveSelectedNoteToVoice = useCallback((voiceId: string) => {
    if (!allowConfirmedInputForAction(draftActionMessage('음표를 옮기세요.'))) return
    const plan = voiceMovePlans.find(plan => plan.value === voiceId)
    if (!plan || plan.reason || !plan.selection || !executeCommand(plan.command)) return
    setSelection(plan.selection)
    setMeasureContextMenu(undefined)
    showDocumentActionResult({ tone: 'neutral', message: `선택 음표를 ${plan.label}로 옮겼습니다. 원래 자리는 같은 음가의 쉼표이며 다른 음표는 유지됩니다.` })
    const origin = document.activeElement, generation = documentGeneration.current
    const request = ++workspaceFocusRequest.current, intent = workspaceViewportIntent.current
    requestAnimationFrame(() => {
      if (generation !== documentGeneration.current || request !== workspaceFocusRequest.current || intent !== workspaceViewportIntent.current || !document.hasFocus()) return
      if (document.activeElement !== origin && document.activeElement !== document.body) return
      focusScoreLatest.current()
    })
  }, [allowConfirmedInputForAction, voiceMovePlans, executeCommand, showDocumentActionResult])

  const graceConversion = useMemo(() => buildGraceConversion(score,
    !noteInputState && !activeSpanReference && selection.type === 'event' ? eventLocation : undefined,
    () => `grace-rest-${crypto.randomUUID()}`), [score, selection, eventLocation, noteInputState, activeSpanReference])
  const convertSelectedGrace = useCallback(() => {
    if (graceConversion.command && !allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return
    if (executeCommand(graceConversion.command) && graceConversion.hostId) {
      setSelection({ type: 'event', eventId: graceConversion.hostId, address: eventLocation?.address })
      showDocumentActionResult({ tone: 'neutral', message: '선택 음표를 다음 음표의 꾸밈음으로 바꿨습니다. 뒤 음표를 앞당기고 마디 끝을 쉼표로 채웠습니다.' })
    } else showDocumentActionResult({ tone: 'neutral', message: graceConversion.reason ?? '변환할 음표를 선택하세요.' })
  }, [allowConfirmedInputForAction, executeCommand, graceConversion, eventLocation, showDocumentActionResult])

  const toggleGraceNote = useCallback(() => {
    if (selectedTremoloPair) {
      showDocumentActionResult({ tone: 'neutral', message: '교대 트레몰로를 먼저 해제한 뒤 꾸밈음을 붙여 주세요.' })
      return
    }
    if (selectedEventLocation?.event.type === 'note' && !allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return
    replaceSelectedNote((note) => {
      const graceNotes = note.graceNotes ?? []

      return {
        ...note,
        graceNotes:
          graceNotes.length > 0
            ? undefined
            : [
                {
                  pitch: transposeChordPitch(note.pitch, -1),
                  slash: true
                }
              ]
      }
    }, selectedEventLocation?.event.type === 'note' && selectedEventLocation.event.graceNotes?.length
      ? '꾸밈음을 제거했습니다.'
      : '꾸밈음을 추가했습니다.', selectedEventLocation, showDocumentActionResult)
  }, [allowConfirmedInputForAction, replaceSelectedNote, selectedEventLocation, selectedTremoloPair, showDocumentActionResult])

  const updateLyric = useCallback(
    (
      text: string,
      options?: {
        syllabic?: 'single' | 'begin' | 'middle' | 'end'
        extend?: boolean
        moveNext?: boolean
      }
    ) => {
      if (selectedEventLocation?.event.type !== 'note') {
        showDocumentActionResult({ tone: 'error', message: '음표를 선택해 주세요.' })
        return
      }
      if (selectedEventLocation?.event.type === 'note' && hasAmbiguousLyricVerses(selectedEventLocation.event.lyrics)) {
        showDocumentActionResult({ tone: 'error', message: ambiguousLyricMessage })
        return
      }
      const trimmedText = text.trim()
      const existingLyric =
        selectedEventLocation?.event.type === 'note'
          ? selectedEventLocation.event.lyrics?.find(
              (lyric) => (lyric.number ?? 1) === activeLyricVerse
            )
          : undefined
      const nextSyllabic = options?.syllabic ?? 'single'
      const nextExtend = options?.extend || undefined
      const lyricChanged =
        trimmedText.length > 0
          ? existingLyric?.text !== trimmedText ||
            (existingLyric.syllabic ?? 'single') !== nextSyllabic ||
            (existingLyric.extend || undefined) !== nextExtend
          : Boolean(existingLyric)

      if (lyricChanged) {
        replaceSelectedNote((note) => {
          const otherLyrics = (note.lyrics ?? []).filter(
            (lyric) => (lyric.number ?? 1) !== activeLyricVerse
          )
          const lyrics =
            trimmedText.length > 0
              ? sortLyricsByNumber([
                  ...otherLyrics,
                  {
                    number: activeLyricVerse,
                    syllabic: nextSyllabic,
                    text: trimmedText,
                    extend: nextExtend
                  }
                ])
              : otherLyrics

          return {
            ...note,
            lyrics: lyrics.length > 0 ? lyrics : undefined
          }
        }, trimmedText ? '가사를 갱신했습니다.' : '가사를 삭제했습니다.', selectedEventLocation, showDocumentActionResult)
      }

      if (options?.moveNext && selectedEventLocation) {
        const eventId = getAdjacentNoteEventId(
          score,
          selectedEventLocation.event.id,
          1,
          selectedEventLocation.address
        )

        if (eventId) {
          setSelection(createEventSelection(score, eventId))
        }
      }
    },
    [activeLyricVerse, selectedEventLocation, replaceSelectedNote, score, showDocumentActionResult]
  )

  const updateHarmonyText = useCallback(
    (value: string, annotationId?: string) => {
      const text = value.trim()
      const targetMeasureId = eventLocation?.measure.id ?? activeMeasureId
      const targetTick =
        eventLocation?.event.position.tick ?? selectedAnnotationTick ?? noteInputState?.tick ?? 0

      if (!targetMeasureId) {
        return
      }

      if(!text&&activeMeasureTextRequest?.family==='harmonies'&&annotationId===activeMeasureTextRequest.id){deleteSelectedMeasureText();return}
      const currentHarmonies = score.harmonies ?? []
      const existingHarmony = currentHarmonies.find(
        (harmony) =>
          harmony.measureId === targetMeasureId && harmony.tick === targetTick &&
          (annotationId === undefined || harmony.id === annotationId)
      )
      if (annotationId !== undefined && !existingHarmony) {
        showDocumentActionResult({ tone: 'error', message: '선택한 표기가 현재 위치에 없습니다. 다시 선택해 주세요.' })
        return
      }
      const otherHarmonies = currentHarmonies.filter(
        (harmony) => harmony.id !== existingHarmony?.id
      )
      const parsedHarmony = text.length > 0 ? parseHarmonyText(text) : undefined

      if (text.length > 0 && !parsedHarmony) {
        showDocumentActionResult({
          tone: 'error',
          message: '지원하는 코드 심벌 형식으로 입력해 주세요. 예: C, Cm, C7, C/G'
        })
        return
      }

      const harmonies =
        parsedHarmony
          ? existingHarmony
            ? currentHarmonies.map(item => item.id === existingHarmony.id ? {
                id: existingHarmony.id, measureId: targetMeasureId, tick: targetTick, ...parsedHarmony
              } : item)
            : [...currentHarmonies, {
                id: `harmony-${crypto.randomUUID()}`,
                measureId: targetMeasureId,
                tick: targetTick,
                ...parsedHarmony
              }]
          : otherHarmonies

      executeCommand({
        type: 'score-harmonies.update',
        harmonies: harmonies.length > 0 ? harmonies : undefined
      })
      showDocumentActionResult({
        tone: 'neutral',
        message: parsedHarmony ? '코드 심벌을 갱신했습니다.' : '코드 심벌을 삭제했습니다.'
      })
    },
    [activeMeasureTextRequest, deleteSelectedMeasureText, selectedAnnotationTick, activeMeasureId, eventLocation, executeCommand, noteInputState?.tick, score.harmonies, showDocumentActionResult]
  )

  const updateTempoEvent = useCallback(
    (tempo: TempoEvent | undefined) => {
      const targetMeasureId = tempoTargetMeasureId
      const targetTick = tempoTargetTick

      if (!targetMeasureId) {
        return
      }

      const currentTempoEvents = score.tempoEvents ?? []
      const existingTempoEvent = activeTempoEvent
      const otherTempoEvents = currentTempoEvents.filter(
        (event) => event.id !== existingTempoEvent?.id
      )
      const tempoEvents = tempo
        ? [
            ...otherTempoEvents,
            {
              ...tempo,
              id: existingTempoEvent?.id ?? `tempo-${crypto.randomUUID()}`,
              measureId: existingTempoEvent?.measureId ?? targetMeasureId,
              tick: targetTick
            }
          ]
        : otherTempoEvents

      executeCommand({
        type: 'score-tempo-events.update',
        tempoEvents: tempoEvents.length > 0 ? tempoEvents : undefined
      })
      showDocumentActionResult({
        tone: 'neutral',
        message: tempo ? '위치별 빠르기를 갱신했습니다.' : '위치별 빠르기를 삭제했습니다.'
      })
    },
    [tempoTargetMeasureId, tempoTargetTick, executeCommand, score.tempoEvents, activeTempoEvent, showDocumentActionResult]
  )

  const applyPauseMark = useCallback(
    (value: PalettePause, location = selectedEventLocation, addOnly = false) => {
      if (!location) return false
      if (!allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return false
      if (value === 'fermata' && findAlternatingTremoloAt(location)) {
        showDocumentActionResult({ tone: 'neutral', message: tremoloMarkConflict })
        return false
      }
      const label = palettePauseOptions.find(option => option.value === value)!.label
      const exists = value === 'fermata' ? location.event.fermata : location.event.breathMark === value
      if (addOnly && exists) {
        showDocumentActionResult({tone:'neutral',message:`놓은 음표·쉼표에 ${label}가 이미 있습니다. 악보는 변경하지 않았습니다.`})
        return true
      }
      const changed = executeCommand({
        type: 'voice-event.replace', target: location.address, eventId: location.event.id,
        event: value === 'fermata'
          ? {...location.event, fermata: exists ? undefined : true}
          : {...location.event, breathMark: exists ? undefined : value}
      })
      if (changed && addOnly) showDocumentActionResult({tone:'neutral',message:`놓은 음표·쉼표에 ${label}를 적용했습니다.`})
      return changed
    },
    [selectedEventLocation, allowConfirmedInputForAction, executeCommand, showDocumentActionResult]
  )
  // Keep the zero/one-argument click contracts: a React MouseEvent is never a target address.
  const toggleFermata = useCallback(() => { applyPauseMark('fermata') }, [applyPauseMark])
  const toggleBreathMark = useCallback((value: BreathMark) => { applyPauseMark(value) }, [applyPauseMark])

  const toggleHairpin = useCallback(
    (type: HairpinType) => {
      if (selection.type !== 'range' || selection.eventIds.length < 2) {
        showDocumentActionResult({
          tone: 'error',
          message: '헤어핀을 넣을 음표 또는 쉼표 범위를 선택해 주세요.'
        })
        return
      }

      const startEventId = selection.eventIds[0]
      const endEventId = selection.eventIds[selection.eventIds.length - 1]
      const startLocation = locateEvent(score, startEventId)
      const endLocation = locateEvent(score, endEventId)

      if (
        !startLocation ||
        !endLocation ||
        startLocation.address.partId !== endLocation.address.partId ||
        startLocation.address.staffId !== endLocation.address.staffId
      ) {
        showDocumentActionResult({
          tone: 'error',
          message: '헤어핀은 같은 보표의 음표 또는 쉼표 범위에 넣을 수 있습니다.'
        })
        return
      }

      if (!allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return

      const currentHairpins = score.hairpins ?? []
      const matchingHairpin = currentHairpins.find(
        (hairpin) =>
          hairpin.startEventId === startEventId &&
          hairpin.endEventId === endEventId
      )
      const otherHairpins = currentHairpins.filter(
        (hairpin) => hairpin.id !== matchingHairpin?.id
      )
      const hairpins =
        matchingHairpin?.type === type
          ? otherHairpins
          : [
              ...otherHairpins,
              {
                ...(matchingHairpin ?? {
                  id: `hairpin-${crypto.randomUUID()}`,
                  startEventId,
                  endEventId
                }),
                type
              }
            ]

      executeCommand({
        type: 'score-hairpins.update',
        hairpins: hairpins.length > 0 ? hairpins : undefined
      })
      showDocumentActionResult({
        tone: 'neutral',
        message:
          matchingHairpin?.type === type
            ? '헤어핀을 해제했습니다.'
            : type === 'crescendo'
              ? '크레셴도 헤어핀을 추가했습니다.'
              : '디미누엔도 헤어핀을 추가했습니다.'
      })
    },
    [allowConfirmedInputForAction, executeCommand, score, selection, showDocumentActionResult]
  )

  const toggleSlur = useCallback(() => {
    if (!allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return

    const toggleSlurBetween = (startEventId: string, endEventId: string) => {
      const startLocation = locateEvent(score, startEventId)
      const endLocation = locateEvent(score, endEventId)

      if (
        !startLocation ||
        !endLocation ||
        startLocation.event.type !== 'note' ||
        endLocation.event.type !== 'note'
      ) {
        showDocumentActionResult({
          tone: 'error',
          message: '슬러는 음표에서 시작하고 음표에서 끝나야 합니다.'
        })
        return false
      }

      const currentSlurs = score.slurs ?? []
      const matchingSlur = currentSlurs.find(
        (slur) =>
          slur.startEventId === startEventId && slur.endEventId === endEventId
      )
      const slurs = matchingSlur
        ? currentSlurs.filter((slur) => slur.id !== matchingSlur.id)
        : [
            ...currentSlurs,
            {
              id: `slur-${crypto.randomUUID()}`,
              startEventId,
              endEventId
            }
          ]

      executeCommand({
        type: 'score-slurs.update',
        slurs: slurs.length > 0 ? slurs : undefined
      })
      showDocumentActionResult({
        tone: 'neutral',
        message: matchingSlur ? '슬러를 해제했습니다.' : '슬러를 추가했습니다.'
      })
      return true
    }

    if (selection.type === 'event') {
      const currentLocation = locateEvent(
        score,
        selection.eventId,
        selection.address
      )

      if (!currentLocation || currentLocation.event.type !== 'note') {
        showDocumentActionResult({
          tone: 'error',
          message: '슬러는 음표에서 시작해야 합니다.'
        })
        return
      }

      if (!pendingSlurAnchorEventId) {
        setPendingSlurAnchorEventId(selection.eventId)
        showDocumentActionResult({
          tone: 'neutral',
          message: '슬러 시작점을 선택했습니다. ←/→로 끝 음표를 고르고 S로 확정하세요.'
        })
        return
      }

      if (pendingSlurAnchorEventId === selection.eventId) {
        showDocumentActionResult({
          tone: 'neutral',
          message: '끝 음표로 이동한 뒤 S로 슬러를 확정하세요.'
        })
        return
      }

      const rangeSelection = createRangeSelection(
        score,
        pendingSlurAnchorEventId,
        selection.eventId,
        selection.address
      )

      if (!rangeSelection || rangeSelection.type !== 'range') {
        setPendingSlurAnchorEventId(undefined)
        showDocumentActionResult({
          tone: 'error',
          message: '같은 성부의 음표 범위에만 슬러를 넣을 수 있습니다.'
        })
        return
      }

      const startEventId = rangeSelection.eventIds[0]
      const endEventId = rangeSelection.eventIds[rangeSelection.eventIds.length - 1]

      if (toggleSlurBetween(startEventId, endEventId)) {
        setSelection(rangeSelection)
      }
      setPendingSlurAnchorEventId(undefined)
      return
    }

    if (selection.type !== 'range' || selection.eventIds.length < 2) {
      showDocumentActionResult({
        tone: 'error',
        message: '슬러로 묶을 음표 범위를 선택해 주세요.'
      })
      return
    }

    const startEventId = selection.eventIds[0]
    const endEventId = selection.eventIds[selection.eventIds.length - 1]

    setPendingSlurAnchorEventId(undefined)
    toggleSlurBetween(startEventId, endEventId)
  }, [allowConfirmedInputForAction, executeCommand, pendingSlurAnchorEventId, score, selection, showDocumentActionResult])

  const toggleOctaveShift = useCallback(
    (type: OctaveShiftType) => {
      if (selection.type !== 'range' || selection.eventIds.length < 2) {
        showDocumentActionResult({
          tone: 'error',
          message: '옥타브 표시를 넣을 음표 범위를 선택해 주세요.'
        })
        return
      }

      const startEventId = selection.eventIds[0]
      const endEventId = selection.eventIds[selection.eventIds.length - 1]
      const startLocation = locateEvent(score, startEventId)
      const endLocation = locateEvent(score, endEventId)

      if (
        !startLocation ||
        !endLocation ||
        startLocation.event.type !== 'note' ||
        endLocation.event.type !== 'note'
      ) {
        showDocumentActionResult({
          tone: 'error',
          message: '옥타브 표시는 음표에서 시작하고 음표에서 끝나야 합니다.'
        })
        return
      }

      if (!allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return

      const currentOctaveShifts = score.octaveShifts ?? []
      const matchingShift = currentOctaveShifts.find(
        (shift) =>
          shift.startEventId === startEventId &&
          shift.endEventId === endEventId &&
          shift.type === type
      )
      const octaveShifts = matchingShift
        ? currentOctaveShifts.filter((shift) => shift.id !== matchingShift.id)
        : [
            ...currentOctaveShifts.filter(
              (shift) =>
                !(
                  shift.startEventId === startEventId &&
                  shift.endEventId === endEventId
                )
            ),
            {
              id: `octave-${crypto.randomUUID()}`,
              startEventId,
              endEventId,
              type
            }
          ]

      executeCommand({
        type: 'score-octave-shifts.update',
        octaveShifts: octaveShifts.length > 0 ? octaveShifts : undefined
      })
      showDocumentActionResult({
        tone: 'neutral',
        message: matchingShift ? '옥타브 표시를 해제했습니다.' : '옥타브 표시를 추가했습니다.'
      })
    },
    [allowConfirmedInputForAction, executeCommand, score, selection, showDocumentActionResult]
  )

  const moveSelection = useCallback(
    (direction: -1 | 1, extendRange = false) => {
      if (!allowScoreSelection()) return
      if (noteInputState) {
        const eventId = getEventIdBeforeInputCursor(score, noteInputState)

        if (direction === -1 && eventId) {
          setMode('select')
          setNoteInputState(undefined)
          setSelection(createEventSelection(score, eventId))
        }

        return
      }

      const currentEventId = getSelectionFocusEventId(selection)

      if (!currentEventId) {
        return
      }

      const eventId = getAdjacentEventId(
        score,
        currentEventId,
        direction,
        selection.type === 'measure' ? undefined : selection.address
      )

      if (eventId) {
        setMode('select')
        setNoteInputState(undefined)

        if (extendRange) {
          const anchorEventId =
            selection.type === 'range' ? selection.anchorEventId : currentEventId
          const rangeSelection = createRangeSelection(
            score,
            anchorEventId,
            eventId,
            selection.type === 'measure' ? undefined : selection.address
          )

          setSelection(
            rangeSelection ?? createEventSelection(score, eventId)
          )
        } else {
          if (pendingSlurAnchorEventId) {
            const rangeSelection = createRangeSelection(
              score,
              pendingSlurAnchorEventId,
              eventId,
              selection.type === 'measure' ? undefined : selection.address
            )

            setSelection(
              rangeSelection ?? createEventSelection(score, eventId)
            )
            return
          }

          setSelection(createEventSelection(score, eventId))
        }
        return
      }

      if (direction === 1 && !extendRange) {
        const location = locateEvent(
          score,
          currentEventId,
          selection.type === 'measure' ? undefined : selection.address
        )
        const edit = location
          ? buildInsertMeasureAfter(
              score,
              location.address.measureId,
              createInputId
            )
          : undefined

        if (edit && executeCommand(edit.command)) {
          setMode('select')
          setNoteInputState(undefined)
          setSelection(edit.selection)
          setFileStatus({
            tone: 'neutral',
            message: '새 온쉼표 마디를 추가했습니다.'
          })
        }
      }
    },
    [allowScoreSelection, executeCommand, noteInputState, pendingSlurAnchorEventId, score, selection]
  )

  const moveSelectionByMeasure = useCallback(
    (direction: -1 | 1, extendRange: boolean) => {
      if (mode !== 'select' || noteInputState || pendingSlurAnchorEventId || activeMeasureTextRequest ||
        (selection.type !== 'event' && !extendRange)) return

      const eventId = getSelectionFocusEventId(selection)
      const location = eventId ? locateEvent(score, eventId, selection.address) : undefined
      const focus = selection.type === 'measure' ? locateMeasure(score, selection.measureId, selection.address) : location
      if (!focus) return
      const measures = findStaffMeasures(score, focus.address)
      const target = measures?.[measures.indexOf(focus.measure) + direction]
      if (!target || !allowScoreSelection()) return

      if (selection.type === 'measure' || (selection.type === 'range' && selection.wholeMeasureRange)) {
        const next = extendSelectionToMeasure(score, selection, target.id)
        if (next) selectAndReveal(next)
        return
      }

      if (!location) return
      const voice = target.voices.find(candidate => candidate.id === location.address.voiceId)
      if (!voice) return

      const [event] = sortVoiceEvents(voice.events)
      if (!event) return

      if (extendRange) {
        const anchor = selection.type === 'range'
          ? locateEvent(score, selection.anchorEventId, selection.address)
          : location
        if (!anchor) return
        // Returning to the starting bar collapses the range at the original beat.
        const focusId = target.id === anchor.address.measureId ? anchor.event.id : event.id
        const range = createRangeSelection(score, anchor.event.id, focusId, anchor.address)
        if (range) selectAndReveal(range)
      } else {
        selectAndReveal({ type: 'event', eventId: event.id, address: { ...location.address, measureId: target.id } })
      }
    },
    [activeMeasureTextRequest, allowScoreSelection, mode, noteInputState, pendingSlurAnchorEventId, score, selection, selectAndReveal]
  )

  const moveSelectionVertically = useCallback(
    (direction: -1 | 1): boolean => {
      if (noteInputState) {
        return false
      }

      const currentEventId = getSelectionFocusEventId(selection)

      if (!currentEventId) {
        return false
      }

      const target = resolveVerticalEventSelection(
        score,
        currentEventId,
        direction,
        selection.type === 'measure' ? undefined : selection.address
      )

      if (!target || (scoreViewMode === 'part' && target.address.partId !== livePartViewPartId)) {
        return false
      }

      setMode('select')
      setNoteInputState(undefined)
      setSelection(createEventSelection(score, target.eventId, target.address))
      return true
    },
    [noteInputState, score, selection, scoreViewMode, livePartViewPartId]
  )

  const moveToNextLyricNote = useCallback(() => {
    const currentEventId = getSelectionFocusEventId(selection)

    if (!currentEventId) {
      return
    }

    const eventId = getAdjacentNoteEventId(score, currentEventId, 1)

    if (eventId) {
      setMode('select')
      setNoteInputState(undefined)
      setSelection(createEventSelection(score, eventId))
      return
    }

    moveSelection(1)
  }, [moveSelection, score, selection])

  const moveActiveLyricVerse = useCallback(
    (direction: 1 | -1) => {
      const currentIndex = lyricVerseOptions.indexOf(
        activeLyricVerse as (typeof lyricVerseOptions)[number]
      )
      const safeCurrentIndex = currentIndex >= 0 ? currentIndex : 0
      const nextIndex = Math.min(
        lyricVerseOptions.length - 1,
        Math.max(0, safeCurrentIndex + direction)
      )
      const nextVerse = lyricVerseOptions[nextIndex]

      if (nextVerse === activeLyricVerse) {
        return
      }

      setActiveLyricVerse(nextVerse)
      showDocumentActionResult({
        tone: 'neutral',
        message: `${nextVerse}절 가사 입력으로 전환했습니다.`
      })
    },
    [activeLyricVerse, showDocumentActionResult]
  )

  const selectEvent = useCallback(
    (
      eventId: string,
      extendRange = false,
      address?: VoiceAddress,
      mark?: EventMarkReference
    ) => {
      if (!allowScoreSelection()) return
      setMode('select')
      setNoteInputState(undefined)
      setMeasureContextMenu(undefined)
      setToolbarCategory(current => current === 'notation' ? current : 'note')

      if (extendRange) {
        const anchorEventId =
          selection.type === 'range'
            ? selection.anchorEventId
            : getSelectionFocusEventId(selection)
        const rangeSelection = anchorEventId
          ? createRangeSelection(
              score,
              anchorEventId,
              eventId,
              address ??
                (selection.type === 'measure' ? undefined : selection.address)
            )
          : undefined

        setSelection(
          rangeSelection ?? createEventSelection(score, eventId, address)
        )
        return
      }

      const next = createEventSelection(score, eventId, address)
      setSelection(next)
      if (mark && next.type === 'event' && next.address) {
        setEventMarkSelection({
          reference: { ...mark, id: eventId, address: next.address },
          baseSelection: next,
          generation: documentGeneration.current,
          viewKey: spanViewKey
        })
      } else {
        setEventMarkSelection(undefined)
      }
    },
    [allowScoreSelection, score, selection, spanViewKey]
  )

  const selectEventMark = useCallback((mark: EventMarkReference) => {
    const { id, address } = mark
    if (mode !== 'select' || noteInputState || pendingSlurAnchorEventId || isConcertReadOnly()) return
    const location = locateEvent(score, id, address)
    if (location && hasEventMark(location.event, mark)) {
      selectEvent(id, false, address, mark)
    }
  }, [isConcertReadOnly, mode, noteInputState, pendingSlurAnchorEventId, score, selectEvent])

  const selectLyric = useCallback((eventId: string, verse: number) => {
    if (!allowScoreSelection()) return
    setLyricFocusRequest(request=>request+1)
    const activeVerse = lyricVerseOptions.includes(
      verse as (typeof lyricVerseOptions)[number]
    )
      ? verse
      : 1

    setMode('select')
    setNoteInputState(undefined)
    setMeasureContextMenu(undefined)
    setActiveLyricVerse(activeVerse)
    setToolbarCategory('lyrics')
    setSelection(createEventSelection(score, eventId))
  }, [allowScoreSelection, score])

  const selectEventRange = useCallback(
    (
      anchorEventId: string,
      focusEventId: string,
      address?: VoiceAddress
    ) => {
      const rangeSelection = createRangeSelection(
        score,
        anchorEventId,
        focusEventId,
        address ?? (selection.type === 'measure' ? undefined : selection.address)
      )

      if (rangeSelection) {
        if (!allowScoreSelection()) return
        setMode('select')
        setNoteInputState(undefined)
        setMeasureContextMenu(undefined)
        setSelection(rangeSelection)
      }
    },
    [allowScoreSelection, score, selection]
  )

  const selectMeasure = useCallback((measureId: string, extendRange = false) => {
    const nextSelection = extendRange
      ? extendSelectionToMeasure(score, selection, measureId)
      : createMeasureSelection(score, measureId)
    if (!nextSelection) {
      setFileStatus({ tone: 'neutral', message: '같은 보표·성부에서 이어진 마디 배경을 선택해 주세요.' })
      return
    }
    if (!allowScoreSelection()) return
    setMode('select')
    setNoteInputState(undefined)
    setPendingSlurAnchorEventId(undefined)
    setMeasureContextMenu(undefined)
    setSelection(nextSelection)
  }, [allowScoreSelection, score, selection])

  const selectMeasureText=useCallback((family:MeasureTextFamily,reference:{id:string;measureId:string;tick?:number;edit?:boolean},allowStoredDynamic=false)=>{
    const matches=globalTextPropertyScore[family]?.filter(mark=>mark.id===reference.id)??[]
    if(matches.length!==1)return
    const mark=matches[0]
    if(family==='dynamics'&&!allowStoredDynamic&&globalTextPropertyScore.dynamics?.find(item=>item.measureId===mark.measureId)?.id!==mark.id)return
    // Staff text has a concrete owner; global ordinal aliases must not rebind it.
    if(family==='staffTexts'||family==='expressionTexts'||family==='harmonies'||family==='dynamics'?(mark.measureId!==reference.measureId||resolveGlobalMeasure(mark.measureId)!==mark.measureId):resolveVisibleGlobalTextMeasure(mark.measureId)!==reference.measureId)return
    if((family==='expressionTexts'||family==='harmonies')&&(!('tick' in mark)||mark.tick!==reference.tick))return
    if(!allowScoreSelection())return
    const nextSelection=createMeasureSelection(score,reference.measureId)
    setMode('select');setNoteInputState(undefined);setPendingSlurAnchorEventId(undefined)
    setMeasureContextMenu(undefined);setSpanSelection(undefined);setSelection(nextSelection)
    setToolbarCategory('note');setDockVisibility(current=>({...current,properties:true}));setActiveDock('properties')
    setMeasureTextSelection({family,id:mark.id,focus:family==='harmonies'||family==='dynamics'?reference.edit!==false:undefined,sequence:++measureTextFocusSequence.current,baseSelection:nextSelection,
      returnSelection:activeMeasureTextRequest?.returnSelection??selection,
      generation:documentGeneration.current,viewKey:spanViewKey})
  },[allowScoreSelection,globalTextPropertyScore.rehearsalMarks,globalTextPropertyScore.systemTexts,globalTextPropertyScore.staffTexts,globalTextPropertyScore.expressionTexts,globalTextPropertyScore.harmonies,globalTextPropertyScore.dynamics,resolveVisibleGlobalTextMeasure,resolveGlobalMeasure,score,spanViewKey,activeMeasureTextRequest,selection])
  const selectRehearsalMark=useCallback((reference:{id:string;measureId:string})=>selectMeasureText('rehearsalMarks',reference),[selectMeasureText])
  const selectStaffText=useCallback((reference:{id:string;measureId:string})=>selectMeasureText('staffTexts',reference),[selectMeasureText])
  const selectDynamic=useCallback((reference:{id:string;measureId:string;edit?:boolean})=>selectMeasureText('dynamics',reference),[selectMeasureText])
  const selectHarmony=useCallback((reference:{id:string;measureId:string;tick:number;edit?:boolean})=>selectMeasureText('harmonies',reference),[selectMeasureText])
  const selectExpressionText=useCallback((reference:{id:string;measureId:string;tick:number})=>selectMeasureText('expressionTexts',reference),[selectMeasureText])
  const selectSystemText=useCallback((reference:{id:string;measureId:string})=>selectMeasureText('systemTexts',reference),[selectMeasureText])

  const moveNotationSelection = useCallback((direction: -1 | 1) => {
    if (mode !== 'select' || noteInputState || pendingSlurAnchorEventId || selection.type === 'range') return

    let current: NotationReference
    let address: VoiceAddress | undefined
    if (activeEventMark) {
      current = activeEventMark
      address = activeEventMark.address
    } else if (activeSpanReference) {
      if (!selectedSpanObject) return
      current = activeSpanReference
      address = locateEvent(score, selectedSpanObject.startEventId)?.address
    } else if (activeMeasureTextRequest) {
      const { family, id } = activeMeasureTextRequest
      if (family !== 'dynamics' && family !== 'harmonies') return
      current = { kind: family, id }
      address = measureLocation?.address
    } else if (selectedEventLocation) {
      current = { kind: 'event', id: selectedEventLocation.event.id }
      address = selectedEventLocation.address
    } else {
      return
    }
    if (!address || (scoreViewMode === 'part' && address.partId !== livePartViewPartId)) return

    const target = adjacentNotationTarget(globalTextPropertyScore, address, current, direction)
    if (!target) return
    if (target.kind === 'event') {
      selectEvent(target.id, false, target.address)
    } else if (target.kind === 'articulation' || target.kind === 'pause' || target.kind === 'ornament') {
      selectEventMark(target)
    } else if (target.kind === 'hairpin' || target.kind === 'slur') {
      selectSpan({ kind: target.kind, id: target.id })
    } else {
      selectMeasureText(target.kind, { id: target.id, measureId: target.address.measureId, tick: target.tick, edit: false })
    }
  }, [activeEventMark, activeMeasureTextRequest, activeSpanReference, globalTextPropertyScore, livePartViewPartId, measureLocation,
    mode, noteInputState, pendingSlurAnchorEventId, score, scoreViewMode, selectEventMark, selectEvent, selectMeasureText,
    selectedEventLocation, selectedSpanObject, selection.type, selectSpan])

  const openScore = useCallback(
    (
      nextScore: Score,
      message: string,
      options: AppOpenScoreOptions = {}
    ) => {
      const scoreViewState = resolveStoredMusicXmlViewState(
        nextScore,
        options.viewState
      )

      documentGeneration.current += 1
      menuScoreFocusOrigin.current = null
      nativeFile.current = undefined
      nativeEnvelope.current = undefined
      setScore(nextScore)
      setAutosaveRevision((revision) =>
        options.markDirty === false ? 0 : revision + 1
      )
      setUndoStack([])
      setRedoStack([])
      setMode('select')
      setNoteInputState(undefined)
      setPendingSlurAnchorEventId(undefined)
      pendingStartupRecovery.current = false
      setRecoverySnapshot(undefined)
      setMetadataEdit(undefined)
      setStartScreenVisible(false)
      setMusicXmlReport(undefined)
      setScoreViewMode(scoreViewState.mode)
      setSelectedScoreViewPartId(
        scoreViewState.mode === 'part' ? scoreViewState.partId : undefined
      )
      setPartPageSetupPreferences(options.partPageSetupPreferences ?? {})
      setSelection(createInitialSelection(nextScore,
        scoreViewState.mode === 'part' ? scoreViewState.partId : nextScore.parts[0]?.id))
      setFileStatus({
        tone: 'neutral',
        message
      })
    },
    []
  )

  const openNativeProject = useCallback(async (recent?: RecentMusicXmlFile) => {
    if ((nativeOpenInFlight.current && !recent) || !window.inC?.project ||
      !allowConfirmedInputForAction(draftActionMessage('악보를 열어 주세요.'))) return
    if (!shouldReplaceCurrentScore({ autosaveRevision }, window.confirm.bind(window))) return
    const generation = documentGeneration.current
    const intent = beginDocumentOpen('native')
    const initialContext = currentNativeContext.current
    try {
      const file = recent ? await window.inC.recentMusicXml.open({ filePath: recent.filePath }) : await window.inC.project.open()
      if (!file) return
      if (startupRecoveryRead.current) await startupRecoveryRead.current
      if (generation !== documentGeneration.current || intent !== documentOpenIntent.current) return
      if (!allowConfirmedInputForAction(draftActionMessage('악보를 열어 주세요.'))) return
      if ((currentNativeContext.current.score !== initialContext.score || currentNativeContext.current.partPageSetupPreferences !== initialContext.partPageSetupPreferences || currentNativeContext.current.autosaveRevision !== initialContext.autosaveRevision || currentNativeContext.current.partLayoutRevision !== initialContext.partLayoutRevision) && !window.confirm('파일 선택 중 편집한 내용을 버리고 프로젝트를 열까요?')) return
      const project = decodeNativeProject(file.contents)
      if (!confirmReplacingStartupRecovery()) return
      const preferences: PartPageSetupPreferences = Object.fromEntries(project.partLayouts
        .filter(part => part.layout.pageSetup)
        .map(part => [part.partId, normalizePrintPageSetup(part.layout.pageSetup)]))
      playback.stop()
      openScore(project.score, withNativeInputModeNotice(`${file.fileName}을 열었습니다.`, project), { markDirty: false, viewState: project.view, partPageSetupPreferences: preferences })
      nativeFile.current = { filePath: file.filePath, fileName: file.fileName, revision: file.revision }
      nativeEnvelope.current = project
      currentMusicXmlFileRef.current = undefined
      const openedGeneration = documentGeneration.current
      try {
        const files = await window.inC.recentMusicXml.add({ filePath: file.filePath, fileName: file.fileName, format: 'native' })
        if (openedGeneration === documentGeneration.current && intent === documentOpenIntent.current) setRecentMusicXmlFiles(files)
      } catch (error) {
        if (openedGeneration === documentGeneration.current && intent === documentOpenIntent.current) setFileStatus({
          tone: 'error', message: withNativeInputModeNotice('프로젝트를 열었지만 최근 목록을 갱신하지 못했습니다. 열린 악보는 사용할 수 있습니다. 기술 정보를 확인해 주세요.', project),
          details: { operation: '프로젝트 열기', message: getErrorMessage(error) }
        })
      }
    } catch (error) {
      if (generation === documentGeneration.current && intent === documentOpenIntent.current) {
        const message = getErrorMessage(error)
        const missing = recent && message.includes('최근 파일을 찾을 수 없습니다')
        if (missing) setMissingRecentFilePath(recent.filePath)
        showDocumentActionResult({
          tone: 'error',
          message: missing
            ? '최근 프로젝트 파일을 찾을 수 없습니다. 파일 위치를 확인하거나 목록에서 지워 주세요.'
            : describeNativeOpenFailure(error, message),
          details: { operation: '프로젝트 열기', message }
        })
      }
    } finally {
      // A superseded read cannot unlock a newer request started after the wizard.
      if (intent === documentOpenIntent.current) {
        nativeOpenInFlight.current = false
        setOpeningNative(false)
      }
    }
  }, [allowConfirmedInputForAction, autosaveRevision, openScore, playback, beginDocumentOpen, confirmReplacingStartupRecovery, showDocumentActionResult])

  const closeNativeBackups = useCallback(() => {
    backupRequest.current += 1
    setNativeBackupsOpen(false)
  }, [])

  useEffect(() => {
    if (nativeBackupsOpen) return
    const focus = backupDraftFocus.current
    backupDraftFocus.current = undefined
    if (!focus || focus.generation !== documentGeneration.current ||
      focus.request !== workspaceFocusRequest.current || focus.viewportIntent !== workspaceViewportIntent.current) return
    const pending = documentDrafts.findPending()
    if (pending?.input === focus.input && !pending.isComposing()) revealPendingDraft.current(pending)
  }, [documentDrafts, nativeBackupsOpen])

  const restoreNativeBackup = useCallback(async (id: string) => {
    const canRestore = () => {
      if (allowConfirmedInputForAction(draftActionMessage('백업을 복구해 주세요.'), pending => {
        // The modal restores its opener on unmount. Reveal the draft afterward.
        backupDraftFocus.current = {
          input: pending.input,
          generation: documentGeneration.current,
          request: workspaceFocusRequest.current,
          viewportIntent: workspaceViewportIntent.current
        }
      })) return true
      closeNativeBackups()
      return false
    }
    if (!canRestore()) return
    if (!shouldReplaceCurrentScore({ autosaveRevision }, window.confirm.bind(window))) return
    const request = ++backupRequest.current
    const generation = documentGeneration.current
    const intent = beginDocumentOpen()
    const context = currentNativeContext.current
    let file: { contents: string }
    try { file = await window.inC.project.readBackup(id) } catch (error) {
      if (request === backupRequest.current && generation === documentGeneration.current && intent === documentOpenIntent.current) throw error
      return
    }
    if (startupRecoveryRead.current) await startupRecoveryRead.current
    if (request !== backupRequest.current || generation !== documentGeneration.current || intent !== documentOpenIntent.current) return
    if (!canRestore()) return
    if ((context.score !== currentNativeContext.current.score || context.partPageSetupPreferences !== currentNativeContext.current.partPageSetupPreferences || context.autosaveRevision !== currentNativeContext.current.autosaveRevision) &&
      !window.confirm('복구 중 편집한 내용을 버리고 백업을 열까요?')) return
    const project = decodeNativeProject(file.contents)
    if (!confirmReplacingStartupRecovery()) return
    const preferences: PartPageSetupPreferences = Object.fromEntries(project.partLayouts
      .filter(part => part.layout.pageSetup).map(part => [part.partId, normalizePrintPageSetup(part.layout.pageSetup)]))
    playback.stop()
    openScore(project.score, withNativeInputModeNotice('백업을 복구했습니다. 새 프로젝트 파일로 저장해 주세요.', project), {
      viewState: project.view, partPageSetupPreferences: preferences
    })
    nativeEnvelope.current = project
    currentMusicXmlFileRef.current = undefined
    closeNativeBackups()
  }, [allowConfirmedInputForAction, autosaveRevision, playback, openScore, closeNativeBackups, beginDocumentOpen, confirmReplacingStartupRecovery])

  const saveNativeProject = useCallback(async (saveAs = false) => {
    const generation = documentGeneration.current
    if (activeFileSave.current?.generation === generation || !window.inC?.project) return
    if (!allowConfirmedDocumentInput()) return
    const writeRequest = ++fileWriteSequence.current
    // This explicit command supersedes default focus scheduled by its opener.
    const focusRequest = ++workspaceFocusRequest.current
    const viewportIntent = workspaceViewportIntent.current
    const previousStatus = currentFileStatus.current
    const owner = { generation, kind: 'project' as const, previousStatus }
    activeFileSave.current = owner
    setFileSave(owner)
    const saveTrigger = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null
    const context = currentNativeContext.current
    const clearDetachedRecovery = prepareDetachedRecoveryCleanup(generation, context)
    const sameDocument = () => generation === documentGeneration.current
    const sameSnapshot = () => sameDocument() && currentNativeContext.current.score === context.score && currentNativeContext.current.partPageSetupPreferences === context.partPageSetupPreferences && currentNativeContext.current.scoreViewMode === context.scoreViewMode && currentNativeContext.current.selectedScoreViewPartId === context.selectedScoreViewPartId && currentNativeContext.current.autosaveRevision === context.autosaveRevision && (context.scoreViewMode !== 'part' || currentNativeContext.current.livePartViewPartId === context.livePartViewPartId)
    let nativeSaveRequested = false
    let postWriteStep: 'recent' | 'recovery' | undefined
    let recentRegistration: StudioFileStatus['recentRegistration']
    let nativeSaveCancelled = false
    try {
      if (context.noteInputState?.tupletInput) throw new Error(`${tupletInputLabel(context.noteInputState?.tupletInput)} 입력을 완료하거나 취소한 뒤 저장해 주세요.`)
      const project = createNativeSnapshot(context.score, nativeEnvelope.current, context.partPageSetupPreferences, context.scoreViewMode, context.livePartViewPartId)
      const contents = encodeNativeProject(project)
      const source = nativeFile.current
      nativeSaveRequested = true
      const result = await window.inC.project.save({
        ...(!saveAs && source ? { filePath: source.filePath } : {}),
        ...(source?.revision !== undefined ? { expectedRevision: source.revision, revisionPath: source.filePath } : {}),
        suggestedName: `${toFileName(context.score.title)}.chromatics`, contents
      })
      nativeSaveCancelled = result === null
      if (!result) return

      if (!sameDocument()) {
        await Promise.all([
          clearDetachedRecovery(result, 'native'),
          !result.recent ? recentFilesAfterSave(result, 'native') : undefined
        ])
        return
      }

      nativeFile.current = result
      nativeEnvelope.current ??= project
      currentMusicXmlFileRef.current = undefined
      postWriteStep = 'recent'
      const files = await recentFilesAfterSave(result, 'native').catch(async (error: unknown) => {
        if (sameDocument()) {
          await verifySavedScoreFile(result, 'native')
          recentRegistration = recentRegistrationForSave(result, 'native')
        }
        throw error
      })
      if (!sameDocument()) {
        await clearDetachedRecovery(result, 'native')
        return
      }
      setRecentMusicXmlFiles(files)
      if (sameSnapshot()) {
        postWriteStep = 'recovery'
        await clearSavedRecovery(sameSnapshot, result, 'native')
        if (sameSnapshot()) {
          setAutosaveRevision(0)
          const containsNote = scoreHasNotes(context.score)
          if (firstSessionGeneration.current === generation && containsNote && !firstProjectSaved.current) {
            firstProjectSaved.current = true
            setFirstAchievement({ generation, score: context.score })
            try { localStorage.setItem('chromatics.studio-first-project.v1', 'saved') } catch { /* Keep the session result. */ }
          }
        }
        else await writeLatestDirtyRecovery()
      } else {
        await verifySavedScoreFile(result, 'native')
      }
      if (claimFileWriteFeedback(writeRequest, generation)) setFileStatus({ tone: 'neutral', message: describeDocumentWriteCompletion(sameSnapshot() ? `${result.fileName}에 저장했습니다.` : `${result.fileName}에 저장했습니다. 저장 중 변경사항은 아직 저장되지 않았습니다.`) })
    } catch (error) {
      // A write can succeed before recent-file/recovery cleanup fails. Describe
      // the workflow failure without claiming that no file reached the disk.
      if (claimFileWriteFeedback(writeRequest, generation)) {
        const diagnostic = getErrorMessage(error)
        setFileStatus(nativeSaveRequested || diagnostic === NATIVE_PROJECT_SIZE_LIMIT_ERROR ? {
          tone: 'error',
          message: describeNativeSaveFailure(diagnostic, postWriteStep, !sameSnapshot()),
          details: { operation: '프로젝트 저장', message: diagnostic, disclosureKey: recentRegistration?.file.filePath },
          ...(postWriteStep === 'recent' && recentRegistration ? { recentRegistration } : {})
        } : { tone: 'error', message: diagnostic })
      }
    } finally {
      if (activeFileSave.current === owner) {
        activeFileSave.current = undefined
        setFileSave(undefined)
      }
      returnFileOperationFocus(saveTrigger, generation, viewportIntent, focusRequest, nativeSaveCancelled ? previousStatus : undefined)
    }
  }, [allowConfirmedDocumentInput, claimFileWriteFeedback, clearSavedRecovery, describeDocumentWriteCompletion, prepareDetachedRecoveryCleanup, returnFileOperationFocus, writeLatestDirtyRecovery])

  const importMusicXml = useCallback(async () => {
    if (musicXmlOpenInFlight.current || !allowConfirmedInputForAction(draftActionMessage('악보를 열어 주세요.'))) return
    if (
      !isFixtureMode() &&
      !shouldReplaceCurrentScore(
        { autosaveRevision },
        window.confirm.bind(window)
      )
    ) {
      return
    }

    const generation = documentGeneration.current
    const intent = beginDocumentOpen('musicxml')
    const initialContext = currentNativeContext.current
    try {
      const file = await window.inC.musicXml.open()

      if (!file) return
      if (startupRecoveryRead.current) await startupRecoveryRead.current
      if (generation !== documentGeneration.current || intent !== documentOpenIntent.current) {
        return
      }
      if (!allowConfirmedInputForAction(draftActionMessage('악보를 열어 주세요.'))) return

      const latest = currentNativeContext.current
      if ((latest.score !== initialContext.score || latest.partPageSetupPreferences !== initialContext.partPageSetupPreferences || latest.autosaveRevision !== initialContext.autosaveRevision || latest.partLayoutRevision !== initialContext.partLayoutRevision) && !window.confirm('파일 선택 중 편집한 내용을 버리고 MusicXML을 가져올까요?')) return

      const { report, score: importedScore } = parseMusicXmlWithReport(
        file.contents
      )
      // Keep the current document/history until native structure and references are valid.
      createNativeProject(importedScore)
      if (!confirmReplacingStartupRecovery()) return
      const viewState = readStoredMusicXmlViewState(
        file.filePath,
        importedScore
      )
      const partPageSetups = readStoredPartPageSetups(
        file.filePath,
        importedScore
      )

      setMissingRecentFilePath(undefined)
      openScore(
        importedScore,
        describeMusicXmlImportResult(file.fileName, report),
        {
          markDirty: false,
          viewState,
          partPageSetupPreferences: partPageSetups
        }
      )
      setMusicXmlReport(
        createMusicXmlReportPanelState('import', file.fileName, report)
      )
      currentMusicXmlFileRef.current = importedMusicXmlSaveContext(file, report)

      const openedGeneration = documentGeneration.current
      try {
        const recentFiles = await window.inC.recentMusicXml.add({
          filePath: file.filePath,
          fileName: file.fileName
        })

        if (openedGeneration === documentGeneration.current && intent === documentOpenIntent.current) setRecentMusicXmlFiles(recentFiles)
      } catch (recentError) {
        if (openedGeneration === documentGeneration.current && intent === documentOpenIntent.current) setFileStatus(describeMusicXmlRecentUpdateFailure(recentError))
      }
    } catch (error) {
      if (generation === documentGeneration.current && intent === documentOpenIntent.current) showDocumentActionResult(describeMusicXmlImportFailure(error))
    } finally {
      if (intent === documentOpenIntent.current) {
        musicXmlOpenInFlight.current = false
        setOpeningMusicXml(false)
      }
    }
  }, [allowConfirmedInputForAction, autosaveRevision, openScore, beginDocumentOpen, confirmReplacingStartupRecovery, showDocumentActionResult])

  const openRecentMusicXml = useCallback(
    async (file: RecentMusicXmlFile) => {
      if (file.format === 'native') {
        await openNativeProject(file)
        return
      }
      if (
        !isFixtureMode() &&
        !shouldReplaceCurrentScore(
          { autosaveRevision },
          window.confirm.bind(window)
        )
      ) {
        return
      }

      const generation = documentGeneration.current
      const intent = beginDocumentOpen(undefined, file)
      try {
        const openedFile = await window.inC.recentMusicXml.open({
          filePath: file.filePath
        })
        if (startupRecoveryRead.current) await startupRecoveryRead.current
        if (generation !== documentGeneration.current || intent !== documentOpenIntent.current) return
        const { report, score: importedScore } = parseMusicXmlWithReport(
          openedFile.contents
        )
        // Keep the current document/history until native structure and references are valid.
        createNativeProject(importedScore)
        if (!confirmReplacingStartupRecovery()) return
        const viewState = readStoredMusicXmlViewState(
          openedFile.filePath,
          importedScore
        )
        const partPageSetups = readStoredPartPageSetups(
          openedFile.filePath,
          importedScore
        )

        setMissingRecentFilePath(undefined)
        openScore(
          importedScore,
          describeMusicXmlImportResult(openedFile.fileName, report, true),
          {
            markDirty: false,
            viewState,
            partPageSetupPreferences: partPageSetups
          }
        )
        setMusicXmlReport(
          createMusicXmlReportPanelState('import', openedFile.fileName, report)
        )
        currentMusicXmlFileRef.current = importedMusicXmlSaveContext(openedFile, report)

        const openedGeneration = documentGeneration.current
        try {
          const recentFiles = await window.inC.recentMusicXml.add({
            filePath: openedFile.filePath,
            fileName: openedFile.fileName
          })

          if (openedGeneration === documentGeneration.current && intent === documentOpenIntent.current) setRecentMusicXmlFiles(recentFiles)
        } catch (recentError) {
          if (openedGeneration === documentGeneration.current && intent === documentOpenIntent.current) setFileStatus(describeMusicXmlRecentUpdateFailure(recentError))
        }
      } catch (error) {
        if (generation !== documentGeneration.current || intent !== documentOpenIntent.current) return
        const message = getErrorMessage(error)

        if (message.includes('최근 파일을 찾을 수 없습니다')) {
          setMissingRecentFilePath(file.filePath)
        }

        showDocumentActionResult(describeMusicXmlImportFailure(error))
      } finally {
        // An older read cannot clear a newer read of the same path.
        if (generation === documentGeneration.current && intent === documentOpenIntent.current) setReadingRecentMusicXml(undefined)
      }
    },
    [autosaveRevision, openScore, openNativeProject, beginDocumentOpen, confirmReplacingStartupRecovery, showDocumentActionResult]
  )

  const removeMissingRecentMusicXml = useCallback(async () => {
    if (!missingRecentFilePath) {
      return
    }

    const focusRequest = ++workspaceFocusRequest.current
    const generation = documentGeneration.current
    const openIntent = documentOpenIntent.current
    const viewportIntent = workspaceViewportIntent.current
    const trigger = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null
    try {
      const recentFiles = await window.inC.recentMusicXml.remove({
        filePath: missingRecentFilePath
      })

      if (generation !== documentGeneration.current) return
      setRecentMusicXmlFiles(recentFiles)
      // The list mutation still happened, but a later read owns its diagnosis
      // and missing-file target even when that read did not replace the score.
      setMissingRecentFilePath(current => current === missingRecentFilePath ? undefined : current)
      if (openIntent !== documentOpenIntent.current) return
      setFileStatus({
        tone: 'neutral',
        message: '최근 파일 목록에서 지웠습니다.'
      })
    } catch (error) {
      if (generation === documentGeneration.current && openIntent === documentOpenIntent.current) setFileStatus({
        tone: 'error',
        message: '최근 파일 목록을 정리하지 못했습니다. 목록은 유지됩니다. 다시 시도하거나 기술 정보를 확인해 주세요.',
        details: { operation: '최근 악보 목록', message: getErrorMessage(error) }
      })
    } finally {
      returnFileOperationFocus(trigger, generation, viewportIntent, focusRequest)
    }
  }, [missingRecentFilePath, returnFileOperationFocus])

  const repairRecentMusicXml = useCallback(async () => {
    if (recentIndexRepair !== 'available') return
    const generation = documentGeneration.current
    const intent = documentOpenIntent.current
    const ownsFeedback = () => generation === documentGeneration.current && intent === documentOpenIntent.current
    setRecentIndexRepair('busy')
    try {
      const { files, archivedPath } = await window.inC.recentMusicXml.repair()
      setRecentIndexRepair(undefined)
      if (generation === documentGeneration.current) setRecentMusicXmlFiles(files)
      if (ownsFeedback()) setFileStatus({
        tone: 'neutral',
        message: archivedPath ? '최근 악보 목록을 다시 시작했습니다.' : '최근 악보 목록을 다시 불러왔습니다.',
        ...(archivedPath ? { details: { operation: '최근 악보 목록', message: archivedPath } } : {})
      })
    } catch (error) {
      setRecentIndexRepair('available')
      if (ownsFeedback()) setFileStatus({
        tone: 'error',
        message: '손상된 최근 악보 목록을 보관하지 못했습니다. 다시 시도하거나 기술 정보를 확인해 주세요.',
        details: { operation: '최근 악보 목록', message: getErrorMessage(error) }
      })
    }
  }, [recentIndexRepair])

  const registerSavedFileAfterRecentRepair = useCallback(async () => {
    const registration = currentFileStatus.current?.recentRegistration
    if (!registration) return
    const repairButton = document.activeElement?.closest('.studio-status__result-action button')
    const { file, expectedRevision } = registration
    let { archivedPath } = registration
    const generation = documentGeneration.current
    // Cancelled dialogs leave the current document and displayed write in place.
    const write = displayedFileWrite.current
    const isCurrentResult = () => generation === documentGeneration.current && write === displayedFileWrite.current
    const ownsFeedback = () => isCurrentResult() && registration === currentFileStatus.current?.recentRegistration
    const publishResult = (result: StudioFileStatus) => setFileStatus(current => {
      if (!isCurrentResult() || current?.recentRegistration !== registration) return current
      const updated = { ...result, autosaveFailure: current.autosaveFailure, documentAction: current.documentAction }
      const deferred = current.autosaveAfterReading?.next
      return deferred ? {
        ...updated,
        notice: current.notice,
        autosaveAfterReading: { next: { ...updated, autosaveFailure: deferred.autosaveFailure } }
      } : updated
    })
    let registering = false
    try {
      const repaired = await window.inC.recentMusicXml.repair()
      archivedPath = repaired.archivedPath ?? archivedPath
      registering = true
      const files = await window.inC.recentMusicXml.add({ ...file, requireExistingFile: true, expectedRevision })
      if (!ownsFeedback()) return
      setRecentMusicXmlFiles(files)
      publishResult({
        tone: 'neutral',
        message: '저장한 파일을 최근 악보에 등록했습니다.',
        recentRegistrationComplete: true,
        details: { operation: '최근 악보 목록', message: archivedPath ?? file.filePath, disclosureKey: file.filePath }
      })
    } catch (error) {
      if (!ownsFeedback()) return
      const message = getErrorMessage(error)
      const invalidTarget = registering && message.includes(invalidRecentRegistrationTargetMessage)
      const changedTarget = registering && message.includes(recentRegistrationRevisionMismatchMessage)
      let retryMessage = registering
        ? '저장한 파일을 최근 악보에 등록하지 못했습니다. 다시 시도해 주세요.'
        : '손상된 최근 악보 목록을 보관하지 못했습니다. 다시 시도해 주세요.'
      if (invalidTarget) {
        retryMessage = `${file.fileName}의 저장 위치를 확인해 주세요. 파일을 원래 위치로 되돌린 뒤 다시 시도해 주세요.`
      } else if (changedTarget) {
        retryMessage = `${file.fileName}이 저장 당시의 내용과 다릅니다. 원래 저장본을 되돌린 뒤 다시 시도해 주세요.`
      }
      publishResult({
        tone: 'error',
        message: retryMessage,
        details: { operation: '최근 악보 목록', message: archivedPath ? `${message}\n${archivedPath}` : message, disclosureKey: file.filePath },
        recentRegistration: { file, expectedRevision, archivedPath }
      })
      return
    }
    if (repairButton && document.activeElement === repairButton) focusScoreLatest.current()
  }, [])

  const saveMusicXml = useCallback(async () => {
    const savedGeneration = documentGeneration.current
    if (activeFileSave.current?.generation === savedGeneration) return
    if (!allowConfirmedDocumentInput()) return
    const writeRequest = ++fileWriteSequence.current
    const focusRequest = ++workspaceFocusRequest.current
    const viewportIntent = workspaceViewportIntent.current
    const previousStatus = currentFileStatus.current
    const owner = { generation: savedGeneration, kind: 'musicxml' as const, previousStatus }
    activeFileSave.current = owner
    setFileSave(owner)
    const saveTrigger = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null
    const savedContext = currentNativeContext.current
    const clearDetachedRecovery = !nativeEnvelope.current && !score.gracePlayback
      ? prepareDetachedRecoveryCleanup(savedGeneration, savedContext) : undefined
    const sameDocument = () => documentGeneration.current === savedGeneration
    const sameSnapshot = () => sameDocument() && currentScoreRef.current === score &&
      currentNativeContext.current.partPageSetupPreferences === savedContext.partPageSetupPreferences &&
      currentNativeContext.current.partLayoutRevision === savedContext.partLayoutRevision
    let musicXmlSaveRequested = false
    let musicXmlSaveCancelled = false
    let musicXmlWriteCompleted = false
    let rememberedView: { filePath: string; view: StoredMusicXmlViewState } | undefined
    try {
      if (noteInputState?.tupletInput) {
        if (claimFileWriteFeedback(writeRequest, savedGeneration)) setFileStatus({
          tone: 'error',
          message:
            `${tupletInputLabel(noteInputState?.tupletInput)} 입력을 완료하거나 취소한 뒤 MusicXML로 저장해 주세요.`
        })
        return
      }

      const { contents, report } = serializeMusicXmlWithReport(score)
      assertMusicXmlSaveSafe(score, contents, report)
      const currentMusicXmlFile = currentMusicXmlFileRef.current
      const savePath = currentMusicXmlFile?.preserveSource ? undefined : currentMusicXmlFile?.filePath
      musicXmlSaveRequested = true
      const result = await window.inC.musicXml.save({
        ...(savePath
          ? { filePath: savePath }
          : currentMusicXmlFile?.origin ? { protectedOrigin: currentMusicXmlFile.origin } : {}),
        ...(savePath && currentMusicXmlFile?.revision !== undefined ? { expectedRevision: currentMusicXmlFile.revision } : {}),
        suggestedName: `${toFileName(score.title)}.musicxml`,
        contents
      })

      musicXmlWriteCompleted = result !== null
      musicXmlSaveCancelled = result === null
      if (!result) return

      if (!result.filePath) {
        throw new Error('MusicXML 저장 경로를 확인하지 못했습니다.')
      }

      if (!sameDocument()) {
        await Promise.all([
          clearDetachedRecovery?.(result),
          !result.recent ? recentFilesAfterSave(result) : undefined
        ])
        return
      }

      currentMusicXmlFileRef.current = {
        filePath: result.filePath,
        revision: result.revision,
        origin: result.origin
      }
      // Persist the live workspace preferences after the file write settles.
      const current = currentNativeContext.current
      const view = createCurrentMusicXmlViewState(current.scoreViewMode, current.livePartViewPartId)
      rememberedView = { filePath: result.filePath, view }
      writeStoredMusicXmlViewState(result.filePath, view)
      writeStoredPartPageSetups(result.filePath, current.partPageSetupPreferences)

      let refreshingRecoveryOrigin = false
      try {
        if (sameSnapshot() && !nativeEnvelope.current && !score.gracePlayback) {
          await clearSavedRecovery(sameSnapshot, result)
          if (sameSnapshot()) {
            setAutosaveRevision(0)
          } else {
            await writeLatestDirtyRecovery()
          }
        } else {
          try {
            if (result.origin && (
              result.origin.path !== currentMusicXmlFile?.origin?.path ||
              result.origin.fileId !== currentMusicXmlFile?.origin?.fileId
            )) {
              // An edit during the save may already have persisted the replaced file's identity.
              refreshingRecoveryOrigin = true
              await writeLatestDirtyRecovery()
            }
          } finally {
            if (sameDocument()) await verifySavedScoreFile(result)
          }
        }
      } catch (autosaveError) {
        if (!claimFileWriteFeedback(writeRequest, savedGeneration)) return
        const diagnostic = getErrorMessage(autosaveError)
        const recoveryError = refreshingRecoveryOrigin
          ? 'MusicXML 파일은 저장했지만 자동저장 복구본의 원본 정보를 갱신하지 못했습니다. 기술 정보를 확인한 뒤 다시 시도해 주세요.'
          : 'MusicXML 파일은 저장했지만 자동저장 복구본을 정리하지 못했습니다. 기술 정보를 확인한 뒤 다시 시도해 주세요.'
        setFileStatus({
          tone: 'error',
          message: diagnostic.includes(savedScoreFileUnavailableMessage)
            ? `${savedScoreFileUnavailableMessage} 열린 악보는 유지됩니다. 파일 → 내보내기 설정 → MusicXML 내보내기에서 새 파일로 보관해 주세요.`
            : recoveryError,
          details: { operation: 'MusicXML 저장', message: diagnostic }
        })
        return
      }

      try {
        const recentFiles = await recentFilesAfterSave(result)

        if (!sameDocument()) return
        setRecentMusicXmlFiles(recentFiles)
      } catch (recentError) {
        if (!claimFileWriteFeedback(writeRequest, savedGeneration)) return
        const recentRegistration = recentRegistrationForSave(result)
        setFileStatus({
          tone: 'error',
          message: 'MusicXML 파일은 저장했지만 최근 악보 목록을 갱신하지 못했습니다. 기술 정보를 확인한 뒤 다시 시도해 주세요.',
          details: { operation: 'MusicXML 저장', message: getErrorMessage(recentError), disclosureKey: recentRegistration?.file.filePath },
          ...(recentRegistration ? { recentRegistration } : {})
        })
        return
      }

      if (!claimFileWriteFeedback(writeRequest, savedGeneration)) return
      setFileStatus({
        tone: 'neutral',
        message: describeDocumentWriteCompletion(sameSnapshot()
          ? describeMusicXmlWriteResult(result.fileName, report, savePath || currentMusicXmlFile?.preserveSource ? 'save' : 'export')
          : `${result.fileName}에 저장했습니다. 저장 중 추가한 변경사항은 아직 저장되지 않았습니다.`)
      })
      setMusicXmlReport(
        createMusicXmlReportPanelState('export', result.fileName, report, collectMusicXmlRepeatPlaybackWarnings(score))
      )
    } catch (error) {
      if (!claimFileWriteFeedback(writeRequest, savedGeneration)) return
      const validationError = error instanceof MusicXmlRepeatConflictError || error instanceof MusicXmlMetadataConflictError || error instanceof MusicXmlSignatureConflictError || error instanceof MusicXmlTextOutputError ? error : describeUnsupportedTabMusicXml(error, 'export') ?? describeEmptyMusicXmlMeasure(score, getErrorMessage(error))
      setFileStatus(musicXmlSaveRequested ? {
        tone: 'error',
        message: describeMusicXmlSaveFailure(error, musicXmlWriteCompleted),
        details: { operation: 'MusicXML 저장', message: getErrorMessage(error) }
      } : validationError ? {
        tone: 'error', message: validationError.message,
        details: { operation: 'MusicXML 저장', message: validationError.technicalMessage }
      } : { tone: 'error', message: getErrorMessage(error) })
    } finally {
      if (rememberedView && sameDocument()) {
        const latest = currentNativeContext.current
        const view = createCurrentMusicXmlViewState(latest.scoreViewMode, latest.livePartViewPartId)
        if (view.mode !== rememberedView.view.mode || view.partId !== rememberedView.view.partId) {
          writeStoredMusicXmlViewState(rememberedView.filePath, view)
        }
      }
      if (activeFileSave.current === owner) {
        activeFileSave.current = undefined
        setFileSave(undefined)
      }
      returnFileOperationFocus(saveTrigger, savedGeneration, viewportIntent, focusRequest, musicXmlSaveCancelled ? previousStatus : undefined)
    }
  }, [
    allowConfirmedDocumentInput,
    claimFileWriteFeedback,
    clearSavedRecovery,
    describeDocumentWriteCompletion,
    noteInputState?.tupletInput,
    prepareDetachedRecoveryCleanup,
    score,
    returnFileOperationFocus,
    writeLatestDirtyRecovery
  ])

  const exportMusicXml = useCallback(async (mode: 'structure' | 'expanded' | 'timing' = 'structure') => {
    const generation = documentGeneration.current
    if (activeMusicXmlCopy.current?.generation === generation) return
    const writeRequest = ++fileWriteSequence.current
    const focusRequest = ++workspaceFocusRequest.current
    const viewportIntent = workspaceViewportIntent.current
    const owner = { generation, previousStatus: currentFileStatus.current }
    activeMusicXmlCopy.current = owner
    setMusicXmlCopy(owner)
    const exportTrigger = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null
    let copyExportRequested = false
    let exportScoreForDiagnostics = score
    try {
      if (noteInputState?.tupletInput) {
        throw new Error(`${tupletInputLabel(noteInputState?.tupletInput)} 입력을 완료하거나 취소한 뒤 내보내 주세요.`)
      }
      const selectedPart = scoreViewMode === 'part'
        ? score.parts.find(part => part.id === livePartViewPartId)
        : undefined
      if (scoreViewMode === 'part' && !selectedPart) {
        throw new Error('내보낼 파트보를 선택해 주세요.')
      }
      const partProjection = selectedPart
        ? preparePartSwingExport(score, preparePartTempoExport(score, createPartExportScore(score, selectedPart.id)))
        : undefined
      const partScore = partProjection?.score
      const exportScore = partScore
        ? {
            ...applyPortablePartLayout(partScore, livePartLayout),
            title: livePartLayout?.title ?? score.title
          }
        : score
      const copyScore = mode === 'expanded' ? expandScoreRepeatsForMusicXml(exportScore)
        : mode === 'timing' ? createMusicXmlTimingCopy(exportScore)
        : exportScore
      exportScoreForDiagnostics = copyScore
      if (mode === 'timing' && JSON.stringify(createPlaybackTimeline(exportScore)) !== JSON.stringify(createPlaybackTimeline(copyScore))) {
        throw new Error('장식음이나 트레몰로의 재생이 달라져 재생 길이 사본을 만들 수 없습니다. 기본 MusicXML 또는 프로젝트로 저장하세요.')
      }
      const { contents, report } = serializeMusicXmlWithReport(copyScore)
      assertMusicXmlSaveSafe(copyScore, contents, report)
      const studioWarnings = [
        ...collectMusicXmlRepeatPlaybackWarnings(copyScore),
        ...(selectedPart ? collectPartRepeatProjectionWarnings(score, exportScore, selectedPart.id) : []),
        ...(partProjection?.warning ? [partProjection.warning] : [])
      ]
      const name = selectedPart ? `${score.title}-${selectedPart.name}` : score.title
      const suffix = { structure: '', expanded: '-반복펼치기', timing: '-재생길이' }[mode]
      const origin = currentMusicXmlFileRef.current?.origin
      copyExportRequested = true
      const result = await window.inC.musicXml.exportCopy({
        suggestedName: `${toFileName(name)}${suffix}.musicxml`,
        contents,
        ...(origin ? { protectedOrigin: origin } : {})
      })
      if (!result || !claimExportFeedback(writeRequest, generation)) return
      const currentPartLayout = selectedPart
        ? nativeEnvelope.current?.partLayouts.find(part => part.partId === selectedPart.id)
        : undefined
      const currentPartTitle = currentPartLayout?.title ?? currentScoreRef.current.title
      const partTitleChanged = selectedPart !== undefined && currentPartTitle !== exportScore.title
      const currentPartCopy = partScore ? applyPortablePartLayout(partScore, currentPartLayout) : undefined
      const currentPartPageSetup = currentPartCopy?.layout?.pageSetup
      const partPageChanged = selectedPart !== undefined &&
        JSON.stringify(buildMusicXmlPageDefaults(currentPartPageSetup)) !==
        JSON.stringify(buildMusicXmlPageDefaults(exportScore.layout?.pageSetup))
      const partBreaksChanged = currentPartCopy !== undefined && currentPartLayout?.layout !== livePartLayout?.layout &&
        musicXmlPrintBreaksKey(mode === 'expanded' ? expandScoreRepeatsForMusicXml(currentPartCopy) : currentPartCopy) !==
        musicXmlPrintBreaksKey(copyScore)
      const modeNotice = {
        structure: '',
        expanded: ' 반복을 마디로 펼친 사본이며 원본 악보는 유지됩니다.',
        timing: ' 중첩 괄호를 한 겹으로 바꾼 재생 길이 사본입니다.'
      }[mode]
      showDocumentActionResult({
        tone: 'neutral',
        message: describeDocumentWriteCompletion(
          `${result.fileName}로 MusicXML을 내보냈습니다.${modeNotice}${describePartTempoOmission(score, partScore)}${sameCopySourceScore(currentScoreRef.current, score) && !partTitleChanged && !partPageChanged && !partBreaksChanged ? '' : ' 내보내기 시작 이후의 수정 내용은 포함되지 않았습니다.'}` +
          (currentNativeContext.current.scoreViewMode !== scoreViewMode ||
            (scoreViewMode === 'part' && currentNativeContext.current.livePartViewPartId !== livePartViewPartId)
            ? ' 내보내기 시작 이후의 보기 변경은 포함되지 않았습니다.' : ''),
          '내보내세요.'
        )
      })
      setMusicXmlReport(createMusicXmlReportPanelState('export', result.fileName, report, studioWarnings))
    } catch (error) {
      if (claimExportFeedback(writeRequest, generation)) {
        const diagnostic = getErrorMessage(error)
        const validationError = error instanceof MusicXmlRepeatConflictError || error instanceof MusicXmlMetadataConflictError || error instanceof MusicXmlSignatureConflictError || error instanceof MusicXmlTextOutputError ? error : describeUnsupportedTabMusicXml(error, 'export') ?? describeEmptyMusicXmlMeasure(exportScoreForDiagnostics, diagnostic)
        showDocumentActionResult(copyExportRequested ? {
          tone: 'error',
          message: isProtectedMusicXmlPathError(diagnostic)
            ? '원본 악보를 보존했습니다. 내보내기를 다시 실행하고 별도 경로를 선택해 주세요.'
            : 'MusicXML 사본 내보내기를 마무리하지 못했습니다. 원본 악보와 변경 사항은 유지됩니다. 기술 정보를 확인한 뒤 다시 시도해 주세요.',
          details: { operation: 'MusicXML 내보내기', message: diagnostic }
        } : validationError ? {
          tone: 'error', message: validationError.message,
          details: { operation: 'MusicXML 내보내기', message: validationError.technicalMessage }
        } : { tone: 'error', message: getErrorMessage(error) })
      }
    } finally {
      if (activeMusicXmlCopy.current === owner) {
        activeMusicXmlCopy.current = undefined
        setMusicXmlCopy(undefined)
      }
      returnFileOperationFocus(exportTrigger, generation, viewportIntent, focusRequest)
    }
  }, [claimExportFeedback, describeDocumentWriteCompletion, score, scoreViewMode, livePartViewPartId, livePartLayout, noteInputState?.tupletInput, returnFileOperationFocus, showDocumentActionResult])

  const savePdf = useCallback(async (groupPartRests = false) => {
    const startedWithTupletInput = noteInputState?.tupletInput ? tupletInputLabel(noteInputState.tupletInput) : undefined
    if (pdfInFlight.current) return
    const generation = documentGeneration.current
    let context = currentPdfContext.current
    if (!context || context.generation !== generation) return
    const writeRequest = ++fileWriteSequence.current
    const claimFeedback = () => claimExportFeedback(writeRequest, generation)
    if (!measuredLyrics.ready || !measuredHarmonies.ready) {
      if (claimFeedback()) showDocumentActionResult({tone:'neutral',message: !measuredLyrics.ready
        ? '가사 배치를 준비하고 있습니다. 잠시 후 다시 출력해 주세요.'
        : '코드 심벌 배치를 준비하고 있습니다. 잠시 후 다시 출력해 주세요.'})
      return
    }
    if (!parsePdfTargetPages(pdfTargetPages)) {
      if (claimFeedback()) showDocumentActionResult({
        tone: 'error',
        message: 'PDF 장수는 1 이상이어야 합니다.'
      })
      return
    }

    const original = context
    if (groupPartRests) {
      if (original.viewMode !== 'part') return
      const grouped = planPartMultimeasureRests(original.score)
      if (!grouped) {
        showDocumentActionResult({ tone:'neutral', message:'이 파트보에서 묶을 수 있는 연속 온마디 쉼표가 없습니다.' })
        return
      }
      context = refreshPrintSnapshotWidths({ ...original, score:grouped.score, multimeasureRestCounts:grouped.counts })
    }

    const focusRequest = ++workspaceFocusRequest.current
    const viewportIntent = workspaceViewportIntent.current
    pdfInFlight.current = true
    const trigger = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null
    setPdfResult(undefined)
    setScoreGuideOpen(false)
    try {
      setPdfSnapshot(context)
      setPdfExporting(true)
      await waitForNextPaint()
      await document.fonts?.ready
      if (generation !== documentGeneration.current) return
      context = refreshPrintSnapshotWidths(context)
      setPdfSnapshot(context)
      await waitForNextPaint()
      if (generation !== documentGeneration.current) return
      if (!pdfSnapshotRoot.current) throw new Error('PDF 악보를 준비하지 못했습니다. 다시 시도해 주세요.')
      const printWarnings = assertPrintPageInk(pdfSnapshotRoot.current, context.plan.pageSetup, 'all', {
        warnForHorizontalLyricOverflow: true
      })
      const lyricInk = readLyricInk(pdfSnapshotRoot.current)
      const lyricOverlap = hasOverlappingLyricInk(lyricInk)
      const lyricClipped = printWarnings.lyricClipped || hasClippedLyricInk(lyricInk)
      const harmonyClipped = hasClippedNotationText(readHarmonyInk(pdfSnapshotRoot.current))
      const pageTargetExceeded = pdfLayoutExceedsTarget(pdfSnapshotRoot.current, context.plan)

      const result = await window.inC.pdf.save({
        suggestedName: `${toFileName(
          context.partTitle ? `${context.title}-${context.partTitle}` : context.title
        )}.pdf`
      })

      if (!result || generation !== documentGeneration.current) {
        return
      }

      setPdfResult({generation,fileName:result.fileName,source:groupPartRests ? original : context,lyricOverlap,lyricClipped,harmonyClipped,pageTargetExceeded})
      if (!claimFeedback()) return
      showDocumentActionResult({
        tone: 'neutral',
        message: describeDocumentWriteCompletion(
          `${result.fileName}로 ${groupPartRests ? '묶음 쉼표를 사용한 파트보 ' : ''}PDF를 만들었습니다.` +
            describePendingTupletCopy(startedWithTupletInput, currentNativeContext.current.noteInputState?.tupletInput ? tupletInputLabel(currentNativeContext.current.noteInputState.tupletInput) : undefined, '출력') +
            (samePdfSource(groupPartRests ? original : context, currentPdfContext.current) ? '' : ' 출력 시작 이후의 수정 내용은 포함되지 않았습니다.'),
          '출력하세요.'
        )
      })
    } catch (error) {
      if (claimFeedback()) showDocumentActionResult({
        tone: 'error',
        message: error instanceof PrintPageInkError ? error.message : 'PDF 출력을 완료하지 못했습니다. 악보와 변경 사항은 유지됩니다. 다시 시도하거나 기술 정보를 확인해 주세요.',
        details: { operation: 'PDF 출력', message: getErrorMessage(error) }
      })
    } finally {
      pdfInFlight.current = false
      setPdfSnapshot(undefined)
      setPdfExporting(false)
      returnFileOperationFocus(trigger, generation, viewportIntent, focusRequest)
    }
  }, [claimExportFeedback, describeDocumentWriteCompletion, isTupletInput, noteInputState?.tupletInput, livePartViewPart, livePartViewTitle, measuredLyrics.ready, measuredHarmonies.ready, pdfTargetPages, score.title, scoreViewMode, returnFileOperationFocus, showDocumentActionResult])

  const savePng = useCallback(async () => {
    let context = currentPdfContext.current
    const generation = documentGeneration.current
    const viewportIntent = workspaceViewportIntent.current
    if (!context || context.generation !== generation || pngOwner.current?.generation === generation) return
    if (!measuredLyrics.ready || !measuredHarmonies.ready || noteInputState?.tupletInput) {
      showDocumentActionResult({tone:'neutral',message:'입력과 표기 배치를 마친 뒤 PNG를 출력해 주세요.'});return
    }
    const page = Number(pngPage)
    if (pngScope === 'page' && (!/^\d+$/.test(pngPage) || !Number.isSafeInteger(page) || page < 1)) {
      showDocumentActionResult({tone:'error',message:'PNG 페이지 번호는 1 이상의 정수여야 합니다.'});return
    }
    const writeRequest = ++fileWriteSequence.current
    const claimFeedback = () => claimExportFeedback(writeRequest, generation, { preserveFileWrite: true })
    const focusRequest = ++workspaceFocusRequest.current
    const owner = {generation,id:++pngRequest.current}, current = () => pngOwner.current === owner && documentGeneration.current === generation
    const trigger = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null
    pngOwner.current=owner;setPngJob({...owner,done:0,total:0});setPngNotice(undefined);setPngSnapshot(context)
    try {
      await waitForNextPaint();await document.fonts?.ready
      if (!current()) return
      context = refreshPrintSnapshotWidths(context)
      setPngSnapshot(context)
      await waitForNextPaint()
      if (!current()) return
      if (!pngSnapshotRoot.current) throw new Error('PNG 악보를 준비하지 못했습니다.')
      assertPrintPageInk(pngSnapshotRoot.current,context.plan.pageSetup,pngScope==='all'?'all':page)
      const output = await rasterizePngPages(pngSnapshotRoot.current,context.plan,pngDpi,pngScope==='all'?'all':page,current,(done,total)=>{
        if(current())setPngJob({...owner,done,total})
      })
      if (!current()) return
      const result = await window.inC.png.save({suggestedName:toFileName(context.partTitle?`${context.title}-${context.partTitle}`:context.title),pages:output.pages})
      if (!result || !current()) return
      const message = describeDocumentWriteCompletion(
        `${result.fileName}${result.kind==='folder'?' 폴더에':'에'} PNG ${result.pageCount}장을 저장했습니다.${samePdfSource(context,currentPdfContext.current)?'':' 출력 시작 이후의 수정이나 보기 변경은 포함되지 않았습니다.'}`,
        '출력하세요.'
      )
      // The export tools keep their PNG result even if the footer belongs to a later save.
      setPngNotice({generation,message})
      if (claimFeedback()) showDocumentActionResult({tone:'neutral',message})
    } catch(error) {
      if(current()) {
        const message=error instanceof PrintPageInkError || error instanceof PngPageRangeError ? error.message : 'PNG 출력을 완료하지 못했습니다. 악보와 변경 사항은 유지됩니다. 저장 위치와 출력 설정을 확인한 뒤 다시 시도해 주세요.'
        const details: StudioOperationDiagnostic = { operation: 'PNG 출력', message: getErrorMessage(error) }
        setPngNotice({generation,message,details})
        if (claimFeedback()) showDocumentActionResult({tone:'error',message,details})
      }
    } finally {
      if(pngOwner.current===owner){pngOwner.current=undefined;setPngSnapshot(undefined);setPngJob(undefined);returnFileOperationFocus(trigger,generation,viewportIntent,focusRequest)}
    }
  },[claimExportFeedback,describeDocumentWriteCompletion,pngScope,pngPage,pngDpi,measuredLyrics.ready,measuredHarmonies.ready,noteInputState?.tupletInput,returnFileOperationFocus,showDocumentActionResult])

  const saveMidi = useCallback(async () => {
    const startedWithTupletInput = noteInputState?.tupletInput ? tupletInputLabel(noteInputState.tupletInput) : undefined
    const generation = documentGeneration.current
    const request = ++midiRequest.current
    const writeRequest = ++fileWriteSequence.current
    // MIDI retains its own report order even when another operation owns the status.
    const ownsFeedback = () => generation === documentGeneration.current && request === midiRequest.current
    const showResult = (result: StudioFileStatus) => {
      if (claimExportFeedback(writeRequest, generation)) {
        showDocumentActionResult(result)
      }
    }
    try {
      const partProjection =
        scoreViewMode === 'part' && livePartViewPartId
          ? preparePartSwingExport(score, preparePartTempoExport(score, createLivePartViewScore(score, livePartViewPartId)))
          : undefined
      const midiScore = partProjection?.score ?? score
      // A part view may have omitted navigation that the full-score plan could not resolve.
      const hasSourceNavigation = partProjection && score.parts.some(part =>
        part.staves.some(staff => staff.measures.some(measure => measure.navigation?.length))
      )
      const sourceNavigationIssue = hasSourceNavigation ? createScoreRepeatPlaybackPlan(score)?.navigationIssue : undefined
      const serialized = serializeMidiWithReport(midiScore, sourceNavigationIssue)
      const midiReport = {
        ...serialized,
        warnings: [
          ...(partProjection?.warning ? [{
            code: 'unsupported-midi-swing' as const,
            path: partProjection.warning.path,
            message: partProjection.warning.message
          }] : []),
          ...serialized.warnings
        ]
      }
      const result = await window.inC.midi.save({
        suggestedName: `${toFileName(
          scoreViewMode === 'part' && livePartViewPart
            ? `${score.title}-${livePartViewPart.name}`
            : score.title
        )}.mid`,
        contents: Array.from(midiReport.bytes)
      })

      if (!result || !ownsFeedback()) {
        return
      }

      setMidiReport(midiReport.warnings.length > 0 ? { generation, requestId: request, fileName: result.fileName, warnings: midiReport.warnings } : undefined)
      setMidiFailure(undefined)
      showResult({
        tone: 'neutral',
        message: describeDocumentWriteCompletion(
          describeMidiExportResult(result.fileName, midiReport.warnings) +
            describePartTempoOmission(score, partProjection?.score) +
            describePendingTupletCopy(startedWithTupletInput, currentNativeContext.current.noteInputState?.tupletInput ? tupletInputLabel(currentNativeContext.current.noteInputState.tupletInput) : undefined, '내보내기') +
            (!sameCopySourceScore(currentScoreRef.current, score) ? ' 내보내기 시작 이후의 수정 내용은 포함되지 않았습니다.' : '') +
            (currentNativeContext.current.scoreViewMode !== scoreViewMode ||
              (scoreViewMode === 'part' && currentNativeContext.current.livePartViewPartId !== livePartViewPartId)
              ? ' 내보내기 시작 이후의 보기 변경은 포함되지 않았습니다.' : ''),
          '내보내세요.'
        )
      })
    } catch (error) {
      if (ownsFeedback()) {
        const summary = error instanceof MidiPitchRangeError
          ? describeMidiPitchRangeFailure(score, error)
          : error instanceof MidiTempoRangeError ? describeMidiTempoRangeFailure(score, error) : undefined
        setMidiFailure({ generation, requestId: request, message: getErrorMessage(error), summary })
        showResult({ tone: 'error', message: summary ?? midiExportFailureMessage })
      }
    }
  }, [claimExportFeedback, describeDocumentWriteCompletion, isTupletInput, noteInputState?.tupletInput, livePartViewPart, livePartViewPartId, score, scoreViewMode, showDocumentActionResult])

  // Keyboard commands must see the document represented by the committed DOM,
  // including the first input before passive effects replace the welcome closure.
  useLayoutEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const usesCommandKey = event.metaKey || event.ctrlKey

      if (event.defaultPrevented || event.isComposing || event.key === 'Process' || event.keyCode === 229) {
        return
      }

      // Welcome buttons own native activation; no editor document is open yet.
      if (startScreenVisible) return

      // An activated transport button (e.g. Rewind) can disable itself and
      // leave no focused control to handle the next F6.
      if (event.key === 'F6' && !usesCommandKey && !event.altKey &&
          event.target === document.body && document.activeElement === document.body) {
        event.preventDefault()
        focusScoreLatest.current()
        return
      }

      // Playback owns plain Space only. Modified Space belongs to the input
      // context/platform, including when a span rather than a note is selected.
      if (event.key === ' ' && (usesCommandKey || event.altKey || event.shiftKey)) return

      if (usesCommandKey && !event.altKey && event.shiftKey && event.code === 'KeyS' && nativeEnvelope.current) {
        event.preventDefault()
        void saveNativeProject(true)
        return
      }

      if (
        usesCommandKey &&
        !event.altKey &&
        !event.shiftKey &&
        event.code === 'KeyS'
      ) {
        event.preventDefault()
        if (nativeEnvelope.current) void saveNativeProject()
        else void saveMusicXml()
        return
      }

      const removeMeasureKey = mode === 'select' && selection.type === 'measure' &&
        !activeMeasureTextRequest && !activeSpanReference && usesCommandKey &&
        !event.altKey && !event.shiftKey && (event.key === 'Delete' || event.key === 'Backspace')

      // Browser text selection in diagnostic/read-only surfaces keeps native
      // clipboard behavior and owns navigation/selection-delete/plain Space.
      // Save/history and explicit score focus retain their existing contracts.
      const clipboardKey = matchesEditKey('copy', event) || matchesEditKey('cut', event) || matchesEditKey('paste', event) ||
        (usesCommandKey && !event.altKey && ['KeyC', 'KeyX', 'KeyV'].includes(event.code))
      if ((clipboardKey || removeMeasureKey || matchesEditKey('delete', event) || isReportNavigationKey(event.key) || event.key === ' ') &&
        ownsReportTextSelection(event.target)) return

      const historyControl = scoreShortcutControl(event.target)
      if (historyControl && !event.defaultPrevented) {
        const action = matchesEditKey('redo', event) ? redo : matchesEditKey('undo', event) ? undo : undefined
        if (action) {
          event.preventDefault()
          // Replaying history from a closed picker must not discard a sibling draft.
          const owner = historyControl.closest('.studio-selected-properties__text-field')
          if (owner && !allowConfirmedDocumentInput(undefined, {
            matches: draft => owner.contains(draft.input),
            guidance: draftHistoryGuidance
          })) return
          action()
          return
        }
        // Finishing BPM input keeps the settings active until F6.
        if (historyControl.matches('.studio-tempo-event')) return
      }

      if (isTextEditingTarget(event.target)) {
        return
      }

      const readingConcertPitch = isConcertReadOnly()
      if (readingConcertPitch && event.key !== ' ' && event.key !== 'ArrowLeft' &&
        event.key !== 'ArrowRight' && !matchesEditKey('copy', event)) return

      if(activeMeasureTextRequest&&event.key==='Escape'){
        event.preventDefault()
        if (!allowScoreSelection()) return
        setMeasureTextSelection(undefined)
        setSelection(activeMeasureTextRequest.returnSelection)
        return
      }

      if (!readingConcertPitch && event.altKey && !usesCommandKey && !event.shiftKey &&
        (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        if (!(event.target instanceof Node && scoreCanvas.current?.contains(event.target))) return
        event.preventDefault()
        moveNotationSelection(event.key === 'ArrowLeft' ? -1 : 1)
        return
      }

      if (activeEventMark) {
        if (matchesEditKey('undo', event)) { event.preventDefault(); undo() }
        else if (matchesEditKey('redo', event)) { event.preventDefault(); redo() }
        else if (event.key === 'Escape') { event.preventDefault(); setEventMarkSelection(undefined) }
        else if (matchesEditKey('delete', event)) { event.preventDefault(); clearSelection() }
        else if (event.target instanceof Node && scoreCanvas.current?.contains(event.target) &&
          event.key !== 'Tab' && !['Shift', 'Control', 'Meta', 'Alt'].includes(event.key)) event.preventDefault()
        return
      }

      if (activeSpanReference) {
        if (matchesEditKey('undo', event)) { event.preventDefault(); undo() }
        else if (matchesEditKey('redo', event)) { event.preventDefault(); redo() }
        else if (!readingConcertPitch && !event.altKey && !event.shiftKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) && event.target instanceof Element && nudgeManualSpan(event.target, event.key, usesCommandKey)) event.preventDefault()
        else if (event.key === 'Escape') { event.preventDefault(); setSpanSelection(undefined) }
        else if (matchesEditKey('delete', event)) { event.preventDefault(); deleteSpan() }
        else if (event.key === ' ') { event.preventDefault(); playback.status === 'playing' ? playback.pause() : playFromSelection() }
        else if (event.key !== 'Tab' && !['Shift', 'Control', 'Meta', 'Alt'].includes(event.key)) event.preventDefault()
        return
      }

      if (
        !readingConcertPitch && toolbarCategory === 'lyrics' &&
        !event.altKey &&
        !event.shiftKey &&
        !usesCommandKey &&
        (event.key === 'ArrowUp' || event.key === 'ArrowDown')
      ) {
        event.preventDefault()
        moveActiveLyricVerse(event.key === 'ArrowDown' ? 1 : -1)
        return
      }

      if (!readingConcertPitch && toolbarCategory === 'lyrics' && event.key === 'Enter') {
        event.preventDefault()
        moveToNextLyricNote()
        return
      }

      if (!readingConcertPitch && toolbarCategory === 'lyrics' && eventLocation?.event.type === 'note' && !usesCommandKey && !event.altKey) {
        document
          .querySelector<HTMLInputElement>('.notation-lyric-editor input')
          ?.focus()
        return
      }

      if (matchesEditKey('cut', event)) {
        event.preventDefault()
        cutSelection()
        return
      }

      if (matchesEditKey('copy', event)) {
        event.preventDefault()
        copySelection()
        return
      }

      if (matchesEditKey('paste', event)) {
        event.preventDefault()
        pasteSelection()
        return
      }

      if (matchesEditKey('redo', event)) {
        event.preventDefault()
        redo()
        return
      }

      if (matchesEditKey('undo', event)) {
        event.preventDefault()
        undo()
        return
      }

      if (removeMeasureKey) {
        event.preventDefault()
        removeMeasure()
        return
      }

      if (matchesEditKey('delete', event)) {
        event.preventDefault()
        clearSelection()
        return
      }

      if (isNoteInputToggleShortcut(event)) {
        event.preventDefault()
        toggleNoteInputMode()
        return
      }

      const voiceShortcut = resolveVoiceShortcut(event, activeVoiceNumber)

      if (voiceShortcut) {
        event.preventDefault()
        switchActiveVoice(voiceShortcut)
        return
      }

      if (!event.altKey && !usesCommandKey && event.code === 'KeyJ') {
        event.preventDefault()
        respellEnharmonically()
        return
      }

      if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyG') {
        event.preventDefault()
        if (event.shiftKey) convertSelectedGrace()
        else if (!noteInputState && selection.type === 'event' && eventLocation?.event.type === 'note') toggleGraceNote()
        return
      }
      const duration = resolveDurationShortcut(event)

      if (duration) {
        event.preventDefault()
        changeDuration(duration)
        return
      }

      const pitch = resolvePitchShortcut(event)
      const addsChordPitch =
        pitch &&
        event.shiftKey &&
        !noteInputState &&
        eventLocation?.event.type === 'note'
      const pitchAction = pitch
        ? noteInputState
          ? 'enter-note'
          : resolvePitchKeyboardAction(
            mode,
            eventLocation?.event.type === 'note' ||
              eventLocation?.event.type === 'rest'
            )
        : undefined

      if (addsChordPitch) {
        event.preventDefault()
        addChordPitchStep(pitch)
        return
      }

      if (pitch && pitchAction) {
        event.preventDefault()

        if (pitchAction === 'enter-note') {
          enterNote(pitch)
        } else {
          changePitchStep(pitch)
        }

        return
      }

      if (isTupletShortcut(event)) {
        event.preventDefault()
        toggleTuplet()
        return
      }

      if (isTieShortcut(event)) {
        event.preventDefault()
        toggleTie()
        return
      }

      if (isSlurShortcut(event)) {
        event.preventDefault()
        toggleSlur()
        return
      }

      if (isRestShortcut(event)) {
        event.preventDefault()
        if (noteInputState) {
          enterRest()
        } else {
          convertSelectionToRest()
        }
        return
      }

      const dotChange = resolveDotShortcut(event)

      if (dotChange) {
        event.preventDefault()
        changeDots(dotChange)
        return
      }

      if (usesCommandKey && !event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        const target = event.target
        if (target !== window && target !== document.body &&
          !(target instanceof Node && scoreCanvas.current?.contains(target))) return
        event.preventDefault()
        moveSelectionByMeasure(event.key === 'ArrowLeft' ? -1 : 1, event.shiftKey)
        return
      }

      switch (event.key) {
        case ' ':
          event.preventDefault()

          if (playback.status === 'playing') {
            playback.pause()
          } else {
            playFromSelection()
          }
          break
        case 'ArrowLeft':
          event.preventDefault()
          moveSelection(-1, event.shiftKey)
          break
        case 'ArrowRight':
          event.preventDefault()
          moveSelection(1, event.shiftKey)
          break
        case 'ArrowUp':
        case 'ArrowDown':
          event.preventDefault()
          if ((event.metaKey || event.ctrlKey) && event.altKey) {
            setFileStatus({tone:'neutral',message:'화음 안의 개별 구성음 선택은 현재 지원하지 않습니다. 옥타브 이동은 ⌘/Ctrl+↑/↓를 사용하세요.'})
          } else if ((event.metaKey || event.ctrlKey) && !event.shiftKey) {
            movePitch('octave', event.key === 'ArrowUp' ? 1 : -1)
          } else if (event.altKey && event.shiftKey) {
            movePitch('diatonic', event.key === 'ArrowUp' ? 1 : -1)
          } else if (event.altKey) {
            if (!allowScoreSelection()) break
            const moved=moveSelectionVertically(event.key === 'ArrowUp' ? -1 : 1)
            setFileStatus({
              tone: 'neutral',
              message: moved ? (
                event.key === 'ArrowUp'
                  ? '위 보표로 이동했습니다.'
                  : '아래 보표로 이동했습니다.'
              ) : '해당 방향에 선택할 보표가 없습니다.'
            })
          } else if (!event.shiftKey && !event.metaKey && !event.ctrlKey) {
            movePitch('chromatic', event.key === 'ArrowUp' ? 1 : -1)
          }
          break
        case 'Escape':
          if (measureContextMenu) {
            setMeasureContextMenu(undefined)
          }
          if (noteInputState?.tupletInput) {
            setFileStatus({
              tone: 'neutral',
              message: `${tupletInputLabel(noteInputState?.tupletInput)} 입력을 취소했습니다.`
            })
          } else if (pendingSlurAnchorEventId) {
            setFileStatus({
              tone: 'neutral',
              message: '슬러 입력을 취소했습니다.'
            })
          }
          setMode('select')
          setNoteInputState(undefined)
          setPendingSlurAnchorEventId(undefined)
          break
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [
    matchesEditKey,
    allowConfirmedDocumentInput,
    allowScoreSelection,
    nudgeManualSpan,
    activeEventMark,
    activeSpanReference,
    activeMeasureTextRequest,
    deleteSpan,
    addChordPitchStep,
    activeVoiceNumber,
    changeDuration,
    changeDots,
    changePitchStep,
    clearSelection,
    convertSelectionToRest,
    toggleGraceNote,
    convertSelectedGrace,
    copySelection,
    cutSelection,
    removeMeasure,
    selection.type,
    enterNote,
    enterRest,
    moveActiveLyricVerse,
    moveNotationSelection,
    movePitch,
    moveSelection,
    moveSelectionByMeasure,
    moveSelectionVertically,
    moveToNextLyricNote,
    respellEnharmonically,
    mode,
    eventLocation,
    measureContextMenu,
    playback.pause,
    playFromSelection,
    playback.status,
    pasteSelection,
    pendingSlurAnchorEventId,
    redo,
    saveMusicXml,
    saveNativeProject,
    switchActiveVoice,
    toggleSlur,
    toggleTie,
    toggleTuplet,
    toolbarCategory,
    startScreenVisible,
    isConcertReadOnly,
    toggleNoteInputMode,
    undo
  ])

  const selectedEventId = getSelectionFocusEventId(selection)
  const selectedEventIds = useMemo(
    () => getSelectedEventIds(selection),
    [selection]
  )
  const selectedEventAddresses = useMemo(() => {
    if (selection.type !== 'range') return undefined
    const addresses = new Map<string, VoiceAddress>()
    for (const id of selection.eventIds) {
      const location = locateEvent(score, id, selection.address)
      if (location) addresses.set(id, location.address)
    }
    return addresses
  }, [score, selection])
  const selectedMeasureId =
    selection.type === 'measure' ? selection.measureId : undefined
  const previewScore = useMemo(
    () =>
      noteInputState?.tupletInput
        ? createTupletInputPreviewScore(score, noteInputState)
        : score,
    [noteInputState, score]
  )
  const displayScore = useMemo(
    () => {
      const notationScore = concertPitchScore ?? previewScore
      const baseScore =
        scoreViewMode === 'part' && livePartViewPartId
          ? applyPortablePartLayout(createLivePartViewScore(notationScore, livePartViewPartId), livePartLayout)
          : notationScore

      return applyPageSetupToScore(baseScore, pageSetup)
    },
    [concertPitchScore, livePartViewPartId, livePartLayout, pageSetup, previewScore, scoreViewMode]
  )
  // A normal blur commit can change the score during the starting mousedown.
  // It is still the same document/view; actual document replacement and an
  // uncommitted input preview must invalidate the old pointer gesture.
  const notationDocumentKey = documentGeneration.current
  const notationInputPreview = noteInputState?.tupletInput
  const notationInteractionOwner = useMemo(() => ({
    documentKey: notationDocumentKey, inputPreview: notationInputPreview, view: scoreViewMode,
    concertPitch: concertReadOnly,
    partId: scoreViewMode === 'part' ? livePartViewPartId : undefined
  }), [notationDocumentKey, notationInputPreview, scoreViewMode, scoreViewMode === 'part' ? livePartViewPartId : undefined, concertReadOnly])
  const printScore = useMemo(
    () => {
      const baseScore =
        scoreViewMode === 'part' && livePartViewPartId
          ? applyPortablePartLayout(createLivePartViewScore(score, livePartViewPartId), livePartLayout)
          : score

      return applyPageSetupToScore(baseScore, pageSetup)
    },
    [livePartViewPartId, livePartLayout, pageSetup, score, scoreViewMode]
  )
  const pdfTargetPageCount = parsePdfTargetPages(pdfTargetPages)
  const harmonySpacingWidths = useMemo(()=>harmonySpacingByMeasure(printScore,measuredHarmonies.widths),[printScore,measuredHarmonies.widths])
  const measuredConcertHarmonies = useHarmonyWidths(concertPitchScore, `concert:${scoreViewMode}`)
  const concertHarmonySpacing = useMemo(() => concertPitchScore ?
    harmonySpacingByMeasure(displayScore, measuredConcertHarmonies.widths) : undefined,
  [concertPitchScore, displayScore, measuredConcertHarmonies.widths])
  const concertMinimumWidths = useMinimumTextScoreWidths(concertReadOnly ? displayScore : undefined,
    measuredLyrics.widths, concertHarmonySpacing)
  const lyricMinimumWidths = useMinimumTextScoreWidths(printScore,measuredLyrics.widths,harmonySpacingWidths)
  const pdfTargetPagesInvalid = !pdfTargetPageCount
  const pdfTargetPagesTooltip = pdfTargetPagesInvalid
    ? 'PDF 장수는 1 이상이어야 합니다.'
    : !measuredLyrics.ready ? '가사 배치를 준비하고 있습니다.' : !measuredHarmonies.ready ? '코드 심벌 배치를 준비하고 있습니다.' : 'PDF 변환'
  const printLayoutPlan = useMemo(
    () => resolvePrintLayoutPlan(printScore, pdfTargetPageCount ?? 1, lyricMinimumWidths),
    [pdfTargetPageCount, printScore, lyricMinimumWidths]
  )
  currentPdfContext.current = { generation: documentGeneration.current, score: printScore,
    plan: printLayoutPlan, title: score.title, partTitle: scoreViewMode === 'part' ? livePartViewTitle : undefined,
    partId: scoreViewMode === 'part' ? livePartViewPartId : undefined, viewMode: scoreViewMode,
    lyricWidths: measuredLyrics.widths, harmonyWidths: harmonySpacingWidths, minimumMeasureWidths: lyricMinimumWidths }
  const canEditPitch = selectedEventLocation?.event.type === 'note'
  const selectedNoteArticulations =
    selectedEventLocation?.event.type === 'note'
      ? new Set(selectedEventLocation.event.articulations ?? [])
      : new Set<Articulation>()
  const selectedEventHasFermata = Boolean(selectedEventLocation?.event.fermata)
  const selectedEventBreathMark = selectedEventLocation?.event.breathMark
  const selectedPitchAlters = selectedEventLocation?.event.type === 'note'
    ? (selectedEventLocation.event.pitches?.length ? selectedEventLocation.event.pitches : [selectedEventLocation.event.pitch]).map(member => {
        const voice = selectedEventLocation.measure.voices.find(voice => voice.id === selectedEventLocation.address.voiceId)!
        return resolveNotePitch(selectedEventLocation.measure, voice, { ...selectedEventLocation.event as Note, pitch: member }).alter ?? 0
      })
    : []
  const selectedPitchAlter = selectedPitchAlters.length && selectedPitchAlters.every(alter => alter === selectedPitchAlters[0])
    ? selectedPitchAlters[0] : undefined
  const accidentalEnabled = Boolean(noteInputState || canEditPitch)
  const canEditMeasureNotation =
    Boolean(activeMeasureId) && selection.type !== 'range' && !activeSpanReference
  const paletteKeyMeasure = measureLocation?.measure ?? eventLocation?.measure
  const canChangeMeasureClef = Boolean(measureLocation) && !activeSpanReference
  const canDragPaletteClef = canChangeMeasureClef && !noteInputState && !newScoreDraft
  const canDragPaletteKey = Boolean(paletteKeyMeasure) && selection.type !== 'range' && !activeSpanReference && !noteInputState && !newScoreDraft
  const canDragPaletteTime = canDragPaletteKey
  const canDragPaletteDynamic = canDragPaletteKey
  const canDragPaletteArticulation = canDragPaletteKey && selectedEventLocation?.event.type === 'note'
  const canDragPaletteOrnament = canDragPaletteArticulation
  const canDragPalettePause = canDragPaletteKey && Boolean(selectedEventLocation)
  const paletteMeasureDragEnabled = { clef: canDragPaletteClef, key: canDragPaletteKey, time: canDragPaletteTime, dynamic: canDragPaletteDynamic, articulation: canDragPaletteArticulation, ornament: canDragPaletteOrnament, pause: canDragPalettePause }
  useEffect(() => {
    clearPaletteMeasureDrag()
  }, [notationInteractionOwner, canDragPaletteClef, canDragPaletteKey, canDragPaletteTime, canDragPaletteDynamic, canDragPaletteArticulation, canDragPaletteOrnament, canDragPalettePause, clearPaletteMeasureDrag])
  const resolvePaletteMeasureTarget = (event: ReactDragEvent<HTMLDivElement>) => {
    const drag = paletteMeasureDrag.current
    if (!drag || drag.owner !== notationInteractionOwner || !paletteMeasureDragEnabled[drag.kind] ||
      !Array.from(event.dataTransfer.types).includes(paletteMeasureMimes[drag.kind])) return undefined
    const rawNode = event.target instanceof Element
      ? event.target.closest<SVGElement>('.notation-event[data-event-id][data-measure-id]') : null
    if (!rawNode || !scoreCanvas.current?.contains(rawNode)) return undefined
    // Click and drop share unique visible head/flag ownership. Broad rectangles
    // may belong to another staff; ambiguous ink keeps the existing DOM owner.
    const pointerOwner = resolveNotePointerOwner(rawNode, event.clientX, event.clientY)
    const node = pointerOwner?.element ?? rawNode
    if (!scoreCanvas.current.contains(node)) return undefined
    const location = locateEvent(score, node.dataset.eventId!)
    if (!location || location.address.measureId !== node.dataset.measureId ||
      (scoreViewMode === 'part' && location.address.partId !== livePartViewPartId)) return undefined
    if (drag.kind === 'articulation' || drag.kind === 'ornament' || drag.kind === 'pause') {
      const innerNote = pointerOwner ? pointerOwner.inkElement.closest('.vf-stavenote')
        : event.target instanceof Element ? event.target.closest('.vf-stavenote') : null
      if ((drag.kind !== 'pause' && location.event.type !== 'note') || (innerNote && innerNote !== node)) return undefined
    }
    return { drag, node, location }
  }
  const startPaletteMeasureDrag = (kind: keyof typeof paletteMeasureMimes, presetId: string, data: DataTransfer) => {
    if (!paletteMeasureDragEnabled[kind] || (kind === 'articulation' && !articulationTermOptions.some(option => option.value === presetId)) ||
      (kind === 'ornament' && !studioOrnamentOptions.some(option => option.value === presetId)) ||
      (kind === 'pause' && !palettePauseOptions.some(option => option.value === presetId))) return false
    const token = crypto.randomUUID()
    paletteMeasureDrag.current = { owner: notationInteractionOwner, token, kind, presetId }
    data.setData(paletteMeasureMimes[kind], token)
    data.effectAllowed = 'copy'
    setPaletteDropHighlight(undefined)
    // Native dragging suppresses mouseleave; the stable canvas owns focus.
    scoreCanvas.current?.focus({ preventScroll: true })
    return true
  }
  const rangeStart = selection.type === 'range' && selection.eventIds.length >= 2
    ? locateEvent(score, selection.eventIds[0], selection.address)
    : undefined
  const rangeEnd = selection.type === 'range' && selection.eventIds.length >= 2
    ? locateEvent(score, selection.eventIds[selection.eventIds.length - 1], selection.address)
    : undefined
  const canApplyRangeHairpin = !activeSpanReference && Boolean(rangeStart && rangeEnd &&
    rangeStart.address.partId === rangeEnd.address.partId &&
    rangeStart.address.staffId === rangeEnd.address.staffId)
  const canApplyNoteSpan = canApplyRangeHairpin &&
    rangeStart?.event.type === 'note' && rangeEnd?.event.type === 'note'
  const canApplySlur = canApplyNoteSpan ||
    (selection.type === 'event' && eventLocation?.event.type === 'note')
  const matchesSelectedRange = (span: { startEventId: string; endEventId?: string }) =>
    canApplyRangeHairpin && span.startEventId === rangeStart?.event.id &&
    span.endEventId !== undefined && span.endEventId === rangeEnd?.event.id
  const selectedRangeHairpin = score.hairpins?.find(matchesSelectedRange)
  const selectedRangeSlur = score.slurs?.some(matchesSelectedRange) ?? false
  const selectedRangeOctave = score.octaveShifts?.find(matchesSelectedRange)
  const selectedRangeTremolo = !activeSpanReference && !noteInputState ? planSelectedTremoloPair(score, selection) : undefined
  const activeEventMarkLabel = activeEventMark ? eventMarkLabel(activeEventMark) : undefined
  const clearSelectionLabel =
    activeEventMarkLabel ? `선택 ${activeEventMarkLabel} 지우기` :
    activeMeasureTextRequest?`선택 ${measureTextLabels[activeMeasureTextRequest.family]} 지우기`:selectionObjectTypeFilter !== 'none'
      ? `선택 마디 ${describeSelectionObjectFilter(selectionObjectTypeFilter)} 지우기`
      : selection.type === 'measure'
      ? '이 보표의 마디 내용 지우기'
      : selection.type === 'range'
      ? '선택 범위 지우기'
      : eventLocation?.event.type === 'rest'
      ? '쉼표 지우기'
      : '음표 지우기'
  const rangeRestResult = selection.type === 'range' ? buildRangeRestResult(score, selection) : undefined
  const rangeRestHint = rangeRestResult?.blockedByOpenTremolo ? openTremoloEditConflict
    : rangeRestResult?.blockedByOctaveEndpoint ? octaveRestConflictMessage()
    : rangeRestResult?.blockedByLinkedNote ? linkedRangeRestConflict
      : rangeRestResult?.command ? '선택한 범위의 음표를 같은 음가의 쉼표로 변환 · 0'
        : '같은 마디에서 쉼표로 바꿀 수 있는 음표 범위를 선택하세요.'
  const canClearSelection = Boolean(activeEventMark) || (activeMeasureTextRequest?Boolean(focusedMeasureTextObject):!activeSpanReference && (
    Boolean(measureMarkingPlan?.deleteCommand) ||
    (selection.type === 'measure' && selectionObjectTypeFilter === 'none') ||
    Boolean(eventDeleteResult?.command)))
  const clearSelectionReason = !canClearSelection && !concertReadOnly && !activeSpanReference && !activeMeasureTextRequest
    ? markingDeleteReason ?? eventDeleteReason
    : undefined
  const canCopySelection = !activeSpanReference && !activeEventMark && (
    activeMeasureTextRequest
      ? Boolean(focusedMeasureTextObject && buildSingleMeasureTextClipboard(score, activeMeasureTextRequest.family, focusedMeasureTextObject.id))
      : measureMarkingPlan
        ? Boolean(measureMarkingPlan.clipboard)
        : Boolean(rangeCopyResult.clipboard) && !pendingMeasureCopyReason
  )
  const copySelectionReason = !canCopySelection && !activeSpanReference && !activeEventMark && !activeMeasureTextRequest
    ? markingCopyReason ?? pendingMeasureCopyReason ?? rangeCopyReason
    : undefined
  const canPasteSelection = !isTupletInput && !activeSpanReference && !activeEventMark && !activeMeasureTextRequest && (
    markingPaste ? !markingPaste.block : Boolean(rangePastePreview?.command)
  )
  const pasteSelectionReason = !canPasteSelection && !concertReadOnly && !activeSpanReference && !activeEventMark &&
    (markingPaste || (!activeMeasureTextRequest && rangePasteReason))
    ? pendingPasteReason ?? markingPasteReason ?? rangePasteReason
    : undefined
  const specificCopyLabel = activeMeasureTextRequest
    ? `선택 ${measureTextLabels[activeMeasureTextRequest.family]} 복사`
    : selectionObjectTypeFilter !== 'none'
      ? `선택 마디 ${describeSelectionObjectFilter(selectionObjectTypeFilter)} 복사`
      : selection.type === 'measure'
        ? '선택 마디의 음표·쉼표 복사'
        : selectionEventTypeFilter !== 'notes-and-rests'
          ? `선택 범위에서 ${describeSelectionFilter(selectionEventTypeFilter)} 복사`
          : undefined
  const copySelectionLabel = specificCopyLabel ?? '선택 범위 복사'
  const rangePasteEffects = canPasteSelection && !concertReadOnly && rangePastePreview
    ? [
        rangePastePreview.replacedMeasureCount && `${rangePastePreview.replacedMeasureCount}마디 교체`,
        rangePastePreview.removedSlurCount && `슬러 ${rangePastePreview.removedSlurCount}개 제거`,
        rangePastePreview.reconnectedSlurCount && `기존 슬러 ${rangePastePreview.reconnectedSlurCount}개 연결 유지`,
        rangePastePreview.reusedSlurCount && `같은 슬러 ${rangePastePreview.reusedSlurCount}개 재사용`,
        rangePastePreview.addedSlurCount && `슬러 ${rangePastePreview.addedSlurCount}개 추가`,
        rangePastePreview.reconnectedHairpinCount && `기존 헤어핀 ${rangePastePreview.reconnectedHairpinCount}개 연결 유지`,
        rangePastePreview.reusedHairpinCount && `같은 헤어핀 ${rangePastePreview.reusedHairpinCount}개 재사용`,
        rangePastePreview.addedHairpinCount && `헤어핀 ${rangePastePreview.addedHairpinCount}개 추가`,
        rangePastePreview.reusedOctaveShiftCount && `같은 옥타브선 ${rangePastePreview.reusedOctaveShiftCount}개 재사용`,
        rangePastePreview.addedOctaveShiftCount && `옥타브선 ${rangePastePreview.addedOctaveShiftCount}개 추가`
      ].filter(Boolean)
    : []
  const pasteSelectionLabel = measureMarkingClipboard
    ? describeMarkingPasteLabel(measureMarkingClipboard,
        markingPaste?.measureId && markingPasteBlock !== 'needs-target' ? selection.type : undefined)
    : ['선택 범위에 붙여넣기', ...rangePasteEffects].join(' · ')
  const pasteButtonText = measureMarkingClipboard ? pasteSelectionLabel : ['붙여넣기', ...rangePasteEffects].join(' · ')
  const canToggleSystemBreak = Boolean(layoutMeasureId) && activeMeasureIndex > 0
  const systemBreakLabel = activeMeasureHasSystemBreak
    ? '시스템 나누기 해제'
    : '시스템 나누기 추가'
  const canTogglePageBreak = Boolean(layoutMeasureId) && activeMeasureIndex > 0
  const pageBreakLabel = activeMeasureHasPageBreak
    ? '페이지 나누기 해제'
    : '페이지 나누기 추가'
  const activeClefId =
    resolveStandardClefPreset(measureLocation?.measure.clef)?.id ?? (measureLocation ? 'unsupported' : 'treble')
  const activeStaffClef = activeStructureStaff?.measures[0]?.clef
  const activeStaffClefId = resolveStandardClefPreset(activeStaffClef)?.id ?? 'unsupported'
  const activePartTranspositionId = resolvePartTranspositionId(activeStructurePart)
  const selectedNote =
    selectedEventLocation?.event.type === 'note' ? selectedEventLocation.event : undefined
  const selectedChordPitches = selectedNote
    ? normalizeChordPitches(selectedNote)
    : []
  const lyricEditingBlocked = hasAmbiguousLyricVerses(selectedNote?.lyrics)
  const selectedLyric = selectedNote?.lyrics?.find(
    (lyric) => (lyric.number ?? 1) === activeLyricVerse
  )
  const activeTick = eventLocation?.event.position.tick ?? selectedAnnotationTick ?? noteInputState?.tick ?? 0
  const selectedProperties = useMemo(() => {
    if (selection.type === 'event' && eventLocation) {
      const event = eventLocation.event
      return {
        kind: 'event',
        rows: [
          ['대상', event.type === 'note' ? '음표' : '쉼표'],
          ['위치', describeStaffTarget(score, eventLocation.address)],
          ['마디', `${eventLocation.measure.number}`],
          ['성부', String(parseVoiceNumber(eventLocation.address.voiceId))],
          ['틱', `${event.position.tick}`],
          ['음가', durationLabels[event.duration.value]],
          [
            '음높이',
            event.type === 'note'
              ? selectedChordPitches.map((pitch,index)=>{
                  const alter=selectedPitchAlters[index]??pitch.alter??0
                  return `${pitch.step}${alter>0?'#'.repeat(alter):alter<0?'b'.repeat(-alter):''}${pitch.octave}`
                }).join(' · ')
              : '쉼표'
          ]
        ]
      }
    }

    if (selection.type === 'measure' && measureLocation) {
      return {
        kind: 'measure',
        rows: [
          ['대상', '마디'],
          ['위치', describeStaffTarget(score, measureLocation.address)],
          ['마디', `${measureLocation.measure.number}`],
          [
            '음자리표',
            describeInspectorClef(measureLocation.measure.clef)
          ],
          ['조표', describeInspectorKey(measureLocation.measure.keySignature)],
          [
            '박자',
            `${measureLocation.measure.timeSignature.beats}/${measureLocation.measure.timeSignature.beatType}`
          ]
        ]
      }
    }

    if (selection.type === 'range') {
      return {
        kind: 'range',
        rows: [
          ['대상', '범위'],
          [
            '위치',
            selection.address
              ? describeStaffTarget(score, selection.address)
              : '선택 범위'
          ],
          [
            '성부',
            selection.address ? String(parseVoiceNumber(selection.address.voiceId)) : '—'
          ],
          ['선택', `${selectedEventIds.length}개 이벤트`],
          ['필터', describeSelectionFilter(selectionEventTypeFilter)]
        ]
      }
    }

    return {
      kind: 'none',
      rows: [['대상', '선택 없음']]
    }
  }, [
    eventLocation,
    measureLocation,
    score,
    selectedEventIds.length,
    selectedChordPitches,
    selectedPitchAlters,
    selection,
    selectionEventTypeFilter
  ])
  // Location properties edit the selected event; the input caret may already
  // have advanced to another measure while that event remains selected.
  const activeHarmonyCandidates = activeLocationMeasureId
    ? score.harmonies?.filter(
        (harmony) =>
          harmony.measureId === activeLocationMeasureId && harmony.tick === activeTick
      ) ?? []
    : []
  const activeHarmony = activeMeasureTextRequest?.family==='harmonies'?activeHarmonyCandidates.find(mark=>mark.id===activeMeasureTextRequest.id):activeHarmonyCandidates[0]
  // Deleting a picked mark can reveal one on a differently numbered staff.
  const displayedTempoMeasureId = requestedTempoPoint && activeTempoEvent
    ? resolveGlobalMeasure(activeTempoEvent.measureId) : tempoTargetMeasureId
  const tempoTargetLocation = displayedTempoMeasureId ? locateMeasure(score, displayedTempoMeasureId) : undefined
  const tempoTargetDefaultBeat = resolveDefaultTempoBeatForTimeSignature(
    tempoTargetLocation?.measure.timeSignature ?? activeTimeSignature ?? timeSignaturePresets[2].value
  )
  const tempoPointMap = new Map<string, { value: string; label: string; measureId: string; tick: number; measureIndex: number; partIndex: number; staffIndex: number }>()
  // The editor applies the last mark at a shared position. Keep its actual
  // owner for the label and edits, but use the shared position for selection.
  const tempoPointKey = (measureId: string, tick: number) =>
    JSON.stringify([resolveTempoMeasure(measureId) ?? measureId, tick])
  const addTempoPoint = (measureId: string, tick: number, mark?: TempoEvent) => {
    const location = locateMeasure(score, measureId)
    if (!location || !Number.isSafeInteger(tick) || tick < 0 || tick > measureDurationTicks(location.measure)) return
    const partIndex = score.parts.findIndex(part => part.id === location.address.partId), part = score.parts[partIndex]
    const staffIndex = part.staves.findIndex(staff => staff.id === location.address.staffId)
    const owner = `${part.name}${part.staves.length>1 ? ` · 보표 ${staffIndex+1}` : ''}`
    const value = tempoPointKey(measureId, tick)
    // Imported measure numbers are labels and may decrease along the staff.
    const measureIndex = part.staves[staffIndex].measures.indexOf(location.measure)
    tempoPointMap.set(value, { value, measureId, tick, measureIndex, partIndex, staffIndex,
      label: `${owner} · ${location.measureNumber}마디 · ${1+tick/TICKS_PER_QUARTER}박 · ${mark ? `${formatTempoBeatOptionLabel(mark.beatUnit??'quarter',normalizeTempoBeatDots(mark.dots??0))} = ${mark.bpm} BPM${mark.transparent ? ' · 숨김' : ''}` : '변경 없음'}` })
  }
  for (const mark of globalAnnotationScore.tempoEvents ?? []) addTempoPoint(mark.measureId,mark.tick,mark)
  const tempoPointValue = requestedTempoPoint ? tempoPointKey(requestedTempoPoint.measureId, requestedTempoPoint.tick) : ''
  if (requestedTempoPoint && !tempoPointMap.has(tempoPointValue)) addTempoPoint(requestedTempoPoint.measureId,requestedTempoPoint.tick)
  const tempoPointOptions = [{value:'',label:'현재 선택 위치'}, ...[...tempoPointMap.values()].sort((a,b)=>
    a.measureIndex-b.measureIndex || a.tick-b.tick || a.partIndex-b.partIndex || a.staffIndex-b.staffIndex)]
  const tempoTargetBeat = activeTempoEvent
    ? {beatUnit:activeTempoEvent.beatUnit??'quarter',dots:activeTempoEvent.dots??0}
    : tempoTargetDefaultBeat
  const tempoTargetScope = `총보 공통 · ${tempoTargetLocation?.measureNumber??'—'}마디 · ${1+tempoTargetTick/TICKS_PER_QUARTER}박 (4분음표 기준) · BPM 기준: ${formatTempoBeatOptionLabel(tempoTargetBeat.beatUnit,normalizeTempoBeatDots(tempoTargetBeat.dots))}${activeTempoEvent?.transparent ? ' · 재생에만 적용(숨김)' : ''}`
  const activeExpressionCandidates = activeLocationMeasureId
    ? score.expressionTexts?.filter(
        (expressionText) =>
          expressionText.measureId === activeLocationMeasureId &&
          expressionText.tick === activeTick
      ) ?? []
    : []
  const activeExpressionText = activeExpressionCandidates[0]

  const activeLocationDescription = selectedAnnotationTick!==undefined?`${measureLocation?.measure.number??'—'}마디 · ${1+selectedAnnotationTick/TICKS_PER_QUARTER}박 (4분음표 기준)`:eventLocation?`${eventLocation.measure.number}마디 · ${parseVoiceNumber(eventLocation.address.voiceId)}성부 · ${(eventLocation.measure.voices.find(voice=>voice.id===eventLocation.address.voiceId)?.events.findIndex(event=>event.id===eventLocation.event.id)??-1)+1}번째 표기`:noteInputState?'입력 커서의 현재 위치':`${activeMeasureId?locateMeasure(score,activeMeasureId)?.measureNumber??'—':'—'}마디 · 시작 위치`

  const openToolbarWorkspace = (category: ToolbarCategory, selector?: string) => {
    if(category==='playback') setMixerOpen(true)
    else setToolbarCategory(category)
    if (category === 'note' || category === 'span-properties') {
      setDockVisibility(previous=>({...previous,properties:true}));setActiveDock('properties')
    } else if(category === 'notation' || category === 'palette') {
      setDockVisibility(previous=>({...previous,palette:true}));setActiveDock('palette')
    }
    // Resolve after the visible workspace changes. Never focus a stale document/test root.
    const root = document.querySelector('.app-shell')
    const origin = document.activeElement
    const fromMenu = Boolean(origin?.closest('.studio-application-menu'))
    const scoreOrigin = fromMenu ? menuScoreFocusOrigin.current : origin
    // A public menu restores its trigger when it closes; later user focus belongs to the user.
    const menuTrigger = root?.querySelector<HTMLElement>('[aria-haspopup="menu"][aria-expanded="true"]')
    const generation = documentGeneration.current
    const request = ++workspaceFocusRequest.current
    const viewportIntent = workspaceViewportIntent.current
    if (selector) requestAnimationFrame(() => {
      if (!root?.isConnected || generation !== documentGeneration.current || request !== workspaceFocusRequest.current || viewportIntent !== workspaceViewportIntent.current) return
      const field = root.querySelector<HTMLElement>(selector) ?? (category === 'note' ? root.querySelector<HTMLElement>('.studio-properties-dock') : null)
      if (field && !field.hasAttribute('disabled') && (field.checkVisibility?.() ?? true)) {
        const active = document.activeElement
        if (active !== document.body && active !== origin && active !== menuTrigger && active !== field && !(fromMenu && active === scoreOrigin) && !isRedrawnScoreOrigin(scoreOrigin, active)) return
        field.focus()
        revealWorkspaceTarget(field)
      }
    })
  }

  useLayoutEffect(() => {
    revealPendingDraft.current = pending => {
      if (!pending.input.isConnected) return
      if (pending.workspace === 'document') {
        // A paper editor is not a toolbar category. Keep view/zoom/dock state
        // and reveal this exact, still-mounted field without adding paper help.
        workspaceFocusRequest.current += 1
        pending.input.focus({ preventScroll: true })
        revealWorkspaceTarget(pending.input)
        return
      }
      // The public Input ID identifies this exact owner, including a hidden
      // workspace. A later part/document must never inherit its focus request.
      openToolbarWorkspace(pending.workspace, `input[id=${JSON.stringify(pending.input.id)}]`)
    }
  })

  const openMixer = () => openToolbarWorkspace('playback','.studio-part-mixer input[type="range"]:not(:disabled)')
  const toggleMixer = () => {
    if(mixerOpen){workspaceFocusRequest.current+=1;setMixerOpen(false)}
    else openMixer()
  }

  const openLyricWorkspace = () => openToolbarWorkspace('lyrics', selectedNote && !lyricEditingBlocked
    ? 'input[aria-label="선택 음표 가사"]:not(:disabled)'
    : '.studio-lyric-tools')

  const openPaletteFamily = (family: Parameters<typeof paletteWorkspace.reveal>[0]) => {
    paletteWorkspace.reveal(family)
    openToolbarWorkspace('palette', `.studio-notation-palette__family[data-family="${family}"] button[aria-controls][aria-expanded]`)
  }

  const handleResultKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229 ||
      (!event.ctrlKey && !event.metaKey && !event.altKey && (event.key === 'Enter' || event.key === ' '))) event.stopPropagation()
  }

  const ownedFileSave = fileSave?.generation === documentGeneration.current ? fileSave : undefined
  const savingNative = ownedFileSave?.kind === 'project'
  const savingMusicXml = ownedFileSave?.kind === 'musicxml'
  const fileSaveMessage = savingNative ? '프로젝트를 저장하는 중입니다.'
    : savingMusicXml ? 'MusicXML을 저장하는 중입니다.' : undefined
  const ownedMusicXmlCopy = musicXmlCopy?.generation === documentGeneration.current ? musicXmlCopy : undefined
  const exportingMusicXml = Boolean(ownedMusicXmlCopy)
  // A retry temporarily replaces its prior result. A newer result from another
  // file operation must remain visible while the outstanding operation runs.
  const mayShowActivity = (previousStatus: typeof fileStatus) => !fileStatus || fileStatus === previousStatus
  const hasRecentRegistration = Boolean(fileStatus?.recentRegistration || fileStatus?.recentRegistrationComplete)
  const musicXmlCopyActivity = ownedMusicXmlCopy &&
    (hasRecentRegistration || mayShowActivity(ownedMusicXmlCopy.previousStatus))
    ? 'MusicXML 사본을 내보내는 중입니다.' : undefined
  const currentFileActivityMessage = [
    ownedFileSave && mayShowActivity(ownedFileSave.previousStatus) ? fileSaveMessage : undefined,
    hasRecentRegistration ? undefined : musicXmlCopyActivity
  ].filter(Boolean).join(' ')
  const visibleFileStatus: typeof fileStatus = currentFileActivityMessage
    ? { tone: 'neutral', message: currentFileActivityMessage } : fileStatus ?? undefined
  const registrationAutosaveFailure = visibleFileStatus?.autosaveFailure
  const registrationDocumentAction = visibleFileStatus?.documentAction
  const fileStatusNotice = [
    registrationDocumentAction?.message,
    hasRecentRegistration ? musicXmlCopyActivity : undefined,
    visibleFileStatus?.notice ?? (registrationAutosaveFailure ? autosaveFailureMessage : undefined)
  ].filter(Boolean).join(' ')
  const currentPngNotice = pngNotice?.generation === documentGeneration.current ? pngNotice : undefined
  const currentPngDiagnostic = currentPngNotice?.details
  const pngDetailsInTools = currentPngDiagnostic === visibleFileStatus?.details ||
    currentPngDiagnostic === registrationDocumentAction?.details ? undefined : currentPngDiagnostic

  // A relocated PNG error gets one handoff within the current commit.
  const detachedPngReader = useRef<{
    diagnostic: StudioOperationDiagnostic
    selection?: { anchor: DiagnosticTextPoint; focus: DiagnosticTextPoint; reveal: boolean }
    scrollOffset?: number
    toggleFocused: boolean
  } | undefined>(undefined)
  const pngDiagnosticRef = useCallback((group: HTMLDivElement | null) => {
    if (!group || !currentPngDiagnostic) return
    const document = group.ownerDocument
    const toggle = group.querySelector<HTMLButtonElement>('button[aria-expanded]')
    const message = group.querySelector('.studio-warning-technical__message')
    const nodes = {
      meta: group.querySelector('.studio-warning-technical__meta')?.firstChild,
      message: message?.firstChild
    }
    const selection = document.getSelection()
    const point = (node: Node | null, offset: number): DiagnosticTextPoint | undefined => {
      if (node && node === nodes.meta) return { part: 'meta', offset }
      if (node && node === nodes.message) return { part: 'message', offset }
    }
    const detached = detachedPngReader.current
    if (detached?.diagnostic === currentPngDiagnostic && document.activeElement === document.body) {
      if (detached.selection) {
        const { anchor, focus } = detached.selection
        const anchorNode = nodes[anchor.part], focusNode = nodes[focus.part]
        if (anchorNode && focusNode && selection?.isCollapsed && toggle?.getAttribute('aria-expanded') === 'true') {
          selection.setBaseAndExtent(anchorNode, anchor.offset, focusNode, focus.offset)
          const intent = workspaceViewportIntent.current
          if (detached.selection.reveal) window.requestAnimationFrame(() => {
            const focusTarget = focusNode.parentElement
            if (!focusTarget || intent !== workspaceViewportIntent.current || document.activeElement !== document.body ||
                selection.anchorNode !== anchorNode || selection.anchorOffset !== anchor.offset ||
                selection.focusNode !== focusNode || selection.focusOffset !== focus.offset) return
            const position = document.createRange()
            position.setStart(focusNode, focus.offset)
            position.collapse(true)
            scrollWorkspaceTargetIntoView(focusTarget, position)
          })
        }
      } else if (detached.scrollOffset !== undefined && nodes.message && message && selection?.isCollapsed &&
                 toggle?.getAttribute('aria-expanded') === 'true') {
        const position = document.createRange()
        position.setStart(nodes.message, detached.scrollOffset)
        position.collapse(true)
        if (detached.toggleFocused) toggle.focus({ preventScroll: true })
        const focus = document.activeElement
        const reader = { group, intent: workspaceViewportIntent.current, insideDiagnostic: true }
        pngManualReader.current = reader
        window.requestAnimationFrame(() => {
          if (pngManualReader.current === reader && reader.intent === workspaceViewportIntent.current &&
              document.activeElement === focus && selection.isCollapsed) scrollWorkspaceTargetIntoView(message, position)
        })
      } else if (detached.toggleFocused && toggle) {
        toggle.focus()
        revealWorkspaceTarget(toggle)
      }
    }
    return () => {
      const active = document.activeElement
      const toggleFocused = active === toggle
      const reader = pngManualReader.current
      const manuallyMoved = reader?.group === group && reader.intent === workspaceViewportIntent.current
      const movedOutside = manuallyMoved && !reader.insideDiagnostic
      if (reader?.group === group) pngManualReader.current = undefined
      if (selection && !selection.isCollapsed && ownsReportTextSelection(active)) {
        const anchor = point(selection.anchorNode, selection.anchorOffset)
        const focus = point(selection.focusNode, selection.focusOffset)
        if (anchor && focus) {
          detachedPngReader.current = {
            diagnostic: currentPngDiagnostic,
            selection: { anchor, focus, reveal: !movedOutside },
            toggleFocused
          }
          return
        }
      }
      if (movedOutside) return
      const scrollOffset = manuallyMoved && (toggleFocused || active === document.body) && selection?.isCollapsed && message && nodes.message
          ? visibleReportTextOffset(message, nodes.message) : undefined
      if (toggleFocused || scrollOffset !== undefined)
        detachedPngReader.current = { diagnostic: currentPngDiagnostic, scrollOffset, toggleFocused }
    }
  }, [currentPngDiagnostic])
  useLayoutEffect(() => {
    // A hidden or replaced error has no matching destination in this commit.
    detachedPngReader.current = undefined
  })
  // Replacing the footer with another format must detach the PNG group before
  // its focused toggle is removed, even when the footer itself stays mounted.
  const renderOperationDetails = (details: StudioOperationDiagnostic, showOperation = false) => details === currentPngDiagnostic
    ? <StudioOperationDetails key="png" details={details} ref={pngDiagnosticRef} showOperation={showOperation} disclosure={{
        open: currentPngNotice?.detailsOpen ?? false,
        onOpenChange: detailsOpen => setPngNotice(notice => notice?.details === details ? { ...notice, detailsOpen } : notice)
      }} />
    : <StudioOperationDetails details={details} showOperation={showOperation} />

  const openCommandSearch = () => {
    workspaceFocusRequest.current += 1
    commandSearchRequest.current += 1
    commandSearchActive.current = true
    commandSearchOwner.current = { generation: documentGeneration.current, workspace: workspaceFocusRequest.current,
      origin: document.querySelector<HTMLElement>('.studio-application-menu [aria-haspopup="menu"][aria-expanded="true"]') ??
        (document.activeElement instanceof HTMLElement ? document.activeElement : undefined) }
    setCommandSearchOpen(true)
  }
  const closeCommandSearch = () => {
    if (!commandSearchActive.current) return
    commandSearchActive.current = false
    const request = ++commandSearchRequest.current, owner = commandSearchOwner.current
    const origin = document.activeElement
    setCommandSearchOpen(false)
    requestAnimationFrame(() => {
      if (request !== commandSearchRequest.current || owner?.generation !== documentGeneration.current || owner.workspace !== workspaceFocusRequest.current || !owner.origin?.isConnected) return
      if (document.activeElement !== document.body && document.activeElement !== origin && document.activeElement !== owner.origin) return
      owner.origin.focus()
    })
  }
  const runSearchCommand = (id: string) => {
    if (!commandSearchActive.current) return
    commandSearchActive.current = false
    const request = ++commandSearchRequest.current, owner = commandSearchOwner.current
    setCommandSearchOpen(false)
    requestAnimationFrame(() => {
      if (request !== commandSearchRequest.current || owner?.generation !== documentGeneration.current || owner.workspace !== workspaceFocusRequest.current) return
      // Resolve live enablement after modal cleanup, not a stale search result.
      const menu = applicationMenusRef.current.find(menu => id.startsWith(`${menu.id}:`))
      const command = menu?.commands.find(command => `${menu.id}:${command.id}` === id)
      if (!command || command.disabled) return
      if (owner.origin?.isConnected) owner.origin.focus()
      command.onSelect()
    })
  }
  const toggleConcertPitch = () => {
    if (concertReadOnly) {
      concertSource.current = undefined
      setConcertPreview(undefined)
      return
    }
    if (!allowConfirmedInputForAction(concertPitchDraftMessage)) return
    if (noteInputState || metadataEdit) {
      showDocumentActionResult({ tone: 'neutral', message: concertPitchDraftMessage })
      return
    }
    const projection = createConcertPitchView(score)
    if (!projection.score) {
      showDocumentActionResult({ tone: 'neutral', message: projection.reason })
      return
    }
    clearPaletteMeasureDrag()
    setMeasureContextMenu(undefined)
    setMetadataActionsOpen(false)
    clearDocumentAction(concertPitchDraftMessage)
    concertSource.current = score
    setConcertPreview({ written: score, display: projection.score })
  }
  const measureSelectionBlockedByInput = mode !== 'select' || Boolean(noteInputState || pendingSlurAnchorEventId)
  const currentMeasureTarget = measureSelectionBlockedByInput || activeEventMark || activeMeasureTextRequest
    ? undefined
    : selectedEventLocation?.address
  const selectCurrentMeasure = () => {
    if (!currentMeasureTarget) return
    if (!allowScoreSelection() || !allowConfirmedInputForAction(draftActionMessage('현재 마디를 선택하세요.'))) return
    setMeasureContextMenu(undefined)
    scoreCanvas.current?.focus({ preventScroll: true })
    selectAndReveal({ type: 'measure', measureId: currentMeasureTarget.measureId, address: currentMeasureTarget })
  }
  const applicationMenus: readonly StudioMenuDefinition[] = [
        {id:'file',label:'파일',commands:[
          {id:'new',label:'새 악보 만들기',group:'project',onSelect:openNewScoreWizard},
          {id:'open',label:'프로젝트 열기',group:'project',disabled:openingNative || !window.inC?.project,onSelect:()=>void openNativeProject()},
          {id:'save',label:'프로젝트 저장',group:'project',disabled:savingNative || savingMusicXml || !window.inC?.project,onSelect:()=>void saveNativeProject()},
          {id:'save-as',label:'프로젝트 다른 이름으로 저장',group:'project',disabled:savingNative || savingMusicXml || !window.inC?.project,onSelect:()=>void saveNativeProject(true)},
          {id:'import',label:'MusicXML 가져오기',group:'exchange',disabled:openingMusicXml,onSelect:()=>void importMusicXml()},
          {id:'xml-save',label:'MusicXML로 저장',group:'exchange',disabled:savingMusicXml || savingNative,onSelect:()=>void saveMusicXml()},
          ...(showTimingCopy ? [{
            id: 'xml-timing-copy-settings', label: '재생 길이 사본 설정', group: 'exchange', disabled: exportingMusicXml,
            onSelect: () => openToolbarWorkspace('export', '#studio-timing-copy:not(:disabled)')
          }] : []),
          {id:'export',label:'내보내기 설정',group:'exchange',onSelect:()=>openToolbarWorkspace('export',concertReadOnly ?
            '.studio-export-tools [aria-label="PDF 변환"]' : '.studio-page-setup [role="combobox"]:not(:disabled)')},
          {id:'png-tools',label:'PNG 출력 설정',group:'exchange',disabled:pngBusy,onSelect:()=>openToolbarWorkspace('export','.studio-export-tools [aria-label="PNG 출력 설정"] [role="combobox"]:not(:disabled)')},
          {id:'backups',label:'프로젝트 백업',group:'recovery',disabled:!window.inC?.project?.listBackups,onSelect:()=>setNativeBackupsOpen(true)},
          {id:'file-tools',label:'파일 작업 열기',group:'recovery',onSelect:()=>openToolbarWorkspace('file','[aria-label="파일 작업"] button')}
        ]},
        {id:'edit',label:'편집',commands:[
          {id:'undo',keyShortcuts:shortcutAria('undo'),label:'실행 취소',group:'history',disabled:concertReadOnly||undoStack.length===0,onSelect:undo},
          {id:'redo',keyShortcuts:shortcutAria('redo'),label:'다시 실행',group:'history',disabled:concertReadOnly||redoStack.length===0,onSelect:redo},
          {id:'cut',keyShortcuts:shortcutAria('cut'),label:'선택 음표·쉼표 잘라내기',group:'selection',disabled:concertReadOnly||!cutClipboard,disabledReason:cutSelectionReason,onSelect:cutSelection},
          {id:'copy',keyShortcuts:shortcutAria('copy'),label:copySelectionLabel,group:'selection',disabled:!canCopySelection,disabledReason:copySelectionReason,onSelect:copySelection},
          {id:'paste',keyShortcuts:shortcutAria('paste'),label:pasteSelectionLabel,searchTerms:['붙여넣기'],group:'selection',disabled:concertReadOnly||!canPasteSelection,disabledReason:pasteSelectionReason,onSelect:pasteSelection},
          {id:'clear',label:clearSelectionLabel,group:'selection',disabled:concertReadOnly||!canClearSelection,disabledReason:clearSelectionReason,onSelect:clearSelection},
          {id:'select-current-measure',label:'현재 마디 선택',searchTerms:['마디 전체 선택'],group:'selection',
            disabled:!currentMeasureTarget,disabledReason:measureSelectionBlockedByInput
              ? '현재 입력을 확정하거나 취소한 뒤 마디를 선택하세요.'
              : '악보에서 음표나 쉼표 하나를 선택해 주세요.',onSelect:selectCurrentMeasure},
          {id:'shortcut-settings',label:'단축키 설정…',group:'preferences',onSelect:()=>setShortcutSettingsOpen(true)}
        ]},
        {id:'view',label:'보기',commands:[
          {id:'palette',label:'팔레트',checked:dockShown('palette'),onSelect:()=>toggleDock('palette')},
          {id:'properties',label:'속성',checked:dockShown('properties'),onSelect:()=>toggleDock('properties')},
          {id:'dock-layouts',label:'도크 배치…',onSelect:()=>{
            if (!allowConfirmedInputForAction('미확정 문서 입력을 확정하거나 취소한 뒤 도크 배치를 여세요.')) return
            workspaceFocusRequest.current+=1;workspaceViewportIntent.current+=1;setDockLayoutDialogOpen(true)
          }},
          {id:'mixer',label:'믹서',checked:mixerOpen,onSelect:toggleMixer},
          {id:'score-view',label:'총보·파트보 보기',onSelect:()=>openToolbarWorkspace('view','.studio-score-view [role="combobox"]:not(:disabled)')},
          {id:'concert-pitch',label:'실음 보기',checked:concertReadOnly,onSelect:toggleConcertPitch},
          {id:'guides',label:'페이지 여백 가이드',checked:showPageMarginGuides,onSelect:()=>setShowPageMarginGuides(value=>!value)},
          {id:'score',label:'악보로 이동',onSelect:focusScore}
        ]},
        {id:'add',label:'추가',commands:[
          {id:'notation',label:'표기 팔레트 열기',disabled:concertReadOnly,onSelect:()=>openToolbarWorkspace('palette','.studio-notation-palette input[type="search"]')},
          {id:'signatures',label:'음자리표·조표·박자표 팔레트',group:'notation',disabled:concertReadOnly,onSelect:()=>openPaletteFamily('음자리표·조표·박자표')},
          {id:'duplet-input',label:'2연음 입력(2:3)',group:'notation',disabled:concertReadOnly||Boolean(noteInputState?.tupletInput)||(!noteInputState&&(Boolean(activeSpanReference)||eventLocation?.event.type!=='rest')),onSelect:()=>startFixedTupletFromMenu(dupletPreset,'2연음을 입력할 빈 위치 또는 쉼표를 선택하세요.')},
          {id:'quintuplet-input',label:'다섯잇단음표 입력(5:4)',group:'notation',disabled:concertReadOnly||Boolean(noteInputState?.tupletInput)||(!noteInputState&&(Boolean(activeSpanReference)||eventLocation?.event.type!=='rest')),onSelect:()=>startFixedTupletFromMenu(quintupletPreset,'다섯잇단음표를 입력할 빈 위치 또는 쉼표를 선택하세요.')},
          {id:'septuplet-input',label:'7연음 입력(7:4)',group:'notation',disabled:concertReadOnly||Boolean(noteInputState?.tupletInput)||(!noteInputState&&(Boolean(activeSpanReference)||eventLocation?.event.type!=='rest')),onSelect:()=>startFixedTupletFromMenu(septupletPreset,'7연음을 입력할 빈 위치 또는 쉼표를 선택하세요.')},
          {id:'dynamics',label:'셈여림 팔레트',group:'notation',disabled:concertReadOnly,onSelect:()=>openPaletteFamily('셈여림')},
          {id:'ranges',label:'범위 기호 팔레트',group:'notation',disabled:concertReadOnly,onSelect:()=>openPaletteFamily('범위 기호')},
          {id:'text',label:'텍스트 표기 팔레트',group:'notation',disabled:concertReadOnly,onSelect:()=>openPaletteFamily('텍스트')},
          {id:'repeats',label:'반복·볼타 팔레트',group:'notation',disabled:concertReadOnly,onSelect:()=>openPaletteFamily('반복·볼타')},
          {id:'lyrics',label:'가사 및 코드',disabled:concertReadOnly,onSelect:openLyricWorkspace}
        ]},
        {id:'format',label:'형식',commands:[
          {id:'metadata',label:'악보 정보 편집',disabled:concertReadOnly,onSelect:()=>setMetadataActionsOpen(true)},
          {id:'score-settings',label:'악보 설정',disabled:concertReadOnly,onSelect:()=>openToolbarWorkspace('measure','[aria-label="악보 편집"] input:not(:disabled)')},
          {id:'first-measure',label:'첫 마디 길이…',disabled:concertReadOnly||isTupletInput,onSelect:()=>{
            if(playback.status==='playing')playback.pause()
            setPickupDialogOwner({generation:documentGeneration.current,score})
          }},
          {id:'page-settings',label:'PDF 페이지 설정',disabled:concertReadOnly,onSelect:()=>openToolbarWorkspace('export','.studio-page-setup [role="combobox"]:not(:disabled)')}
        ]},
        {id:'tools',label:'도구',commands:[
          {id:'command-search',label:'명령 검색',onSelect:openCommandSearch},
          {id:'note-settings',label:'선택 속성 열기',disabled:concertReadOnly,onSelect:()=>openToolbarWorkspace('note','.studio-selected-properties button:not(:disabled),.studio-span-properties button:not(:disabled)')},
          {id:'move-note-voice',label:'선택 음표 성부 이동',disabled:concertReadOnly || !selectedNote || Boolean(noteInputState) || selection.type!=='event' || Boolean(activeSpanReference) || Boolean(activeMeasureTextRequest),onSelect:()=>openToolbarWorkspace('note','.studio-voice-move [role="combobox"]')},
          {id:'span-finder',label:'범위 표기 찾기',disabled:concertReadOnly,onSelect:()=>openToolbarWorkspace('span-properties','.studio-span-properties [role="combobox"]')},
          {id:'playback',label:'재생 도구',onSelect:openMixer}
        ]},
        {id:'help',label:'도움말',commands:[
          {id:'manual',label:'사용설명서',onSelect:()=>setManualOpen(true)},
          {id:'shortcuts',label:'단축키 도움말',onSelect:()=>setShortcutHelpOpen(true)}
        ]}
      ]
  applicationMenusRef.current = applicationMenus
  const currentRecentMusicXmlRead = readingRecentMusicXml?.generation === documentGeneration.current &&
    readingRecentMusicXml.intent === documentOpenIntent.current ? readingRecentMusicXml : undefined
  const recentFileTitle = ({ fileName, filePath }: Pick<RecentMusicXmlFile, 'fileName' | 'filePath'>) => {
    const nameKey = fileName.normalize('NFC')
    const sameName = recentMusicXmlFiles.filter(file => file.filePath !== filePath && file.fileName.normalize('NFC') === nameKey)
    if (!sameName.length) return fileName
    const folder = filePath.endsWith(fileName) ? filePath.slice(0, -fileName.length) : filePath
    let commonLength = 0
    while (commonLength < folder.length && sameName.every(file => file.filePath[commonLength] === folder[commonLength])) {
      commonLength += 1
    }
    const commonPrefix = folder.slice(0, commonLength)
    const folderStart = Math.max(commonPrefix.lastIndexOf('/'), commonPrefix.lastIndexOf('\\')) + 1
    return `${fileName} · ${folder.slice(folderStart) || folder || filePath}`
  }

  return (
    <DocumentDraftContext.Provider value={documentDrafts}>
    <main
      onBlurCapture={revealWorkspaceValidation}
      onKeyDownCapture={event => {
        // Public buttons retain native activation. Composition confirmation
        // belongs to the IME, not to an editor command or workspace navigation.
        // Editable fields keep their own candidate/commit handling unchanged.
        if (!(event.target instanceof Element) || event.target.closest('.performance-lab') ||
          !event.target.closest('button')?.closest('.ddirori')) return
        if (event.nativeEvent.isComposing || event.keyCode === 229 || event.key === 'Process') {
          if (event.key === 'Enter' || event.key === ' ') event.preventDefault()
          event.stopPropagation()
        }
      }}
      onFocusCapture={event => {
        const target = event.target
        // Reuse footer clearance for export and input navigation. New focus or manual
        // viewport navigation cancels this deferred reveal.
        if (target.closest('.studio-warning-report,.studio-export-tools,.studio-tempo-tools,.studio-input-target,.studio-measure-tools')) {
          const intent=workspaceViewportIntent.current
          window.requestAnimationFrame(() => { if(intent===workspaceViewportIntent.current&&!isPngManualReader(target))revealWorkspaceTarget(target) })
        }
        if (target.matches('.notation-event,.notation-span-target,.notation-rehearsal-mark[role="button"],.notation-system-text-target[role="button"],.notation-staff-text-target[role="button"],.notation-expression-text-target[role="button"],.notation-dynamic-target[role="button"],.notation-harmony-target[role="button"]') && target.closest('.score-canvas')) menuScoreFocusOrigin.current = target
        else if (!target.closest('.studio-application-menu')) menuScoreFocusOrigin.current = null
      }}
      className={`app-shell${startScreenVisible ? ' app-shell--start' : ''}${
        pdfExporting ? ' app-shell--pdf-export' : ''
      }`}
    >
      {commandSearchOpen ? <StudioCommandSearch theme={studioTheme} menus={applicationMenus} onClose={closeCommandSearch} onRun={runSearchCommand} /> : null}
      {manualOpen ? <StudioManual theme={studioTheme} onClose={() => setManualOpen(false)} /> : null}
      {pdfExporting ? (
        <style>
          {`@page { size: ${pdfSnapshot?.plan.pageCssSize ?? printLayoutPlan.pageCssSize}; margin: ${pdfSnapshot?.plan.pageMarginMm ?? printLayoutPlan.pageMarginMm}mm; background: #ffffff; }`}
        </style>
      ) : null}
      {pdfExporting && pdfSnapshot ? <PdfSnapshot snapshot={pdfSnapshot} rootRef={pdfSnapshotRoot} /> : null}
      {pngSnapshot?.generation === documentGeneration.current ? <PdfSnapshot snapshot={pngSnapshot} rootRef={pngSnapshotRoot} kind="image"/> : null}
      {startScreenVisible ? (
        <section ref={startupScreen} className="start-screen studio-start ddirori" data-theme={studioTheme} data-density="compact" aria-labelledby="start-screen-title"
          onFocusCapture={() => { workspaceFocusRequest.current += 1 }}
          onKeyDownCapture={event => {
            if (!event.nativeEvent.isComposing && event.keyCode !== 229 && !isTextEditingTarget(event.target) &&
              ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) workspaceViewportIntent.current += 1
          }}>
          <div className="studio-start__content">
            <ProductSignature product="studio" name="Studio" />
            <div className="studio-welcome">{recentMusicXmlFiles.length === 0 && !recoverySnapshot ? <Bach size={64} /> : null}<Text as="h1" variant="screenTitle" id="start-screen-title">새 악보를 만들어 볼까요?</Text></div>
            <div className="start-actions" aria-label="시작 작업">
              <Button aria-label="새 악보 만들기" onClick={openNewScoreWizard}>
                <span className="studio-start-action__content"><FilePlus2 aria-hidden="true" size={18} strokeWidth={1.75} />
                  <Text variant="action">새 악보 만들기</Text><Text variant="description">조표, 박자표, 마디 수를 정하고 시작합니다.</Text></span>
              </Button>
              <Button kind="secondary" aria-label="MusicXML 가져오기" busy={openingMusicXml} onClick={() => { void importMusicXml() }}>
                <span className="studio-start-action__content"><FileUp aria-hidden="true" size={18} strokeWidth={1.75} />
                  <Text variant="action">MusicXML 가져오기</Text><Text variant="description">다른 사보 도구에서 만든 악보를 불러옵니다.</Text></span>
              </Button>
              <Button kind="secondary" aria-label={recoverySnapshot ? '복구본 열기' : '복구본 없음'} disabled={!recoverySnapshot} onClick={recoverAutosave}>
                <span className="studio-start-action__content"><RotateCcw aria-hidden="true" size={18} strokeWidth={1.75} />
                  <Text variant="action">{recoverySnapshot ? '복구본 열기' : '복구본 없음'}</Text>
                  <Text variant="description">{recoverySnapshot ? `${recoverySnapshot.metadata.title} · ${formatRecoveryTime(recoverySnapshot.metadata.updatedAt)}` : '자동저장된 작업이 있으면 여기에 표시됩니다.'}</Text></span>
              </Button>
              <Button kind="secondary" aria-label="프로젝트 열기" busy={openingNative} onClick={() => { void openNativeProject() }} disabled={!window.inC?.project}>
                <span className="studio-start-action__content"><FileMusic aria-hidden="true" size={18} strokeWidth={1.75} /><Text variant="action">프로젝트 열기</Text></span>
              </Button>
              <Button kind="secondary" aria-label="프로젝트 백업" onClick={() => setNativeBackupsOpen(true)} disabled={!window.inC?.project?.listBackups}>
                <span className="studio-start-action__content"><RotateCcw aria-hidden="true" size={18} strokeWidth={1.75} /><Text variant="action">프로젝트 백업</Text></span>
              </Button>
            </div>
            <section aria-label="최근 악보 파일" className="recent-files">
              <header className="recent-files__header">
                <div className="studio-start__recent-title"><Clock3 aria-hidden="true" size={18} strokeWidth={1.75} /><Text as="h2" variant="itemTitle">최근 악보</Text></div>
                {missingRecentFilePath ? <Button kind="quiet" onClick={removeMissingRecentMusicXml}>목록에서 지우기</Button> : null}
              </header>
              {recentIndexRepair ? <Button kind="secondary" busy={recentIndexRepair === 'busy'} focusableWhileBusy onClick={repairRecentMusicXml}>
                손상된 목록 보관 후 다시 시작
              </Button> : null}
              {currentRecentMusicXmlRead && !recentMusicXmlFiles.some(file => file.filePath === currentRecentMusicXmlRead.filePath)
                ? <Text as="p" variant="description" role="status" aria-label={`${recentFileTitle(currentRecentMusicXmlRead)} 읽기 상태`}>
                  {recentFileTitle(currentRecentMusicXmlRead)} · 불러오는 중
                  </Text> : null}
              {recentMusicXmlFiles.length > 0 ? <div className="recent-files__list">
                {recentMusicXmlFiles.map(file => <Item key={file.filePath} flat title={recentFileTitle(file)} subtitle={formatRecoveryTime(file.openedAt)}
                  trailing={currentRecentMusicXmlRead?.filePath === file.filePath
                    ? <Text variant="description" role="status" aria-label={`${recentFileTitle(file)} 읽기 상태`}>불러오는 중</Text>
                    : file.filePath === missingRecentFilePath ? <Text variant="description">파일을 찾을 수 없음</Text> : undefined}
                  onOpen={() => { void openRecentMusicXml(file) }} />)}
              </div> : recentIndexRepair ? null : <Text as="p" variant="description">아직 최근 파일이 없습니다.</Text>}
            </section>
            <Button kind="quiet" onClick={() => setManualOpen(true)}>사용설명서</Button>
            {fileStatus ? <div ref={startupFeedbackBanner} className="studio-start__feedback"><Banner kind={fileStatus.tone === 'error' ? 'error' : 'info'}><Text>{fileStatus.message}</Text></Banner></div> : null}
            {fileStatus?.details ? <StudioOperationDetails details={fileStatus.details} /> : null}
            <MusicXmlReportPanel report={musicXmlReport} theme={studioTheme} />
          </div>
        </section>
      ) : (
        <>
      <section className="studio-document studio-document--system ddirori" data-theme={studioTheme} data-density="compact" aria-label="문서 상태"
        onKeyDown={event=>{if((event.target as HTMLElement).closest('[role="radiogroup"],[role="combobox"]')&&!event.metaKey&&!event.ctrlKey&&!event.altKey)event.stopPropagation()}}>
        <Text as="h1" variant="itemTitle">{`문서: ${score.title || '제목 없음'}`}</Text>
        <Text role="status" variant="description" className="studio-document__state">{fileSaveMessage ? '저장 중' : autosaveRevision > 0 ? '저장하지 않은 변경' : '변경 없음'}</Text>

        <section
          className="studio-workspace-tools ddirori"
          data-theme={studioTheme}
          data-density="compact"
          aria-label="작업 영역 도구"
          onKeyDown={event=>{if(event.key==='Enter'||event.key===' ')event.stopPropagation()}}
        >
          {!concertReadOnly ? <StudioMetadataActions theme={studioTheme} open={metadataActionsOpen} onOpenChange={setMetadataActionsOpen}
            partView={scoreViewMode === 'part' && Boolean(livePartViewPart)} onEdit={beginMetadataEdit} onNavigateToScore={focusScore} /> : null}
          <Button kind="quiet" className="studio-score-navigation" aria-label="악보로 이동" aria-keyshortcuts="F6"
            title="악보로 이동 · F6으로 악보와 도구 사이 이동" onClick={focusScore}
            onKeyDown={event => {
              if (isWorkspaceNavigation(event)) { event.preventDefault(); event.stopPropagation(); focusScore() }
              else if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
            }}>악보로 이동</Button>
          <span className="studio-workspace-tools__anchor" ref={node=>{paletteToggle.current=node?.querySelector('button')??null}}>
            <Tooltip text="팔레트 표시/숨기기"><IconButton label="팔레트 표시" selected={dockShown('palette')} aria-controls="studio-palette"
              onClick={()=>toggleDock('palette')}><PanelLeft size={18} strokeWidth={1.75} aria-hidden="true" /></IconButton></Tooltip>
          </span>
          <span className="studio-workspace-tools__anchor" ref={node=>{propertiesToggle.current=node?.querySelector('button')??null}}>
            <Tooltip text="속성 표시/숨기기"><IconButton label="속성 표시" selected={dockShown('properties')} aria-controls="studio-properties"
              onClick={()=>toggleDock('properties')}><PanelRight size={18} strokeWidth={1.75} aria-hidden="true" /></IconButton></Tooltip>
          </span>
        </section>
      </section>
      <StudioApplicationMenu theme={studioTheme} menus={applicationMenus} onFocusIntent={() => { workspaceFocusRequest.current += 1 }}
        onNavigationKeyDown={event => {
          if (isWorkspaceNavigation(event)) {
            event.preventDefault(); event.stopPropagation(); focusScore()
          }
        }} />

      <div className="studio-command-bars ddirori" data-theme={studioTheme}>
      {concertReadOnly ? <section className="studio-note-toolbar ddirori" data-theme={studioTheme} data-density="compact"
        aria-label="실음 보기" onKeyDown={event=>{if(event.key==='Enter'||event.key===' ')event.stopPropagation()}}>
        <div className="studio-note-toolbar__commands">
          <Text role="status" variant="label">실음 보기 · 읽기 전용</Text>
          <Button kind="quiet" onClick={() => { toggleConcertPitch(); focusScore() }}>기보음 보기로 돌아가기</Button>
        </div>
      </section> : <StudioNoteToolbar theme={studioTheme} inputActive={Boolean(noteInputState)}
        onNavigationKeyDown={returnToScoreOnF6}
        rhythmDisabled={Boolean(activeSpanReference) && !noteInputState}
        durationLockReason={compoundInputRest
          ? '이 위치에서는 기존 잇단음표 쉼표의 음가와 점을 사용합니다.'
          : noteInputState?.tupletInput?.nested
            ? `안쪽 셋잇단 입력 중에는 ${durationLabels[activeDurationValue]} 세 칸으로 고정됩니다.`
            : undefined}
        context={noteInputState ? '다음 입력' : activeSpanReference ? '선택한 범위 표기 · 음표 입력으로 전환해 사용하세요' : selection.type === 'range' ? '선택한 범위' : eventLocation ? '선택한 표기' : '입력 준비'}
        duration={activeDurationValue} options={durations.map(value => ({ value, label: durationShortcuts[value] ? `${durationLabels[value]}, 단축키 ${durationShortcuts[value]}` : durationLabels[value] }))}
        dots={activeDots} canAddDot={canAddDot} canRemoveDot={canRemoveDot} dotsDisabled={isTupletInput || Boolean(compoundInputRest)}
        dotLockReason={dotTremoloConflict}
        tieSelected={tieSelected} tieEnabled={Boolean(tieCommand)} tieBlockedReason={tieBlockedByTremolo ? tremoloTieConflict : undefined} tupletActive={isTupletInput} tupletNumber={toolbarTupletNumber}
        tupletLabel={isTupletInput ? `${tupletInputLabel(noteInputState?.tupletInput)} 입력 취소, 단축키 ${tripletPreset.shortcut} 또는 Esc` : selectedTupletForAction ? `${tupletInputLabel(selectedTupletForAction)} 해제, 단축키 ${tripletPreset.shortcut}` : `셋잇단음표 적용 또는 입력 준비, 단축키 ${tripletPreset.shortcut}`}
        restEnabled={noteInputState ? !inputTremoloPair : !activeSpanReference && (
          (selection.type === 'event' && eventLocation?.event.type === 'note' && !selectedTremoloPair) || Boolean(rangeRestResult?.command)
        )}
        restHint={noteInputState ? (inputTremoloPair ? inputRestTremoloConflict : undefined)
          : selectedTremoloPair ? openTremoloEditConflict : selection.type === 'range' ? rangeRestHint : undefined}
        onRest={noteInputState ? enterRest : convertSelectionToRest}
        onInput={() => { setSpanSelection(undefined); setToolbarCategory('note'); toggleNoteInputMode() }}
        graceEnabled={!noteInputState && !activeSpanReference && selection.type === 'event' && eventLocation?.event.type === 'note'}
        graceSelected={eventLocation?.event.type === 'note' && Boolean(eventLocation.event.graceNotes?.length)} onGrace={toggleGraceNote}
        graceConvertEnabled={Boolean(graceConversion.command)} graceConvertReason={graceConversion.reason} onGraceConvert={convertSelectedGrace}
        onDuration={changeDuration} onDots={changeDots} onTie={toggleTie} onTuplet={toggleTuplet}
        accidental={noteInputState ? noteInputState.accidental : selectedPitchAlter}
        accidentalEnabled={accidentalEnabled && (!activeSpanReference || Boolean(noteInputState))}
        onAccidental={changeAccidental}
        targetControls={<StudioInputTarget key={`input-target:${documentGeneration.current}`} staffOptions={staffTargetOptions} staff={activeStaffTargetValue} voice={activeVoiceNumber}
          enabled={!activeSpanReference && Boolean(resolveVoiceSwitchLocation(score, selection, noteInputState))}
          inputActive={Boolean(noteInputState)} onStaff={switchActiveStaff} onVoice={switchActiveVoice}/> }>
      <section className="studio-input-context" data-theme={studioTheme} data-density="compact"
        aria-label="다음 입력" data-input-active={Boolean(noteInputState)}>
        <Text as="h2" variant="label">다음 입력</Text>
        <Text as="output" variant="description" aria-label="다음 입력 설정">
          {durationLabels[noteInputState?.duration.value ?? durationValue]} · 점 {noteInputState?.duration.dots ?? 0}
          {noteInputState?.accidental !== undefined ? ` · ${noteInputState.accidental === -1 ? '플랫' : noteInputState.accidental === 1 ? '샤프' : '제자리표'}` : ' · 임시표 자동'}
        </Text>
        <Text variant="description" className="studio-input-context__state">{noteInputState ? inputModeLabel : '대기'}</Text>
        {firstSession && !hasFirstNote ? <Text as="p" variant="description" className="studio-first-input" role="note" aria-label="첫 입력 안내">
          {noteInputState ? 'A–G로 음을 넣거나 쉼표 넣기를 선택하세요.' : 'N으로 음표 입력을 켜고 첫 음을 넣어 보세요.'}
        </Text> : null}
      </section>
      </StudioNoteToolbar>}
      <StudioPlayback onNavigationKeyDown={returnToScoreOnF6}
        metronomeEnabled={metronomeEnabled} metronomeReason={metronomeReason} onMetronome={()=>setMetronomeEnabled(value=>!value)} theme={studioTheme} status={playback.status} position={playback.positionBeat} total={playback.totalBeats}
        practiceLoopLabel={practiceLoopRange?.label} practiceLoopReason={practiceLoopReason}
        onPracticeLoop={()=>{if(practiceLoopRange)setPracticeLoopSession(undefined);else if(!practiceLoopReason&&practiceLoopPlan.range)setPracticeLoopSession({score,range:practiceLoopPlan.range})}}
        loading={playback.audioState === 'loading' || playback.previewing}
        playDisabledReason={playback.audioState === 'loading' ? '피아노 음원을 준비하고 있습니다.' : isTupletInput ? `${tupletInputLabel(noteInputState?.tupletInput)} 입력을 완료하거나 취소한 뒤 재생해 주세요.` : undefined}
        following={playbackViewport.following} onFollow={playbackViewport.toggleFollowing}
        rewindAvailable={practiceLoopRange
          ? playback.positionBeat !== practiceLoopRange.startBeat
          : playback.positionBeat !== 0 || canRewindSelection}
        mixerOpen={mixerOpen} onStart={rewindPlayback} onPlay={playFromSelection} onPause={playback.pause} onStop={stopPlayback} onMixer={toggleMixer} />
      <StudioPiano onNavigationKeyDown={returnToScoreOnF6} theme={studioTheme} state={playback.audioState} progress={playback.audioProgress}
        error={playback.audioError || pianoExpression.error} errorDetails={playback.audioError ? playback.audioErrorDetails : undefined} sustain={playback.sustain} onSustain={playback.setSustain}
        natural={naturalPiano} onNatural={enabled => { stopPlayback(); setNaturalPiano(enabled) }}
        preparing={pianoExpression.preparing} playing={playback.status === 'playing'}
        onPreview={() => { void playback.previewNote() }} />
      {performanceLabEnabled && <PerformanceLab score={score} theme={studioTheme}
        onChange={setExpressionProfile} onStop={stopPlayback} />}
      </div>

      {firstSession && hasFirstNote && !firstProjectSaved.current ? <section className="studio-first-save ddirori" onKeyDown={handleResultKeyDown} data-theme={studioTheme} data-density="compact" aria-label="첫 프로젝트 저장">
        <Text role="status">{savingNative ? '프로젝트 파일 저장 중' : '편집 가능한 원본을 프로젝트 파일로 남겨 주세요.'}</Text>
        <Button kind="secondary" aria-label="프로젝트 파일 저장" busy={savingNative} disabled={savingMusicXml || !window.inC?.project} onClick={() => { void saveNativeProject() }}>프로젝트 파일 저장</Button>
      </section> : null}
      {firstAchievement && firstAchievement.generation === documentGeneration.current && firstAchievement.score === score ? <section className="studio-result ddirori" onKeyDown={handleResultKeyDown} data-theme={studioTheme}>
        <Banner kind="success" action={<IconButton label="첫 저장 알림 닫기" onClick={() => setFirstAchievement(undefined)}><X size={18} strokeWidth={1.75} aria-hidden="true" /></IconButton>}><div className="studio-welcome"><Bach size={48} expression="happy" /><Text>첫 악보를 파일로 저장했어요.</Text></div></Banner>
      </section> : null}
      {currentPdfResult ? <section className="studio-result ddirori" onKeyDown={handleResultKeyDown} data-theme={studioTheme} data-density="compact" aria-label="PDF 출력 결과">
        <Banner action={<><Button kind="secondary" onClick={() => setScoreGuideOpen(true)}>가져오는 방법</Button><IconButton label="PDF 출력 결과 닫기" onClick={() => {setPdfResult(undefined);setScoreGuideOpen(false)}}><X size={18} strokeWidth={1.75} aria-hidden="true" /></IconButton></>}>
          <Text as="h2" variant="itemTitle">PDF로 연습 이어가기</Text>
          <Text as="p" variant="description">{currentPdfResult.fileName} · 프로젝트와 별도로 만든 PDF 사본입니다.</Text>
        </Banner>
        {currentPdfResult.lyricOverlap ? <Banner kind="warning">
          <Text>PDF에 겹치는 가사가 있습니다. 가사와 마디 배치를 확인한 뒤 다시 출력해 주세요.</Text>
        </Banner> : null}
        {currentPdfResult.lyricClipped ? <Banner kind="warning">
          <Text>PDF에서 지면 밖으로 나가는 가사가 있습니다. 가사와 마디 배치를 확인해 주세요.</Text>
        </Banner> : null}
        {currentPdfResult.harmonyClipped ? <Banner kind="warning">
          <Text>PDF에서 지면 밖으로 나가는 코드 심벌이 있습니다. 코드 심벌과 마디 배치를 확인해 주세요.</Text>
        </Banner> : null}
        {currentPdfResult.pageTargetExceeded ? <Banner kind="warning">
          <Text>목표 {currentPdfResult.source.plan.targetPages}장에 맞추기 어려운 배치입니다. PDF 페이지 수를 확인하고, 용지나 악보단 배치를 조정해 주세요.</Text>
        </Banner> : null}
      </section> : null}





      <section
        className="studio-notation-tools ddirori"
        data-theme={studioTheme} data-density="compact"
        aria-label="표기 객체"
        hidden={concertReadOnly || toolbarCategory !== 'notation'}
      >
        <StudioRangeTools
          hairpin={selectedRangeHairpin?.type}
          slur={Boolean(selectedRangeSlur || (selection.type === 'event' && pendingSlurAnchorEventId === selection.eventId))}
          octave={selectedRangeOctave?.type}
          canHairpin={canApplyRangeHairpin} canSlur={canApplySlur} canOctave={canApplyNoteSpan}
          onHairpin={toggleHairpin} onSlur={toggleSlur} onOctave={toggleOctaveShift}
          tremolo={selectedRangeTremolo && { active: selectedRangeTremolo.active, onToggle: () => {
            if (!allowConfirmedInputForAction(draftActionMessage('다시 시도해 주세요.'))) return
            if (executeCommand(selectedRangeTremolo.command)) showDocumentActionResult({ tone: 'neutral',
              message: selectedRangeTremolo.active ? '교대 트레몰로를 해제했습니다.' : '교대 트레몰로 두 획을 추가했습니다.' })
          } }}
        />
        <StudioMeasureNotation enabled={canEditMeasureNotation} clefEnabled={canChangeMeasureClef}
          owner={JSON.stringify([documentGeneration.current,activeStructurePart?.id,activeStructureStaff?.id,activeMeasureId])}
          clef={activeClefId}
          clefs={clefOptionsWithCurrent(measureLocation?.measure.clef)}
          onClef={changeClef}
          onText={() => { selectSpan(undefined); openToolbarWorkspace('note','[aria-label="선택 요약 보표 글자"]') }}
          onDynamic={() => { selectSpan(undefined); openToolbarWorkspace('note','.studio-selected-properties__dynamic-value [role="combobox"]') }}/>

        {activeMeasureId ? (
          <StudioRepeatTools
            key={`${documentGeneration.current}:${activeMeasureId}:${activeRepeatScope?.location.measure.id ?? "none"}`}
            scope={activeRepeatScope?.label}
            start={Boolean(activeRepeatScope?.location.measure.repeat?.start)}
            end={Boolean(activeRepeatScope?.location.measure.repeat?.end)}
            times={activeRepeatScope?.location.measure.repeat?.times ?? 2}
            volta={activeRepeatScope?.volta?.number}
            voltaPasses={activeRepeatScope?.volta?.passes}
            enabled={Boolean(measureLocation && activeRepeatScope)}
            onStart={toggleRepeatStart} onEnd={toggleRepeatEnd} onTimes={changeRepeatTimes}
            onVolta={number => applyVoltaRange(activeMeasureId, number)}
            voltaPassEditor={activeRepeatScope?.voltaPassEdit ? {
              scope: activeRepeatScope.voltaPassEdit,
              onChange: mark => {
                const scope = activeRepeatScope.voltaPassEdit!
                const measures = updateVoltaPassEdit(activeRepeatScope.measures, scope, mark)
                if (measures === activeRepeatScope.measures) return true
                if (!executeCommand(buildStaffContentCommand(score.parts, activeRepeatScope.location.address, measures))) return false
                setFileStatus({ tone: 'neutral', message: '볼타 재생 회차를 적용했습니다.' })
                return true
              }
            } : undefined}
            navigation={activeNavigationScope ? {
              scope: activeNavigationScope,
              onChange: (entry, mark) => {
                const measureId = entry?.measureId ?? activeNavigationScope.add?.measureId
                if (!measureId || (!mark && !entry)) return false
                const current = locateMeasure(score, measureId)?.measure
                if (!current || (entry && current.navigation?.[entry.index] !== entry.mark)) return false
                return updateMeasureById(measureId, measure => {
                  const marks = [...(measure.navigation ?? [])]
                  if (entry) marks.splice(entry.index, 1, ...(mark ? [mark] : []))
                  else if (mark) marks.push(mark)
                  return { ...measure, navigation: marks.length ? marks : undefined }
                }, mark ? '반복 이동 표지를 적용했습니다.' : '반복 이동 표지를 삭제했습니다.')
              }
            } : undefined}
          />
        ) : null}
      </section>

      <section
        className="studio-lyrics-tools ddirori"
        data-theme={studioTheme} data-density="compact"
        aria-label="가사 편집"
        hidden={concertReadOnly || toolbarCategory !== 'lyrics'}
      >
        <StudioLyricTools key={`lyric-tools:${documentGeneration.current}`} enabled={Boolean(selectedNote)} blockedReason={lyricEditingBlocked ? ambiguousLyricMessage : undefined} verse={activeLyricVerse} verses={lyricVerseOptions}
          syllabic={selectedLyric?.syllabic ?? 'single'} extend={Boolean(selectedLyric?.extend)}
          syllabicOwner={JSON.stringify([documentGeneration.current,eventLocation?.address.partId,eventLocation?.address.staffId,eventLocation?.address.measureId,eventLocation?.address.voiceId,selectedNote?.id,activeLyricVerse])}
          onVerse={setActiveLyricVerse} onOpen={openLyricWorkspace}
          onSyllabic={syllabic => updateLyric(selectedLyric?.text ?? '', {syllabic, extend: selectedLyric?.extend})}
          onExtend={extend => updateLyric(selectedLyric?.text ?? '', {syllabic: selectedLyric?.syllabic ?? 'single', extend})}/>

        <section className="studio-harmony-entry" aria-label="코드 심벌 속성"
          onKeyDown={event => {
            if(event.nativeEvent.isComposing || event.keyCode === 229 || (!event.ctrlKey && !event.metaKey && !event.altKey && (event.key === 'Enter' || event.key === ' '))) event.stopPropagation()
          }}>
          <Text as="h3" variant="itemTitle">코드 심벌</Text>
          {activeMeasureId ? <>
            <Text as="output" variant="caption" aria-label="코드 심벌 적용 위치">
              {activeLocationDescription}
            </Text>
            <Text as="p" variant="description">선택 위치의 속성에서 코드 심벌을 편집합니다.</Text>
            <Button kind="secondary" disabled={!canEditMeasureNotation} onClick={() => {selectSpan(undefined);openToolbarWorkspace('note','[aria-label="선택 요약 코드"]')}}>코드 심벌 편집</Button>
          </> : <Text as="p" variant="caption">음표나 마디를 선택하면 코드 심벌 입력 항목이 표시됩니다.</Text>}
        </section>
      </section>

      <div className="studio-score-view-tools ddirori" data-theme={studioTheme} data-density="compact"
        hidden={toolbarCategory !== 'view' && toolbarCategory !== 'measure'}
        onKeyDownCapture={event => {
          if (!event.defaultPrevented && isWorkspaceNavigation(event, true)) {
            event.preventDefault(); event.stopPropagation(); focusScore()
          }
        }}>
        <StudioScoreView key={`score-view:${documentGeneration.current}`} mode={scoreViewMode} partId={livePartViewPartId} parts={score.parts}
          target={activeStructureTarget?describeStaffTarget(score,activeStructureTarget):'파트 없음'}
          onMode={changeScoreView} onPart={id=>changeScoreView('part',id)}/>
      </div>

      <section
        className="studio-score-settings ddirori"
        data-theme={studioTheme} data-density="compact"
        aria-label="악보 편집"
        hidden={concertReadOnly || toolbarCategory !== 'measure'}
        onBlurCapture={event => {
          // Shift+Tab can commit a new BPM and unmount the picker that the
          // browser is about to focus. Keep other blur destinations native.
          const input = event.target
          const next = event.relatedTarget
          if (!(input instanceof HTMLInputElement) || !input.validity.valid ||
            !(next instanceof HTMLButtonElement) || !next.matches('[role="combobox"]')) return
          const region = input.closest<HTMLElement>('.studio-tempo-event')
          if (!region?.contains(next)) return
          const pending = documentDrafts.findPending(draft => draft.input === input)
          if (pending && !pending.isComposing()) tempoFocusRegion.current = region
        }}
        onKeyDownCapture={event => {
          if (event.defaultPrevented || !isWorkspaceNavigationKey(event)) return
          if (!scoreShortcutControl(event.target)?.closest('.studio-tempo-tools,.studio-tempo-event')) return
          event.preventDefault()
          event.stopPropagation()
          if (!allowConfirmedDocumentInput(undefined, { matches: isTempoDraft, guidance: draftSelectGuidance })) return
          focusScore()
        }}
      >
        <StudioTempoTools key={`tempo-tools:${documentGeneration.current}`} bpm={scoreTempo}
          beat={tempoBeatSelectorValue(score.tempo?.beatUnit ?? 'quarter',normalizeTempoBeatDots(score.tempo?.dots ?? 0))}
          beats={tempoBeatOptionsWithCurrent(score.tempo)} preview={formatTempoMarkingText({bpm:scoreTempo,beatUnit:score.tempo?.beatUnit??'quarter',dots:score.tempo?.dots??0})}
          visible={Boolean(score.tempo && !score.tempo.transparent)} rhythm={score.rhythmFeel?.unit??'none'} rhythms={rhythmFeelOptions}
          swingPlayback={score.swingPlayback ? `${score.swingPlayback.unit}:${score.swingPlayback.ratio}` : 'off'}
          swingHint={getSwingNotationHint(score.rhythmFeel, score.swingPlayback, Boolean(currentSwingUnavailableReason))}
          swingUnavailableReason={currentSwingUnavailableReason} onSwingPlayback={changeScoreSwingPlayback}
          gracePlayback={Boolean(score.gracePlayback)} onGracePlayback={changeScoreGracePlayback}
          onBpm={changeScoreTempo} onBeat={changeScoreTempoBeat} onVisible={visible=>changeScoreTempoTransparency(!visible)} onRhythm={changeScoreRhythmFeel}/>
        {tempoTargetMeasureId ? <StudioTempoEventInput
          key={documentGeneration.current}
          editorKey={`${tempoTargetMeasureId}:${tempoTargetTick}:${activeTempoEvent?.id??''}:${activeTempoEvent?.bpm??''}`}
          value={activeTempoEvent?.bpm} count={activeTempoCandidates.length} scope={tempoTargetScope}
          onSaveBlocked={(session, guidance) => showBlockedDraftSave({ kind: 'tempo', session }, '빠르기 입력을 확인해 주세요.', guidance)}
          onResolveDraft={resolveTempoSaveGuidance}
          points={tempoPointOptions} pointValue={tempoPointValue} onPointChange={value=>{
            if (!allowConfirmedDocumentInput(undefined, { matches: isTempoDraft, guidance: draftTempoPointGuidance })) return
            const target=tempoPointMap.get(value)
            setTempoPointRequest(target ? {generation:documentGeneration.current,owner:tempoPointOwner,measureId:target.measureId,tick:target.tick} : undefined)
            openToolbarWorkspace('measure','input[aria-label="위치별 빠르기 BPM"]')
          }}
          onCommit={text=>{
            const bpm=parseAuthoredTempoBpm(text)
            if(text!==''&&bpm===undefined)return
            if(bpm===activeTempoEvent?.bpm)return
            if(bpm===undefined){updateTempoEvent(undefined);return}
            const marking=createUpdatedTempoMarking(activeTempoEvent,bpm,{},tempoTargetDefaultBeat)
            updateTempoEvent({...marking,id:activeTempoEvent?.id??'',measureId:tempoTargetMeasureId,tick:tempoTargetTick,
              text:activeTempoEvent?.text===undefined?undefined:marking.text})
          }}/>:null}

        <StudioPartLabels key={`${documentGeneration.current}:${activeStructurePart?.id??'none'}`}
          name={activeStructurePart?.name??''} abbreviation={activeStructurePart?.abbreviation}
          enabled={Boolean(activeStructurePart)} onCommit={updateActivePartLabel}/>

        <StudioStructureActions
          addPart={{label:'파트 추가',onSelect:addPartToScore}}
          removePart={{label:'파트 삭제',onSelect:removeActivePart,disabled:!activeStructurePart||score.parts.length<=1}}
          addStaff={{label:'보표 추가',onSelect:addStaffToActivePart,disabled:!activeStructurePart}}
          removeStaff={{label:'보표 삭제',onSelect:removeActiveStaff,disabled:!activeStructurePart||activeStructurePart.staves.length<=1}}
          moveUp={{label:'파트 위로 이동',onSelect:()=>moveActivePart(-1),disabled:!activeStructurePart||score.parts[0].id===activeStructurePart.id}}
          moveDown={{label:'파트 아래로 이동',onSelect:()=>moveActivePart(1),disabled:!activeStructurePart||score.parts.at(-1)?.id===activeStructurePart.id}}/>

        <StudioPartSetup key={`part-setup:${documentGeneration.current}`} fields={[
          {label:'현재 보표 음자리표',owner:JSON.stringify([activeStructurePart?.id,activeStructureStaff?.id]),value:activeStaffClefId,disabled:!activeStructureStaff,
            options:clefOptionsWithCurrent(activeStaffClef),
            help:'현재 보표의 모든 마디에 적용합니다.',onChange:changeActiveStaffClef},
          {label:'추가할 악기',value:selectedPartPresetId,
            options:partPresets.map(preset=>({value:preset.id,label:preset.label})),
            help:'파트 추가를 누를 때 사용합니다. 기존 파트는 바뀌지 않습니다.',onChange:setSelectedPartPresetId},
          {label:'현재 파트 이조',owner:activeStructurePart?.id,disabled:!activeStructurePart,
            value:activePartTranspositionId,
            options:partTranspositionOptionsWithCurrent(activePartTranspositionId),
            help:'현재 파트 전체에 적용합니다. 기보 음높이는 유지합니다.',
            onChange:value=>{if(!activeStructurePart)return;const command=buildPartTranspositionCommand(score,activeStructurePart.id,value);if(command)executeCommand(command)}}
        ]}/>

      </section>

      {toolbarCategory === 'export' && !concertReadOnly ? <StudioPageSetup key={`${documentGeneration.current}:${scoreViewMode==='part'?`part:${livePartViewPartId}`:'score'}`} theme={studioTheme}
        onNavigationKeyDown={returnToScoreOnF6}
        value={pageSetup} preset={resolvePageSetupPresetId(pageSetup)}
        presets={[{value:'custom',label:'사용자 설정'},...pageSetupPresets.map(preset=>({value:preset.id,label:preset.label}))]}
        sizes={pageSizeOptions} orientations={pageOrientationOptions}
        onPreset={applyPageSetupPreset} onChange={updatePageSetup}
        onProfiles={()=>{
          if(!allowConfirmedDocumentInput())return
          workspaceFocusRequest.current+=1;workspaceViewportIntent.current+=1
          setPrintProfilesOwner({generation:documentGeneration.current,viewKey:spanViewKey})
        }}
        showGuides={showPageMarginGuides} onGuides={setShowPageMarginGuides}
        partName={scoreViewMode === 'part' && livePartViewPartId ? livePartViewPart?.name : undefined}
        resetDisabled={!livePartLayout && !(livePartViewPartId && getOwnPartPageSetup(partPageSetupPreferences, livePartViewPartId))}
        onReset={()=>{if(livePartViewPartId)executeCommand({type:'part-layout.replace',partId:livePartViewPartId,pageSetupChange:{}})}}/>:null}

      <section className="workspace" aria-label="악보 편집기" onKeyDown={event=>{
        const target=event.target
        if (event.defaultPrevented || !(target instanceof Element)) return
        if (target.closest('.studio-warning-report')) {
          returnToScoreOnF6(event)
          return
        }
        // Mixer ranges and checkboxes have no text draft. Use the existing
        // workspace key and score destination without relaxing text editors.
        if (!(target instanceof HTMLInputElement) || target.disabled ||
          !target.closest('.studio-part-mixer') || !['range','checkbox'].includes(target.type) ||
          !isWorkspaceNavigationKey(event)) return
        event.preventDefault();event.stopPropagation();focusScore()
      }} onFocusCapture={event=>{
        const target=event.target
        if(target.closest('.studio-part-mixer')){
          const intent=workspaceViewportIntent.current
          window.requestAnimationFrame(()=>{if(intent===workspaceViewportIntent.current)revealWorkspaceTarget(target)})
        }
      }}>
        {toolbarCategory === 'file' ? <StudioFileTools theme={studioTheme}
          onNavigationKeyDown={event => {
            if (isWorkspaceNavigation(event)) {
              event.preventDefault(); event.stopPropagation(); focusScore()
            }
          }}
          fileActions={[
            {id:'new',label:'새 악보 만들기',text:'새 악보',icon:<FilePlus2 aria-hidden="true" size={18} strokeWidth={1.75}/>,action:openNewScoreWizard},
            {id:'open',label:'프로젝트 열기',text:'프로젝트 열기',icon:<FileUp aria-hidden="true" size={18} strokeWidth={1.75}/>,action:()=>{void openNativeProject()},busy:openingNative,disabled:!window.inC?.project},
            {id:'backups',label:'프로젝트 백업',text:'백업',icon:<RotateCcw aria-hidden="true" size={18} strokeWidth={1.75}/>,action:()=>setNativeBackupsOpen(true),disabled:!window.inC?.project?.listBackups},
            {id:'save',label:'프로젝트 저장',text:'프로젝트 저장',icon:<FileMusic aria-hidden="true" size={18} strokeWidth={1.75}/>,action:()=>void saveNativeProject(),busy:savingNative,disabled:savingNative||savingMusicXml||!window.inC?.project},
            {id:'save-as',label:'프로젝트 다른 이름으로 저장',icon:<FileDown aria-hidden="true" size={18} strokeWidth={1.75}/>,action:()=>void saveNativeProject(true),disabled:savingNative||savingMusicXml||!window.inC?.project},
            {id:'import',label:'MusicXML 가져오기',text:'MusicXML 가져오기',icon:<FileUp aria-hidden="true" size={18} strokeWidth={1.75}/>,action:()=>{void importMusicXml()},busy:openingMusicXml},
            {id:'save-xml',label:'MusicXML로 저장',text:savingMusicXml?'저장 중':'저장',hint:'현재 악보를 MusicXML 파일로 저장',icon:<FileMusic aria-hidden="true" size={18} strokeWidth={1.75}/>,action:()=>void saveMusicXml(),busy:savingMusicXml,disabled:savingMusicXml||savingNative},
            {id:'help',label:'단축키 도움말',text:'단축키',icon:<Keyboard aria-hidden="true" size={18} strokeWidth={1.75}/>,action:()=>setShortcutHelpOpen(true)}
          ]}
          editActions={[
            {id:'undo',hint:`실행 취소 · ${shortcutLabel('undo')}`,keyShortcuts:shortcutAria('undo'),label:'실행 취소',icon:<RotateCcw aria-hidden="true" size={18} strokeWidth={1.75}/>,action:undo,disabled:concertReadOnly||undoStack.length===0},
            {id:'redo',hint:`다시 실행 · ${shortcutLabel('redo')}`,keyShortcuts:shortcutAria('redo'),label:'다시 실행',icon:<RotateCw aria-hidden="true" size={18} strokeWidth={1.75}/>,action:redo,disabled:concertReadOnly||redoStack.length===0},
            {id:'cut',keyShortcuts:shortcutAria('cut'),label:'선택 음표·쉼표 잘라내기',hint:`잘라내기 · ${shortcutLabel('cut')} · 같은 보표·성부에서 이어진 범위`,icon:<Scissors aria-hidden="true" size={18} strokeWidth={1.75}/>,action:cutSelection,disabled:concertReadOnly||!cutClipboard,disabledReason:cutSelectionReason},
            {id:'copy',hint:`${copySelectionLabel} · ${shortcutLabel('copy')}`,keyShortcuts:shortcutAria('copy'),label:copySelectionLabel,text:specificCopyLabel ?? '복사',icon:<Copy aria-hidden="true" size={18} strokeWidth={1.75}/>,action:copySelection,disabled:!canCopySelection,disabledReason:copySelectionReason},
            {id:'paste',hint:`${pasteSelectionLabel} · ${shortcutLabel('paste')}`,keyShortcuts:shortcutAria('paste'),label:pasteSelectionLabel,text:pasteButtonText,icon:<ClipboardPaste aria-hidden="true" size={18} strokeWidth={1.75}/>,action:pasteSelection,disabled:concertReadOnly||!canPasteSelection,disabledReason:pasteSelectionReason},
            {id:'clear',label:clearSelectionLabel,icon:<Eraser aria-hidden="true" size={18} strokeWidth={1.75}/>,action:clearSelection,disabled:concertReadOnly||!canClearSelection,disabledReason:clearSelectionReason}
          ]}
          filters={[
            {label:'선택 필터',value:selectionEventTypeFilter,options:selectionFilterOptions.map(([value,label])=>({value,label})),onChange:value=>setSelectionEventTypeFilter(value as SelectionEventTypeFilter)},
            {label:'표기 필터',help:selectionObjectTypeFilter==='none'?undefined:selectionObjectTypeFilter==='system-texts'||selectionObjectTypeFilter==='rehearsal-marks'?`마디의 ${describeSelectionObjectFilter(selectionObjectTypeFilter)}만 복사·삭제합니다. 붙여넣기는 총보 첫 보표의 마디만 지원합니다.`:'마디를 선택하면 해당 표기만 복사·삭제합니다.',value:selectionObjectTypeFilter,options:selectionObjectFilterOptions.map(([value,label])=>({value,label})),onChange:value=>setSelectionObjectTypeFilter(value as SelectionObjectTypeFilter)}
          ]}/>:null}
        {toolbarCategory === 'export' ? <StudioExportTools theme={studioTheme}
          onNavigationKeyDown={returnToScoreOnF6}
          copySourceHint={isTupletInput ? pendingTupletCopyHint : undefined}
          pageCount={pdfTargetPages} pageCountInvalid={pdfTargetPagesInvalid}
          onPageCountChange={setPdfTargetPages}
          pdfBusy={pdfExporting} pdfDisabled={pdfTargetPagesInvalid || !measuredLyrics.ready || !measuredHarmonies.ready} pdfHint={pdfTargetPagesTooltip}
          onPdf={savePdf}
          onPdfWithGroupedRests={scoreViewMode === 'part' && livePartViewPart ? () => void savePdf(true) : undefined}
          onMidi={saveMidi} onXml={()=>void exportMusicXml()} onExpandedXml={()=>void exportMusicXml('expanded')} xmlBusy={exportingMusicXml}
          onTimingXml={showTimingCopy ? () => void exportMusicXml('timing') : undefined}
          png={{busy:pngBusy,disabled:!window.inC?.png?.save || !measuredLyrics.ready || !measuredHarmonies.ready || Boolean(noteInputState?.tupletInput),scope:pngScope,page:pngPage,dpi:pngDpi,
            message:pngBusy?`PNG ${pngJob?.done ?? 0}/${pngJob?.total || '…'} 페이지 준비 중`:currentPngNotice?.message,details:pngDetailsInTools ? renderOperationDetails(pngDetailsInTools) : undefined,
            hint:(scoreViewMode==='part'?'현재 파트보의 페이지를 PNG로 저장':'현재 총보의 페이지를 PNG로 저장')+(isTupletInput?` ${tupletInputLabel(noteInputState?.tupletInput)} 입력을 완료하거나 취소한 뒤 PNG를 출력해 주세요.`:''),onScope:setPngScope,onPage:setPngPage,onDpi:setPngDpi,onSave:()=>void savePng()}}
          xmlHint={scoreViewMode === 'part' ? '선택 파트보 MusicXML 내보내기' : '총보 MusicXML 사본 내보내기'}/>:null}
        {toolbarCategory === 'measure' && !concertReadOnly ? <StudioMeasureTools key={`measure-tools:${documentGeneration.current}`} theme={studioTheme} enabled={Boolean(activeMeasureId)}
          customMeter={{
            value: activeTimeSignature ?? timeSignaturePresets[2].value,
            owner: JSON.stringify([documentGeneration.current, scoreViewMode, activeStructurePart?.id, activeStructureStaff?.id, activeMeasureId]),
            onApply: meter => {
              const measure = activeMeasureId && locateMeasure(score, activeMeasureId)?.measure
              const timeEnd = measure && timeEndBeyondNewMeter(score, measure, meter)
              return timeEnd ? `헤어핀 끝점(${describeHairpinTimeEnd(score, timeEnd)})이 새 마디 길이를 벗어납니다.`
                : applyTimeSignature(meter)
            },
            onApplyToScore: scoreViewMode === 'score' ? applyScoreMeasureTimeSignature : undefined
          }}
          meterScope={`${activeStructurePart?.name ?? '선택 파트'} · 보표 ${(activeStructurePart?.staves.findIndex(staff=>staff.id===activeStructureStaff?.id) ?? 0)+1} · ${activeMeasureIndex+1}마디 · 선택 보표의 이 마디만`}
          actions={[
            {label:'마디 추가',disabled:!activeMeasureId,onSelect:addMeasure,icon:<Plus size={18} strokeWidth={1.75} aria-hidden="true"/>},
            {label:'마디 삭제',disabled:!activeMeasureId,onSelect:removeMeasure,icon:<Minus size={18} strokeWidth={1.75} aria-hidden="true"/>},
            {label:systemBreakLabel,selected:activeMeasureHasSystemBreak,disabled:!canToggleSystemBreak,onSelect:toggleSystemBreak,icon:<ChevronsDown size={18} strokeWidth={1.75} aria-hidden="true"/>},
            {label:pageBreakLabel,selected:activeMeasureHasPageBreak,disabled:!canTogglePageBreak,onSelect:togglePageBreak,icon:<ChevronsUp size={18} strokeWidth={1.75} aria-hidden="true"/>}
          ]}
          signatures={[
            {label:'조표',value:activeKeySignatureId,options:keySignatureOptionsWithCurrent(activeKeySignature),onChange:changeKeySignature},
            {label:'박자표',value:activeTimeSignatureId,options:timeSignatureOptionsWithCurrent(activeTimeSignature),onChange:changeTimeSignature}
          ]}/>:null}



        <MusicXmlReportPanel report={musicXmlReport} theme={studioTheme} />
        <MidiFailurePanel failure={currentMidiFailure} theme={studioTheme} />
        <MidiReportPanel report={currentMidiReport} theme={studioTheme} />

        {unsupportedChordTies.length > 0 ? <StudioWarningReport label="서로 다른 화음 타이 안내"
          title="지원하지 않는 화음 타이를 확인해 주세요" fileName={score.title} theme={studioTheme}>
          {unsupportedChordTies.map(warning => <li key={`${documentGeneration.current}:${warning.fromEventId}`}>
            <Text>{describeUnsupportedChordTie(warning, 'current')}</Text>
            <Button kind="quiet" onClick={() => {
              const generation = documentGeneration.current
              if (scoreViewMode === 'part') setSelectedScoreViewPartId(warning.address.partId)
              setSpanSelection(undefined); setMeasureTextSelection(undefined)
              selectEvent(warning.fromEventId, false, warning.address)
              requestAnimationFrame(() => {
                if (generation === documentGeneration.current) focusScoreLatest.current()
              })
            }}>{`${describeScoreMeasureTarget(score, warning)} 타이 음표 선택`}</Button>
            <WarningTechnicalDetails warning={warning} meta={warning.code} />
          </li>)}
        </StudioWarningReport> : null}

        <div ref={dockWorkspace} className="docked-workspace studio-docks" aria-label="도킹 작업 영역" data-palette={dockVisibility.palette} data-properties={dockVisibility.properties}
          onKeyDownCapture={event=>{
            // Property choices shield ordinary keys from global commands.
            // A closed choice can still use the existing workspace return.
            const target=event.target
            if(!event.defaultPrevented&&target instanceof HTMLButtonElement&&
              target.matches('[role="combobox"][aria-expanded="false"]')&&
              !target.closest('[role="dialog"],[role="menu"],[role="listbox"],dialog[open]')&&
              isWorkspaceNavigation(event,true)){
              event.preventDefault();event.stopPropagation();focusScore()
            }
          }}
          onKeyDown={event=>{
            if(!event.defaultPrevented&&isWorkspaceNavigation(event,true)){
              event.preventDefault();event.stopPropagation();focusScore()
            }
          }}
          style={{backgroundColor:ddiroriTokens.themes[studioTheme].surface, '--studio-palette-width': `${dockWidths.palette}px`, '--studio-properties-width': `${dockWidths.properties}px`, '--studio-shared-dock-width': `${dockWidths[shownDock]}px`} as CSSProperties}>
          <div className="studio-dock-switcher ddirori" data-theme={studioTheme} data-density="compact"
            hidden={!sharedDocks || (!dockVisibility.palette && !dockVisibility.properties)}
            onKeyDownCapture={event=>{if(event.nativeEvent.isComposing || event.keyCode===229)event.stopPropagation()}}
            onKeyDown={event=>{if(!event.metaKey&&!event.ctrlKey&&!event.altKey&&['ArrowLeft','ArrowRight','Home','End','Enter',' '].includes(event.key))event.stopPropagation()}}>
            <SegmentedControl label="도크 보기" value={shownDock} onChange={setActiveDock} options={[
              {value:'palette',label:'팔레트',disabled:!dockVisibility.palette},
              {value:'properties',label:'속성',disabled:!dockVisibility.properties}
            ]}/>
          </div>
          {sharedDocks&&(dockVisibility.palette||dockVisibility.properties)?<StudioDockResizeHandle key={shownDock} name={shownDock} width={dockWidths[shownDock]} theme={studioTheme} onReturn={focusScore}
            onWidth={width=>setDockWidths(previous=>({...previous,[shownDock]:width}))}/>:null}
          <aside id="studio-palette" className="docked-palette studio-palette-dock ddirori" data-theme={studioTheme} data-density="compact" aria-label="고정 팔레트" hidden={!dockShown('palette')} onFocusCapture={event=>focusDock('palette',event)}>
            <StudioDockHeader name="팔레트" width={dockWidths.palette} onReturn={focusScore}
              onWidth={width => setDockWidths(previous => ({...previous, palette: width}))}
              onClose={() => { setDockVisibility(previous => ({...previous, palette: false})); paletteToggle.current?.focus() }}>
              <StudioPaletteSettings workspace={paletteWorkspace}/>
            </StudioDockHeader>
            {concertReadOnly ? <Text variant="description">팔레트를 사용하려면 기보음 보기로 돌아가세요.</Text> : <StudioNotationPalette workspace={paletteWorkspace} values={dynamicValues} active={selectedMeasureDynamic?.value??activeMeasureDynamic?.value} enabled={canEditMeasureNotation}
              clefs={clefPresets} clef={activeClefId} clefEnabled={canChangeMeasureClef}
              keys={keySignaturePresets} keySignature={activeKeySignatureId} keyMode={activeKeySignature?.mode}
              keyEnabled={Boolean(paletteKeyMeasure)&&selection.type!=='range'&&!activeSpanReference&&!isTupletInput}
              keyScope={paletteDropHighlight?.kind === 'key' ? paletteDropHighlight.label : paletteKeyMeasure?`선택 보표의 ${paletteKeyMeasure.number}마디부터 이후 마디 · 음높이 유지`:undefined}
              onKeySignature={changeKeySignature}
              times={timeSignaturePresets} timeSignature={activeTimeSignatureId}
              timeEnabled={Boolean(paletteKeyMeasure)&&selection.type!=='range'&&!activeSpanReference&&!noteInputState&&!newScoreDraft}
              timeScope={paletteDropHighlight?.kind==='time'?paletteDropHighlight.label:paletteKeyMeasure?`선택 보표의 ${paletteKeyMeasure.number}마디만 적용`:undefined}
              onTimeSignature={changeTimeSignature} timeDragEnabled={canDragPaletteTime}
              onTimeDragStart={(id,data)=>startPaletteMeasureDrag('time',id,data)} onTimeDragEnd={clearPaletteMeasureDrag}
              clefDragEnabled={canDragPaletteClef}
              onClefDragStart={(id, data) => startPaletteMeasureDrag('clef', id, data)}
              onClefDragEnd={clearPaletteMeasureDrag}
              keyDragEnabled={canDragPaletteKey}
              onKeyDragStart={(id, data) => startPaletteMeasureDrag('key', id, data)}
              onKeyDragEnd={clearPaletteMeasureDrag}
              clefScope={(paletteDropHighlight?.kind === 'clef' ? paletteDropHighlight.label : undefined) ?? (measureLocation?`${measureLocation.measure.number}마디 · 선택한 한 마디에 적용${activeClefId==='unsupported'?` · 현재 ${describeInspectorClef(measureLocation.measure.clef)}`:''}`:undefined)}
              onClef={changeClef}
              articulationEnabled={selection.type==='event'&&Boolean(selectedNote)} articulations={selectedNoteArticulations} onArticulation={toggleArticulation}
              articulationDragEnabled={canDragPaletteArticulation}
              articulationScope={paletteDropHighlight?.kind==='articulation'?paletteDropHighlight.label:undefined}
              onArticulationDragStart={(value,data)=>startPaletteMeasureDrag('articulation',value,data)} onArticulationDragEnd={clearPaletteMeasureDrag}
              ornamentEnabled={selection.type==='event'&&!activeSpanReference&&Boolean(selectedNote)} ornaments={selectedEventLocation?.event.type==='note'?selectedEventLocation.event.ornaments??[]:[]} onOrnament={toggleOrnament}
              ornamentDragEnabled={canDragPaletteOrnament} ornamentScope={paletteDropHighlight?.kind === 'ornament' ? paletteDropHighlight.label : undefined}
              onOrnamentDragStart={(value,data)=>startPaletteMeasureDrag('ornament',value,data)} onOrnamentDragEnd={clearPaletteMeasureDrag}
              pauseEnabled={selection.type==='event'&&Boolean(eventLocation)} fermata={selectedEventHasFermata} breathMark={selectedEventBreathMark} onFermata={toggleFermata} onBreath={toggleBreathMark}
              pauseDragEnabled={canDragPalettePause} pauseScope={paletteDropHighlight?.kind === 'pause' ? paletteDropHighlight.label : undefined}
              onPauseDragStart={(value,data)=>startPaletteMeasureDrag('pause',value,data)} onPauseDragEnd={clearPaletteMeasureDrag}
              onDynamic={updateActiveDynamic} dynamicDragEnabled={canDragPaletteDynamic}
              dynamicScope={paletteDropHighlight?.kind==='dynamic'?paletteDropHighlight.label:activeMeasureTextRequest?.family==='dynamics'?`선택한 ${selectedDynamicIsStored?'원본 보관 ':'표시·재생 '}셈여림 하나를 편집합니다.`:paletteKeyMeasure?`선택 보표의 ${paletteKeyMeasure.number}마디 전체 설정입니다.`:undefined}
              onDynamicDragStart={(value,data)=>startPaletteMeasureDrag('dynamic',value,data)} onDynamicDragEnd={clearPaletteMeasureDrag}
              onOpen={entry=>{
                if(entry==='key'||entry==='time') openToolbarWorkspace('measure',`.studio-measure-tools [data-signature="${entry==='key'?'조표':'박자표'}"] [role="combobox"]`)
                else if(entry==='lyrics') openLyricWorkspace()
                else if(entry==='text') { selectSpan(undefined); openToolbarWorkspace('note','[aria-label="선택 요약 보표 글자"]') }
                else openToolbarWorkspace('notation',entry==='clef'?'.studio-measure-notation [role="combobox"]':entry==='repeat'?(measureLocation?'input[aria-label="반복 횟수"]':'.studio-repeat-tools'):'[aria-label="슬러 추가 또는 해제, 단축키 S"]')
              }} />}
          </aside>

          <aside id="studio-properties" className="docked-properties studio-properties-dock ddirori" tabIndex={-1} data-theme={studioTheme} data-density="compact" aria-label="속성 도크" hidden={!dockShown('properties')} onFocusCapture={event=>focusDock('properties',event)} >
            <StudioDockHeader name="속성" width={dockWidths.properties} onReturn={focusScore}
              onWidth={width => setDockWidths(previous => ({...previous, properties: width}))}
              onClose={() => { setDockVisibility(previous => ({...previous, properties: false})); propertiesToggle.current?.focus() }} />
            {concertReadOnly ? <Text variant="description">선택한 표기를 수정하려면 기보음 보기로 돌아가세요.</Text> : <>
            {toolbarCategory === 'span-properties' || activeSpanReference ? <SpanProperties key={`span-properties:${documentGeneration.current}`} score={score}
              theme={studioTheme}
              scopeLabel="총보·해당 파트보 공통"
              partId={scoreViewMode === 'part' ? livePartViewPartId : undefined}
              selected={activeSpanReference} onSelect={selectSpan} onEngravingChange={updateSpanEngraving}
              onEndpointChange={updateSpanEndpoint} onDelete={deleteSpan}
              deleteShortcut={{ matches:event=>matchesEditKey('delete',event), label:shortcutLabel('delete'), aria:shortcutAria('delete') }} /> : null}
            {!activeSpanReference ? <StudioSelectedProperties historyUndoKey={historyUndoKey} historyRedoKey={historyRedoKey} theme={studioTheme} kind={activeMeasureTextRequest?(activeMeasureTextRequest.family==='rehearsalMarks'?'rehearsal':activeMeasureTextRequest.family==='staffTexts'?'staff-text':activeMeasureTextRequest.family==='expressionTexts'?'expression-text':activeMeasureTextRequest.family==='harmonies'?'harmony':activeMeasureTextRequest.family==='dynamics'?'dynamic':'system-text'):selectedProperties.kind} rows={focusedMeasureTextObject&&activeMeasureTextRequest?[[measureTextLabels[activeMeasureTextRequest.family],'text' in focusedMeasureTextObject?focusedMeasureTextObject.text:focusedMeasureTextObject.value],...selectedProperties.rows]:selectedProperties.rows}
              identity={`${documentGeneration.current}:${selection.type}:${getSelectionFocusEventId(selection)??''}:${activeMeasureId??''}:${activeVoiceId??''}:${activeTick}:${noteInputState?.target.measureId??''}`}
              dynamicTarget={activeMeasureTextRequest?.family==='dynamics'?{id:activeMeasureTextRequest.id,sequence:activeMeasureTextRequest.sequence,focus:activeMeasureTextRequest.focus,scope:selectedDynamicIsStored?'현재 표시·재생에 사용하지 않는 원본 값입니다. 프로젝트·MusicXML에 보관합니다.':`선택한 보표의 ${activeMeasureId?locateMeasure(score,activeMeasureId)?.measureNumber??'—':'—'}마디 전체에 적용합니다. 선택한 셈여림만 수정하며 다른 표기는 유지합니다.`}:undefined}
              enabled={canEditMeasureNotation} inputActive={Boolean(noteInputState)} dynamics={dynamicValues} dynamic={selectedMeasureDynamic?.value??activeMeasureDynamic?.value} onDynamic={updateActiveDynamic}
              dynamicObjects={activeMeasureDynamics} dynamicListIdentity={`${documentGeneration.current}:${spanViewKey}:${activeMeasureId??''}`} onSelectDynamic={id=>{
                if(!id){setMeasureTextSelection(undefined);return}
                if(activeMeasureId)selectMeasureText('dynamics',{id,measureId:activeMeasureId,edit:false},true)
              }}
              historyFocusScope={`${documentGeneration.current}:${spanViewKey}`}
              measureScope={`${noteInputState?'입력 커서':'선택'} 기준 · ${activeMeasureId?locateMeasure(score,activeMeasureId)?.measureNumber??'—':'—'}마디${activeMeasureDynamics.length>1?` · 이 마디에 셈여림이 ${activeMeasureDynamics.length}개 있습니다. 현재는 첫 번째 값을 표시·재생합니다. 값을 바꾸면 이 마디의 셈여림을 하나로 설정합니다.`:''}`}
              locationScope={activeLocationDescription}
              fields={[
                {label:'코드',objects:activeMeasureHarmonies.map(item=>({...item,positionLabel:`${1+item.tick/TICKS_PER_QUARTER}박`})),objectId:activeHarmony?.id??null,objectHelp:'위치는 4분음표 기준입니다.',request:activeMeasureTextRequest?.family==='harmonies'?activeMeasureTextRequest:undefined,onSelectObject:id=>{const item=activeMeasureHarmonies.find(item=>item.id===id);if(item)selectHarmony({...item,edit:true})},help:describeTextPropertyObjects(activeMeasureHarmonies.length),value:activeHarmony?.text,scope:'location',update:updateHarmonyText},
                {label:'표현 텍스트',objects:activeMeasureExpressionTexts.map(item=>({...item,positionLabel:`${1+item.tick/TICKS_PER_QUARTER}박`})),objectId:activeExpressionText?.id??null,objectHelp:'위치는 4분음표 기준입니다.',request:activeMeasureTextRequest?.family==='expressionTexts'?activeMeasureTextRequest:undefined,onSelectObject:id=>{const item=activeMeasureExpressionTexts.find(item=>item.id===id);if(item)selectExpressionText({id:item.id,measureId:item.measureId,tick:item.tick})},help:describeTextPropertyObjects(activeMeasureExpressionTexts.length),value:activeExpressionText?.text,scope:'location',update:updateActiveExpressionText},
                {label:'연습표',objects:activeMeasureRehearsalMarks,request:activeMeasureTextRequest?.family==='rehearsalMarks'?activeMeasureTextRequest:undefined,onSelectObject:activeMeasureTextRequest?.family==='rehearsalMarks'?id=>setMeasureTextSelection(current=>current?.family==='rehearsalMarks'&&current.baseSelection===selection?{...current,id}:current):undefined,help:describeTextPropertyObjects(activeMeasureRehearsalMarks.length),value:activeMeasureRehearsalMark?.text,scope:'measure',update:updateActiveRehearsalMark},
                {label:'보표 글자',objects:activeMeasureStaffTexts,request:activeMeasureTextRequest?.family==='staffTexts'?activeMeasureTextRequest:undefined,onSelectObject:activeMeasureTextRequest?.family==='staffTexts'?id=>setMeasureTextSelection(current=>current?.family==='staffTexts'&&current.baseSelection===selection?{...current,id}:current):undefined,help:describeTextPropertyObjects(activeMeasureStaffTexts.length),value:activeMeasureStaffText?.text,scope:'measure',update:updateActiveStaffText},
                {label:'시스템 텍스트',objects:activeMeasureSystemTexts,request:activeMeasureTextRequest?.family==='systemTexts'?activeMeasureTextRequest:undefined,onSelectObject:activeMeasureTextRequest?.family==='systemTexts'?id=>setMeasureTextSelection(current=>current?.family==='systemTexts'&&current.baseSelection===selection?{...current,id}:current):undefined,help:describeTextPropertyObjects(activeMeasureSystemTexts.length),value:activeMeasureSystemText?.text,scope:'measure',update:updateActiveSystemText}
              ]}
              technical={`${eventLocation?.event.id??activeMeasureId??'선택 없음'} · tick ${activeTick}`}>
            {selectedEventLocation ? <>
              <StudioEventMarks theme={studioTheme}
              scope={`${selectedEventLocation.measure.number}마디 · ${parseVoiceNumber(selectedEventLocation.address.voiceId)}성부 · 선택한 ${selectedEventLocation.event.type === 'note' ? '음표' : '쉼표'}`}
              note={selectedEventLocation.event.type === 'note'} fermata={selectedEventHasFermata}
              breathMark={selectedEventBreathMark} articulations={selectedNoteArticulations}
              onFermata={toggleFermata} onBreath={toggleBreathMark} onArticulation={toggleArticulation} />
              {selectedNote && !activeMeasureTextRequest ? <StudioVoiceMoveProperties
                identity={`${documentGeneration.current}:${eventLocation?.address.measureId}:${eventLocation?.address.voiceId}:${selectedNote.id}`}
                sourceVoice={eventLocation?.address.voiceId ?? ''} plans={voiceMovePlans} onMove={moveSelectedNoteToVoice} /> : null}
              {selectedNote ? <StudioChordProperties theme={studioTheme} pitches={selectedChordPitches.map(pitchToLabel)} pitchEnabled={canEditPitch} onMove={movePitch} onRespell={respellEnharmonically} onAdd={addChordTone} onRemove={removeChordTone}/> : null}
              {selectedNote ? <StudioNoteDecorations key={`note-decorations:${documentGeneration.current}`} theme={studioTheme} note={selectedNote}
                pairedTremoloMarks={selectedTremoloPair?.marks} onTremolo={toggleTremoloMarks} onOrnament={toggleOrnament} onGrace={toggleGraceNote} /> : null}
            </> : null}
            </StudioSelectedProperties> : null}
            </>}
          </aside>

          <div className="score-canvas" ref={scoreCanvas} tabIndex={-1} aria-label="악보 캔버스" data-notation-sizing={notationView.mode}
            onDragOver={event => {
              const target = resolvePaletteMeasureTarget(event)
              if (!target) { setPaletteDropHighlight(undefined); return }
              event.preventDefault()
              event.dataTransfer.dropEffect = 'copy'
              // Existing signature/dynamic commands use a bar; articulation uses
              // the event. UI target bounds never replace engraving/print ink.
              const measureTarget = [...(target.node.ownerSVGElement?.querySelectorAll<SVGRectElement>('.notation-measure') ?? [])]
                .find(node => node.dataset.measureId === target.location.address.measureId)
              const r = target.drag.kind==='articulation'||target.drag.kind==='ornament'||target.drag.kind==='pause'
                ? readPaletteEventInk(target.node) : (measureTarget ?? target.node).getBoundingClientRect()
              const dynamicCount = target.drag.kind === 'dynamic' ? (score.dynamics ?? []).filter(mark => mark.measureId === target.location.measure.id).length : 0
              if (dynamicCount > 1) event.dataTransfer.dropEffect = 'none'
              const conflictsWithTremolo = (target.drag.kind === 'ornament' ||
                (target.drag.kind === 'pause' && target.drag.presetId === 'fermata')) && findAlternatingTremoloAt(target.location)
              const label = conflictsWithTremolo
                ? `${target.location.measure.number}마디 · ${tremoloMarkConflict}`
                : target.drag.kind === 'articulation'
                ? `${target.location.measure.number}마디 · 놓은 음표에 ${articulationTermOptions.find(option=>option.value===target.drag.presetId)?.label??'표현 기호'} 추가 · 같은 기호는 변경 없음`
                : target.drag.kind === 'ornament'
                ? `${target.location.measure.number}마디 · 놓은 음표에 ${studioOrnamentOptions.find(option=>option.value===target.drag.presetId)?.label??'장식음'} 추가 · 같은 기호는 변경 없음`
                : target.drag.kind === 'pause'
                ? `${target.location.measure.number}마디 · 놓은 ${target.location.event.type==='rest'?'쉼표':'음표'}에 ${palettePauseOptions.find(option=>option.value===target.drag.presetId)?.label} 추가 · 같은 기호는 변경 없음${target.drag.presetId==='fermata'?'':' · 기존 숨표·중지표는 교체'}`
                : target.drag.kind === 'dynamic'
                ? dynamicCount > 1
                  ? `${target.location.measure.number}마디 · 셈여림이 여러 개 있습니다. 속성에서 대상 값을 먼저 선택·정리하세요.`
                  : `${target.location.measure.number}마디 · 놓은 보표의 마디 셈여림을 ${target.drag.presetId}로 설정합니다.`
                : target.drag.kind === 'clef'
                ? `${target.location.measure.number}마디 · 놓은 음표·쉼표가 있는 한 마디의 음자리표만 변경합니다.`
                : target.drag.kind === 'time'
                ? `${target.location.measure.number}마디만 · 놓은 보표의 박자표 변경 · 다른 마디·보표의 박자표 유지`
                : `${target.location.measure.number}마디부터 이후 마디 · 놓은 보표의 조표만 변경 · 음높이 유지`
              setPaletteDropHighlight(previous => previous && previous.rect?.left === r?.left && previous.rect?.top === r?.top &&
                previous.rect?.width === r?.width && previous.rect?.height === r?.height && previous.label === label && previous.kind === target.drag.kind ? previous
                : { rect: r && { left: r.left, top: r.top, width: r.width, height: r.height }, label, kind: target.drag.kind })
            }}
            onDragLeave={event => {
              if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setPaletteDropHighlight(undefined)
            }}
            onDrop={event => {
              const target = resolvePaletteMeasureTarget(event), drag = paletteMeasureDrag.current
              if (!drag) return
              event.preventDefault()
              const owned = event.dataTransfer.getData(paletteMeasureMimes[drag.kind]) === drag.token
              clearPaletteMeasureDrag()
              if (!owned || !target) return
              if (drag.kind === 'articulation') {
                if (!toggleArticulation(drag.presetId as Articulation, target.location, true)) return
                selectEvent(target.location.event.id, false, target.location.address)
              } else if (drag.kind === 'ornament') {
                if (!toggleOrnament(drag.presetId as Ornament, target.location, true)) return
                selectEvent(target.location.event.id, false, target.location.address)
              } else if (drag.kind === 'pause') {
                if (!applyPauseMark(drag.presetId as PalettePause, target.location, true)) return
                selectEvent(target.location.event.id, false, target.location.address)
              } else {
                if (drag.kind === 'clef') changeClef(drag.presetId, target.location.address.measureId)
                else {
                  const targetSelection: EditorSelection = { type: 'measure', measureId: target.location.address.measureId, address: target.location.address }
                  if (drag.kind === 'time') { if (!changeTimeSignature(drag.presetId, targetSelection)) return }
                  else if (drag.kind === 'dynamic') { if (!updateActiveDynamic(drag.presetId, target.location.address.measureId)) return }
                  else changeKeySignature(drag.presetId, targetSelection)
                }
                selectMeasure(target.location.address.measureId)
              }
              const generation = documentGeneration.current, intent = workspaceViewportIntent.current
              const request = ++workspaceFocusRequest.current, origin = document.activeElement
              requestAnimationFrame(() => {
                if (generation !== documentGeneration.current || request !== workspaceFocusRequest.current || intent !== workspaceViewportIntent.current) return
                if (document.activeElement !== origin && document.activeElement !== document.body) return
                focusScoreLatest.current()
              })
            }}
            onFocusCapture={event=>{
              const target=event.target
              if(isRestoringNotationFocus(target)&&!shouldRestoreFocusViewport())return
              if(target.matches('.notation-event,.notation-span-target,.notation-rehearsal-mark[role="button"],.notation-system-text-target[role="button"],.notation-staff-text-target[role="button"],.notation-expression-text-target[role="button"],.notation-dynamic-target[role="button"],.notation-harmony-target[role="button"]')){
                const intent=workspaceViewportIntent.current
                window.requestAnimationFrame(()=>{if(intent===workspaceViewportIntent.current)revealWorkspaceTarget(target)})
              }
            }}
            aria-keyshortcuts="F6" onKeyDown={event => {
              if (!isWorkspaceNavigation(event)) return
              event.preventDefault(); event.stopPropagation()
              const navigation = document.querySelector<HTMLButtonElement>('.studio-score-navigation')
              navigation?.focus({ preventScroll: true })
              navigation?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
            }}
            style={{
              '--studio-notation-zoom':notationView.zoom / 100,
              '--studio-workspace-focus':ddiroriTokens.themes[studioTheme].focus,
              // Paper stays light in either chrome theme; bind UI focus without inheriting UI typography.
              '--studio-paper-focus':ddiroriTokens.themes.light.focus,
              '--studio-paper-hover':ddiroriTokens.themes.light.interactionHover,
              '--studio-paper-control-border':ddiroriTokens.themes.light.controlBorder,
              '--studio-paper-focus-width':`${ddiroriTokens.control.focusWidth}px`,
              '--studio-paper-focus-offset':`${ddiroriTokens.control.focusOffset}px`
            } as CSSProperties}>
        {paletteDropHighlight?.rect ? <div aria-hidden="true" className="studio-palette-drop-highlight" data-kind={paletteDropHighlight.kind} style={{
          left: paletteDropHighlight.rect.left, top: paletteDropHighlight.rect.top,
          width: paletteDropHighlight.rect.width, height: paletteDropHighlight.rect.height
        }} /> : null}

        <div
          className="score-page"
          aria-label="악보 페이지"
          data-part-id={
            scoreViewMode === 'part' && livePartViewPart
              ? livePartViewPart.id
              : undefined
          }
          data-pdf-page-margin-mm={printLayoutPlan.pageSetup.pageMarginMm}
          data-pdf-page-orientation={printLayoutPlan.pageSetup.orientation}
          data-pdf-page-size={printLayoutPlan.pageSetup.pageSize}
          data-pdf-staff-size-percent={
            printLayoutPlan.pageSetup.staffSizePercent
          }
          data-pdf-system-spacing-percent={
            printLayoutPlan.pageSetup.systemSpacingPercent
          }
          data-show-page-margins={
            showPageMarginGuides ? 'true' : 'false'
          }
          data-view-mode={scoreViewMode}
          style={
            {
              '--score-page-margin-guide-inset': `${printLayoutPlan.pageSetup.pageMarginMm}mm`
            } as CSSProperties
          }
        >
          <div className="score-title">
            {concertReadOnly ? (
              <span className="metadata-display metadata-display--title">{score.title}</span>
            ) : metadataEdit?.field === 'title' ? (
              <StudioMetadataInput saveGuard={metadataSaveGuard} theme={studioTheme} key={`${metadataEdit.documentKey}:${metadataEdit.session}:${metadataEdit.field}`} label="악보 제목"
                aria-label="악보 제목"
                autoFocus
                maxLength={metadataMaxLength.title}
                onCommit={(value, edited) =>
                  commitMetadataEdit('title', value, !edited)
                }
                onChange={(event) =>
                  updateMetadataDraft(metadataEdit, event.target.value)
                }
                onFocus={(event) => event.currentTarget.select()}
                onKeyDown={(event) =>
                  handleMetadataKeyDown(event, 'title', metadataEdit.value)
                }
                value={metadataEdit.value}
              />
            ) : (
              <button
                ref={node => restoreMetadataTriggerFocus(node, 'title')}
                onKeyDown={handleMetadataTriggerKeyDown}
                aria-label="악보 제목 수정"
                className="metadata-display metadata-display--title"
                onClick={() => beginMetadataEdit('title')}
                type="button"
              >
                {score.title}
              </button>
            )}

            {scoreViewMode === 'part' && livePartViewPart ? (
              <div
                className="score-part-title"
                aria-label="파트보 제목"
                data-part-id={livePartViewPart.id}
              >
                {concertReadOnly ? (
                  <span className="metadata-display metadata-display--composer">{livePartViewTitle}</span>
                ) : metadataEdit?.field === 'partTitle' ? (
                  <StudioMetadataInput saveGuard={metadataSaveGuard} theme={studioTheme} key={`${metadataEdit.documentKey}:${metadataEdit.session}:${metadataEdit.field}`} label="파트보 제목 입력"
                    aria-label="파트보 제목 입력"
                    autoFocus
                    maxLength={metadataMaxLength.title}
                    onCommit={(value, edited) => commitMetadataEdit('partTitle', value, !edited)}
                    onChange={event => updateMetadataDraft(metadataEdit, event.target.value)}
                    onFocus={event => event.currentTarget.select()}
                    onKeyDown={event => handleMetadataKeyDown(event, 'partTitle', metadataEdit.value)}
                    value={metadataEdit.value}
                  />
                ) : (
                  <button ref={node => restoreMetadataTriggerFocus(node, 'partTitle')} onKeyDown={handleMetadataTriggerKeyDown} aria-label="파트보 제목 수정" className="metadata-display metadata-display--composer" onClick={() => beginMetadataEdit('partTitle')} type="button">
                    {livePartViewTitle}
                  </button>
                )}
              </div>
            ) : null}

            {concertReadOnly ? (
              <span className="metadata-display metadata-display--composer">{score.composer ?? '작곡가'}</span>
            ) : metadataEdit?.field === 'composer' ? (
              <StudioMetadataInput saveGuard={metadataSaveGuard} theme={studioTheme} key={`${metadataEdit.documentKey}:${metadataEdit.session}:${metadataEdit.field}`} label="작곡가"
                aria-label="작곡가"
                autoFocus
                maxLength={metadataMaxLength.composer}
                onCommit={(value, edited) =>
                  commitMetadataEdit('composer', value, !edited)
                }
                onChange={(event) =>
                  updateMetadataDraft(metadataEdit, event.target.value)
                }
                onFocus={(event) => event.currentTarget.select()}
                onKeyDown={(event) =>
                  handleMetadataKeyDown(event, 'composer', metadataEdit.value)
                }
                placeholder="작곡가"
                value={metadataEdit.value}
              />
            ) : (
              <button
                ref={node => restoreMetadataTriggerFocus(node, 'composer')}
                onKeyDown={handleMetadataTriggerKeyDown}
                aria-label="작곡가 수정"
                className="metadata-display metadata-display--composer"
                onClick={() => beginMetadataEdit('composer')}
                type="button"
              >
                {score.composer ?? '작곡가'}
              </button>
            )}
          </div>

          <NotationPreview
            inlineEditorTheme={studioTheme}
            inputPosition={inputPosition}
            lyricWidths={automaticLyricSpacingSupported?measuredLyrics.widths:undefined}
            harmonyWidths={concertReadOnly ? concertHarmonySpacing : harmonySpacingWidths}
            minimumMeasureWidths={concertReadOnly ? concertMinimumWidths : lyricMinimumWidths}
            selectedEventMark={concertReadOnly ? undefined : activeEventMark}
            onSelectEventMark={concertReadOnly || mode !== 'select' || noteInputState || pendingSlurAnchorEventId ? undefined : selectEventMark}
            selectedSpan={activeSpanReference}
            spanMovementDescriptionId={activeSpanReference ? 'studio-span-direct-guidance' : undefined}
            selectedRehearsalMarkId={activeMeasureTextRequest?.family==='rehearsalMarks'?activeMeasureTextRequest.id:undefined}
            selectedSystemTextId={activeMeasureTextRequest?.family==='systemTexts'?activeMeasureTextRequest.id:undefined}
            selectedDynamicId={activeMeasureTextRequest?.family==='dynamics'?activeMeasureTextRequest.id:undefined}
            onSelectDynamic={concertReadOnly ? undefined : selectDynamic}
            selectedHarmonyId={activeMeasureTextRequest?.family==='harmonies'?activeMeasureTextRequest.id:undefined}
            onSelectHarmony={concertReadOnly ? undefined : selectHarmony}
            selectedExpressionTextId={activeMeasureTextRequest?.family==='expressionTexts'?activeMeasureTextRequest.id:undefined}
            selectedStaffTextId={activeMeasureTextRequest?.family==='staffTexts'?activeMeasureTextRequest.id:undefined}
            onSelectSpan={concertReadOnly ? undefined : selectSpan}
            onBeginSpanDrag={concertReadOnly ? undefined : beginManualSpanDrag}
            inlineLyricEditor={
              !concertReadOnly && toolbarCategory === 'lyrics' && selectedNote && !lyricEditingBlocked
                ? {
                    documentKey:documentGeneration.current,
                    focusRequest:lyricFocusRequest,
                    eventId: selectedNote.id,
                    number: activeLyricVerse,
                    value: selectedLyric?.text ?? '',
                    syllabic: selectedLyric?.syllabic ?? 'single',
                    extend: selectedLyric?.extend,
                    onCommit: (text, options) => {
                      resolveLyricSaveGuidance(selectedNote.id, activeLyricVerse, '가사 입력을 확인했습니다.')
                      updateLyric(text, options)
                    },
                    onCancel: () => resolveLyricSaveGuidance(selectedNote.id, activeLyricVerse, '가사 입력을 취소했습니다.'),
                    onMoveVerse: moveActiveLyricVerse,
                    onSaveBlocked: () => showBlockedDraftSave(
                      { kind: 'lyric', eventId: selectedNote.id, verse: activeLyricVerse }, '가사 입력을 확인해 주세요.'
                    )
                  }
                : undefined
            }
            onSelectEvent={selectEvent}
            onSelectEventRange={selectEventRange}
            onSelectLyric={concertReadOnly ? undefined : selectLyric}
            onSelectRehearsalMark={concertReadOnly ? undefined : selectRehearsalMark}
            onSelectSystemText={concertReadOnly ? undefined : selectSystemText}
            onSelectExpressionText={concertReadOnly ? undefined : selectExpressionText}
            onSelectStaffText={concertReadOnly ? undefined : selectStaffText}
            onSelectMeasure={selectMeasure}
            onOpenMeasureContextMenu={openMeasureContextMenu}
            score={displayScore}
            interactionOwner={notationInteractionOwner}
            shouldRestoreFocusViewport={shouldRestoreFocusViewport}
            beforeNotationLayout={playback.reservePracticeAudioForLayout}
            playbackEventId={visiblePlaybackEvent?.eventId}
            playbackRunning={playback.status === 'playing' || playback.preparingLoopNotation}
            playbackEventAddress={visiblePlaybackAddress}
            printLayout={false}
            selectedEventAddress={
              selection.type === 'measure'
                ? undefined
                : selection.address
            }
            selectedEventId={activeSpanReference ? undefined : selectedEventId}
            selectedEventIds={activeSpanReference ? [] : selectedEventIds}
            selectedEventAddresses={activeSpanReference ? undefined : selectedEventAddresses}
            selectedMeasureId={activeSpanReference || activeMeasureTextRequest ? undefined : selectedMeasureId}
          />
        </div>
          </div>


        </div>
        <StudioPartMixer theme={studioTheme} open={mixerOpen} parts={score.parts.map(part=>{const settings=resolvePartMixerSettings(partMixer[part.id]);return{id:part.id,name:part.name,muted:settings.muted,solo:settings.solo,volume:Math.round(settings.volume*100),active:playback.isPartPlaying(part.id)}})}
          onMute={togglePartMute} onSolo={togglePartSolo} onVolume={(partId,value)=>changePartVolume(partId,String(value))} />
      </section>
        <StudioStatusBar theme={studioTheme} onNavigationKeyDown={returnToScoreOnF6}
          input={noteInputState ? (noteInputState.tupletInput ? `${tupletInputLabel(noteInputState.tupletInput)} 입력` : '입력 중') : undefined}
          duration={durationLabels[durationValue]}
          view={scoreViewMode === 'part' && livePartViewPartLabel ? `파트보: ${livePartViewPartLabel}` : '총보'}
          tuplet={noteInputState?.tupletInput ? `${tupletInputLabel(noteInputState.tupletInput)} ${tupletProgress}` : undefined}
          position={describeInputPosition(score, noteInputState)}
          edits={undoStack.length} playback={playbackStatusLabels[playback.status]}
          beat={`${playback.positionBeat.toFixed(1)} / ${playback.totalBeats.toFixed(1)}박`}
          result={visibleFileStatus && { ...visibleFileStatus, notice: fileStatusNotice }}
          resultAction={visibleFileStatus?.recentRegistration
            ? <Button kind="secondary" focusableWhileBusy onClick={registerSavedFileAfterRecentRepair} onKeyDown={event => {
              if (!event.metaKey && !event.ctrlKey && !event.altKey && (event.key === 'Enter' || event.key === ' ')) {
                event.stopPropagation()
              }
            }}>최근 목록 복구 및 저장 파일 등록</Button>
            : undefined}
          technicalDetails={visibleFileStatus?.details || registrationAutosaveFailure || registrationDocumentAction?.details ? <>
            {visibleFileStatus?.details ? renderOperationDetails(visibleFileStatus.details) : null}
            {registrationAutosaveFailure ? <StudioOperationDetails details={registrationAutosaveFailure} showOperation /> : null}
            {registrationDocumentAction?.details ? renderOperationDetails(registrationDocumentAction.details, true) : null}
          </> : undefined}>
        <div className="studio-status__context" aria-label="작업과 선택 상태">
        <div className="studio-workspace-tools__readout">
          <Text variant="caption" className="studio-workspace-tools__label">작업</Text>
          <Text as="strong" variant="label">{activeToolbarCategoryLabel}</Text>
        </div>
        <div className="studio-workspace-tools__readout">
          <Text variant="caption" className="studio-workspace-tools__label">입력</Text>
          <Text as="strong" variant="label">{inputModeLabel}</Text>
        </div>
        <div className="studio-workspace-tools__readout">
          <Text variant="caption" className="studio-workspace-tools__label">대상</Text>
          <Text as="strong" variant="label">{activeScopeLabel}</Text>
        </div>
        <div className="studio-workspace-tools__readout">
          <Text variant="caption" className="studio-workspace-tools__label">필터</Text>
          <Text as="strong" variant="label">
            {
              selectionFilterOptions.find(
                ([value]) => value === selectionEventTypeFilter
              )?.[1]
            }
            {selectionObjectTypeFilter !== 'none'
              ? ` · ${describeSelectionObjectFilter(selectionObjectTypeFilter)}`
              : ''}
            {selection.type === 'range'
              ? ` ${filteredSelectedEventIds.length}/${selectedEventIds.length}`
              : ''}
          </Text>
        </div>
        </div>
        <div className="studio-status__view-tools">
          <SegmentedControl label="악보 보기 방식" options={[{value:'fit-width',label:'폭 맞춤'},{value:'fixed',label:'고정 배율'}]}
            value={notationView.mode} onChange={value=>setNotationView(previous=>({...previous,mode:value as 'fit-width'|'fixed'}))} />
          {notationView.mode === 'fixed' ? <Select label="고정 확대율" options={notationZoomOptions} value={String(notationView.zoom)}
            onChange={value=>setNotationView(previous=>({...previous,zoom:Number(value)}))} />
            : <Text as="output" variant="description" aria-label="확대율 상태">폭에 맞춰 자동 조절</Text>}
        </div>
        </StudioStatusBar>
        </>
      )}

      {measureContextMenu ? <StudioMeasureContextMenu key={measureContextMenu.measureId}
        theme={studioTheme} x={measureContextMenu.x} y={measureContextMenu.y}
        scope={resolveRepeatEditScope(score, measureContextMenu.measureId)?.label}
        canRemove={measureCount > 1} onClose={closeMeasureContextMenu} onSelect={action=>{
          if(action==='properties') {
            setMeasureContextMenu(undefined)
            openToolbarWorkspace('measure','.studio-measure-tools [data-signature="조표"] [role="combobox"]')
          } else if(action==='time-signature') {
            setMeasureContextMenu(undefined)
            openToolbarWorkspace('measure','.studio-measure-tools [data-signature="박자표"] [role="combobox"]')
          } else applyMeasureContextAction(action)
        }} /> : null}

      {printProfilesOwner && printProfilesOwner.generation === documentGeneration.current && printProfilesOwner.viewKey === spanViewKey ?
        <StudioPrintProfilesDialog theme={studioTheme} profiles={printPageProfiles} setup={pageSetup}
          partName={scoreViewMode==='part'&&livePartViewPartId?livePartViewPart?.name:undefined}
          onClose={()=>setPrintProfilesOwner(undefined)} onApply={setup=>{
            if(printProfilesOwner.generation!==documentGeneration.current || printProfilesOwner.viewKey!==spanViewKey || documentDrafts.findPending())return false
            const next=normalizePrintPageSetup(setup)
            if(!samePageSetup(next,pageSetup))updatePageSetup(next)
            return true
          }}/> : null}
      {dockLayoutDialogOpen ? <StudioDockLayoutDialog theme={studioTheme} profiles={dockLayoutProfiles}
        layout={{widths:dockWidths,visibility:dockVisibility,activeDock:shownDock}}
        onClose={()=>setDockLayoutDialogOpen(false)} onRestore={layout=>{
          if(documentDrafts.findPending())return false
          workspaceFocusRequest.current+=1;workspaceViewportIntent.current+=1
          setDockWidths({...layout.widths});setDockVisibility({...layout.visibility});setActiveDock(layout.activeDock)
          return true
        }} /> : null}
      {pickupDialogOwner && pickupDialogOwner.generation === documentGeneration.current && pickupDialogOwner.score === score ?
        <StudioPickupDialog key={`${pickupDialogOwner.generation}:${score.id}`} score={score} theme={studioTheme}
          onClose={() => setPickupDialogOwner(undefined)} onApply={durationTicks => {
            if (pickupDialogOwner.generation !== documentGeneration.current || currentNativeContext.current.score !== pickupDialogOwner.score) return false
            const result = buildEmptyFirstMeasurePickupCommand(currentNativeContext.current.score, durationTicks)
            if (!executeCommand(result.command)) return false
            setFileStatus({tone:'neutral',message:durationTicks === undefined ? '모든 보표의 빈 첫 마디를 정상 길이로 복원했습니다.' : '모든 보표의 빈 첫 마디를 못갖춘마디로 바꿨습니다. 마디 번호와 마지막 마디는 유지했습니다.'})
            return true
          }} /> : null}
      {newScoreDraft ? (
        <div className="studio-first-use ddirori" data-theme={studioTheme} data-density="compact"
          onKeyDownCapture={event => {
            if (event.defaultPrevented || !isDocumentSaveShortcut(event)) return
            if (wizardComposing.current || event.nativeEvent.isComposing || event.keyCode === 229 || event.key === 'Process') return
            event.preventDefault()
            setShowWizardSaveNotice(true)
          }}
          onKeyDown={event => event.stopPropagation()}>
          <Dialog open title="새 악보 만들기" onClose={cancelNewScoreWizard}>
          {showWizardSaveNotice ? (
            <Text as="p" role="alert" className="studio-new-score-save-notice" variant="description">
              {startScreenVisible ? '새 악보는 만든 뒤 저장할 수 있습니다.' : '저장하지 않았습니다. 기존 악보를 저장하려면 새 악보 만들기를 취소하세요.'}
            </Text>
          ) : null}
          <form
            aria-label="새 악보 만들기"
            className="studio-new-score-form"
            onFocusCapture={event => {
              // Re-entering an already invalid field does not change its error.
              if (event.target.matches('[aria-invalid="true"]')) revealWizardError(event.target)
            }}
            onKeyDownCapture={event => {
              // Tab commits an open picker before the browser moves focus. Mounting the
              // numerator with autoFocus would make Tab skip it or Shift+Tab return to the picker.
              if (event.target instanceof HTMLButtonElement && event.target.getAttribute('aria-expanded') === 'true') {
                setWizardTabCommit(event.key === 'Tab')
              }
            }}
            onClickCapture={() => setWizardTabCommit(false)}
            noValidate
            onCompositionStart={() => { wizardComposing.current = true }}
            onCompositionEnd={() => { wizardComposing.current = false }}
            onKeyDown={event => {
              if (event.key !== 'Tab') event.stopPropagation()
              if ((wizardComposing.current || event.nativeEvent.isComposing || event.keyCode === 229) && ['Enter','Escape'].includes(event.key)) event.preventDefault()
            }}
            onSubmit={(event) => {
              event.preventDefault()
              if (wizardComposing.current) return
              setShowWizardSaveNotice(false)
              submitNewScoreWizard(event.currentTarget)
            }}
          >

            <section aria-label="내장 템플릿" className="studio-new-score-templates">
              <Text as="h3" variant="itemTitle">내장 템플릿</Text>
              <div className="studio-new-score-template-grid">
                {scoreStructurePresets.map(preset => <Button
                  aria-label={`${preset.label} 템플릿`}
                  selected={newScoreDraft.templateId === preset.id}
                  kind="secondary" key={preset.id}
                  onClick={() => {
                    if (newScoreDraft.templateId !== preset.id) editNewScoreDraft({ ...newScoreDraft, templateId: preset.id })
                  }}
                >
                  <span className="studio-new-score-template-content">
                    <Text as="span" variant="itemTitle">{preset.label}</Text>
                    <Text as="span" variant="caption">{preset.category}</Text>
                    <Text as="span" variant="description">{preset.summary}</Text>
                  </span>
                </Button>)}
              </div>
            </section>
            <div className="studio-new-score-fields">
              <Input label="제목" autoFocus maxLength={metadataMaxLength.title}
                onChange={event => editNewScoreDraft({ ...newScoreDraft, title: event.target.value })}
                value={newScoreDraft.title}/>
              <Input label="작곡가" maxLength={metadataMaxLength.composer}
                onChange={event => editNewScoreDraft({ ...newScoreDraft, composer: event.target.value })}
                value={newScoreDraft.composer}/>
              <Select label="악보 구성" value={newScoreDraft.templateId}
                options={scoreStructurePresets.map(preset => ({value:preset.id,label:preset.label}))}
                onChange={templateId => editNewScoreDraft({ ...newScoreDraft, templateId })}/>
              <Select label="조표" value={newScoreDraft.keySignatureId}
                options={keySignaturePresets.map(preset => ({value:preset.id,label:preset.label}))}
                onChange={keySignatureId => editNewScoreDraft({ ...newScoreDraft, keySignatureId })}/>
              <Select label="박자표" value={newScoreDraft.timeSignatureId}
                options={[...timeSignaturePresets.map(preset => ({value:preset.id,label:preset.label})), {value:'custom',label:'사용자 지정'}]}
                onChange={timeSignatureId => {
                  const preset = timeSignatureId === 'custom' ? undefined : resolveTimeSignaturePreset(timeSignatureId).value
                  editNewScoreDraft({ ...newScoreDraft, timeSignatureId,
                    ...(preset ? {customMeterBeats:String(preset.beats),customMeterBeatType:String(preset.beatType)} : {}) })
                }}/>
              {newScoreDraft.timeSignatureId === 'custom' ? <div className="studio-new-score-custom-meter">
                <Text as="p" variant="description">새 악보의 모든 보표와 마디에 적용합니다. 분자와 분모를 지정하세요.</Text>
                <div className="studio-new-score-fields">
                  <Input label="새 악보 박자표 분자" type="number" min={1} max={128} step={1} autoFocus={!wizardTabCommit}
                    value={newScoreDraft.customMeterBeats} error={newScoreMeterError} help="1–128 · 정수"
                    onFocus={event => {newScoreMeterInput.current=event.currentTarget}}
                    onChange={event => {
                      newScoreMeterInput.current=event.currentTarget
                      editNewScoreDraft({...newScoreDraft,customMeterBeats:event.currentTarget.value})
                    }}/>
                  <Select label="새 악보 박자표 분모" value={newScoreDraft.customMeterBeatType}
                    options={customMeterDenominators.map(value=>({value:String(value),label:String(value)}))}
                    onChange={customMeterBeatType => editNewScoreDraft({ ...newScoreDraft, customMeterBeatType })}/>
                </div>
              </div> : null}
              <div className="studio-new-score-pickup">
                <Checkbox label="첫 마디를 못갖춘마디로 만들기" checked={newScoreDraft.pickupEnabled}
                  onChange={event => editNewScoreDraft({ ...newScoreDraft, pickupEnabled: event.currentTarget.checked })}/>
                {newScoreDraft.pickupEnabled ? <>
                  <Text as="p" variant="description">모든 보표의 첫 마디에 같은 길이를 지정합니다. 설정한 마디 수에 포함하며 마지막 마디와 기존 마디 번호는 바꾸지 않습니다.</Text>
                  <div className="studio-new-score-fields">
                    <Input name="pickupCount" label="못갖춘마디 개수" type="number" min={1} max={128} step={1} value={newScoreDraft.pickupCount}
                      error={newScorePickupError} help="아래 음가가 몇 개 들어가는지 지정하세요. 한 마디보다 짧아야 합니다."
                      onChange={event => editNewScoreDraft({ ...newScoreDraft, pickupCount: event.currentTarget.value })}/>
                    <Select label="못갖춘마디 음가" value={newScoreDraft.pickupUnit}
                      options={pickupUnitOptions}
                      onChange={pickupUnit => editNewScoreDraft({ ...newScoreDraft, pickupUnit })}/>
                  </div>
                </> : null}
              </div>
              <Input label="마디 수" type="number" min={1} max={64} step={1} value={newScoreDraft.measureCount}
                help={wizardMeasureCountHelp} error={newScoreCountError}
                onFocus={event => { newScoreCountInput.current = event.currentTarget }}
                onChange={event => {
                  newScoreCountInput.current = event.currentTarget
                  editNewScoreDraft({ ...newScoreDraft, measureCount: event.currentTarget.value })
                }}
                onBlur={event => {
                  if (wizardComposing.current || isWindowDeactivation(event)) return
                  setCheckWizardCount(wizardTiming?.measureCount === undefined)
                }}/>
              <Input onFocus={event => { newScoreTempoInput.current = event.currentTarget }} label={koreanMusicTerms.tempo} type="number" min={40} max={240} step={1}
                help="40–240 bpm · 정수로 입력해 주세요." error={newScoreTempoError} value={newScoreDraft.tempo}
                onChange={event => {
                  newScoreTempoInput.current = event.currentTarget
                  editNewScoreDraft({ ...newScoreDraft, tempo: event.currentTarget.value })
                }}
                onBlur={event => {
                  if (wizardComposing.current || isWindowDeactivation(event)) return
                  setCheckWizardTempo(wizardTiming?.tempo === undefined)
                  if (wizardTiming?.tempo !== undefined) confirmedWizardTempo.current = newScoreDraft.tempo
                }}
                onKeyDown={event => {
                  if (wizardComposing.current || event.nativeEvent.isComposing || event.keyCode === 229) return
                  if (event.key === 'Escape') {
                    event.preventDefault(); event.stopPropagation()
                    editNewScoreDraft({ ...newScoreDraft, tempo: confirmedWizardTempo.current })
                    setCheckWizardTempo(false)
                  }
                }}/>
            </div>
            <footer className="studio-new-score-actions">
              <Button kind="secondary" onClick={cancelNewScoreWizard}>취소</Button>
              {/* Public Button needs a click handler; creation belongs only to native form submit. */}
              <Button type="submit" onClick={() => {}}>만들기</Button>
            </footer>
          </form>
          </Dialog>
        </div>
      ) : null}

      {currentPdfResult && scoreGuideOpen ? <div className="studio-transfer ddirori" data-theme={studioTheme} data-density="compact" onKeyDown={event => event.stopPropagation()}>
        <Dialog open title="PDF로 연습 이어가기" onClose={() => setScoreGuideOpen(false)}>
          <ProductSignature product="score" name="Score" />
          <Text as="p" variant="description">{currentPdfResult.fileName}</Text>
          <ol className="studio-transfer-steps">
            <li>저장한 PDF를 원하는 파일 보관 방법으로 모바일 기기에 전달해 주세요.</li>
            <li>모바일 기기의 Score에서 PDF 추가를 선택하고 전달한 파일을 가져오세요.</li>
            <li>Score에서 파일 저장과 지면 열기를 확인한 뒤 주석이나 연습을 시작하세요.</li>
          </ol>
          <Text as="p">Studio 프로젝트, 내보낸 PDF, Score 내부 사본은 별개입니다. 이후 Studio 수정은 Score에 자동으로 반영되지 않습니다.</Text>
          <Text as="p" variant="description">이 기기에서는 Score의 설치 여부나 가져오기 완료를 확인하지 않습니다.</Text>
          <Button kind="secondary" onClick={() => setScoreGuideOpen(false)}>확인</Button>
        </Dialog>
      </div> : null}

      {durationOverwrite ? <div className="studio-duration-overwrite ddirori" data-theme={studioTheme} data-density="compact" onKeyDown={event=>event.stopPropagation()}>
        <Dialog open title="뒤 음표를 덮어쓸까요?" onClose={()=>setDurationOverwrite(undefined)}>
          <Text as="p">{durationLabels[durationOverwrite.value]}로 늘리면 같은 성부의 뒤 음표 {durationOverwrite.count}개와 그 음표의 부착 표기를 덮어씁니다. 일부만 겹치는 음표도 전체가 대체되고 남는 공간은 쉼표가 됩니다.</Text>
          <Text as="p" variant="description">겹치지 않는 음표의 위치와 다른 마디·성부는 유지됩니다. 실행 취소 한 번으로 복원할 수 있습니다.</Text>
          <Button kind="secondary" onClick={()=>setDurationOverwrite(undefined)}>취소</Button>
          <Button onClick={()=>{
            if(durationOverwrite.score===score && durationOverwrite.selection===selection && durationOverwrite.generation===documentGeneration.current && executeCommand(durationOverwrite.command)) {
              setDurationValue(durationOverwrite.value)
              showDocumentActionResult({tone:'neutral',message:`뒤 음표 ${durationOverwrite.count}개를 덮어쓰고 ${durationLabels[durationOverwrite.value]}로 바꿨습니다. 실행 취소로 복원할 수 있습니다.`})
            }
            setDurationOverwrite(undefined)
          }}>덮어쓰고 음가 늘리기</Button>
        </Dialog>
      </div> : null}

      {shortcutSettingsOpen ? <StudioShortcutSettings theme={studioTheme} store={editShortcuts} onClose={()=>setShortcutSettingsOpen(false)} /> : null}

      {shortcutHelpOpen ? <div className="studio-shortcut-help ddirori" data-theme={studioTheme} data-density="compact" onKeyDown={event => event.stopPropagation()}>
        <Dialog open title="단축키 도움말" onClose={() => setShortcutHelpOpen(false)}>
          <Text as="p" variant="description">현재 Studio 사용 안내입니다. Mac의 Option은 Windows/Linux의 Alt에 해당하며, ⌘/Ctrl은 Mac에서 Command, 그 외에는 Control입니다.</Text>
          <Text as="p">음표 선택 → 입력/속성 편집 → 실행 취소 → 프로젝트 저장 순서로 사용할 수 있습니다. 옥타브 이동은 아래 첫 항목을 확인하세요.</Text>
          <div className="studio-shortcut-sections">
            {shortcutReferenceSections.map(section => <section key={section.title} className="studio-shortcut-section">
              <Text as="h3" variant="itemTitle">{section.title}</Text>
              <dl className="studio-shortcut-list">
                {section.rows.map(([label,shortcut,detail]) => <div key={label} className="studio-shortcut-row">
                  <dt><Text as="span" variant="label">{label}</Text><Text as="p" variant="description">{detail}</Text></dt>
                  <dd><Text as="span">{label==='실행 취소'?shortcutLabel('undo'):label==='다시 실행'?shortcutLabel('redo'):label==='음표·쉼표 잘라내기'?shortcutLabel('cut'):label==='복사/붙여넣기'?`${shortcutLabel('copy')} / ${shortcutLabel('paste')}`:label==='삭제'?shortcutLabel('delete'):shortcut}</Text></dd>
                </div>)}
              </dl>
            </section>)}
          </div>
          <Button kind="secondary" onClick={() => {setShortcutHelpOpen(false);setShortcutSettingsOpen(true)}}>단축키 설정 열기</Button>
          <Button kind="secondary" onClick={() => setShortcutHelpOpen(false)}>확인</Button>
        </Dialog>
      </div> : null}

      {nativeBackupsOpen ? <NativeBackupsDialog theme={studioTheme} onClose={closeNativeBackups} onRestore={restoreNativeBackup} /> : null}

    </main>
    </DocumentDraftContext.Provider>
  )
}

function resolveSelectionAfterClear(
  previousScore: Score,
  nextScore: Score,
  eventId: string,
  address?: VoiceAddress
): EditorSelection {
  const clearedLocation = locateEvent(nextScore, eventId, address)
  const clearedEvent = clearedLocation?.event

  if (
    clearedLocation &&
    clearedEvent?.type === 'rest' &&
    (clearedEvent.fullMeasure || clearedEvent.duration.tuplet)
  ) {
    return {
      type: 'event',
      eventId,
      address: clearedLocation.address
    }
  }

  const nextEventId = getAdjacentEventId(previousScore, eventId, 1, address)

  if (nextEventId) {
    const nextLocation = locateEvent(nextScore, nextEventId, address)

    if (nextLocation) {
      return {
        type: 'event',
        eventId: nextEventId,
        address: nextLocation.address
      }
    }
  }

  const previousEventId = getAdjacentEventId(previousScore, eventId, -1, address)

  if (previousEventId) {
    const previousLocation = locateEvent(nextScore, previousEventId, address)

    if (previousLocation) {
      return {
        type: 'event',
        eventId: previousEventId,
        address: previousLocation.address
      }
    }
  }

  if (clearedLocation) {
    return {
      type: 'event',
      eventId,
      address: clearedLocation.address
    }
  }

  const previousLocation = locateEvent(previousScore, eventId, address)

  return {
    type: 'measure',
    measureId: previousLocation?.address.measureId ?? 'measure-1',
    address: previousLocation?.address
  }
}

function createInputId(kind: 'event' | 'measure'): string {
  return `${kind}-${crypto.randomUUID()}`
}

function previewInputId(): string {
  return `preview-${crypto.randomUUID()}`
}

function revealWizardError(input: Element) {
  const field = input.closest('.dd-field') ?? input
  field.scrollIntoView?.({ block: 'nearest' })
}

function parseWizardTiming(draft: NewScoreDraft) {
  const timeSignature = draft.timeSignatureId === 'custom'
    ? parseCustomTimeSignature(draft.customMeterBeats, draft.customMeterBeatType)
    : resolveTimeSignaturePreset(draft.timeSignatureId).value
  const pickupDurationTicks = draft.pickupEnabled && timeSignature
    ? parsePickupDuration(draft.pickupCount, draft.pickupUnit, timeSignature)
    : undefined
  // While the meter is incomplete only the count's own limits can be checked.
  const invalidPickup = draft.pickupEnabled && (timeSignature
    ? pickupDurationTicks === undefined
    : parsePickupCount(draft.pickupCount) === undefined)
  return {
    measureCount: parseWizardMeasureCount(draft.measureCount),
    tempo: parseWizardTempo(draft.tempo),
    timeSignature, pickupDurationTicks, invalidPickup
  }
}

function parseWizardTempo(text: string): number | undefined {
  const value = text.trim() === '' ? NaN : Number(text)
  return Number.isInteger(value) && value >= 40 && value <= 240 ? value : undefined
}

function parseWizardMeasureCount(text: string): number | undefined {
  const value = text.trim() === '' ? NaN : Number(text)
  return Number.isInteger(value) && value >= 1 && value <= 64 ? value : undefined
}

// The same explanation remains in place when it becomes an error: pointer-down
// blur must not add a line and move the submit button before pointer-up.
const wizardMeasureCountHelp = '마디 수는 1–64 사이의 정수로 입력해 주세요. 입력한 값은 자동으로 바뀌지 않습니다.'

function createDefaultNewScoreDraft(tempo: number): NewScoreDraft {
  return {
    title: '제목 없는 악보',
    composer: '',
    templateId: 'solo-melody',
    keySignatureId: 'c-major',
    timeSignatureId: '4-4',
    customMeterBeats: '4',
    customMeterBeatType: '4',
    measureCount: '8',
    pickupEnabled: false,
    pickupCount: '1',
    pickupUnit: '8',
    tempo: String(normalizeNumberInput(tempo, 40, 240, DEFAULT_TEMPO_BPM))
  }
}

function normalizeNumberInput(
  value: number,
  min: number,
  max: number,
  fallback: number
): number {
  if (!Number.isFinite(value)) {
    return fallback
  }

  return Math.min(max, Math.max(min, Math.round(value)))
}

function createInitialScore(): Score {
  switch (fixtureMode()) {
    case 'single-voice-mvp':
      return createSingleVoiceMvpScore()
    case 'piano-stress':
      return createPianoStressScore()
    case 'release-test':
      return createReleaseTestScore()
    case 'demo':
      return demoScore
    default:
      return createNewScore({
        title: '제목 없는 악보',
        composer: 'in-C',
        partName: '멜로디',
        partAbbreviation: 'Mel.',
        keySignature: resolveKeySignaturePreset('c-major').value,
        timeSignature: resolveTimeSignaturePreset('4-4').value,
        measureCount: 8,
        tempo: DEFAULT_TEMPO_BPM
      })
  }
}

function fixtureMode(): string | null {
  return new URLSearchParams(window.location.search).get('fixture')
}

function isFixtureMode(): boolean {
  return Boolean(fixtureMode())
}

function isAutosaveRecoverySnapshot(
  value: unknown
): value is AutosaveRecoverySnapshot {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  const snapshot = value as {
    score?: unknown
    metadata?: unknown
    project?: unknown
  }

  if (snapshot.project !== undefined) {
    try { validateNativeProject(snapshot.project) } catch { return false }
  }

  return isScoreLike(snapshot.score) && isRecoveryMetadata(snapshot.metadata)
}

function isScoreLike(value: unknown): value is Score {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  const score = value as Partial<Score>

  return (
    typeof score.id === 'string' &&
    typeof score.title === 'string' &&
    Array.isArray(score.parts)
  )
}

function isRecoveryMetadata(
  value: unknown
): value is AutosaveRecoverySnapshot['metadata'] {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  const metadata = value as Partial<AutosaveRecoverySnapshot['metadata']>

  return (
    typeof metadata.title === 'string' &&
    typeof metadata.updatedAt === 'string' &&
    typeof metadata.version === 'string'
  )
}

function formatRecoveryTime(value: string): string {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return value
  }

  return new Intl.DateTimeFormat('ko-KR', {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(date)
}

function createInitialSelection(score: Score, partId?: string): EditorSelection {
  const preferred = partId ? undefined : locateEvent(score, 'note-e4')
  const part = score.parts.find(part => part.id === partId) ?? score.parts[0]
  const staff = part?.staves[0]
  const firstMeasure = staff?.measures[0]
  const firstEvent = firstMeasure?.voices[0]?.events[0]

  return preferred
    ? {
        type: 'event',
        eventId: preferred.event.id,
        address: preferred.address
      }
    : firstEvent
      ? {
          type: 'event',
          eventId: firstEvent.id,
          address:
            firstMeasure && part && staff
              ? {
                  partId: part.id,
                  staffId: staff.id,
                  measureId: firstMeasure.id,
                  voiceId: firstMeasure.voices[0]?.id ?? 'voice-1'
                }
              : undefined
        }
      : {
          type: 'measure',
          measureId: firstMeasure?.id ?? 'measure-1',
          address:
            firstMeasure && part && staff
              ? {
                  partId: part.id,
                  staffId: staff.id,
                  measureId: firstMeasure.id,
                  voiceId: firstMeasure.voices[0]?.id ?? 'voice-1'
                }
              : undefined
        }
}

function createInputState(
  score: Score,
  selection: EditorSelection,
  duration: Duration,
  mode: 'note' | 'rest'
): NoteInputState | undefined {
  const focusedEventId = getSelectionFocusEventId(selection)

  if (focusedEventId) {
    const location = locateEvent(
      score,
      focusedEventId,
      selection.type === 'measure' ? undefined : selection.address
    )

    return location
      ? createNoteInputState({
          target: location.address,
          tick: location.event.position.tick,
          duration,
          mode,
          lastPitch:
            location.event.type === 'note'
              ? resolveNotePitch(
                  location.measure,
                  (location.measure.voices.find(
                    (voice) => voice.id === location.address.voiceId
                  ) ?? location.measure.voices[0])!,
                  location.event
                )
              : undefined
        })
      : undefined
  }

  if (selection.type !== 'measure') {
    return undefined
  }

  const location = locateMeasure(score, selection.measureId, selection.address)

  return location
    ? createNoteInputState({
        target: location.address,
        tick: location.events[0]?.position.tick ?? 0,
        duration,
        mode
    })
    : undefined
}

function resolveVoiceSwitchLocation(
  score: Score,
  selection: EditorSelection,
  noteInputState: NoteInputState | undefined
):
  | {
      address: VoiceAddress
      measure: Measure
      measureIndex: number
      staffMeasures: Measure[]
      tick: number
    }
  | undefined {
  if (noteInputState) {
    const location = locateMeasure(
      score,
      noteInputState.target.measureId,
      noteInputState.target
    )

    return location
      ? {
          address: location.address,
          measure: location.measure,
          measureIndex: findMeasureIndex(score, location.address),
          staffMeasures: findStaffMeasures(score, location.address) ?? [],
          tick: noteInputState.tick
        }
      : undefined
  }

  const focusedEventId = getSelectionFocusEventId(selection)

  if (focusedEventId) {
    const location = locateEvent(
      score,
      focusedEventId,
      selection.type === 'measure' ? undefined : selection.address
    )

    return location
      ? {
          address: location.address,
          measure: location.measure,
          measureIndex: findMeasureIndex(score, location.address),
          staffMeasures: findStaffMeasures(score, location.address) ?? [],
          tick: location.event.position.tick
        }
      : undefined
  }

  if (selection.type !== 'measure') {
    return undefined
  }

  const location = locateMeasure(score, selection.measureId, selection.address)

  return location
    ? {
        address: location.address,
        measure: location.measure,
        measureIndex: findMeasureIndex(score, location.address),
        staffMeasures: findStaffMeasures(score, location.address) ?? [],
        tick: location.events[0]?.position.tick ?? 0
      }
    : undefined
}

function resolveActiveStructureTarget(
  score: Score,
  address: VoiceAddress | undefined
): { partId: string; staffId: string } | undefined {
  if (address) {
    const part = score.parts.find((candidate) => candidate.id === address.partId)
    const staff = part?.staves.find(
      (candidate) => candidate.id === address.staffId
    )

    if (part && staff) {
      return {
        partId: part.id,
        staffId: staff.id
      }
    }
  }

  const firstPart = score.parts[0]
  const firstStaff = firstPart?.staves[0]

  return firstPart && firstStaff
    ? {
        partId: firstPart.id,
        staffId: firstStaff.id
      }
    : undefined
}

function createEmptyStaffFromScore(
  score: Score,
  partId: string,
  staffId: string,
  clef: Clef,
  transposition?: Measure['transposition']
): Staff {
  const referenceMeasures =
    score.parts[0]?.staves[0]?.measures ?? [createMeasure()]

  return createStaff({
    id: staffId,
    measures: referenceMeasures.map((measure, index) =>
      createMeasure({
        id: `${partId}-${staffId}-measure-${index + 1}`,
        number: measure.number,
        timing: measure.timing,
        timeSignature: measure.timeSignature,
        keySignature: measure.keySignature,
        clef,
        transposition: transposition ?? score.parts.find((part) => part.id === partId)?.staves[0]?.measures[index]?.transposition
      })
    )
  })
}

function createStaffStartSelection(partId: string, staff: Staff): EditorSelection {
  const measure = staff.measures[0]
  const voice = measure?.voices[0]
  const event = voice?.events[0]
  const address =
    measure && voice
      ? {
          partId,
          staffId: staff.id,
          measureId: measure.id,
          voiceId: voice.id
        }
      : undefined

  return event
    ? {
        type: 'event',
        eventId: event.id,
        address
      }
    : {
        type: 'measure',
        measureId: measure?.id ?? 'measure-1',
        address
      }
}

function createUniqueNumberedId(
  prefix: string,
  usedIds: Set<string>,
  startIndex = 1
): string {
  let index = Math.max(1, startIndex)
  let id = `${prefix}-${index}`

  while (usedIds.has(id)) {
    index += 1
    id = `${prefix}-${index}`
  }

  return id
}

function createUniqueIdFromBase(baseId: string, usedIds: Set<string>): string {
  if (!usedIds.has(baseId)) {
    return baseId
  }

  let index = 2
  let id = `${baseId}-${index}`

  while (usedIds.has(id)) {
    index += 1
    id = `${baseId}-${index}`
  }

  return id
}

function countExistingPartNames(score: Score, baseName: string): number {
  return score.parts.filter(
    (part) => part.name === baseName || part.name.startsWith(`${baseName} `)
  ).length
}

function buildScorePartsReplaceCommand(
  score: Score,
  parts: Part[]
): ScoreCommand {
  const repeatSource = scoreRepeatSource(score)
  const repeatPartId = repeatSource ? score.parts.find(part => part.staves.includes(repeatSource))?.id : undefined
  if (repeatSource && !parts.some(part => part.id === repeatPartId && part.staves.some(staff => staff.id === repeatSource.id))) {
    parts = parts.map(part => ({ ...part, staves: part.staves.map(staff => ({ ...staff,
      measures: staff.measures.map((measure, index) => {
        const repeat = repeatSource.measures[index]?.repeat
        const afterJump = measure.repeat?.end ? measure.repeat.afterJump : undefined
        return { ...measure,
          repeat: repeat?.end && afterJump !== undefined ? { ...repeat, afterJump } : repeat,
          volta: repeatSource.measures[index]?.volta
        }
      })
    })) }))
  }
  const commands: ScoreCommand[] = [
    {
      type: 'score-parts.replace',
      parts
    }
  ]
  const measureIds = collectPartMeasureIds(parts)
  const measureNumbers = collectPartMeasureNumbers(parts)
  const eventIds = collectPartEventIds(parts)
  const globalMeasureSurvives = (measureId: string) =>
    matchesPartViewMeasureReference(measureId, measureIds, measureNumbers, true)
  const preserveGlobalMarkings = <T extends { measureId: string }>(
    source: T[] | undefined, createCommand: (items: T[] | undefined) => ScoreCommand
  ) => {
    if (!source) return
    const next = source.flatMap(item => {
      if (globalMeasureSurvives(item.measureId)) return [item]
      const original = score.parts.flatMap(part => part.staves.flatMap(staff => staff.measures))
        .find(measure => measure.id === item.measureId)
      return original && measureNumbers.has(original.number)
        ? [{ ...item, measureId: `measure-${original.number}` }] : []
    })
    if (next.length !== source.length || next.some((item, index) => item !== source[index])) {
      commands.push(createCommand(next.length ? next : undefined))
    }
  }

  preserveGlobalMarkings(score.tempoEvents, (tempoEvents) => ({
    type: 'score-tempo-events.update',
    tempoEvents
  }))
  addFilteredCommand(commands, score.pedalEvents, (pedalEvents) => ({
    type: 'score-pedal-events.update', pedalEvents
  }), pedal => parts.some(part => part.id === pedal.partId && part.staves.some(staff =>
    staff.id === pedal.staffId && staff.measures.some(measure => measure.id === pedal.measureId))))
  preserveGlobalMarkings(score.rehearsalMarks, (rehearsalMarks) => ({
    type: 'score-rehearsal-marks.update',
    rehearsalMarks
  }))
  addFilteredCommand(commands, score.staffTexts, (staffTexts) => ({
    type: 'score-staff-texts.update',
    staffTexts
  }), (text) => measureIds.has(text.measureId))
  preserveGlobalMarkings(score.systemTexts, (systemTexts) => ({
    type: 'score-system-texts.update',
    systemTexts
  }))
  addFilteredCommand(commands, score.expressionTexts, (expressionTexts) => ({
    type: 'score-expression-texts.update',
    expressionTexts
  }), (text) => measureIds.has(text.measureId))
  addFilteredCommand(commands, score.dynamics, (dynamics) => ({
    type: 'score-dynamics.update',
    dynamics
  }), (dynamic) => measureIds.has(dynamic.measureId))
  addFilteredCommand(commands, score.harmonies, (harmonies) => ({
    type: 'score-harmonies.update',
    harmonies
  }), (harmony) => measureIds.has(harmony.measureId))
  addFilteredCommand(commands, score.octaveShifts, (octaveShifts) => ({
    type: 'score-octave-shifts.update',
    octaveShifts
  }), (shift) => eventIds.has(shift.startEventId) && eventIds.has(shift.endEventId))
  addFilteredCommand(commands, score.hairpins, (hairpins) => ({
    type: 'score-hairpins.update',
    hairpins
  }), (hairpin) =>
    eventIds.has(hairpin.startEventId) && (hairpin.endTime ? measureIds.has(hairpin.endTime.measureId) : eventIds.has(hairpin.endEventId))
  )
  addFilteredCommand(commands, score.slurs, (slurs) => ({
    type: 'score-slurs.update',
    slurs
  }), (slur) => eventIds.has(slur.startEventId) && eventIds.has(slur.endEventId))

  const nextLayout = filterLayoutForMeasureIds(remapRemovedStaffLayoutAnchors(score.layout, score.parts, parts), measureIds)

  if (JSON.stringify(nextLayout) !== JSON.stringify(score.layout)) {
    commands.push({
      type: 'score-layout.update',
      layout: nextLayout
    })
  }

  return commands.length === 1
    ? commands[0]
    : {
        type: 'score.batch',
        commands
      }
}

function addFilteredCommand<T>(
  commands: ScoreCommand[],
  source: T[] | undefined,
  createCommand: (items: T[] | undefined) => ScoreCommand,
  predicate: (item: T) => boolean
): void {
  if (!source) {
    return
  }

  const filtered = source.filter(predicate)

  if (filtered.length !== source.length) {
    commands.push(createCommand(filtered.length > 0 ? filtered : undefined))
  }
}

function collectPartMeasureIds(parts: Part[]): Set<string> {
  return new Set(
    parts.flatMap((part) =>
      part.staves.flatMap((staff) =>
        staff.measures.map((measure) => measure.id)
      )
    )
  )
}

function collectPartMeasureNumbers(parts: Part[]): Set<number> {
  return new Set(
    parts.flatMap((part) =>
      part.staves.flatMap((staff) =>
        staff.measures.map((measure) => measure.number)
      )
    )
  )
}

function collectPartEventIds(parts: Part[]): Set<string> {
  return new Set(
    parts.flatMap((part) =>
      part.staves.flatMap((staff) =>
        staff.measures.flatMap((measure) =>
          measure.voices.flatMap((voice) =>
            voice.events.map((event) => event.id)
          )
        )
      )
    )
  )
}

function filterLayoutForMeasureIds(
  layout: Score['layout'],
  measureIds: Set<string>
): Score['layout'] {
  if (!layout) {
    return undefined
  }

  const systemBreakBeforeMeasureIds =
    layout.systemBreakBeforeMeasureIds?.filter((measureId) =>
      measureIds.has(measureId)
    )
  const pageBreakBeforeMeasureIds = layout.pageBreakBeforeMeasureIds?.filter(
    (measureId) => measureIds.has(measureId)
  )
  const nextLayout: Score['layout'] = {
    pageSetup: layout.pageSetup,
    systemBreakBeforeMeasureIds:
      systemBreakBeforeMeasureIds && systemBreakBeforeMeasureIds.length > 0
        ? systemBreakBeforeMeasureIds
        : undefined,
    pageBreakBeforeMeasureIds:
      pageBreakBeforeMeasureIds && pageBreakBeforeMeasureIds.length > 0
        ? pageBreakBeforeMeasureIds
        : undefined
  }

  return nextLayout.pageSetup ||
    nextLayout.systemBreakBeforeMeasureIds ||
    nextLayout.pageBreakBeforeMeasureIds
    ? nextLayout
    : undefined
}

function getOwnPartPageSetup(preferences: PartPageSetupPreferences, partId: string): Required<ScorePageSetup> | undefined {
  // Native IDs may also be inherited Object property names. Only authored or
  // stored entries belong to this preference dictionary.
  return Object.hasOwn(preferences, partId) ? preferences[partId] : undefined
}

function createRecoveryWriteInput(
  score: Score,
  previous: NativeProject | undefined,
  preferences: PartPageSetupPreferences,
  mode: ScoreViewMode,
  partId: string | undefined,
  musicXmlOrigin?: MusicXmlOrigin
) {
  const activePart = mode === 'part' && score.parts.some(part => part.id === partId) ? partId : undefined
  const snapshot = { score, title: score.title, ...(musicXmlOrigin ? { musicXmlOrigin } : {}) }
  const hasPartPageSetup = score.parts.some(part => getOwnPartPageSetup(preferences, part.id) !== undefined)
  // Imported scores need a portable project when a part view or page setup must survive recovery.
  if (!previous && !activePart && !hasPartPageSetup) return snapshot
  // Native JSON preserves every staff text. Their total UTF-16 length is a
  // lower bound on encoded bytes, so a larger total already requires fallback.
  if (!previous && (score.staffTexts?.reduce((length, mark) => length + mark.text.length, 0) ?? 0) > MAX_PROJECT_BYTES) {
    return snapshot
  }
  try {
    const project = createNativeSnapshot(score, previous, preferences, activePart ? 'part' : 'score', activePart)
    return previous ? { ...snapshot, project } : { ...snapshot, project, allowScoreOnlyFallback: true }
  } catch (error) {
    if (previous) throw error
    // An imported score that cannot be represented as a Native project can still be recovered.
    return snapshot
  }
}

function createNativeSnapshot(score: Score, previous: NativeProject | undefined, preferences: PartPageSetupPreferences, mode: ScoreViewMode, partId: string | undefined): NativeProject {
  const project = previous ? { ...previous, version: nativeProjectVersion(score), score } : createNativeProject(score)
  project.partLayouts = score.parts.flatMap(part => {
    const saved = project.partLayouts.find(layout => layout.partId === part.id)
    const preference = getOwnPartPageSetup(preferences, part.id)
    const savedPageSetup = saved?.layout.pageSetup
    // Opening/recovering derives safe print controls from the stored settings.
    // That display normalization is not an edit: preserve optional fields and
    // schema-valid values outside the current print control range on save.
    // A real layout command updates both the envelope and its preferences.
    const pageSetup = preference && savedPageSetup &&
      samePageSetup(preference, normalizePrintPageSetup(savedPageSetup))
      ? savedPageSetup : preference
    if (!saved && !pageSetup) return []
    const layout = { ...saved?.layout, ...(pageSetup ? { pageSetup } : {}) }
    const measureIds = new Set(part.staves.flatMap(staff => staff.measures.map(measure => measure.id)))
    // Keep the live anchors for undo; only the saved snapshot drops deleted measures.
    for (const key of ['systemBreakBeforeMeasureIds', 'pageBreakBeforeMeasureIds'] as const) {
      if (layout[key]) layout[key] = layout[key].filter(id => measureIds.has(id))
    }
    return [{ ...saved, partId: part.id, layout }]
  })
  project.view = mode === 'part' && partId ? { mode: 'part', partId } : { mode: 'score' }
  return validateNativeProject(project)
}

function createPartExportScore(score: Score, partId: string): Score {
  const projected = createLivePartViewScore(score, partId)
  const primaryMeasures = projected.parts[0]?.staves[0]?.measures ?? []
  // Global directions use generic measure IDs in the full score. Bind them to
  // the extracted part before round-trip validation, without changing the source.
  const anchor = <T extends { measureId: string }>(items: T[] | undefined) =>
    items?.map(item => ({
      ...item,
      measureId: primaryMeasures.find(measure =>
        item.measureId === `measure-${measure.number}`
      )?.id ?? item.measureId
    }))
  return {
    ...projected,
    tempoEvents: anchor(projected.tempoEvents),
    rehearsalMarks: anchor(projected.rehearsalMarks),
    systemTexts: anchor(projected.systemTexts)
  }
}

function createLivePartViewScore(score: Score, partId: string): Score {
  const part = score.parts.find((candidate) => candidate.id === partId)

  if (!part) {
    return score
  }

  // Linked part views, print, MIDI and MusicXML share the performed repeat plan.
  // This projection preserves IDs and Native ownership.
  const repeatSource = scoreRepeatSource(score)
  const staves = score.parts.flatMap(candidate => candidate.staves)
  const repeatSettings = repeatSource && collectNavigationRepeatSettings(staves, repeatSource.measures)
  const navigation = repeatSettings && repeatSource?.measures.map((_, index) =>
    collectMeasureNavigation(staves.map(staff => staff.measures[index]))
  )
  const hasNavigation = navigation && navigation.some(marks => marks.length)
  const projectedPart = repeatSource ? {
    ...part,
    staves: part.staves.map((staff, staffIndex) => ({
      ...staff,
      measures: staff.measures.map((measure, index) => {
        const source = repeatSource.measures[index]
        const afterJump = hasNavigation && repeatSettings ? repeatSettings.get(index) : undefined
        const marks = navigation ? navigation[index] : undefined
        return {
          ...measure,
          repeat: afterJump === undefined ? source.repeat : { ...source.repeat, afterJump },
          volta: source.volta,
          navigation: staffIndex === 0 && marks?.length ? marks : undefined
        }
      })
    }))
  } : part

  const measureIds = collectPartMeasureIds([part])
  const measureNumbers = collectPartMeasureNumbers([part])
  const eventIds = collectPartEventIds([part])
  const isPrimaryPart = score.parts[0]?.id === part.id
  const matchesGlobalMeasure = (measureId: string) =>
    matchesPartViewMeasureReference(measureId, measureIds, measureNumbers, true)
  const matchesStaffMeasure = (measureId: string) =>
    matchesPartViewMeasureReference(
      measureId,
      measureIds,
      measureNumbers,
      isPrimaryPart
    )

  return {
    ...score,
    parts: [projectedPart],
    pedalEvents: score.pedalEvents?.filter(pedal => pedal.partId === part.id),
    tempoEvents: score.tempoEvents?.filter((tempoEvent) =>
      matchesGlobalMeasure(tempoEvent.measureId)
    ),
    octaveShifts: score.octaveShifts?.filter(
      (shift) =>
        eventIds.has(shift.startEventId) && eventIds.has(shift.endEventId)
    ),
    harmonies: score.harmonies?.filter((harmony) =>
      matchesStaffMeasure(harmony.measureId)
    ),
    rehearsalMarks: score.rehearsalMarks?.filter((mark) =>
      matchesGlobalMeasure(mark.measureId)
    ),
    staffTexts: score.staffTexts?.filter((text) =>
      matchesStaffMeasure(text.measureId)
    ),
    systemTexts: score.systemTexts?.filter((text) =>
      matchesGlobalMeasure(text.measureId)
    ),
    expressionTexts: score.expressionTexts?.filter((text) =>
      matchesStaffMeasure(text.measureId)
    ),
    dynamics: score.dynamics?.filter((dynamic) =>
      matchesStaffMeasure(dynamic.measureId)
    ),
    hairpins: score.hairpins?.filter(
      (hairpin) =>
        eventIds.has(hairpin.startEventId) && (hairpin.endTime ? measureIds.has(hairpin.endTime.measureId) : eventIds.has(hairpin.endEventId))
    ),
    slurs: score.slurs?.filter(
      (slur) =>
        eventIds.has(slur.startEventId) && eventIds.has(slur.endEventId)
    ),
    layout: filterLayoutForMeasureIds(score.layout, measureIds)
  }
}

function applyPageSetupToScore(
  score: Score,
  pageSetup: Required<ScorePageSetup>
): Score {
  return {
    ...score,
    layout: {
      ...score.layout,
      pageSetup
    }
  }
}

function matchesPartViewMeasureReference(
  measureId: string,
  measureIds: Set<string>,
  measureNumbers: Set<number>,
  includeGenericMeasureReferences: boolean
): boolean {
  if (measureIds.has(measureId)) {
    return true
  }

  if (!includeGenericMeasureReferences) {
    return false
  }

  const genericMeasureNumber = readGenericMeasureReference(measureId)

  return (
    genericMeasureNumber !== undefined &&
    measureNumbers.has(genericMeasureNumber)
  )
}

function readGenericMeasureReference(measureId: string): number | undefined {
  const match = /^measure-(\d+)$/.exec(measureId)

  if (!match) {
    return undefined
  }

  return Number.parseInt(match[1]!, 10)
}

function createStaffTargetOptions(score: Score): StaffTargetOption[] {
  const labels = createPartOptionLabels(score.parts)
  const options = score.parts.flatMap((part,partIndex) =>
    part.staves.map((staff, staffIndex) => ({
      value: encodeStaffTargetValue(part.id, staff.id),
      label:
        part.staves.length === 1
          ? labels[partIndex]!
          : `${labels[partIndex]} 보표 ${staffIndex + 1}`,
      partId: part.id,
      staffId: staff.id
    }))
  )
  // Unique part names can still collide with another part's staff suffix.
  if (new Set(options.map(option=>option.label)).size !== options.length) {
    const partIndices = new Map(score.parts.map((part,index)=>[part.id,index+1]))
    return options.map(option=>({...option,label:`${partIndices.get(option.partId)} · ${option.label}`}))
  }
  return options
}

function encodeStaffTargetValue(partId: string, staffId: string): string {
  return `${encodeURIComponent(partId)}:${encodeURIComponent(staffId)}`
}

function parseStaffTargetValue(
  value: string
): { partId: string; staffId: string } | undefined {
  const separatorIndex = value.indexOf(':')

  if (separatorIndex < 0) {
    return undefined
  }

  try {
    return {
      partId: decodeURIComponent(value.slice(0, separatorIndex)),
      staffId: decodeURIComponent(value.slice(separatorIndex + 1))
    }
  } catch {
    return undefined
  }
}

function resolveActiveStaffTargetValue(
  address: VoiceAddress | undefined,
  options: StaffTargetOption[]
): string {
  const fallback = options[0]?.value ?? ''

  if (!address) {
    return fallback
  }

  return (
    options.find(
      (option) =>
        option.partId === address.partId && option.staffId === address.staffId
    )?.value ?? fallback
  )
}

function describeStaffTarget(
  score: Score,
  target: { partId: string; staffId: string }
): string {
  const option = createStaffTargetOptions(score).find(option=>option.partId===target.partId&&option.staffId===target.staffId)
  if (option) return option.label
  const part = score.parts.find((candidate) => candidate.id === target.partId)
  const staffIndex =
    part?.staves.findIndex((staff) => staff.id === target.staffId) ?? -1

  if (!part) {
    return '입력 보표'
  }

  return part.staves.length === 1 || staffIndex < 0
    ? part.name
    : `${part.name} 보표 ${staffIndex + 1}`
}

function describeSelectionFilter(filter: SelectionEventTypeFilter): string {
  return selectionFilterOptions.find(([value]) => value === filter)?.[1] ?? '전체'
}

const markingFilterNeedsMeasure = '표기 필터는 마디를 선택한 뒤 사용할 수 있습니다.'
const markingFilterNoMatch = '선택한 마디에 필터와 일치하는 표기가 없습니다.'

function describeMarkingPasteLabel(
  clipboard: MeasureMarkingClipboard,
  destination?: EditorSelection['type']
): string {
  const label = describeSelectionObjectFilter(clipboard.type)
  if (clipboard.pasteMode === 'replace-measure') return '마디 셈여림 교체 · 복사한 셈여림 1개'
  if (clipboard.pasteMode !== 'append-single') return `마디 ${label} 교체 · 복사한 표기 붙여넣기`
  const addLabel = `복사한 ${label} 1개 추가`
  if (!destination) return addLabel
  const timed = clipboard.type === 'harmonies' || clipboard.type === 'expression-texts'
  const scope = timed ? destination === 'measure' ? '마디 시작' : '음표·쉼표 위치' : '선택 마디'
  return `${addLabel} · ${scope}`
}

function describeRangePasteBlock(result: ReturnType<typeof buildFilteredRangePasteResult> | undefined, partial: boolean): string | undefined {
  if (result?.pasteBlockedBy === 'crossbar-selection') return crossbarPasteSelectionMessage
  if (result?.requiredMeasureCount !== undefined)
    return `같은 보표·성부에서 복사한 ${result.requiredMeasureCount}마디와 마디별 길이가 같은 범위를 선택해 주세요.`
  if (result?.pasteBlockedBy === 'measure-run-target')
    return '복사한 마디 수만큼 같은 성부가 이어지는 첫 마디를 선택해 주세요.'
  if (result?.pasteBlockedBy === 'rest-length')
    return '온마디 쉼표와 길이가 같은 마디 또는 범위를 선택해 주세요.'
  if (result?.pasteBlockedBy === 'partial-rest-duration')
    return '온마디 쉼표의 길이와 표기를 이 범위에서 유지할 수 없습니다. 길이가 같은 온마디를 대상에 포함해 주세요.'
  if (result?.pasteBlockedBy === 'tuplet-boundary')
    return '대상 잇단음표를 교체하려면 바깥 묶음까지 전체를 선택해 주세요.'
  if (result?.blockedByOctaveEndpoint)
    return '기존 옥타브 표시를 유지하려면 양끝을 포함하고, 새 음표의 시작 위치와 마지막 음의 끝 박을 맞춰 주세요.'
  if (result?.blockedBySpanAnchor)
    return '구간 기호의 연결 위치를 보호하기 위해 붙여넣을 수 없습니다. 연결된 끝점이 없는 대상 범위를 선택해 주세요.'
  if (result?.pasteBlockedBy === 'destination-tie')
    return '기존 타이의 모든 음에 같은 위치·길이·음높이의 음표가 대응해야 합니다. 타이의 연결 방식도 확인해 주세요.'
  if (result?.pasteBlockedBy === 'destination-tremolo')
    return '기존 교대 트레몰로를 교체하려면 대상에서 연결된 두 음을 모두 선택해 주세요.'
  if (result?.pasteBlockedBy === 'tremolo-tie')
    return '교대 트레몰로를 기존 타이와 같은 음에 붙여넣을 수 없습니다. 타이가 없는 대상 범위를 선택해 주세요.'
  if (result?.pasteBlockedBy === 'pasted-tie')
    return '대상에서 타이로 이어진 음의 음높이가 달라집니다. 대상 마디의 이조와 옥타브 표시를 확인해 주세요.'
  if (result?.pasteBlockedBy === 'octave-staff-tie')
    return '복사한 옥타브선 때문에 기존 타이 양쪽의 재생 음높이가 달라집니다. 다른 대상 범위를 선택해 주세요.'
  if (result?.pasteBlockedBy === 'octave-staff-pitch')
    return '잘라낸 옥타브선을 붙이면 선택 밖 음의 재생 음높이가 달라집니다. 같은 보표의 다른 성부를 확인하거나 다른 대상 범위를 선택해 주세요.'
  if (result?.pasteBlockedBy === 'cut-octave-pitch')
    return '원래 위치와 대상의 옥타브 적용이 달라 잘라낸 음의 재생 음높이가 바뀝니다. 다른 대상 범위를 선택해 주세요.'
  if (result?.pasteBlockedBy === 'cut-transposition')
    return '원래 위치와 대상의 악기 이조가 달라 잘라낸 음의 재생 음높이가 바뀝니다. 이조량이 같은 범위를 선택해 주세요.'
  if (result?.pasteBlockedBy === 'filtered-measure-range')
    return '선택 필터가 대상 마디의 일부 음표·쉼표를 제외합니다. 선택 필터를 ‘전체’로 바꿔 다시 붙여넣어 주세요.'
  if (result?.pasteBlockedBy === 'filtered-measure-start')
    return '첫 마디나 첫 음표·쉼표를 시작점으로 쓰려면 선택 필터를 ‘전체’로 바꿔 주세요.'
  if (result?.mismatchedMeasureIndex !== undefined) {
    const bar = result.mismatchedMeasureIndex + 1
    return partial || result.mismatchedMeasureIsPartial
      ? `대상 범위의 ${bar}번째 마디에서 선택한 길이가 복사한 길이와 다릅니다. 마디별로 같은 길이를 선택해 주세요.`
      : `대상 범위의 ${bar}번째 마디 길이가 복사한 마디와 다릅니다. 마디별 길이가 같은 범위를 선택해 주세요.`
  }
}

function describeMarkingPasteBlock(
  clipboard: MeasureMarkingClipboard,
  block: NonNullable<ReturnType<typeof getMeasureMarkingPasteBlock>> | 'needs-target'
): string {
  const label = describeSelectionObjectFilter(clipboard.type)
  switch (block) {
    case 'needs-target':
      if (clipboard.pasteMode === 'replace-measure')
        return '셈여림을 설정할 마디 또는 음표·쉼표 하나를 선택해 주세요. 선택한 보표의 마디 전체에 적용합니다.'
      if (clipboard.pasteMode === 'append-single')
        return `복사한 ${label} 표기를 붙여넣을 마디 또는 음표·쉼표 하나를 선택해 주세요.`
      return `복사한 ${label} 표기를 붙여넣을 마디를 선택해 주세요.`
    case 'first-staff-only':
      return `선택한 마디에 ${label}를 붙여넣을 수 없습니다. 현재는 총보 첫 보표의 마디만 지원합니다.`
    case 'positions-outside-measure':
      return `복사한 ${label} 위치가 선택한 마디의 길이를 벗어납니다. 표기 위치가 들어갈 마디를 선택해 주세요.`
    case 'unavailable-measure':
      return '붙여넣을 마디를 확인할 수 없습니다. 악보에서 마디를 다시 선택해 주세요.'
    case 'invalid-clipboard':
      return '복사한 표기를 사용할 수 없습니다. 원본 표기를 다시 복사해 주세요.'
  }
}

function describeSelectionObjectFilter(
  filter: SelectionObjectTypeFilter
): string {
  return selectionObjectFilterOptions.find(([value]) => value === filter)?.[1] ?? '없음'
}


function findMeasureIndex(score: Score, address: VoiceAddress): number {
  return (
    findStaffMeasures(score, address)?.findIndex(
      (measure) => measure.id === address.measureId
    ) ?? -1
  )
}

function findStaffMeasures(
  score: Score,
  address: VoiceAddress
): Measure[] | undefined {
  return score.parts
    .find((part) => part.id === address.partId)
    ?.staves.find((staff) => staff.id === address.staffId)
    ?.measures
}

function resolveVerticalEventSelection(
  score: Score,
  eventId: string,
  direction: -1 | 1,
  address?: VoiceAddress
): { address: VoiceAddress; eventId: string } | undefined {
  const location = locateEvent(score, eventId, address)

  if (!location) {
    return undefined
  }

  const measureIndex = findMeasureIndex(score, location.address)
  const lanes = createVoiceLanes(score, measureIndex)
  const currentLaneIndex = lanes.findIndex(
    (lane) =>
      lane.address.partId === location.address.partId &&
      lane.address.staffId === location.address.staffId &&
      lane.address.voiceId === location.address.voiceId
  )

  if (measureIndex < 0 || currentLaneIndex < 0) {
    return undefined
  }

  for (
    let laneIndex = currentLaneIndex + direction;
    laneIndex >= 0 && laneIndex < lanes.length;
    laneIndex += direction
  ) {
    const lane = lanes[laneIndex]
    const events = sortVoiceEvents(lane.voice.events)

    if (events.length === 0) {
      continue
    }

    const targetEvent = findNearestEventAtTick(events, location.event.position.tick)

    return {
      address: {
        ...lane.address,
        measureId: lane.measure.id
      },
      eventId: targetEvent.id
    }
  }

  return undefined
}

function createVoiceLanes(
  score: Score,
  measureIndex: number
): Array<{
  address: Omit<VoiceAddress, 'measureId'>
  measure: Measure
  voice: Measure['voices'][number]
}> {
  if (measureIndex < 0) {
    return []
  }

  return score.parts.flatMap((part) =>
    part.staves.flatMap((staff) => {
      const measure = staff.measures[measureIndex]

      if (!measure) {
        return []
      }

      return measure.voices.map((voice) => ({
        address: {
          partId: part.id,
          staffId: staff.id,
          voiceId: voice.id
        },
        measure,
        voice
      }))
    })
  )
}

function findNearestEventAtTick(
  events: Measure['voices'][number]['events'],
  tick: number
): Measure['voices'][number]['events'][number] {
  return events.reduce((nearest, event) =>
    Math.abs(event.position.tick - tick) <
    Math.abs(nearest.position.tick - tick)
      ? event
      : nearest
  )
}

function parseVoiceNumber(voiceId: string | undefined): number {
  const match = voiceId ? /^voice-(\d+)$/.exec(voiceId) : undefined

  return match ? Number(match[1]) : 1
}

function resolvePartTranspositionId(part: Part | undefined) {
  const ids = new Set(part?.staves.flatMap(staff => staff.measures.map(measure => resolveInstrumentTranspositionId(measure.transposition))))
  return ids.size === 1 ? [...ids][0] : 'custom'
}

function partTranspositionOptionsWithCurrent(value: string) {
  return [{ value: 'custom', label: '사용자 지정 / 혼합', disabled: value !== 'custom' },
    ...instrumentTranspositionPresets.map(preset => ({ value: preset.id, label: preset.label }))]
}

function keySignatureOptionsWithCurrent(key: Measure['keySignature'] | undefined) {
  const presets = keySignaturePresets.map(preset => ({ value: preset.id, label: preset.label }))
  if (!key || key.mode !== undefined) return presets
  return [{ value: 'unspecified-mode', label: `${describeInspectorKey(key)} · 장·단조 미지정 (현재)` }, ...presets]
}

function clefOptionsWithCurrent(clef: Clef | undefined) {
  const presets = clefPresets.map(preset => ({ value: preset.id, label: preset.label }))
  if (!clef || resolveStandardClefPreset(clef)) return presets
  const label = clef.sign === 'percussion' ? '타악기 표기' : clef.sign === 'tab' ? 'TAB 표기' : describeInspectorClef(clef)
  return [{ value: 'unsupported', label: `${label} (현재)` }, ...presets]
}

function timeSignatureOptionsWithCurrent(timeSignature: TimeSignature | undefined) {
  const presets = timeSignaturePresets.map(preset => ({ value: preset.id, label: preset.label }))
  if (!timeSignature || timeSignaturePresets.some(preset =>
    preset.value.beats === timeSignature.beats && preset.value.beatType === timeSignature.beatType)) return presets
  return [{ value: 'current-custom', label: `${timeSignature.beats}/${timeSignature.beatType} (현재)` }, ...presets]
}

function resolveStandardClefPreset(clef: Clef | undefined) {
  if(!clef || (clef.octaveChange??0)!==0)return undefined
  return clefPresets.find(preset=>preset.value.sign===clef.sign&&preset.value.line===clef.line)
}

function describeInspectorClef(clef: Clef): string {
  const standard = clefPresets.find(preset => preset.value.sign === clef.sign && preset.value.line === clef.line)
  const family = clefPresets.find(preset => preset.value.sign === clef.sign)
  const fallback = clef.sign === 'percussion' ? '타악기 보표' : clef.sign === 'tab' ? '태브 보표' : '기타 음자리표'
  const label = standard?.label ?? (family ? `${family.label} · 아래에서 ${clef.line}번째 줄` : fallback)
  const octave = clef.octaveChange ?? 0
  return octave === 0 ? label : `${label} · 옥타브 ${octave > 0 ? '+' : ''}${octave}`
}

function describeInspectorKey(key: Measure['keySignature']): string {
  const preset=keySignaturePresets.find(preset=>preset.value.fifths===key.fifths&&preset.value.mode===key.mode)
  if(preset)return preset.label
  return key.fifths===0?'조표 없음':`${key.fifths>0?'샤프':'플랫'} ${Math.abs(key.fifths)}개`
}

function resolveClefPresetId(clef: Clef | undefined): string {
  return (
    clefPresets.find(
      (preset) =>
        preset.value.sign === clef?.sign && preset.value.line === clef.line
    )?.id ?? 'treble'
  )
}

function resolvePageSetupPresetId(setup: Required<ScorePageSetup>): string {
  return (
    pageSetupPresets.find((preset) => samePageSetup(preset.value, setup))?.id ??
    'custom'
  )
}

function samePageSetup(
  left: Required<ScorePageSetup>,
  right: Required<ScorePageSetup>
): boolean {
  return (
    left.pageSize === right.pageSize &&
    left.orientation === right.orientation &&
    left.pageMarginMm === right.pageMarginMm &&
    left.staffSizePercent === right.staffSizePercent &&
    left.systemSpacingPercent === right.systemSpacingPercent
  )
}

function resolveVoiceShortcut(
  event: KeyboardEvent,
  activeVoiceNumber: number
): (typeof voiceNumbers)[number] | undefined {
  const usesCommandKey = event.metaKey || event.ctrlKey

  if (usesCommandKey && event.altKey && !event.shiftKey) {
    const digit = /^Digit([1-4])$/.exec(event.code)?.[1]

    if (digit) {
      return Number(digit) as (typeof voiceNumbers)[number]
    }
  }

  if (!usesCommandKey && !event.altKey && event.code === 'KeyV') {
    const currentVoiceNumber = voiceNumbers.includes(
      activeVoiceNumber as (typeof voiceNumbers)[number]
    )
      ? (activeVoiceNumber as (typeof voiceNumbers)[number])
      : 1
    const currentIndex = voiceNumbers.indexOf(currentVoiceNumber)
    const offset = event.shiftKey ? -1 : 1
    const nextIndex =
      (currentIndex + offset + voiceNumbers.length) % voiceNumbers.length

    return voiceNumbers[nextIndex]
  }

  return undefined
}

function getEventIdBeforeInputCursor(
  score: Score,
  inputState: NoteInputState
): string | undefined {
  const location = locateMeasure(
    score,
    inputState.target.measureId,
    inputState.target
  )
  const previousEvent = location?.events
    .filter((event) => event.position.tick < inputState.tick)
    .at(-1)

  return previousEvent?.id
}

function describeTupletProgress(state: NoteInputState): string {
  const tupletInput = state.tupletInput

  if (!tupletInput) {
    return '셋잇단음표 입력 상태가 아닙니다.'
  }

  const entered = countTupletInputSlots(tupletInput)
  const remaining = tupletInput.actualNotes - entered

  return remaining > 0
    ? `${tupletInputLabel(tupletInput)} ${entered}/${tupletInput.actualNotes}개 입력됨. ${remaining}개 더 입력해 주세요.`
    : `${tupletInputLabel(tupletInput)} 입력을 완료했습니다.`
}

function countTupletInputSlots(
  tupletInput: NonNullable<NoteInputState['tupletInput']>
): number {
  const baseDurationTicks = durationToTicks(tupletInput.baseDuration)

  return tupletInput.members.reduce((sum, member) => {
    const { tuplet: _tuplet, ...duration } = member.duration
    return sum + durationToTicks(duration) / baseDurationTicks
  }, 0)
}

function describeDurationEditSuccess(
  score: Score,
  selection: EditorSelection,
  duration: Duration,
  label: string
): string {
  if (selection.type !== 'event') {
    return `음가를 ${label}로 바꿨습니다.`
  }

  const location = locateEvent(score, selection.eventId, selection.address)

  if (!location) {
    return `음가를 ${label}로 바꿨습니다.`
  }

  const currentTicks = location.event.duration.tuplet
    ? durationToTicks({ ...location.event.duration, tuplet: undefined })
    : voiceEventDurationTicks(location.event, location.measure)
  const subject = location.event.type === 'rest' ? '쉼표 음가' : '음가'

  return durationToTicks(duration) > currentTicks
    ? `${subject}를 ${label}로 바꾸고 뒤의 쉼표를 사용했습니다.`
    : `${subject}를 ${label}로 바꿨습니다.`
}

const compoundTupletRestConflict = '연결된 표기를 유지하며 이 음표를 쉼표로 바꿀 수 없습니다.'
const linkedRangeRestConflict = '선택 범위의 연결 표기나 쉼표 기호를 먼저 확인해 주세요.'
const cutRangeSelectionMessage = '같은 보표·성부에서 이어진 음표와 쉼표를 선택해 주세요.'
const crossbarPasteSelectionMessage = '같은 보표·성부에서 바꿀 음표와 쉼표를 범위로 선택해 주세요. 마디마다 복사한 길이와 같아야 합니다.'

function describeEventDeleteFailure(
  score: Score,
  event: NonNullable<ReturnType<typeof locateEvent>>['event'],
  selectionType: 'event' | 'range',
  filter: SelectionEventTypeFilter,
  compoundTupletNote: boolean,
  { deleteBlockedBy, blockedByOctaveEndpoint, blockedBySpanAnchor, blockedByLinkedNote, blockedByOpenTremolo }: ReturnType<typeof buildFilteredDeleteResult>
): string {
  const allEvents = filter === 'notes-and-rests'
  const contiguousRangeMessage = '같은 마디의 연속 범위만 안정적으로 지울 수 있습니다.'
  const reasons = {
    'filter-mismatch': selectionType === 'range'
      ? '현재 선택 범위에 필터와 일치하는 이벤트가 없습니다.'
      : '선택 필터와 일치하는 이벤트를 선택해 주세요.',
    'tuplet-rest': '잇단음표 그룹을 유지하기 위해 선택한 쉼표를 지울 수 없습니다.',
    'noncontiguous-range': allEvents ? contiguousRangeMessage
      : '필터로 남은 쉼표가 서로 떨어져 있습니다. 이어진 쉼표를 선택해 주세요.',
    'unchanged-rest': '선택한 쉼표를 같은 음가로 유지했습니다.'
  }

  if (deleteBlockedBy) return reasons[deleteBlockedBy]
  if (blockedByOpenTremolo) return openTremoloEditConflict
  if (blockedByLinkedNote) return linkedRangeRestConflict
  if (blockedByOctaveEndpoint) return octaveRestConflictMessage()
  if (blockedBySpanAnchor)
    return '연결된 기호의 위치를 보존하며 지울 수 없습니다. 0 키로 쉼표로 바꾸거나 연결된 기호를 먼저 확인해 주세요.'
  if (compoundTupletNote && filter !== 'rests') return compoundTupletRestConflict
  if (selectionType === 'range')
    return allEvents ? contiguousRangeMessage : '필터에 일치하는 이벤트를 이 범위에서 지울 수 없습니다.'
  if (event.duration.tuplet) return '잇단음표 구성음은 아직 따로 지울 수 없습니다.'
  const octaveConflict = event.type === 'note' && filter !== 'rests' ? describeOctaveRestConflict(score, event.id) : undefined
  return octaveConflict ?? (allEvents
    ? '선택한 음표 또는 쉼표를 이 위치에서는 지울 수 없습니다.'
    : '필터에 일치하는 이벤트를 이 위치에서 지울 수 없습니다.')
}

function describeOctaveRestConflict(score: Score, eventId: string): string | undefined {
  if (!score.octaveShifts?.some(span => span.startEventId === eventId || span.endEventId === eventId)) return undefined
  return octaveRestConflictMessage()
}

function octaveRestConflictMessage(): string {
  return '옥타브 표시의 연결 음표는 그대로 쉼표로 바꾸거나 지울 수 없습니다. 원래 음표 범위를 선택하고 범위 기호에서 옥타브 표시를 해제한 뒤 다시 시도해 주세요.'
}

function describeDurationEditFailure(
  score: Score,
  selection: EditorSelection,
  duration: Duration
): string {
  if (selection.type !== 'event') {
    return '음가를 바꿀 음표나 쉼표를 선택해 주세요.'
  }

  const location = locateEvent(score, selection.eventId, selection.address)

  if (!location) {
    return '선택한 음표나 쉼표를 찾을 수 없습니다.'
  }

  const voice = location.measure.voices.find(
    (candidate) => candidate.id === location.address.voiceId
  )
  const isTupletMember = Boolean(
    location.event.duration.tuplet ||
      voice?.tuplets?.some((group) =>
        group.eventIds.includes(location.event.id)
      )
  )

  if (isNestedOrCompoundTupletMember(location)) {
    if (voice?.tremoloPairs?.some(pair => pair.startEventId === location.event.id || pair.endEventId === location.event.id)) {
      return '교대 트레몰로의 두 음가는 함께 유지해야 합니다. 연결된 두 음표를 확인해 주세요.'
    }
    return '잇단음표의 길이를 유지하며 음가를 바꿀 수 없습니다. 같은 그룹에 이어지는 쉼표와 연결된 표기를 확인해 주세요.'
  }
  if (isTupletMember) {
    return '잇단음표 구성음의 음가는 아직 따로 바꿀 수 없습니다.'
  }

  const startTick = location.event.position.tick
  const currentEndTick =
    startTick + voiceEventDurationTicks(location.event, location.measure)
  const nextEndTick = startTick + durationToTicks(duration)
  const measureEndTick = measureDurationTicks(location.measure)

  if (nextEndTick > measureEndTick) {
    return '음가가 현재 마디를 넘어갑니다.'
  }

  if (nextEndTick > currentEndTick) {
    const events = sortVoiceEvents(voice?.events ?? [])
    let coveredUntil = currentEndTick

    for (const event of events) {
      if (event.position.tick >= nextEndTick) {
        break
      }

      if (
        event.id === location.event.id ||
        event.position.tick + voiceEventDurationTicks(event, location.measure) <=
          currentEndTick
      ) {
        continue
      }

      if (event.position.tick !== coveredUntil) {
        return '선택한 음표 뒤에 이어진 쉼표 공간이 필요합니다.'
      }

      if (event.type !== 'rest') {
        return event.ties?.start || event.ties?.stop
          ? '뒤 음표가 타이로 연결되어 있습니다. 타이를 먼저 확인한 뒤 음가를 바꿔 주세요.'
          : '뒤 음표와 겹칩니다. 음가 덮어쓰기가 불가능한 표기나 마디 조건인지 확인해 주세요.'
      }

      if (event.duration.tuplet) {
        return '잇단음표 쉼표는 자동으로 사용할 수 없습니다. 잇단음표 그룹을 먼저 수정해 주세요.'
      }

      if (event.fermata || event.breathMark) {
        const marking = event.fermata ? koreanMusicTerms.fermata :
          event.breathMark === 'caesura' ? koreanMusicTerms.caesura : koreanMusicTerms.breathMark
        return `${marking}가 붙은 쉼표는 음가를 늘리는 공간으로 사용할 수 없습니다. 해당 쉼표의 표기를 확인해 주세요.`
      }

      if (event.position.tick + voiceEventDurationTicks(event, location.measure) <= nextEndTick &&
        [...(score.hairpins ?? []), ...(score.slurs ?? []), ...(score.octaveShifts ?? [])]
          .some(span => span.startEventId === event.id || span.endEventId === event.id)) {
        return '구간 기호가 연결된 쉼표를 없애며 음가를 늘릴 수 없습니다. 연결된 기호와 선택 구간을 확인해 주세요.'
      }

      coveredUntil =
        event.position.tick + voiceEventDurationTicks(event, location.measure)

      if (coveredUntil >= nextEndTick) {
        break
      }
    }

    return '선택한 음표 뒤에 더 많은 이어진 쉼표 공간이 필요합니다.'
  }

  return '마디의 박자를 유지한 채로는 음가를 바꿀 수 없습니다.'
}

function normalizeChordPitches(note: Note): Pitch[] {
  const pitches = note.pitches?.length ? note.pitches : [note.pitch]
  const uniquePitches: Pitch[] = []

  pitches.forEach((pitch) => {
    if (!uniquePitches.some((candidate) => samePitch(candidate, pitch))) {
      uniquePitches.push(pitch)
    }
  })

  return uniquePitches.length > 0 ? uniquePitches : [note.pitch]
}

function transposeChordPitch(pitch: Pitch, diatonicSteps: number): Pitch {
  const steps: PitchStep[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B']
  const currentIndex = steps.indexOf(pitch.step)
  const nextIndex = currentIndex + diatonicSteps
  const octaveOffset = Math.floor(nextIndex / steps.length)
  const step = steps[((nextIndex % steps.length) + steps.length) % steps.length]

  return {
    step,
    octave: pitch.octave + octaveOffset,
    alter: pitch.alter
  }
}

function comparePitch(left: Pitch, right: Pitch): number {
  const stepOrder: Record<PitchStep, number> = {
    C: 0,
    D: 1,
    E: 2,
    F: 3,
    G: 4,
    A: 5,
    B: 6
  }

  return (
    left.octave * 7 +
    stepOrder[left.step] -
    (right.octave * 7 + stepOrder[right.step])
  )
}

function samePitch(left: Pitch, right: Pitch): boolean {
  return (
    left.step === right.step &&
    left.octave === right.octave &&
    (left.alter ?? 0) === (right.alter ?? 0)
  )
}

function pitchToLabel(pitch: Pitch): string {
  const accidental =
    pitch.alter === -2
      ? 'bb'
      : pitch.alter === -1
        ? 'b'
        : pitch.alter === 1
          ? '#'
          : pitch.alter === 2
            ? '##'
            : ''

  return `${pitch.step}${accidental}${pitch.octave}`
}

function tempoBeatSelectorValue(
  beatUnit: DurationValue,
  dots: TempoBeatDots
): TempoBeatSelectorValue {
  return `${beatUnit}:${dots}` as TempoBeatSelectorValue
}

function normalizeTempoBeatDots(dots: number): TempoBeatDots {
  if (dots >= 3) return 3
  if (dots >= 2) {
    return 2
  }

  return dots >= 1 ? 1 : 0
}

// Authoring choices stay unchanged. A native-valid stored beat outside that
// menu must remain an enabled current choice: a disabled one makes the shared
// Select activate the first enabled option and commit it on a plain Tab.
function tempoBeatOptionsWithCurrent(tempo: TempoMarking | undefined) {
  const beatUnit = tempo?.beatUnit ?? 'quarter'
  const dots = normalizeTempoBeatDots(tempo?.dots ?? 0)
  const value = tempoBeatSelectorValue(beatUnit, dots)
  if (tempoBeatUnitOptions.some(option => option.value === value)) return tempoBeatUnitOptions
  return [{ beatUnit, dots, value, label: `${formatTempoBeatOptionLabel(beatUnit, dots)} (기존값)` }, ...tempoBeatUnitOptions]
}

function resolveTempoBeatOption(value: string, currentTempo?: TempoMarking) {
  return (
    tempoBeatOptionsWithCurrent(currentTempo).find((option) => option.value === value) ??
    tempoBeatUnitOptions.find((option) => option.value === 'quarter:0') ??
    tempoBeatUnitOptions[0]
  )
}

function formatTempoBeatOptionLabel(
  beatUnit: DurationValue,
  dots: TempoBeatDots
): string {
  const label = durationLabels[beatUnit]

  return dots === 0 ? label : dots === 1 ? `점${label}` : dots === 2 ? `겹점${label}` : `${label} · 점3개`
}

function createUpdatedTempoMarking(
  currentTempo: TempoMarking | undefined,
  bpm: number,
  overrides: Partial<Pick<TempoMarking, 'beatUnit' | 'dots' | 'transparent'>> = {},
  fallbackBeat: Required<Pick<TempoMarking, 'beatUnit' | 'dots'>> = {
    beatUnit: 'quarter',
    dots: 0
  }
): TempoMarking {
  // Omitted fields on an existing mark already mean quarter/0 to playback
  // and serialization. A meter-based fallback is only for a newly created point.
  const baseBeat: Required<Pick<TempoMarking, 'beatUnit' | 'dots'>> = currentTempo
    ? {beatUnit:currentTempo.beatUnit??'quarter',dots:currentTempo.dots??0}
    : fallbackBeat
  const tempo = {
    ...currentTempo,
    bpm,
    beatUnit: overrides.beatUnit ?? baseBeat.beatUnit,
    dots: overrides.dots ?? baseBeat.dots,
    transparent: overrides.transparent ?? currentTempo?.transparent
  }

  return {
    ...tempo,
    text: currentTempo?.text && currentTempo.text!==formatTempoMarkingText(currentTempo)
      ? currentTempo.text : formatTempoMarkingText(tempo)
  }
}

function resolveRhythmFeelOption(
  value: string
): RhythmFeelMarking | undefined {
  return value === 'eighth' || value === '16th' ? { unit: value } : undefined
}

function shouldFollowTimeSignatureTempoBeat(
  tempo: TempoMarking | undefined,
  bpm: number,
  timeSignature: TimeSignature
): boolean {
  if (!tempo) {
    return true
  }

  const defaultBeat = resolveDefaultTempoBeatForTimeSignature(timeSignature)
  const defaultText = formatTempoMarkingText({
    bpm,
    ...defaultBeat
  })

  return (
    (tempo.beatUnit ?? 'quarter') === defaultBeat.beatUnit &&
    (tempo.dots ?? 0) === defaultBeat.dots &&
    (!tempo.text || tempo.text === defaultText)
  )
}

function assertMusicXmlSaveSafe(score: Score, contents: string, report: MusicXmlExportReport): void {
  if (scoreContainsPreviewArtifacts(score)) {
    throw new Error(
      '미리보기 전용 이벤트가 악보 데이터에 섞여 있어 MusicXML 저장을 중단했습니다.'
    )
  }
  const ambiguousGrace = report.warnings.find(warning => warning.code === 'ambiguous-trailing-grace')
  if (ambiguousGrace) throw new Error(describeMusicXmlWarning(ambiguousGrace))

  const roundTripScore = parseMusicXml(contents)
  const explicitHairpinEnds = (score.hairpins ?? []).map(hairpin => hairpin.endAnchor !== undefined)
  const originalSignature = createSaveSignature(score, explicitHairpinEnds)
  const roundTripSignature = createSaveSignature(roundTripScore, explicitHairpinEnds)

  if (originalSignature !== roundTripSignature) {
    const original = JSON.parse(originalSignature) as Record<string, unknown>
    const reopened = JSON.parse(roundTripSignature) as Record<string, unknown>
    const differences = Object.keys(original).filter(
      key => JSON.stringify(original[key]) !== JSON.stringify(reopened[key])
    )
    if (differences.length === 1 && differences[0] === 'hairpins' &&
        preservesReorderedHairpins(score, roundTripScore)) return
    const diagnostic = `MusicXML 저장 검증에 실패했습니다. 저장하면 악보 내용이 달라질 수 있어 파일을 쓰지 않았습니다. (${differences.map(key=>key==='tempoEvents'?'위치별 빠르기(tempoEvents)':key==='navigation'?'재생 이동 지시(navigation)':key).join(', ')})`
    if (differences.includes('navigation')) {
      const issue = scoreNavigationPlaybackIssue(score, createScoreRepeatPlaybackPlan(score))
      if (issue) {
        throw new MusicXmlRepeatConflictError(
          'MusicXML 저장 검증에 실패했습니다. ' + issue + ' 프로젝트로 원본을 보관하고 재생 이동과 반복 설정을 확인해 주세요.',
          diagnostic + '\n' + issue
        )
      }
    }
    if (differences.includes('parts')) {
      const conflict = createMusicXmlRepeatConflictError(score, diagnostic)
      if (conflict) throw conflict
    }
    const metadataConflict=createMusicXmlMetadataConflictError(differences,diagnostic)
    if(metadataConflict)throw metadataConflict
    const signatureConflict=createMusicXmlSignatureConflictError(differences,diagnostic)
    if(signatureConflict)throw signatureConflict
    throw new Error(diagnostic)
  }
}

function scoreContainsPreviewArtifacts(score: Score): boolean {
  return score.parts.some((part) =>
    part.staves.some((staff) =>
      staff.measures.some((measure) =>
        measure.voices.some(
          (voice) =>
            voice.events.some((event) => event.id.startsWith('preview-')) ||
            (voice.tuplets ?? []).some(
              (group) =>
                group.id.startsWith('preview-') ||
                group.eventIds.some((eventId) =>
                  eventId.startsWith('preview-')
                )
            )
        )
      )
    )
  )
}

function normalizeRepeatMark(repeat: Measure['repeat']): Measure['repeat'] {
  if (!repeat?.start && !repeat?.end) {
    return undefined
  }

  return {
    start: repeat.start,
    end: repeat.end,
    times: repeat.end ? repeat.times : undefined,
    ...(repeat.end && repeat.afterJump !== undefined ? { afterJump: repeat.afterJump } : {})
  }
}

function createSaveSignature(score: Score, explicitHairpinEnds: readonly boolean[]): string {
  const eventReferences = createEventReferenceMap(score)
  const measureReferences = createMeasureReferenceMap(score)

  return JSON.stringify({
    title: score.title,
    composer: score.composer ?? '',
    tempo: normalizeTempoForSaveSignature(score.tempo),
    tempoEvents: orderMeasureMarkingSignatures(tempoEventsForMusicXml(score).map(event=>({
      measure:measureReferences.get(event.measureId),
      tick:event.tick,
      ...normalizeTempoForSaveSignature(event)
    }))),
    pedalEvents: orderMeasureMarkingSignatures((score.pedalEvents ?? []).map(event => ({
      measure: measureReferences.get(event.measureId), tick: event.tick, value: event.value
    }))),
    rhythmFeel: normalizeRhythmFeelForSaveSignature(score.rhythmFeel),
    swingPlayback: score.swingPlayback ?? null,
    navigation: score.parts.flatMap((part, partIndex) =>
      (part.staves[0]?.measures ?? []).flatMap((_, index) => {
        const marks = collectMeasureNavigation(part.staves.map(staff => staff.measures[index]))
        return marks.length ? [{ partIndex, index, marks }] : []
      })
    ),
    parts: score.parts.map(part=>{
      const barlines=comparableMusicXmlBarlines(score,part)
      return {
        name:part.name,abbreviation:part.abbreviation??'',
        staves:part.staves.map(staff=>({
          measures: staff.measures.map((measure, index) => {
            const volta = barlines ? barlines[index].volta : measure.volta
            return {
              number: measure.number, timing: measure.timing, timeSignature: measure.timeSignature,
              keySignature: measure.keySignature, clef: measure.clef,
              repeat: barlines ? barlines[index].repeat : measure.repeat ?? null,
              volta: volta ? { number: volta.number, passes: volta.passes, start: volta.start, end: volta.end } : null,
              voices: sortScoreVoices(measure.voices).map(voice => createVoiceSaveSignature(measure, voice))
            }
          })
        }))
      }
    }),
    harmonies: orderMeasureMarkingSignatures((score.harmonies ?? []).map(inferHarmonyStructure).map((harmony) => ({
      measure: measureReferences.get(harmony.measureId),
      tick: harmony.tick,
      text: harmony.text,
      kind: harmony.kind ?? null,
      root: harmony.root ? normalizeHarmonyPitch(harmony.root) : null,
      bass: harmony.bass ? normalizeHarmonyPitch(harmony.bass) : null
    }))),
    rehearsalMarks: orderMeasureMarkingSignatures((score.rehearsalMarks ?? []).map((mark) => ({
      measure: measureReferences.get(mark.measureId),
      text: mark.text
    }))),
    staffTexts: orderMeasureMarkingSignatures((score.staffTexts ?? []).map((text) => ({
      measure: measureReferences.get(text.measureId),
      text: text.text
    }))),
    systemTexts: orderMeasureMarkingSignatures((score.systemTexts ?? []).map((text) => ({
      measure: measureReferences.get(text.measureId),
      text: text.text
    }))),
    expressionTexts: orderMeasureMarkingSignatures((score.expressionTexts ?? []).map((text) => ({
      measure: measureReferences.get(text.measureId),
      tick: text.tick,
      text: text.text
    }))),
    dynamics: orderMeasureMarkingSignatures((score.dynamics ?? []).map((dynamic) => ({
      measure: measureReferences.get(dynamic.measureId),
      value: dynamic.value
    }))),
    hairpins: createHairpinSaveSignatures(score, eventReferences, measureReferences, explicitHairpinEnds),
    slurs: createSlurSaveSignature(score, eventReferences),
    // Import collects octave shifts when their markers close. Compare their
    // musical endpoints and type, keeping every entry in the signature.
    octaveShifts: (score.octaveShifts ?? [])
      .map(octaveShift => ({
        type: octaveShift.type,
        start: eventReferences.get(octaveShift.startEventId),
        end: eventReferences.get(octaveShift.endEventId)
      }))
      .sort((first, second) => compareEventReference(first.start, second.start) ||
        compareEventReference(first.end, second.end) || first.type.localeCompare(second.type))
  })
}

function createHairpinSaveSignatures(
  score: Score, eventReferences: ReadonlyMap<string, string>, measureReferences: ReadonlyMap<string, string>,
  explicitHairpinEnds?: readonly boolean[]
) {
  return (score.hairpins ?? []).map((hairpin, index) => {
    const start = eventReferences.get(hairpin.startEventId)
    if (hairpin.endTime) return {
      type: hairpin.type, start,
      endTime: {
        measure: measureReferences.get(hairpin.endTime.measureId),
        voice: hairpin.endTime.voiceId,
        tick: hairpin.endTime.tick
      }
    }
    const startLocation = locateEvent(score, hairpin.startEventId)
    const end = locateEvent(score, hairpin.endEventId)
    return {
      type: hairpin.type, start,
      end: eventReferences.get(hairpin.endEventId),
      endAnchor: explicitHairpinEnds === undefined || explicitHairpinEnds[index] ? hairpin.endAnchor : undefined,
      endTick: startLocation && end ? hairpinEndTick(hairpin.endAnchor,
        { ...startLocation, voiceId: startLocation.address.voiceId }, { ...end, voiceId: end.address.voiceId }) : undefined
    }
  })
}

function preservesReorderedHairpins(score: Score, reopened: Score): boolean {
  const sourceEvents = createEventReferenceMap(score)
  const reopenedEvents = createEventReferenceMap(reopened)
  const spanKeys = (document: Score, references: ReadonlyMap<string, string>) =>
    createHairpinSaveSignatures(document, references, createMeasureReferenceMap(document))
      .map(span => JSON.stringify(span)).sort()
  if (JSON.stringify(spanKeys(score, sourceEvents)) !== JSON.stringify(spanKeys(reopened, reopenedEvents))) return false

  // MusicXML completes spans in file order. Overlapping hairpins can apply
  // different velocity curves when evaluated in the new order.
  const velocities = (document: Score, references: ReadonlyMap<string, string>) =>
    createPlaybackTimeline(document).events.map(event => [
      references.get(event.eventId), event.startBeat, event.durationBeats,
      event.velocityStart, event.velocityEnd, event.velocityStartBeat, event.velocityEndBeat, event.sampleHairpinVelocity
    ])
  return JSON.stringify(velocities(score, sourceEvents)) === JSON.stringify(velocities(reopened, reopenedEvents))
}

function createSlurSaveSignature(
  score: Score,
  eventReferences: Map<string, string>
) {
  // MusicXML numbers pair markers in file order. The endpoints and their
  // multiplicity define which slurs must survive the round trip.
  return (score.slurs ?? [])
    .map(slur => ({
      start: eventReferences.get(slur.startEventId),
      end: eventReferences.get(slur.endEventId)
    }))
    .sort((first, second) =>
      compareEventReference(first.start, second.start) || compareEventReference(first.end, second.end)
    )
}

function compareEventReference(
  first: string | undefined,
  second: string | undefined
): number {
  const firstParts = parseEventReference(first)
  const secondParts = parseEventReference(second)
  const length = Math.max(firstParts.length, secondParts.length)

  for (let index = 0; index < length; index += 1) {
    const diff = (firstParts[index] ?? -1) - (secondParts[index] ?? -1)

    if (diff !== 0) {
      return diff
    }
  }

  return 0
}

function parseEventReference(reference: string | undefined): number[] {
  return reference?.split(':').map((part) => Number(part)) ?? []
}

function normalizeTempoForSaveSignature(
  tempo: Score['tempo']
) {
  if (!tempo) {
    return null
  }

  return {
    bpm: tempo.bpm,
    beatUnit: tempo.beatUnit ?? 'quarter',
    dots: tempo.dots ?? 0,
    text: tempo.text || formatTempoMarkingText(tempo),
    transparent: Boolean(tempo.transparent)
  }
}

function normalizeRhythmFeelForSaveSignature(
  rhythmFeel: Score['rhythmFeel']
) {
  if (!rhythmFeel) {
    return null
  }

  return {
    unit: rhythmFeel.unit,
    text: rhythmFeel.text ?? null
  }
}

function createMeasureReferenceMap(score: Score): Map<string, string> {
  const references = new Map<string, string>()

  score.parts[0]?.staves[0]?.measures.forEach((measure, index) => {
    references.set(`measure-${measure.number}`, `0:0:${index}`)
  })

  score.parts.forEach((part, partIndex) => {
    part.staves.forEach((staff, staffIndex) => {
      staff.measures.forEach((measure, measureIndex) => {
        references.set(
          measure.id,
          [partIndex, staffIndex, measureIndex].join(':')
        )
      })
    })
  })

  return references
}

function createEventReferenceMap(score: Score): Map<string, string> {
  const references = new Map<string, string>()

  score.parts.forEach((part, partIndex) => {
    part.staves.forEach((staff, staffIndex) => {
      staff.measures.forEach((measure, measureIndex) => {
        sortScoreVoices(measure.voices).forEach((voice, voiceIndex) => {
          sortVoiceEvents(voice.events).forEach((event, eventIndex) => {
            references.set(
              event.id,
              [partIndex, staffIndex, measureIndex, voiceIndex, eventIndex].join(
                ':'
              )
            )
          })
        })
      })
    })
  })

  return references
}

function createVoiceSaveSignature(
  measure: Measure,
  voice: Measure['voices'][number]
) {
  const events = sortVoiceEvents(voice.events)
  const eventIndexes = new Map(
    events.map((event, index) => [event.id, index])
  )
  const tupletIndexes = new Map(voice.tuplets?.map((group, index) => [group.id, index]))

  return {
    voiceNumber: readScoreVoiceNumber(voice.id),
    presentation: resolveSameStaffVoicePresentation(voice.id, measure.voices.length),
    events: events.map((event) =>
      createEventSaveSignature(measure, voice, event)
    ),
    ...(voice.tremoloPairs?.length ? {
      tremoloPairs: voice.tremoloPairs.map(pair => ({
        start: eventIndexes.get(pair.startEventId),
        end: eventIndexes.get(pair.endEventId),
        marks: pair.marks
      })).sort((left, right) => (left.start ?? 0) - (right.start ?? 0))
    } : {}),
    tuplets: (voice.tuplets ?? []).map((group) => ({
      actualNotes: group.actualNotes,
      normalNotes: group.normalNotes,
      ...(group.parentId ? { parentIndex: tupletIndexes.get(group.parentId) } : {}),
      eventIndexes: group.eventIds.map((eventId) => eventIndexes.get(eventId))
    }))
  }
}

function createEventSaveSignature(
  measure: Measure,
  voice: Measure['voices'][number],
  event: Measure['voices'][number]['events'][number]
) {
  return {
    type: event.type,
    tick: event.position.tick,
    duration: normalizeDurationForSaveSignature(event.duration),
    ...(event.type === 'rest'
      ? {
          fullMeasure: Boolean(event.fullMeasure)
        }
      : {
          pitches: resolveEventPitches(measure, voice, event),
          ties:
            event.ties?.start || event.ties?.stop
              ? {
                  start: Boolean(event.ties.start),
                  stop: Boolean(event.ties.stop)
                }
              : null,
          articulations: event.articulations ?? [],
          graceNotes: (event.graceNotes ?? []).map((graceNote) => ({
            pitch: normalizePitch(resolveNotePitch(measure, voice, { ...event, pitch: graceNote.pitch })),
            slash: Boolean(graceNote.slash),
            ...(graceNote.chord ? { chord: true } : {}),
            ...(graceNote.after ? { after: true } : {})
          })),
          lyrics: event.lyrics ? sortLyricsByNumber(event.lyrics) : [],
          ornaments: event.ornaments ?? [],
          tremolo: event.tremolo ?? null
        }),
    fermata: Boolean(event.fermata),
    breathMark: event.breathMark ?? null
  }
}

function sortLyricsByNumber(lyrics: LyricSyllable[]): LyricSyllable[] {
  return [...lyrics].sort(
    (left, right) => (left.number ?? 1) - (right.number ?? 1)
  )
}

function getAdjacentNoteEventId(
  score: Score,
  eventId: string,
  direction: -1 | 1,
  address?: VoiceAddress
): string | undefined {
  let nextEventId = getAdjacentEventId(score, eventId, direction, address)

  while (nextEventId) {
    const location = locateEvent(score, nextEventId, address)

    if (location?.event.type === 'note') {
      return nextEventId
    }

    nextEventId = getAdjacentEventId(score, nextEventId, direction, address)
  }

  return undefined
}

function normalizeDurationForSaveSignature(duration: Duration): Duration {
  return {
    value: duration.value,
    dots: duration.dots,
    ...(duration.tuplet
      ? {
          tuplet: {
            actualNotes: duration.tuplet.actualNotes,
            normalNotes: duration.tuplet.normalNotes
          }
        }
      : {})
  }
}

function resolveEventPitches(
  measure: Measure,
  voice: Measure['voices'][number],
  event: Note
): Pitch[] {
  return event.pitches?.length
    ? event.pitches.map(pitch => normalizePitch(resolveNotePitch(measure, voice, { ...event, pitch })))
    : [normalizePitch(resolveNotePitch(measure, voice, event))]
}

function normalizePitch(pitch: Pitch): Pitch {
  return {
    step: pitch.step,
    octave: pitch.octave,
    alter: pitch.alter ?? 0
  }
}

function normalizeHarmonyPitch(pitch: NonNullable<HarmonyMark['root']>) {
  return {
    step: pitch.step,
    alter: pitch.alter ?? 0
  }
}

function createCurrentMusicXmlViewState(
  mode: ScoreViewMode,
  partId?: string
): StoredMusicXmlViewState {
  return mode === 'part' && partId
    ? {
        mode,
        partId
      }
    : {
        mode: 'score'
      }
}

function readStoredMusicXmlViewState(
  filePath: string,
  score: Score
): StoredMusicXmlViewState {
  try {
    const item = window.localStorage.getItem(musicXmlViewStateStorageKey)
    const stored = item ? JSON.parse(item) : undefined
    const state =
      stored &&
      typeof stored === 'object' &&
      !Array.isArray(stored) &&
      filePath in stored
        ? parseStoredMusicXmlViewState(
            (stored as Record<string, unknown>)[filePath]
          )
        : undefined

    return resolveStoredMusicXmlViewState(score, state)
  } catch {
    return { mode: 'score' }
  }
}

function writeStoredMusicXmlViewState(
  filePath: string,
  state: StoredMusicXmlViewState
): void {
  try {
    const item = window.localStorage.getItem(musicXmlViewStateStorageKey)
    const stored = item ? JSON.parse(item) : undefined
    const next =
      stored && typeof stored === 'object' && !Array.isArray(stored)
        ? { ...(stored as Record<string, unknown>) }
        : {}

    next[filePath] = state
    window.localStorage.setItem(
      musicXmlViewStateStorageKey,
      JSON.stringify(next)
    )
  } catch {
    // Local view preferences must never block MusicXML saves.
  }
}

function readStoredPartPageSetups(
  filePath: string,
  score: Score
): PartPageSetupPreferences {
  try {
    const item = window.localStorage.getItem(partPageSetupStorageKey)
    const stored = item ? JSON.parse(item) : undefined
    const fileEntry =
      stored &&
      typeof stored === 'object' &&
      !Array.isArray(stored) &&
      filePath in stored
        ? (stored as Record<string, unknown>)[filePath]
        : undefined

    return parseStoredPartPageSetups(fileEntry, score)
  } catch {
    return {}
  }
}

function writeStoredPartPageSetups(
  filePath: string,
  preferences: PartPageSetupPreferences
): void {
  try {
    const item = window.localStorage.getItem(partPageSetupStorageKey)
    const stored = item ? JSON.parse(item) : undefined
    const next =
      stored && typeof stored === 'object' && !Array.isArray(stored)
        ? { ...(stored as Record<string, unknown>) }
        : {}

    next[filePath] = preferences
    window.localStorage.setItem(partPageSetupStorageKey, JSON.stringify(next))
  } catch {
    // Local part layout preferences must never block MusicXML saves.
  }
}

function parseStoredMusicXmlViewState(
  value: unknown
): StoredMusicXmlViewState | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined
  }

  const mode = (value as { mode?: unknown }).mode
  const partId = (value as { partId?: unknown }).partId

  if (mode === 'part' && typeof partId === 'string') {
    return { mode, partId }
  }

  if (mode === 'score') {
    return { mode }
  }

  return undefined
}

function parseStoredPartPageSetups(
  value: unknown,
  score: Score
): PartPageSetupPreferences {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {}
  }

  const partIds = new Set(score.parts.map((part) => part.id))

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([partId]) => partIds.has(partId))
      .map(([partId, setup]) => [partId, parseStoredPageSetup(setup)])
      .filter((entry): entry is [string, Required<ScorePageSetup>] =>
        Boolean(entry[1])
      )
  )
}

function parseStoredPageSetup(
  value: unknown
): Required<ScorePageSetup> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined
  }

  const setup = value as Partial<Record<keyof ScorePageSetup, unknown>>
  const pageSize = setup.pageSize
  const orientation = setup.orientation

  if (
    pageSize !== 'a4' &&
    pageSize !== 'letter' &&
    pageSize !== undefined
  ) {
    return undefined
  }

  if (
    orientation !== 'portrait' &&
    orientation !== 'landscape' &&
    orientation !== undefined
  ) {
    return undefined
  }

  return normalizePrintPageSetup({
    pageSize,
    orientation,
    pageMarginMm:
      typeof setup.pageMarginMm === 'number' ? setup.pageMarginMm : undefined,
    staffSizePercent:
      typeof setup.staffSizePercent === 'number'
        ? setup.staffSizePercent
        : undefined,
    systemSpacingPercent:
      typeof setup.systemSpacingPercent === 'number'
        ? setup.systemSpacingPercent
        : undefined
  })
}

function resolveStoredMusicXmlViewState(
  score: Score,
  state?: StoredMusicXmlViewState
): StoredMusicXmlViewState {
  if (
    state?.mode === 'part' &&
    state.partId &&
    score.parts.some((part) => part.id === state.partId)
  ) {
    return state
  }

  return { mode: 'score' }
}

// Ephemeral UI identity only;never serialized into a score/project or report DTO.
let musicXmlReportSequence = 0

function createMusicXmlReportPanelState(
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

function MusicXmlReportPanel({
  report,
  theme
}: {
  report?: MusicXmlReportPanelState
  theme: 'light' | 'dark'
}) {
  // Open state belongs to this report snapshot, including same-file reimports.
  const [expandedReport, setExpandedReport] = useState<MusicXmlReportPanelState>()
  if (!report) {
    return null
  }

  const title =
    report.kind === 'import'
      ? `MusicXML 가져오기 경고 ${report.warnings.length}개`
      : `MusicXML 내보내기 경고 ${report.warnings.length}개`

  const hasMemberLoss = report.warnings.some(warning => warning.message.startsWith('Member-specific chord ties'))
  const hasTechnicalLoss = report.warnings.some(warning => warning.message === 'technical playing instructions are not imported yet.')
  // Summarize only known losses. Unclassified warnings retain their full visible
  // instructions rather than disappearing behind a generic disclosure.
  const repeatedNoteInstrumentLoss = report.kind === 'import' && report.warnings.length > 1 &&
    report.warnings.every(warning => warning.message.startsWith('Unrepresented note instrument '))
  const repeatedStaffVisibilityLoss = report.kind === 'import' && report.warnings.length > 1 &&
    report.warnings.every(warning => warning.message.startsWith('Unrepresented staff visibility '))
  const repeatedNoteVisibilityLoss = report.kind === 'import' && report.warnings.length > 1 &&
    report.warnings.every(warning => warning.message.startsWith('Unrepresented note visibility '))
  const repeatedNotationVisibilityLoss = report.kind === 'import' && report.warnings.length > 1 &&
    report.warnings.every(warning => warning.message.startsWith('Unrepresented notation visibility '))
  const repeatedNotationEditorialLoss = report.kind === 'import' && report.warnings.length > 1 &&
    report.warnings.every(warning => warning.message.startsWith('Unrepresented notation editorial '))
  const repeatedBarlineEditorialLoss = report.kind === 'import' && report.warnings.length > 1 &&
    report.warnings.every(warning => warning.message.startsWith('Unrepresented barline editorial '))
  const repeatedFermataAppearanceLoss = report.kind === 'import' && report.warnings.length > 1 &&
    report.warnings.every(warning => warning.message.startsWith('Unrepresented fermata appearance '))
  const repeatedBarlineFermataLoss = report.kind === 'import' && report.warnings.length > 1 &&
    report.warnings.every(warning => warning.message.startsWith('Unrepresented barline fermata '))
  const repeatedBarlineNavigationLoss = report.kind === 'import' && report.warnings.length > 1 &&
    report.warnings.every(warning => warning.message.startsWith('Unrepresented barline navigation marker '))
  const repeatedNoteLedgerLoss = report.kind === 'import' && report.warnings.length > 1 &&
    report.warnings.every(warning => warning.message.startsWith('Unrepresented note ledger visibility '))
  const repeatedNoteDotLoss = report.kind === 'import' && report.warnings.length > 1 &&
    report.warnings.every(warning => warning.message.startsWith('Unrepresented note dot visibility '))
  const repeatedRestPlacementLoss = report.kind === 'import' && report.warnings.length > 1 &&
    report.warnings.every(warning => warning.message.startsWith(restStaffPlacementWarning))
  const repeatedCueKindLoss = report.kind === 'import' && report.warnings.length > 1 &&
    report.warnings.every(warning => warning.message.startsWith('Unrepresented cue note kind '))
  const repeatedGraceAppearanceLoss = report.kind === 'import' && report.warnings.length > 1 &&
    report.warnings.every(warning => warning.message.startsWith('Unrepresented grace appearance '))
  const repeatedGraceTimingLoss = report.kind === 'import' && report.warnings.length > 1 &&
    report.warnings.every(warning => warning.message.startsWith('Unrepresented grace timing '))
  const repeatedCreditContentLoss = report.kind === 'import' && report.warnings.length > 1 &&
    report.warnings.every(warning => warning.message.startsWith('Unrepresented credit content '))
  const repeatedCreatorMetadataLoss = report.kind === 'import' && report.warnings.length > 1 &&
    report.warnings.every(warning => warning.message.startsWith('Unrepresented creator metadata '))
  const repeatedAccidentalAppearanceLoss = report.kind === 'import' && report.warnings.length > 1 &&
    report.warnings.every(warning => warning.message.startsWith('Unrepresented accidental appearance '))
  const repeatedLyricVisibilityLoss = report.kind === 'import' && report.warnings.length > 1 &&
    report.warnings.every(warning => warning.message.startsWith('Unrepresented lyric visibility '))
  const repeatedLyricFontLoss = report.kind === 'import' && report.warnings.length > 1 &&
    report.warnings.every(warning => warning.message.startsWith('Unrepresented lyric font-style ') ||
      warning.message.startsWith('Unrepresented lyric font-weight '))
  const repeatedKnownLoss = repeatedNoteInstrumentLoss || repeatedCreatorMetadataLoss || repeatedCreditContentLoss || repeatedStaffVisibilityLoss || repeatedNoteVisibilityLoss || repeatedNotationVisibilityLoss || repeatedNotationEditorialLoss || repeatedBarlineEditorialLoss || repeatedFermataAppearanceLoss || repeatedBarlineFermataLoss || repeatedBarlineNavigationLoss || repeatedNoteLedgerLoss || repeatedNoteDotLoss || repeatedRestPlacementLoss || repeatedCueKindLoss || repeatedGraceAppearanceLoss || repeatedGraceTimingLoss || repeatedAccidentalAppearanceLoss || repeatedLyricVisibilityLoss || repeatedLyricFontLoss || (report.kind === 'import' && report.warnings.length > 1 &&
    report.warnings.every(warning => warning.message.startsWith('Member-specific chord ties') ||
      warning.message === 'technical playing instructions are not imported yet.'))
  const lossSummary = repeatedNoteInstrumentLoss
    ? '원본의 음표별 악기 지정은 보존하지 못했습니다. 원본 MusicXML을 보관하고 음색과 다시 내보낸 파일을 비교해 주세요.'
    : repeatedCreatorMetadataLoss
    ? '원본의 일부 저자 이름·역할은 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 저자 목록과 다시 내보낸 파일을 비교해 주세요.'
    : repeatedCreditContentLoss
    ? '원본 페이지의 추가 글자·음악 기호는 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 페이지별 내용과 다시 내보낸 파일을 비교해 주세요.'
    : repeatedLyricFontLoss
    ? '가사 글자의 굵게·기울임 지정은 보존하지 못했습니다. 원본 MusicXML을 보관하고 가사 내용·서식과 다시 내보낸 파일을 비교해 주세요.'
    : repeatedLyricVisibilityLoss
    ? '원본의 가사 숨김 설정은 보존하지 못했습니다. 화면과 출력에 나타날 수 있으므로 원본 MusicXML을 보관하고 절별 가사와 다시 내보낸 파일을 비교해 주세요.'
    : repeatedNoteVisibilityLoss
    ? '원본의 음표·쉼표 숨김 설정은 보존하지 못했습니다. 화면과 출력에 나타날 수 있으므로 원본 MusicXML을 보관하고 표기와 다시 내보낸 파일을 비교해 주세요.'
    : repeatedNotationVisibilityLoss
    ? '원본의 표기 기호 숨김 설정은 보존하지 못했습니다. 화면과 출력에 기호가 나타날 수 있으므로 원본 MusicXML을 보관하고 표기와 다시 내보낸 파일을 비교해 주세요.'
    : repeatedNotationEditorialLoss
    ? '원본의 편집자 주석·편집층 정보는 보존하지 못했습니다. 표시·재생·다시 내보낸 결과가 달라질 수 있으므로 원본 MusicXML을 보관하고 비교해 주세요.'
    : repeatedBarlineEditorialLoss
    ? '마디선의 편집자 주석·편집층 정보는 보존하지 못했습니다. 원본 MusicXML을 보관하고 표기·재생·다시 내보낸 결과를 비교해 주세요.'
    : repeatedFermataAppearanceLoss
    ? '원본의 페르마타 모양·방향·개수는 보존하지 못했습니다. 현재는 기본형 하나로 표시합니다. 원본 MusicXML을 보관하고 표기·재생·다시 내보낸 파일을 비교해 주세요.'
    : repeatedBarlineFermataLoss
    ? '마디선의 페르마타를 가져오지 못했습니다. 원본 MusicXML을 보관하고 기호·재생·다시 내보낸 파일을 비교해 주세요.'
    : repeatedBarlineNavigationLoss
    ? '마디선의 세뇨·코다 정보를 가져오지 못했습니다. 원본 MusicXML을 보관하고 기호·재생 이동·다시 내보낸 파일을 비교해 주세요.'
    : repeatedNoteLedgerLoss
    ? '음표의 덧줄 숨김 설정은 보존하지 못했습니다. 원본 MusicXML을 보관하고 덧줄과 다시 내보낸 표기를 비교해 주세요.'
    : repeatedNoteDotLoss
    ? '음가 점의 숨김 설정은 보존하지 못했습니다. 원본 MusicXML을 보관하고 점 표시와 다시 내보낸 표기를 비교해 주세요.'
    : repeatedRestPlacementLoss
    ? restStaffPlacementMessage
    : repeatedAccidentalAppearanceLoss
    ? '임시표의 원래 기호나 괄호·크기·주의·편집 지정 일부를 보존하지 못했습니다. 원본 MusicXML을 보관하고 임시표 표시와 다시 내보낸 표기를 비교해 주세요.'
    : repeatedGraceTimingLoss
    ? '꾸밈음의 원래 연주 시간 지정은 보존하지 못했습니다. 앞뒤 음에서 차용하거나 추가하는 시간은 현재 재생·사본에 반영되지 않습니다. 원본 MusicXML을 보관하고 꾸밈음 재생과 다시 내보낸 파일을 비교해 주세요.'
    : repeatedGraceAppearanceLoss
    ? '꾸밈음의 원래 기보 음가·점 표기는 보존하지 못했습니다. 현재는 기본 8분 모양으로 표시됩니다. 원본 MusicXML을 보관하고 꾸밈음 모양과 다시 내보낸 표기를 비교해 주세요.'
    : repeatedCueKindLoss
    ? '원본의 큐 표기 구분은 보존하지 못했습니다. 재생에 포함되는 음과 표기 크기가 원본과 다를 수 있으므로 원본 MusicXML을 보관하고 재생·재출력을 비교해 주세요.'
    : repeatedStaffVisibilityLoss
    ? '원본의 보표 숨김 설정은 보존하지 못했습니다. 화면과 출력에 보표가 나타날 수 있으므로 원본 MusicXML을 보관하고 보표와 다시 내보낸 파일을 비교해 주세요.'
    : hasMemberLoss && hasTechnicalLoss
    ? '구성음별 타이와 연주 기법 표기를 보존하지 못했습니다. 원본 MusicXML을 보관하고 타이·재생·연주 기법을 확인해 주세요.'
    : hasTechnicalLoss
      ? '연주 기법 표기는 가져오지 못했습니다. 원본 MusicXML을 보관하고 연주 기법을 확인해 주세요.'
      : '구성음별 타이는 보존되지 않았습니다. 원본 MusicXML을 보관하고 타이·재생을 확인해 주세요.'
  return <StudioWarningReport key={report.snapshotId} theme={theme} label="MusicXML 경고 상세" title={title} fileName={report.fileName}
    details={repeatedKnownLoss ? {
      summary: lossSummary,
      title: `${repeatedNoteInstrumentLoss ? '악기 지정별' : repeatedCreatorMetadataLoss ? '저자별' : repeatedCreditContentLoss ? '페이지별' : '마디별'} 경고 상세 ${report.warnings.length}개`,
      open: expandedReport === report,
      onOpenChange: open => setExpandedReport(open ? report : undefined)
    } : undefined}>
    {report.warnings.map((warning, index) => <li key={`${warning.path}-${index}`}>
      <Text>{describeMusicXmlWarning(warning)}</Text>
      <WarningTechnicalDetails warning={warning} meta={formatMusicXmlWarningMeta(warning)} />
    </li>)}
  </StudioWarningReport>
}

function MidiFailurePanel({ failure, theme }: {
  failure?: { requestId: number; message: string; summary?: string }
  theme: 'light' | 'dark'
}) {
  if (!failure) return null
  return <section className="studio-warning-report midi-failure ddirori" data-theme={theme} data-density="compact" aria-label="MIDI 오류 상세">
    <Banner kind="error">
      <Text>{failure.summary ?? midiExportFailureMessage}</Text>
      <WarningTechnicalDetails key={failure.requestId} warning={failure} meta="MIDI 내보내기 오류" />
    </Banner>
  </section>
}

function MidiReportPanel({ report, theme }: {
  report?: MidiReportPanelState
  theme: 'light' | 'dark'
}) {
  if (!report) return null
  return <StudioWarningReport key={report.requestId} theme={theme} label="MIDI 경고 상세" title={`MIDI 내보내기 경고 ${report.warnings.length}개`} fileName={report.fileName}>
    {report.warnings.map((warning, index) => <li key={`${warning.path}-${index}`}>
      <Text>{describeMidiWarning(warning)}</Text>
      <WarningTechnicalDetails warning={warning} meta={warning.code} />
    </li>)}
  </StudioWarningReport>
}

// Resolve against this request's full score, not the current selection or the
// projected single-part array. Duplicate names keep the original part labels.
// Tempo is score-wide even when its stored anchor belongs to one staff.
// Resolve original aliases using the request snapshot, never the live selection.
function describeMidiTempoRangeFailure(score: Score, error: MidiTempoRangeError): string {
  const target = error.target
  if (target?.scope === 'score') return `내보내기 요청 위치: 악보 기본 빠르기. ${error.userMessage}`
  if (target?.scope === 'measure') {
    const measureId = createGlobalMeasureResolver(score)(target.measureId)
    const location = measureId ? locateMeasure(score, measureId) : undefined
    if (location) return `내보내기 요청 위치: ${location.measure.number}마디의 위치별 빠르기 (총보 공통). ${error.userMessage}`
  }
  return error.userMessage
}

function describeMidiPitchRangeFailure(score: Score, error: MidiPitchRangeError): string {
  const target = error.target
  const part = target && score.parts.find(part => part.id === target.partId)
  const measure = part?.staves.find(staff => staff.id === target?.staffId)?.measures.find(measure => measure.id === target?.measureId)
  return target && measure
    ? `내보내기 요청 위치: ${describeScoreMeasureTarget(score, { address: target, measureNumber: measure.number })}. ${error.userMessage}`
    : error.userMessage
}

function describeScoreMeasureTarget(score: Score, warning: { address: Pick<VoiceAddress, 'partId' | 'staffId'>; measureNumber: number }): string {
  const partIndex = score.parts.findIndex(part => part.id === warning.address.partId)
  const part = score.parts[partIndex]
  const staffIndex = part.staves.findIndex(staff => staff.id === warning.address.staffId)
  return `${createPartOptionLabels(score.parts)[partIndex]} · 보표 ${staffIndex + 1} · ${warning.measureNumber}마디`
}

function describeUnsupportedChordTie(warning: { measureNumber?: number }, context: 'current' | 'export' = 'export'): string {
  const position = warning.measureNumber === undefined ? '' : `${warning.measureNumber}마디 · `
  return context === 'current'
    ? `${position}서로 다른 화음을 잇는 타이는 지원하지 않습니다. 재생과 MusicXML 결과가 다를 수 있습니다. 원본 프로젝트는 보존됩니다. 음표를 선택하고 T로 타이를 해제해 주세요.`
    : `${position}서로 다른 화음을 잇는 타이는 지원하지 않습니다. 내보낸 파일에는 기존 타이가 포함되어 재생과 MusicXML 결과가 다를 수 있습니다. 원본 프로젝트를 보관하고, 수정한 내용은 다시 내보내 주세요.`
}

function describeMidiWarningPosition(warning: MidiExportWarning): string {
    const owner = /^part\[(\d+)\]\.staff\[(\d+)\]/.exec(warning.path)
    return (owner ? `${owner[1]}번째 파트 · 보표 ${owner[2]} · ` : '') +
      (warning.measureNumber === undefined ? '' : `${warning.measureNumber}마디 · `)
}

function describeMidiWarning(warning: MidiExportWarning): string {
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

function describeMusicXmlWarning(warning: MusicXmlReportWarning): string {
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
  const textPositionScope = /^Unrepresented (staff|system) text position /.exec(warning.message)?.[1]
  const textPositionMessage = textPositionScope
    ? `${textPositionScope === 'system' ? '시스템' : '보표'} 글자의 마디 안 위치는 보존하지 못했습니다. 글자 내용은 가져오지만 현재 표기와 사본에서는 마디 단위 위치로 배치합니다. 원본 MusicXML을 보관하고 글자가 붙는 음표와 다시 내보낸 파일을 비교해 주세요.`
    : undefined
  const pizzicato = /^Unrepresented (note|sound) pizzicato="(yes|no)"/.exec(warning.message)
  let pizzicatoMessage: string | undefined
  if (pizzicato) {
    const scope = pizzicato[1] === 'note' ? '이 음표' : '이후 음표'
    const action = pizzicato[2] === 'yes' ? '피치카토' : pizzicato[1] === 'note' ? '피치카토 해제' : '아르코'
    pizzicatoMessage = 'repeatCondition' in warning && warning.repeatCondition === 'sound-pizzicato'
      ? `${action}의 반복 회차 조건은 보존하지 못했습니다. 현재 재생과 사본에는 이 주법이 적용되지 않습니다. 원본 MusicXML을 보관하고 각 회차의 재생과 악보에 표시된 글자를 비교해 주세요.`
      : `${scope}의 ${action} 지정은 보존하지 못했습니다. 현재 재생과 사본에는 이 지정이 적용되지 않습니다. 글자 표기와 연주 방식은 별개입니다. 원본 MusicXML을 보관하고 연주 지시와 다시 내보낸 파일을 비교해 주세요.`
  }
  const performanceTimeAttribute = /^Unrepresented note performance (attack|release)=/.exec(warning.message)?.[1]
  const performanceTimeMessage = performanceTimeAttribute
    ? `음표의 연주 ${performanceTimeAttribute === 'attack' ? '시작' : '종료'} 시점 조정은 보존하지 못했습니다. 현재 재생과 사본에는 이 추가 조정이 적용되지 않습니다. 원본 MusicXML을 보관하고 음의 시작·끝과 다시 내보낸 파일을 비교해 주세요.`
    : undefined
  const passSpecificNoteMessage = warning.message.startsWith('Pass-specific note ')
    ? '음표를 연주할 반복 회차 조건은 보존하지 못했습니다. 현재 재생과 사본에는 해당 조건이 적용되지 않습니다. 원본 MusicXML을 보관하고 반복 구간의 재생과 다시 내보낸 파일을 비교해 주세요.'
    : undefined
  const passSpecificTieMessage = warning.message.startsWith('Pass-specific tie ')
    ? '반복 차수별 타이 조건은 보존하지 못했습니다. 원본 MusicXML을 보관하고 반복 재생을 비교해 주세요.'
    : undefined
  const passSpecificTempoMessage = 'repeatCondition' in warning && warning.repeatCondition === 'tempo'
    ? '빠르기의 반복 회차 조건은 보존하지 못했습니다. 현재 재생과 사본에는 해당 조건이 적용되지 않습니다. 원본 MusicXML을 보관하고 반복 재생을 비교해 주세요.'
    : undefined
  const passSpecificDamperMessage = 'repeatCondition' in warning && warning.repeatCondition === 'damper-pedal'
    ? '댐퍼 페달의 반복 회차 조건은 보존하지 못했습니다. 현재 재생과 사본에서는 회차 구분 없이 페달이 적용됩니다. 원본 MusicXML을 보관하고 반복 재생을 비교해 주세요.'
    : undefined
  const repeatCondition = 'repeatCondition' in warning ? warning.repeatCondition : undefined
  const passSpecificLyricMessage = repeatCondition === 'lyric'
    ? '가사의 반복 회차 조건은 보존하지 못했습니다. 원래 회차와 가사 위치는 기술 정보에서 확인하세요.'
    : undefined
  const lyricExtensionMessage = 'lyricExtensionLoss' in warning && warning.lyricExtensionLoss
    ? '가사 멜리스마의 이어지는 위치를 보존하지 못했습니다. 원래 시작·이어짐·끝은 기술 정보에서 확인하세요.'
    : undefined
  const pedalName = repeatCondition === 'soft-pedal' ? '소프트 페달'
    : repeatCondition === 'sostenuto-pedal' ? '소스테누토 페달' : undefined
  const passSpecificOtherPedalMessage = pedalName
    ? `${pedalName}의 반복 회차 조건은 보존하지 못했습니다. 현재 재생과 사본에는 지원되는 댐퍼 페달 지시만 적용됩니다. 원본 MusicXML을 보관하고 반복 재생을 비교해 주세요.`
    : undefined
  const passSpecificDynamicsMessage = repeatCondition === 'sound-dynamics'
    ? '재생 셈여림의 반복 회차 조건은 보존하지 못했습니다. 현재 재생과 사본은 악보에 표시된 셈여림을 사용합니다. 원본 MusicXML을 보관하고 각 회차의 재생 세기를 비교해 주세요.'
    : undefined
  const barlineStyle = /^Explicit barline style "([^"]*)"/.exec(warning.message)?.[1]
  const barlineNames: Record<string, string> = { 'light-light':'이중 마디선', dashed:'대시 마디선', dotted:'점선 마디선',
    heavy:'굵은 마디선', 'light-heavy':'끝 마디선', 'heavy-light':'굵고 가는 마디선', 'heavy-heavy':'굵은 이중 마디선',
    tick:'짧은 마디선', short:'짧은 마디선', none:'숨긴 마디선', regular:'일반 마디선' }
  const barlineMessage = barlineStyle !== undefined
    ? `원본의 ${barlineNames[barlineStyle] ?? '마디선'} 모양은 가져오지 못했습니다. 원본 MusicXML을 보관하고 표시·재출력을 비교해 주세요.` : undefined
  const navigationAttribute = /^Playback navigation sound "([^"]+)"/.exec(warning.message)?.[1]
  const navigationNames: Record<string, string> = { dacapo: 'D.C. 재생 이동', dalsegno: 'D.S. 재생 이동',
    segno: '세뇨 재생 위치', coda: '코다 재생 위치', tocoda: '코다로 재생 이동', fine: 'Fine 종료',
    'forward-repeat': '표시 없는 반복 시작' }
  const navigationIssue = 'navigationPlaybackIssue' in warning ? warning.navigationPlaybackIssue : undefined
  const navigationReason = navigationIssue ? ` ${navigationIssue}` : ''
  const navigationMessage = navigationAttribute
    ? `MusicXML의 ${navigationNames[navigationAttribute] ?? '재생 이동'} 지시를 가져오지 못했습니다.${navigationReason} 원래 지시와 위치는 기술 정보에서 확인하세요.` : undefined
  const creditContentPage = /^Unrepresented credit content \(page="([1-9]\d*)"/.exec(warning.message)?.[1]
  const creditContentMessage = warning.message.startsWith('Unrepresented credit content ')
    ? `원본 ${creditContentPage ? `${creditContentPage}쪽의` : '페이지의'} 추가 글자·음악 기호는 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 페이지별 내용과 다시 내보낸 파일을 비교해 주세요.` : undefined
  const workMovementField = /^Unrepresented work or movement metadata \(field="(work\.work-number|work\.opus|movement-number|movement-title)"/.exec(warning.message)?.[1]
  const workMovementSubjects: Record<string, string> = { 'work.work-number':'작품번호는', 'movement-number':'악장번호는', 'movement-title':'별도 악장 제목은' }
  const workMovementMessage = workMovementField === 'work.opus'
    ? '원본의 작품 모음 연결 정보는 현재 악보에 보존하지 못했습니다. 원본 MusicXML과 작품 모음 파일을 함께 보관하고 내보낸 결과를 비교해 주세요.'
    : workMovementField ? `원본 ${workMovementSubjects[workMovementField]} 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 작품·악장 번호와 제목을 다시 내보낸 파일과 비교해 주세요.` : undefined
  const creatorMetadataMessage = warning.message.startsWith('Unrepresented creator metadata ')
    ? '원본의 일부 저자 이름·역할은 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 저자 목록과 다시 내보낸 파일을 비교해 주세요.' : undefined
  const creditImagePage = /^Unrepresented credit image \(page="(\d+)"/.exec(warning.message)?.[1]
  const creditImageMessage = warning.message.startsWith('Unrepresented credit image ')
    ? `원본 ${creditImagePage ? `${creditImagePage}쪽의` : '페이지'} 이미지 데이터는 현재 악보에 보존하지 못했습니다. 원본 MusicXML과 이미지 파일을 함께 보관하고 표기·재내보내기를 비교해 주세요.`
    : undefined
  const rightsPage = /^Unrepresented rights notice \(scope="credit", page="([1-9]\d*)"/.exec(warning.message)?.[1]
  const rightsScope = warning.message.includes('scope="identification"') ? '파일 메타데이터'
    : rightsPage && Number.isSafeInteger(Number(rightsPage)) ? `${rightsPage}쪽 크레디트` : '페이지 크레디트'
  const rightsNoticeMessage = warning.message.startsWith('Unrepresented rights notice ')
    ? `원본 저작권 고지(${rightsScope})는 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 고지 내용과 다시 내보낸 파일을 비교해 주세요.` : undefined
  const normalizedTempo = /^Normalized metronome tempo \(source="([^"]+)", applied="([^"]+)", beat-unit="([^"]+)", dots="([^"]+)"/.exec(warning.message)
  const tempoBeatNames: Record<string, string> = { whole:'온음표',half:'2분음표',quarter:'4분음표',eighth:'8분음표','16th':'16분음표','32nd':'32분음표','64th':'64분음표' }
  const convertedTempo = /^Converted metronome beat unit \(source-unit="([^"]+)", source-dots="([^"]+)", per-minute=("(?:[^"\\]|\\.)*"), applied-unit="([^"]+)", applied-dots="([^"]+)", applied-bpm="([^"]+)"/.exec(warning.message)
  const convertedTempoMessage = convertedTempo
    ? `원래 기준 음가 ${convertedTempo[1]} · 점 ${convertedTempo[2]}개 · 빠르기 ${JSON.parse(convertedTempo[3])}를 ${tempoBeatNames[convertedTempo[4]] ?? convertedTempo[4]} · 점 ${convertedTempo[5]}개 · 빠르기 ${convertedTempo[6]}으로 환산했습니다. 재생 빠르기는 유지되지만 원래 기준 음가 표시는 바뀝니다. 원본 MusicXML을 보관하고 표기와 다시 내보낸 파일을 비교해 주세요.` : undefined
  const normalizedTempoMessage = normalizedTempo
    ? `원래 메트로놈 빠르기 ${normalizedTempo[1]}은 현재 프로젝트 범위 밖이어서 기존 변환 규칙에 따라 ${normalizedTempo[2]}으로 적용했습니다. 기준 음가: ${tempoBeatNames[normalizedTempo[3]] ?? normalizedTempo[3]} · 점 ${normalizedTempo[4]}개. 원본 MusicXML을 보관하고 빠르기와 재생·재내보내기를 비교해 주세요.` : undefined
  const playbackMessage=([
    ['Unrepresented part name display ','별도로 지정된 파트 이름·약칭의 표시 설정은 보존하지 못했습니다. 원본 MusicXML을 보관하고 파트 이름·약칭과 다시 내보낸 파일을 비교해 주세요. 이 안내로 표시 내용이나 서식이 복원되지는 않습니다.'],
    ['Unresolved XML text reference ','일부 XML 글자 참조를 해석하지 못해 이름이 남았습니다. 원본 MusicXML을 보관하고 제목·파트 이름·가사와 다시 내보낸 파일을 비교해 주세요. 이 안내로 원래 글자가 복원되지는 않습니다.'],
    ['Source measure identifiers normalized ','문자·0·중복 등이 포함된 원본 마디 번호를 이 파트의 순서 번호로 읽었습니다. 원본 표시번호는 보존하지 못했습니다. 원본 MusicXML을 보관하고 번호와 재내보내기를 비교해 주세요.'],
    ['Unrepresented measure number text ','원본 마디 번호 문구는 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 번호 문구와 재내보내기를 비교해 주세요.'],
    ['Unrepresented measure numbering setting ','원본 마디 번호 표시설정은 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 번호 표시와 재내보내기를 비교해 주세요.'],
    ['Unrepresented figured-bass ','원본 숫자저음 데이터는 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 표기·재내보내기를 비교해 주세요.'],
    ['Unrepresented words components ','여러 조각으로 작성된 글자는 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 보표·빠르기 글자와 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented dynamic marking ','복합 또는 미지원 셈여림 표기는 그대로 가져오지 못했습니다. 일부 값만 남거나 기호가 빠질 수 있습니다. 원본 MusicXML을 보관하고 셈여림 표기와 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented hairpin stop position ', '헤어핀의 원래 종료 위치를 보존하지 못해 끝 음표·쉼표의 시작에 연결했습니다. 원본 MusicXML을 보관하고 기술 정보에서 종료 위치를 확인해 주세요.'],
    ['Unrepresented hairpin continuation appearance ','줄바꿈 헤어핀의 이어지는 조각에 지정된 서식은 보존하지 못했습니다. 시작·끝은 가져왔으며 조각은 자동으로 배치합니다. 원본 MusicXML을 보관하고 출력과 비교해 주세요.'],
    ['Unrepresented note-attached dynamics ','음표·쉼표에 직접 붙은 셈여림 기호는 가져오지 못했습니다. 원본 MusicXML을 보관하고 해당 음표·쉼표의 셈여림과 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented dynamic scope ','셈여림의 마디 안 위치·성부 지정은 보존하지 못했습니다. 현재 악보는 마디 단위 값으로 저장하며 첫 번째 값을 표시·재생합니다. 원본 MusicXML을 보관하고 셈여림 적용 범위와 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented rehearsal components ','여러 조각으로 작성된 연습표 글자는 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 연습표와 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented words font-family ','글자의 지정 글꼴은 보존하지 못했습니다. 글자 내용과 재생 의미는 유지됩니다. 원본 MusicXML을 보관하고 글자 서식과 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented words font-size ','글자의 지정 크기는 보존하지 못했습니다. 글자 내용과 재생 의미는 유지됩니다. 원본 MusicXML을 보관하고 글자 서식과 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented words color ','글자의 지정 색은 보존하지 못했습니다. 글자 내용과 재생 의미는 유지됩니다. 원본 MusicXML을 보관하고 글자 색과 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented words font-style ','글자의 명시적 기울임 서식은 보존하지 못했습니다. 원본 MusicXML을 보관하고 글자 서식과 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented swing playback scope or ratio.','원본의 스윙·스트레이트 재생 지시를 보존하지 못했습니다. 모든 파트의 시작에서 일치하는 8분·16분의 2:1·3:2 스윙을 지원합니다. 원래 지시의 값과 위치는 기술 정보에서 확인하세요.'],
    ['Swing playback setting retained but staff meters or lengths differ.','스윙 설정은 보존했지만 보표별 박자·마디 길이가 달라 직선 리듬으로 재생합니다. 원본 MusicXML을 보관하고 재생을 비교해 주세요.'],
    ['Unrepresented staff text font-weight ','보표 글자의 굵게 서식은 보존하지 못했습니다. 글자 내용은 유지됩니다. 원본 MusicXML을 보관하고 글자 서식과 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented individual staff size ','원본의 개별 보표 크기 또는 기보 배율 지정은 보존하지 못했습니다. PDF 전체 보표 크기 설정과는 다릅니다. 원본 MusicXML을 보관하고 보표와 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented staff usage ','보표의 대체·큐·편집 용도는 보존하지 못했습니다. 일반 보표로 처리되어 재생과 출력이 원본과 다를 수 있습니다. 원본 MusicXML을 보관하고 재생·보표·다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented staff visibility ','숨김으로 지정된 보표의 표시 설정은 보존하지 못했습니다. 화면과 출력에 나타날 수 있으므로 원본 MusicXML을 보관하고 보표와 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented staff line count ','원본의 보표 줄 수는 보존하지 못했습니다. 현재는 5선 보표로 표시됩니다. 원본 MusicXML을 보관하고 보표와 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented part-symbol ','다중 보표의 원본 묶음 모양·범위는 보존하지 못했습니다. 원본 MusicXML을 보관하고 괄호·마디선과 다시 내보낸 파일을 비교해 주세요. 이 안내로 원본 배치가 복원되는 것은 아닙니다.'],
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
    ['Unrepresented part-group ','원본 파트 묶음 지정은 보존하지 못했습니다. 원본 MusicXML을 보관하고 묶음·괄호와 다시 내보낸 파일을 비교해 주세요. 이 안내로 괄호가 복원되는 것은 아닙니다.'],
    ['Unrepresented harmony visibility ','숨김으로 지정된 코드 심벌의 표시 설정은 보존하지 못했습니다. 화면과 출력에 나타날 수 있으므로 원본 MusicXML을 보관하고 사본을 비교해 주세요.'],
    ['Unrepresented stacked harmony ','한 코드 심벌 안에 쌓은 여러 화음의 구조는 보존하지 못했습니다. 코드 글자도 빠질 수 있습니다. 원본 MusicXML을 보관하고 기술 정보와 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented relative harmony ','로마 숫자·숫자 코드의 상대 화성 정보는 보존하지 못했습니다. 표시 글자와 원래 화성 구조는 별개입니다. 원본 MusicXML을 보관하고 기술 정보를 확인해 주세요.'],
    ['Unrepresented chord degree ','코드 심벌의 추가·변경·생략 구성음 정보는 보존하지 못했습니다. 코드 글자가 같아도 구성음 구조는 다를 수 있습니다. 원본 MusicXML을 보관하고 코드와 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented fretboard diagram ','원본 코드 심벌의 프렛보드 그림은 현재 악보에 보존하지 못했습니다. 코드 글자와 그림은 별개입니다. 원본 MusicXML을 보관하고 그림과 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented concert-score part settings ','실음 악보에 지정된 파트보의 음자리표·이조 설정을 보존하지 못했습니다. 원본 MusicXML을 보관하고 파트보의 표기와 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented multimeasure rest grouping ','원본의 쉼표 묶음 지시는 보존하지 못했습니다. 현재는 각 마디의 쉼표로 표시합니다. 원본 MusicXML을 보관하고 총보·파트보와 재출력을 비교해 주세요.'],
    ['Unrepresented measure repeat ','원본의 마디 반복 기호는 보존하지 못했습니다. 현재는 XML에 명시된 음표를 사용합니다. 원본 MusicXML을 보관하고 반복 기호·재생·재출력을 비교해 주세요.'],
    ['Unrepresented beat repeat ','원본의 박 반복 기호는 보존하지 못했습니다. 현재는 XML에 명시된 음표를 사용합니다. 원본 MusicXML을 보관하고 박 반복 기호·재생·재출력을 비교해 주세요.'],
    ['Unrepresented slash notation ','원본의 박·리듬 슬래시 표기는 보존하지 못했습니다. 현재는 XML에 명시된 음표를 사용합니다. 원본 MusicXML을 보관하고 슬래시 표기·재생·재출력을 비교해 주세요.'],
    ['Unrepresented additional notation (accidental-mark','원본의 독립 임시표는 현재 악보에 보존하지 못했습니다. 음표의 음높이 임시표와는 다른 표기입니다. 원본 MusicXML을 보관하고 표기와 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented additional notation (other-notation','원본의 사용자 확장 표기는 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 표기와 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented additional notation ','원본 아르페지오·글리산도 등의 추가 기호는 현재 악보에 보존하지 못했습니다. 원본 MusicXML을 보관하고 표기·재생·재내보내기를 비교해 주세요.'],
    ['Unrepresented lyric elision ','가사 음절 사이의 연결 기호는 보존하지 못했습니다. 원본 MusicXML을 보관하고 가사 기호와 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented lyric font-style ','가사 글자의 기울임 지정은 보존하지 못했습니다. 원본 MusicXML을 보관하고 가사 내용·서식과 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented lyric font-weight ','가사 글자의 굵게 지정은 보존하지 못했습니다. 원본 MusicXML을 보관하고 가사 내용·서식과 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented lyric visibility ','가사의 숨김 설정은 보존하지 못했습니다. 화면과 출력에 나타날 수 있으므로 원본 MusicXML을 보관하고 절별 가사와 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented note visibility ','음표·쉼표의 숨김 설정은 보존하지 못했습니다. 화면과 출력에 나타날 수 있으므로 원본 MusicXML을 보관하고 표기와 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented notation visibility ','표기 기호의 숨김 설정은 보존하지 못했습니다. 화면과 출력에 기호가 나타날 수 있으므로 원본 MusicXML을 보관하고 표기와 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented notation editorial reference ','원본의 참고용 편집층 지정은 보존하지 못했습니다. 표기와 재생의 원래 구분이 달라질 수 있으므로 원본 MusicXML을 보관하고 비교해 주세요.'],
    ['Unrepresented notation editorial ','원본의 편집자 주석·편집층 정보를 보존하지 못했습니다. 표시·재생·다시 내보낸 결과가 달라질 수 있으므로 원본 MusicXML을 보관하고 비교해 주세요.'],
    ['Unrepresented barline editorial reference ','마디선의 참고용 편집층 지정은 보존하지 못했습니다. 표시·재생의 원래 구분이 달라질 수 있으므로 원본 MusicXML을 보관하고 비교해 주세요.'],
    ['Unrepresented barline editorial ','마디선의 편집자 주석·편집층 정보를 보존하지 못했습니다. 원본 MusicXML을 보관하고 표기·재생·다시 내보낸 결과를 비교해 주세요.'],
    ['Unrepresented fermata appearance ','원본 페르마타의 모양·방향·개수는 보존하지 못했습니다. 현재는 기본형 하나로 표시합니다. 원본 MusicXML을 보관하고 표기·재생·다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented barline fermata ','마디선의 페르마타를 가져오지 못했습니다. 원본 MusicXML을 보관하고 기호·재생·다시 내보낸 파일을 비교해 주세요.'],
    ['Navigation appearance ', '반복 이동 표기를 자동 위치와 기본 서식으로 가져왔습니다. 원본의 위치와 꾸밈은 유지되지 않습니다.'],
    ['Unrepresented barline navigation marker ','마디선의 세뇨·코다 정보를 가져오지 못했습니다. 원본 MusicXML을 보관하고 기호·재생 이동·다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented note ledger visibility ','음표의 덧줄 숨김 설정은 보존하지 못했습니다. 원본 MusicXML을 보관하고 덧줄과 다시 내보낸 표기를 비교해 주세요.'],
    ['Unrepresented note dot visibility ','음가 점의 숨김 설정은 보존하지 못했습니다. 원본 MusicXML을 보관하고 점 표시와 다시 내보낸 표기를 비교해 주세요.'],
    [restStaffPlacementWarning, restStaffPlacementMessage],
    ['Unrepresented accidental appearance ', warning.message.includes('"pitchAlter":')
      ? '원본의 임시표 기호와 음높이 값이 다릅니다. 음높이 값에 따라 가져왔습니다. 기술 정보에서 원래 기호와 값을 확인해 주세요.'
      : '임시표의 원래 기호나 괄호·크기·주의·편집 지정 일부를 보존하지 못했습니다. 원본 MusicXML을 보관하고 임시표 표시와 다시 내보낸 표기를 비교해 주세요.'],
    ['Unrepresented grace timing ','꾸밈음의 원래 연주 시간 지정은 보존하지 못했습니다. 앞뒤 음에서 차용하거나 추가하는 시간은 현재 재생·사본에 반영되지 않습니다. 원본 MusicXML을 보관하고 꾸밈음 재생과 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented grace appearance ','꾸밈음의 원래 기보 음가·점 표기는 보존하지 못했습니다. 현재는 기본 8분 모양으로 표시됩니다. 원본 MusicXML을 보관하고 꾸밈음 모양과 다시 내보낸 표기를 비교해 주세요.'],
    ['Unrepresented cue note kind ','원본의 큐 표기 구분은 보존하지 못했습니다. 재생에 포함되는 음과 표기 크기가 원본과 다를 수 있으므로 원본 MusicXML을 보관하고 재생·재출력을 비교해 주세요.'],
    ['Unrepresented notehead text ','원본 음표 머리 안의 글자와 임시표는 보존하지 못했습니다. 원본 MusicXML을 보관하고 음표 모양과 다시 내보낸 파일을 비교해 주세요.'],
    ['Explicit notehead appearance ','원본 음표 머리의 특수 모양·채움·괄호 지정은 보존하지 못했습니다. 원본 MusicXML을 보관하고 음표 모양과 다시 내보낸 파일을 비교해 주세요.'],
    ['Full-measure rest duration ','원본 온마디 쉼표의 길이는 현재 마디 길이로 표시·재생됩니다. 원본 MusicXML을 보관하고 박자표·실제 마디 길이와 재생을 비교해 주세요.'],
    ['Unrepresented pedal sign ', '페달 기호는 화면·PDF에 표시되지 않습니다. 지원하는 댐퍼 페달 재생 정보만 가져옵니다. 원본 MusicXML을 보관하고 표기를 비교해 주세요.'],
    ['Unrepresented sound pedal ', '소프트·소스테누토 페달 재생 지시는 보존하지 못했습니다. 지원하는 댐퍼 페달 재생은 유지됩니다. 원본 MusicXML을 보관하고 페달 연주와 다시 내보낸 파일을 비교해 주세요.'],
    ['Converted part identifier ', 'MusicXML 출력용 파트 식별자를 변환했습니다. 원본 프로젝트의 파트와 설정은 유지됩니다. 변환 전후 식별자는 기술 정보에서 확인할 수 있습니다.'],
    ['Unrepresented note instrument ', '음표별 악기 지정은 보존하지 못했습니다. 현재 파트의 재생 방식은 유지됩니다. 원본 MusicXML을 보관하고 음색과 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented MIDI instrument mixer ', '원본의 악기별 음량·공간 배치 값은 보존하지 못했습니다. 현재 믹서 설정과는 별개입니다. 원본 MusicXML을 보관하고 재생과 다시 내보낸 파일을 비교해 주세요.'],
    ['Explicit MIDI instrument program','MusicXML의 MIDI 악기 프로그램은 별도로 보존하지 않습니다. MIDI 사본의 악기는 파트 이름으로 정합니다. 원본을 보관하고 음색을 비교해 주세요.'],
    ['Unrepresented MIDI instrument bank ', '원본의 MIDI 뱅크 지정은 보존하지 못했습니다. 현재 파트 이름에 따른 음색과 믹서 설정은 유지합니다. 원본 MusicXML을 보관하고 재생과 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented MIDI instrument channel ', '원본의 MIDI 채널 지정은 보존하지 못했습니다. MIDI 사본은 현재 파트 순서에 따라 채널을 배정합니다. 원본 MusicXML을 보관하고 MIDI 사본의 채널과 재생을 비교해 주세요.'],
    ['Unrepresented MIDI instrument unpitched ', '원본의 MIDI 타악기 음 번호 지정은 보존하지 못했습니다. 현재 재생 방식과 믹서 설정은 유지합니다. 원본 MusicXML을 보관하고 타악기 음 번호와 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented playback technique ', '원본의 재생 연주법 지정은 보존하지 못했습니다. 현재 믹서의 음소거와는 다른 설정입니다. 원본 MusicXML을 보관하고 악기 소리와 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented MIDI instrument name ', '원본의 MIDI 악기 이름은 보존하지 못했습니다. 현재 재생 방식과 믹서 설정은 유지합니다. 원본 MusicXML을 보관하고 악기 이름·음색과 다시 내보낸 파일을 비교해 주세요.'],
    ['Unrepresented MIDI device ', '원본의 MIDI 장치 지정은 보존하지 못했습니다. 현재 재생 방식과 믹서 설정은 유지합니다. 원본 MusicXML을 보관하고 장치·포트와 다시 내보낸 파일을 비교해 주세요.'],
    ['Explicit note dynamics','음표별로 지정된 재생 시작 세기는 가져오지 못했습니다. 원본 MusicXML을 보관하고 재생 세기를 비교해 주세요.'],
    ['Explicit note end-dynamics','음표별로 지정된 재생 끝 세기는 가져오지 못했습니다. 원본 MusicXML을 보관하고 재생 세기를 비교해 주세요.'],
    ['Explicit sound dynamics','별도로 지정된 재생 세기는 가져오지 못했습니다. 표시된 셈여림과 다를 수 있으므로 원본 MusicXML을 보관하고 재생 세기를 비교해 주세요.'],
    ['Direct measure sound tempo','마디에 직접 기록된 빠르기 정보는 별도로 보존하지 못했습니다. 원본 MusicXML을 보관하고 재생 빠르기를 확인해 주세요.'],
    ['Unrepresented metronome beat unit ', '다른 파트의 기준 음가·빠르기는 총보 공통 빠르기로 적용하지 않습니다. 원본 MusicXML을 보관하고 파트별 표기·재생을 비교해 주세요.'],
    ['Unrepresented metronome tempo text ', warning.message.includes('secondary-part tempo')
      ? '다른 파트의 빠르기 문구와 재생 지시는 총보 공통 빠르기로 적용하지 않습니다. 원본 MusicXML을 보관하고 파트별 표기·재생을 비교해 주세요.'
      : '원래 메트로놈 빠르기 문구의 일부 표기는 보존하지 못했습니다. 기존 명시 문구는 유지합니다. 원본 MusicXML을 보관하고 빠르기 표기·재생·다시 내보낸 파일을 비교해 주세요.'],
    ['Independent sound tempo','표시 빠르기와 별도로 지정된 재생 빠르기는 지원하지 않습니다. 원본 MusicXML을 함께 보관하고 재생 전에 비교해 주세요.'],
    ['Independent tempo offset','빠르기 기호와 다른 재생 위치는 지원하지 않습니다. 원본 MusicXML과 재생 위치를 비교해 주세요.']
  ] as const).find(([prefix])=>warning.message.startsWith(prefix))?.[1]
  const passSpecificMidiMessage = repeatCondition === 'sound-midi'
    ? `MIDI 악기·장치 설정의 반복 회차 조건은 보존하지 못했습니다. ${playbackMessage ?? '원래 설정과 회차는 기술 정보에서 확인하세요.'}`
    : undefined
  const passSpecificTechniqueMessage = repeatCondition === 'sound-play-technique'
    ? '재생 연주법의 반복 회차 조건은 보존하지 못했습니다. 현재 믹서의 음소거 설정은 유지됩니다. 원래 연주법과 회차는 기술 정보에서 확인하세요.'
    : undefined
  const passSpecificSwingMessage = repeatCondition === 'sound-swing'
    ? '스윙·스트레이트의 반복 회차 조건은 보존하지 못했습니다. 지원되는 전역 스윙 설정이 있으면 모든 회차에 적용합니다. 원래 설정과 회차는 기술 정보에서 확인하세요.'
    : undefined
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
    'technical playing instructions are not imported yet.':
      '연주 기법 표기를 가져오지 못했습니다. 원본 악보와 비교해 주세요.'
  }
  const message = knownMessages[warning.message] ?? textPositionMessage ?? pizzicatoMessage ?? performanceTimeMessage ?? passSpecificNoteMessage ?? workMovementMessage ?? convertedTempoMessage ?? normalizedTempoMessage ?? creatorMetadataMessage ?? creditContentMessage ?? creditImageMessage ?? rightsNoticeMessage ?? passSpecificMidiMessage ?? passSpecificTechniqueMessage ?? passSpecificSwingMessage ?? playbackMessage ?? passSpecificTieMessage ?? passSpecificLyricMessage ?? lyricExtensionMessage ?? passSpecificTempoMessage ?? passSpecificDamperMessage ?? passSpecificOtherPedalMessage ?? passSpecificDynamicsMessage ?? barlineMessage ?? navigationMessage ?? (
    warning.code === 'unsupported-layout'
      ? '일부 배치를 MusicXML에 보존하지 못했습니다. 프로젝트 파일을 함께 보관해 주세요.'
      : warning.code === 'unsupported-direction'
        ? '일부 지시 기호를 가져오지 못했습니다. 원본 악보와 비교해 주세요.'
        : warning.code === 'unsupported-notation'
          ? '일부 표기를 가져오지 못했습니다. 원본 악보와 비교해 주세요.'
          : 'MusicXML 지원 범위를 확인해 주세요. 자세한 내용은 기술 정보에서 볼 수 있습니다.'
  )
  const part = 'partNumber' in warning && warning.partNumber !== undefined
    ? String(warning.partNumber) : /^part\[(\d+)\]/.exec(warning.path)?.[1]
  const location = [
    part ? `${part}번째 파트` : undefined,
    'measureNumber' in warning && warning.measureNumber !== undefined ? `${warning.measureNumber}마디` : undefined
  ].filter(Boolean)
  return location.length ? `${location.join(' · ')} · ${message}` : message
}

function formatMusicXmlWarningMeta(warning: MusicXmlReportWarning): string {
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

function importedMusicXmlSaveContext(
  file: ScoreFile & { origin?: MusicXmlOrigin },
  report: MusicXmlImportReport
): MusicXmlSaveContext {
  const preserveSource = report.warnings.some(warning =>
    warning.repeatCondition !== undefined || warning.swingPlaybackLoss || warning.navigationPlaybackLoss || warning.lyricExtensionLoss)
  return {
    filePath: file.filePath,
    revision: file.revision,
    origin: file.origin ?? (preserveSource ? { path: file.filePath } : undefined),
    preserveSource
  }
}

function describeMusicXmlImportResult(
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

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented pedal sign '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 페달 기호 손실과 재생 지원 범위를 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented measure repeat '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 마디 반복 기호 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented beat repeat '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 박 반복 기호 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented slash notation '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 슬래시 표기 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented note instrument '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 음표별 악기 지정 손실을 확인해 주세요.`
  }

  if (report.warnings.some(warning => warning.message.startsWith('Member-specific chord ties'))) {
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

  const dynamicMarkingLoss=(warning:MusicXmlReportWarning)=>warning.message.startsWith('Unrepresented dynamic marking ') ||
    warning.message.startsWith('Unrepresented note-attached dynamics ')
  if (report.warnings.some(dynamicMarkingLoss) && report.warnings.every(warning=>dynamicMarkingLoss(warning) ||
    warning.message.startsWith('Explicit note dynamics (') || warning.message.startsWith('Explicit note end-dynamics (') ||
    warning.message.startsWith('Explicit sound dynamics ('))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 셈여림 지원 범위와 원본 표기를 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented dynamic scope '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 보존되지 않은 셈여림 적용 범위를 확인해 주세요.`
  }

  if (report.warnings.every(warning =>
    warning.message.startsWith('Explicit sound dynamics (') ||
    warning.message.startsWith('Explicit note dynamics (') ||
    warning.message.startsWith('Explicit note end-dynamics ('))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 보존되지 않은 재생 세기를 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Source measure identifiers normalized '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 순서 번호로 읽은 파트와 원본 번호를 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented measure number'))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 보존되지 않은 마디 번호 문구·표시설정을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented rights notice '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 보존되지 않은 저작권 고지를 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented credit content '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 페이지 글자·기호 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented creator metadata '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 저자 정보 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented credit image '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 보존되지 않은 페이지 이미지를 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented figured-bass '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 보존되지 않은 숫자저음 데이터를 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented words components '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 보존되지 않은 여러 조각의 글자를 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented rehearsal components '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 보존되지 않은 여러 조각의 연습표를 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented words font-family ') ||
    warning.message.startsWith('Unrepresented words font-size '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 글꼴·크기 서식 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented words font-style '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 글자의 기울임 서식 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented words color '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 글자의 지정 색 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented staff text font-weight '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 보표 글자의 굵게 서식 손실을 확인해 주세요. 글자 내용은 유지됩니다.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented lyric elision '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 가사 연결 기호 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented lyric font-style ') ||
    warning.message.startsWith('Unrepresented lyric font-weight '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 가사 글자의 굵게·기울임 서식 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented lyric visibility '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 가사 숨김 설정 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented note visibility '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 음표·쉼표 숨김 설정 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented notation visibility '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 표기 기호 숨김 설정 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented notation editorial reference '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 참고용 편집층 지정 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented notation editorial '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 편집자 주석·편집층 정보 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented barline editorial reference '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 마디선 참고용 편집층 지정 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented barline editorial '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 마디선 편집자 주석·편집층 정보 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented fermata appearance '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 페르마타 모양·방향·개수 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented barline fermata '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 마디선 페르마타 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented barline navigation marker '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 마디선 세뇨·코다 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented note ledger visibility '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 덧줄 숨김 설정 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented note dot visibility '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 음가 점 숨김 설정 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith(restStaffPlacementWarning))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 쉼표 세로 위치 지정 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented accidental appearance '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 임시표 표시 지정 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented work or movement metadata '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 원본 작품·악장 정보 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Converted metronome beat unit '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 기준 음가 환산과 원래 표기 변경을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Normalized metronome tempo '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 원래 빠르기 수치 변환을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented metronome tempo text '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 빠르기 표시 문구 손실·적용 범위를 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented grace timing '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 꾸밈음 연주 시간 지정 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented grace appearance '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 꾸밈음 기보 음가·점 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented cue note kind '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 큐 표기 구분 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented staff usage '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 보표 용도 설정 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented staff visibility '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 보표 숨김 설정 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented staff line count ') ||
    warning.message.startsWith('Unrepresented staff visibility ') ||
    warning.message.startsWith('Unrepresented staff usage ') ||
    warning.message.startsWith('Unrepresented individual staff size '))) {
    return baseMessage + ' MusicXML 경고 ' + report.warnings.length + '개: 경고 상세에서 개별 보표 설정 손실을 확인해 주세요.'
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented part-symbol '))) {
    return baseMessage + ' MusicXML 경고 ' + report.warnings.length + '개: 경고 상세에서 다중 보표의 묶음 모양·범위 손실을 확인해 주세요.'
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented part-group '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 보존되지 않은 파트 묶음 지정을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented harmony visibility '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 코드 숨김 설정 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented stacked harmony '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 겹친 화음 정보 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented relative harmony '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 상대 화성 정보 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented chord degree '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 코드 구성음 정보 손실을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented fretboard diagram '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 보존되지 않은 프렛보드 그림을 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message.startsWith('Unrepresented additional notation '))) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 보존되지 않은 추가 기호를 확인해 주세요.`
  }

  if (report.warnings.every(warning => warning.message === 'technical playing instructions are not imported yet.')) {
    return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: 경고 상세에서 보존되지 않은 연주 기법 표기를 확인해 주세요.`
  }

  const samples = report.warnings
    .slice(0, 2)
    .map(describeMusicXmlWarning)
  const remainingCount = report.warnings.length - samples.length
  const remainingMessage =
    remainingCount > 0 ? ` 외 ${remainingCount}개` : ''

  return `${baseMessage} MusicXML 경고 ${report.warnings.length}개: ${samples.join('; ')}${remainingMessage}`
}

function describeMusicXmlWriteResult(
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

  const samples = report.warnings
    .slice(0, 2)
    .map(describeMusicXmlWarning)
  const remainingCount = report.warnings.length - samples.length
  const remainingMessage =
    remainingCount > 0 ? ` 외 ${remainingCount}개` : ''

  return `${baseMessage} MusicXML 내보내기 경고 ${report.warnings.length}개: ${samples.join('; ')}${remainingMessage}`
}

function describePendingTupletCopy(initial: string | undefined, current: string | undefined, operation: '출력' | '내보내기'): string {
  if (initial) return ` 미완성 ${initial} 입력은 포함되지 않았습니다.`
  if (current) return ` ${operation} 시작 이후의 미완성 ${current} 입력은 포함되지 않았습니다.`
  return ''
}

function sameCopySourceScore(current: Score, source: Score): boolean {
  // Undo applies inverse commands and can restore equal JSON score content
  // without restoring object identity. Do not claim omitted edits in that case.
  return current === source || JSON.stringify(current) === JSON.stringify(source)
}

function describeMidiExportResult(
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

  const samples = warnings
    .slice(0, 2)
    .map(describeMidiWarning)
  const remainingCount = warnings.length - samples.length
  const remainingMessage =
    remainingCount > 0 ? ` 외 ${remainingCount}개` : ''

  return `${baseMessage} MIDI 경고 ${warnings.length}개: ${samples.join('; ')}${remainingMessage}`
}

function resolvePartMixerSettings(
  settings: PlaybackPartMixer | undefined
): PlaybackPartMixer {
  return {
    muted: settings?.muted ?? false,
    solo: settings?.solo ?? false,
    volume: Math.min(1.5, Math.max(0, settings?.volume ?? 1))
  }
}

function readStoredPartMixer(): PlaybackPartMixerMap {
  if (typeof window === 'undefined') {
    return {}
  }

  try {
    const storedMixer = window.localStorage.getItem(partMixerStorageKey)

    if (!storedMixer) {
      return {}
    }

    return parseStoredPartMixer(JSON.parse(storedMixer))
  } catch {
    return {}
  }
}

function writeStoredPartMixer(mixer: PlaybackPartMixerMap): void {
  if (typeof window === 'undefined') {
    return
  }

  try {
    window.localStorage.setItem(partMixerStorageKey, JSON.stringify(mixer))
  } catch {
    // Mixer persistence is a convenience; playback should still work.
  }
}

function parseStoredPartMixer(value: unknown): PlaybackPartMixerMap {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {}
  }

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .map(([partId, settings]) => [
        partId,
        parseStoredPartMixerSettings(settings)
      ])
      .filter((entry): entry is [string, PlaybackPartMixer] => Boolean(entry[1]))
  )
}

function parseStoredPartMixerSettings(
  value: unknown
): PlaybackPartMixer | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined
  }

  const settings = value as Record<string, unknown>
  const volume = Number(settings.volume)

  return resolvePartMixerSettings({
    muted: settings.muted === true,
    solo: settings.solo === true,
    volume: Number.isFinite(volume) ? volume : 1
  })
}

function parsePdfTargetPages(value: PdfTargetPagesValue): number | undefined {
  const pageCount = Number(value)

  return Number.isInteger(pageCount) && pageCount >= 1 ? pageCount : undefined
}

function resolveActiveScopeLabel(
  score: Score,
  address: VoiceAddress | undefined
): string {
  if (!address) {
    return '선택 없음'
  }

  const partIndex = score.parts.findIndex((part) => part.id === address.partId)
  const part = partIndex >= 0 ? score.parts[partIndex] : undefined
  const staff = part?.staves.find((candidate) => candidate.id === address.staffId)
  const staffIndex =
    part?.staves.findIndex((candidate) => candidate.id === address.staffId) ?? -1
  const measure = staff?.measures.find(
    (candidate) => candidate.id === address.measureId
  )
  const voiceIndex =
    measure?.voices.findIndex((voice) => voice.id === address.voiceId) ?? -1
  const partLabel = part ? createPartOptionLabels(score.parts)[partIndex]! : `Part ${partIndex + 1}`
  const staffLabel = staffIndex >= 0 ? `보표 ${staffIndex + 1}` : '보표 ?'
  const voiceNumber = /^voice-\d+$/.test(address.voiceId)
    ? parseVoiceNumber(address.voiceId)
    : voiceIndex + 1
  const voiceLabel = voiceIndex >= 0 ? `성부 ${voiceNumber}` : '성부 ?'

  return `${partLabel} · ${staffLabel} · ${voiceLabel}`
}

function waitForNextPaint(): Promise<void> {
  return new Promise((resolve) => {
    const scheduleFrame =
      typeof window.requestAnimationFrame === 'function'
        ? window.requestAnimationFrame.bind(window)
        : (callback: FrameRequestCallback) =>
            window.setTimeout(() => callback(performance.now()), 0)

    scheduleFrame(() => scheduleFrame(() => resolve()))
  })
}

function scoreHasNotes(score: Score): boolean {
  return score.parts.some(part => part.staves.some(staff =>
    staff.measures.some(measure => measure.voices.some(voice =>
      voice.events.some(event => event.type === 'note')))))
}

function describeNativeOpenFailure(error: unknown, diagnostic: string): string {
  // Electron forwards the message, without validation error types, for these two read paths.
  const remote = /^Error invoking remote method '(?:project:open|recent-musicxml:open)': (?:Error: )?([\s\S]+)$/.exec(diagnostic)
  const reason = remote?.[1] ?? diagnostic
  const unchanged = '프로젝트를 열지 못했습니다. 현재 악보는 유지됩니다.'
  const version = /^Unsupported Chromatics project version: (-?\d+)\. Original file was not modified\.$/.exec(reason)?.[1]
  if (version !== undefined) {
    return `${unchanged} 지원하지 않는 프로젝트 형식 v${version}입니다. 파일을 만든 앱에서 열 수 있는지 확인해 주세요.`
  }
  if (reason === 'Unsupported Chromatics project version value. Original file was not modified.') {
    return `${unchanged} 프로젝트 형식 버전 정보가 올바르지 않습니다. 원본 파일을 보관하고 백업을 확인해 주세요.`
  }
  if (reason === 'Invalid Chromatics project JSON. Original file was not modified.') {
    return `${unchanged} 파일의 JSON을 읽을 수 없습니다. 원본 파일을 보관하고 백업을 확인해 주세요.`
  }
  if (error instanceof ZodError || (remote && isNativeSchemaDiagnostic(reason))) {
    return `${unchanged} 이 앱에서 읽을 수 없는 프로젝트 항목이 있습니다. 기술 정보를 확인하고 파일을 만든 앱 또는 백업에서 다시 열어 주세요.`
  }
  return `${unchanged} 파일을 확인한 뒤 다시 시도해 주세요.`
}

function isNativeSchemaDiagnostic(reason: string): boolean {
  if (!reason.startsWith('[') || !reason.endsWith(']')) return false
  try {
    const issues: unknown = JSON.parse(reason)
    return Array.isArray(issues) && issues.length > 0 && issues.every(issue =>
      issue && typeof issue.code === 'string' && Array.isArray(issue.path) && typeof issue.message === 'string'
    )
  } catch {
    return false
  }
}

function describeNativeSaveFailure(diagnostic: string, postWriteStep: 'recent' | 'recovery' | undefined, newerChanges: boolean): string {
  if (diagnostic.includes(savedScoreFileUnavailableMessage)) {
    return `${savedScoreFileUnavailableMessage} 열린 악보는 유지됩니다. 파일 → 프로젝트 다른 이름으로 저장을 선택해 새 파일로 보관해 주세요.`
  }
  if (postWriteStep) {
    const stepMessage = postWriteStep === 'recent'
      ? '최근 악보 목록을 갱신하지 못했습니다.'
      : '자동저장 복구 정보를 갱신하지 못했습니다.'
    const pendingChanges = newerChanges ? ' 저장 중 변경사항은 아직 저장되지 않았습니다.' : ''
    return `프로젝트 파일은 저장했습니다. ${stepMessage}${pendingChanges} 기술 정보를 확인한 뒤 다시 시도해 주세요.`
  }
  if (diagnostic === NATIVE_PROJECT_SIZE_LIMIT_ERROR) {
    return `프로젝트 파일은 최대 ${MAX_PROJECT_BYTES / (1024 * 1024)} MiB까지 저장할 수 있습니다. 편집 내용은 유지됩니다. MusicXML로 내보낼 수 있는 악보는 파일 → 내보내기 설정 → MusicXML 내보내기에서 새 파일로 보관해 주세요.`
  }
  const diskConflict = 'Native project changed on disk. Reopen it or save to another file.'
  // Electron prefixes the original main-process message.
  if (diagnostic.startsWith(diskConflict) || diagnostic.startsWith(`Error invoking remote method 'project:save': Error: ${diskConflict}`)) {
    return '프로젝트 저장을 마무리하지 못했습니다. 파일이 앱 밖에서 변경되어 덮어쓰지 않았습니다. 편집 내용은 유지됩니다. 파일 → 프로젝트 다른 이름으로 저장을 선택해 새 파일로 보관해 주세요.'
  }
  return '프로젝트 저장을 마무리하지 못했습니다. 변경 사항은 유지됩니다. 기술 정보를 확인한 뒤 다시 시도해 주세요.'
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function findNoteInputCursor(canvas: HTMLElement | null, position: {address: NoteInputState['target']; tick: number} | undefined) {
  if (!canvas || !position) return undefined
  const {address, tick} = position
  return [...canvas.querySelectorAll<SVGElement>('.notation-note-input-cursor')].find(node =>
    node.dataset.partId === address.partId && node.dataset.staffId === address.staffId &&
    node.dataset.measureId === address.measureId && node.dataset.voiceId === address.voiceId &&
    Number(node.dataset.tick) === tick)
}

function findTupletInputPreview(canvas: HTMLElement | null, state: NoteInputState | undefined) {
  if (!canvas || !state?.tupletInput) return undefined
  const {target, tupletInput} = state
  const previews = [...canvas.querySelectorAll<SVGElement>('.notation-event.is-preview')].filter(node =>
    node.dataset.partId === target.partId && node.dataset.staffId === target.staffId &&
    node.dataset.measureId === target.measureId && node.dataset.voiceId === target.voiceId)
  return previews[tupletInput.members.length] ?? previews.at(-1)
}

// A synchronous engraving paint replaces a focused SVG element. Only the
// detached origin's complete logical identity may resume its pending menu focus.
function isRedrawnScoreOrigin(origin: Element | null, active: Element | null): boolean {
  if (!origin || origin.isConnected || !active?.closest('.score-canvas')) return false
  return isSameNotationFocus(origin, active)
}

function describeTextPropertyObjects(count: number): string | undefined {
  return count > 1 ? `${count}개 중 선택한 표기만 수정합니다. 다른 표기는 유지됩니다.` : undefined
}

function commandHasEffects(command: ScoreCommand): boolean {
  return command.type !== 'score.batch' ||
    command.commands.some(commandHasEffects)
}

const rootElement = document.getElementById('root')

if (rootElement) {
  createRoot(rootElement).render(<App />)
}

function isProtectedMusicXmlPathError(diagnostic: string): boolean {
  return diagnostic.endsWith('열거나 저장한 원본 악보와 다른 경로로 내보내 주세요.')
}

async function verifySavedScoreFile({ filePath, revision }: ScoreFile, format?: 'native'): Promise<void> {
  if (revision !== undefined) {
    await window.inC.verifySavedScoreFile({ filePath, revision, ...(format ? { format } : {}) })
  }
}

async function recentFilesAfterSave(result: SavedScoreFile, format?: 'native'): Promise<RecentMusicXmlFile[]> {
  if (!result.recent) {
    const { filePath, fileName } = result
    return window.inC.recentMusicXml.add({ filePath, fileName, ...(format ? { format } : {}) })
  }
  if ('error' in result.recent) throw new Error(result.recent.error)
  return result.recent.files
}

function recentRegistrationForSave(result: SavedScoreFile, format?: 'native'): StudioFileStatus['recentRegistration'] {
  if (!result.recent || !('error' in result.recent) || !result.recent.error.includes(invalidRecentIndexMessage)) return undefined
  const { filePath, fileName, revision: expectedRevision } = result
  return { file: { filePath, fileName, ...(format ? { format } : {}) }, expectedRevision }
}

function describeMusicXmlSaveFailure(error: unknown, writeCompleted: boolean): string {
  const diagnostic = getErrorMessage(error)
  if (!writeCompleted && isProtectedMusicXmlPathError(diagnostic)) {
    return '원본 악보를 보존했습니다. 저장을 다시 실행하고 별도 경로를 선택해 주세요.'
  }
  const diskConflict = 'MusicXML file changed on disk. Reopen it or save to another file.'
  if (!writeCompleted && (diagnostic.startsWith(diskConflict) ||
      diagnostic.startsWith(`Error invoking remote method 'musicxml:save': Error: ${diskConflict}`))) {
    return 'MusicXML 저장을 마무리하지 못했습니다. 파일이 앱 밖에서 변경되어 덮어쓰지 않았습니다. 편집 내용은 유지됩니다. 파일 → 내보내기 설정 → MusicXML 내보내기에서 새 파일로 보관해 주세요.'
  }
  return 'MusicXML 저장을 마무리하지 못했습니다. 변경 사항은 유지됩니다. 기술 정보를 확인한 뒤 다시 시도해 주세요.'
}
