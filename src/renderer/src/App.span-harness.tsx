import { fireEvent, render, waitFor } from '@testing-library/react'
import { expect, vi } from 'vitest'
import { createDuration, createNote } from '../../score-core'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../../project/schema'
import { createNewScore } from './editor/new-score'
import { menuButton, menuItem } from './App.edit-controls-harness'
import { chooseSpanReference, playbackMockState } from './App.test-harness'

export function clickFileMenuItem(name: string) {
  fireEvent.click(menuButton('파일'))
  fireEvent.click(menuItem(name))
}

type SpanSetup = { kind: 'slur' | 'hairpin'; automatic: boolean } & (
  | { mode: 'drag' }
  | { mode: 'nudge'; offsetY: number }
)

export async function openManualSpan(options: SpanSetup) {
  const { mode, kind, automatic } = options
  const score = createNewScore({
    title: mode === 'drag' ? '수동 선 끌기 검증' : '수동 표기 이동 ' + kind,
    templateId: 'solo-melody', measureCount: 4,
    keySignature: { fifths: 0, mode: 'major' }, timeSignature: { beats: 4, beatType: 4 }
  })
  const bars = score.parts[0].staves[0].measures
  const ids = bars.map(bar => {
    const voice = bar.voices[0]
    const id = voice.events[0].id
    voice.events = [createNote({ id, duration: createDuration('whole'), pitch: { step: 'C', octave: 4 } })]
    return id
  })
  score.slurs = [{
    id: mode + '-slur', startEventId: ids[0], endEventId: ids[1],
    engraving: automatic ? undefined : {
      placement: 'above', offsetX: 0, offsetY: options.mode === 'drag' ? 0.13 : options.offsetY, height: 2
    }
  }]
  // The drag fixture deliberately starts without an explicit horizontal offset.
  score.hairpins = [{
    id: mode + '-hairpin', type: 'crescendo', startEventId: ids[2], endEventId: ids[3],
    engraving: automatic ? undefined : options.mode === 'drag'
      ? { placement: 'below', offsetY: 0, height: 1 }
      : { placement: 'below', offsetX: 0, offsetY: options.offsetY, height: 1 }
  }]
  const contents = encodeNativeProject(createNativeProject(score))
  const project = decodeNativeProject(contents)
  const fileName = mode + '.chromatics'
  vi.mocked(window.inC.project.open).mockResolvedValueOnce({
    fileName, filePath: '/fixture/' + fileName, contents
  })
  const { App } = await import('./App')
  render(<App />)
  clickFileMenuItem('프로젝트 열기')
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(project.score))
  chooseSpanReference(kind + ':' + mode + '-' + kind)
  return project
}
