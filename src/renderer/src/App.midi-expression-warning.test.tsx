// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { createFullMeasureRest, createNote, createRest, createVoice, TICKS_PER_QUARTER } from '../../score-core'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../../project/schema'
import { createMidiExpressionFixture } from '../../testing/midi-expression-fixture'
import { serializeMidi } from './midi/serialize-midi'
import { chooseScoreView, openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'

registerAppTestHooks()
const fileTools = () => within(document.querySelector<HTMLElement>('section[aria-label="파일 및 선택 도구"]')!)
const exportTools = () => within(document.querySelector<HTMLElement>('section[aria-label="내보내기 작업"]')!)
it.each(['trill', 'mixed', 'turn', 'mordent', 'inverted-mordent', 'tremolo'] as const)('explains %s MIDI expression loss with its source snapshot and a concise footer', async kind => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const ornament = kind === 'mixed' ? undefined : kind
  const score = createMidiExpressionFixture(kind === 'trill' || kind === 'mixed' ? kind : 'plain')
  const staff = score.parts[0].staves[0]
  const event = staff.measures[0].voices[0].events[0]
  if (ornament && event.type === 'note') {
    if (ornament === 'tremolo') event.tremolo = { type: 'single', marks: 1 }
    else event.ornaments = [ornament]
    const pitch = ornament === 'trill' || ornament === 'inverted-mordent'
      ? { step: 'G' as const, octave: 4 } : ornament === 'tremolo' ? event.pitch : { step: 'E' as const, octave: 4 }
    staff.measures[0].voices.push(createVoice({
      id: 'voice-2', events: [
        createNote({ id: 'overlapping-auxiliary', pitch }),
        createRest({ id: 'voice-2-tail', position: { tick: TICKS_PER_QUARTER }, duration: { value: 'half', dots: 1 } })
      ]
    }))
    staff.measures.slice(1).forEach(measure => measure.voices.push(createVoice({
      id: 'voice-2', events: [createFullMeasureRest({ id: 'voice-2-rest-' + measure.id })]
    })))
  }
  const encoded = encodeNativeProject(createNativeProject(score)), original = decodeNativeProject(encoded).score
  vi.mocked(window.inC.project.open).mockResolvedValueOnce({ fileName: 'expression.chromatics', filePath: '/fixture/expression.chromatics', contents: encoded })
  vi.mocked(window.inC.midi.save).mockResolvedValueOnce({ fileName: 'expression.mid' }).mockResolvedValueOnce({ fileName: 'lower.mid' })
  const { App } = await import('./App'); render(<App />)
  openStudioWorkspace('파일'); fireEvent.click(fileTools().getByRole('button', { name: '프로젝트 열기' }))
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(original))
  const selected = screen.getByTestId('notation-preview').getAttribute('data-selected-event-address'), dirty = document.querySelector('.studio-document__state')!.textContent
  openStudioWorkspace('내보내기'); fireEvent.click(exportTools().getByRole('button', { name: 'MIDI 내보내기' }))
  const report = within(await screen.findByRole('region', { name: 'MIDI 경고 상세' }))
  const labels = { trill: '트릴', turn: '턴', mordent: '모르덴트', 'inverted-mordent': '프랄트릴러' }
  const warningLabel = ornament === 'tremolo' ? '트레몰로의 반복 음열'
    : ornament ? labels[ornament] + '의 장식 음열' : '트릴의 교대 음열'
  const warningText = ornament ? '은 같은 MIDI 채널에서 다른 음과 충돌해 MIDI에 본음으로 기록했습니다' : '은 MIDI에 포함되지 않았습니다'
  const message = report.getByText(new RegExp(warningLabel + warningText))
  const item = within(message.closest('li')!)
  expect(message).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent(kind === 'mixed' ? '경고 상세에서 꾸밈음·장식 기호 연주 차이를 확인' : ornament ? '경고 상세에서 장식 기호 연주 차이를 확인' : '경고 상세에서 트릴·트레몰로 연주 차이를 확인')
  const raw = item.getByText(new RegExp('Notated ' + (ornament ?? 'trill') + ' ')), path = item.getByText('part[1].staff[1].measure[1].voice[1].event[1].' + (ornament === 'tremolo' ? 'tremolo' : 'ornaments'))
  expect(raw).not.toBeVisible(); expect(path).not.toBeVisible()
  const button = item.getByRole('button', { name: '기술 정보' }); fireEvent.keyDown(button, { key: 'Enter', code: 'Enter' }); fireEvent.keyDown(button, { key: ' ', code: 'Space' })
  expect(playbackMockState.play).not.toHaveBeenCalled(); fireEvent.click(button); expect(raw).toBeVisible(); expect(path).toBeVisible()
  if (kind === 'mixed') expect(report.getByText(/꾸밈음의 별도 발음은 MIDI에 포함되지 않았습니다/)).toBeVisible()
  expect(vi.mocked(window.inC.midi.save).mock.calls[0][0].contents).toEqual(Array.from(serializeMidi(original)))
  expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-address', selected!)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent(dirty!)
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
  chooseScoreView('악보 보기', 'part'); chooseScoreView('파트보 선택', 'lower')
  expect(report.getByText('expression.mid')).toBeVisible()
  openStudioWorkspace('내보내기'); fireEvent.click(exportTools().getByRole('button', { name: 'MIDI 내보내기' }))
  await waitFor(() => expect(screen.queryByRole('region', { name: 'MIDI 경고 상세' })).not.toBeInTheDocument())
  expect(vi.mocked(window.inC.midi.save).mock.calls[1][0].contents).toEqual(Array.from(serializeMidi({ ...original, parts: [original.parts[1]] })))
  openStudioWorkspace('파일'); fireEvent.click(fileTools().getByRole('button', { name: '프로젝트 저장' }))
  await waitFor(() => expect(window.inC.project.save).toHaveBeenCalledOnce())
  expect(decodeNativeProject(vi.mocked(window.inC.project.save).mock.calls[0][0].contents).score).toEqual(original)
})


it.each(['mordent', 'trill', 'tremolo'] as const)('exports a nonconflicting %s from the app without displaying a loss warning', async ornament => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const score = createMidiExpressionFixture('plain')
  const event = score.parts[0].staves[0].measures[0].voices[0].events[0]
  if (event.type !== 'note') throw new Error('Expected the source note')
  if (ornament === 'tremolo') event.tremolo = { type: 'single', marks: 2 }
  else event.ornaments = [ornament]
  const encoded = encodeNativeProject(createNativeProject(score))
  vi.mocked(window.inC.project.open).mockResolvedValueOnce({ fileName: 'mordent.chromatics', filePath: '/fixture/mordent.chromatics', contents: encoded })
  vi.mocked(window.inC.midi.save).mockResolvedValueOnce({ fileName: 'mordent.mid' })
  const { App } = await import('./App'); render(<App />)
  openStudioWorkspace('파일'); fireEvent.click(fileTools().getByRole('button', { name: '프로젝트 열기' }))
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(decodeNativeProject(encoded).score))
  openStudioWorkspace('내보내기'); fireEvent.click(exportTools().getByRole('button', { name: 'MIDI 내보내기' }))
  await waitFor(() => expect(document.querySelector('.studio-status__result')).toHaveTextContent('mordent.mid'))
  expect(screen.queryByRole('region', { name: 'MIDI 경고 상세' })).not.toBeInTheDocument()
  expect(vi.mocked(window.inC.midi.save).mock.calls[0][0].contents).toEqual(Array.from(serializeMidi(score)))
})
