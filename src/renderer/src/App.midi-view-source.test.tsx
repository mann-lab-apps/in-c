// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import sourceXml from '../../musicxml/fixtures/expanded-v1-part-export.musicxml?raw'
import { parseMusicXml } from '../../musicxml'
import { createNativeProject, encodeNativeProject } from '../../project/schema'
import { serializeMidi } from './midi/serialize-midi'
import { openCopySource, requestCopy } from './App.copy-source-harness'
import { chooseOutputView } from './App.output-controls-harness'
import { holdNext } from './App.document-intent-harness'
import { finishViewCopy, viewScenarios, writeViewFixtures } from './App.view-source-harness'
import { changePartsDuringCopy } from './App.structure-source-harness'
import { fileAction, saveFromFileTools } from './App.warning-harness'
import { exportAction } from './App.workspace-harness'
import { openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'

describe('MIDI immutable view source', () => {
  registerAppTestHooks()
  it.each(viewScenarios)(
    'export.midi-view-source %s preserves bytes and distinguishes effective output scope', async scenario => {
      window.history.replaceState({}, '', '/?fixture=release-test')
      const initial = createNativeProject(parseMusicXml(sourceXml))
      initial.view = scenario.startsWith('score-') ? { mode: 'score' } : { mode: 'part', partId: 'P1' }
      const pending = holdNext(window.inC.midi.save)
      const source = await openCopySource('view-source.chromatics', initial)
      await requestCopy('midi')
      const request = vi.mocked(window.inC.midi.save).mock.calls[0][0]
      const expectedMidiScore = structuredClone(playbackMockState.lastPreviewScore!)
      const midi = serializeMidi(expectedMidiScore)
      const expectedBytes = Array.from(midi)
      expect(request.contents).toEqual(expectedBytes)
      const fileName = 'original-view.mid'
      const saved = await finishViewCopy(initial, scenario, ['P1', 'P2'], fileName,
        () => pending.resolve({ fileName }),
        () => expect(request.contents).toEqual(expectedBytes)
      )
      const root = process.env.DDIRORI_MIDI_VIEW_QA_DIR
      if (root) writeViewFixtures(root, source, saved, expectedMidiScore.parts.map(p => p.id), midi)
    }, 15_000
  )
})

describe('MIDI shared channel guidance', () => {
 registerAppTestHooks()
 it.each([16, 17])('export.midi-shared-channel explains %i parts and permits an independent part copy', async count => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const { createMidiChannelFixture } = await import('../../testing/midi-channel-fixture')
  const { score } = createMidiChannelFixture(count)
  const original = structuredClone(score)
  vi.mocked(window.inC.project.open).mockResolvedValue({ filePath: '/scores/channels.chromatics', fileName: 'channels.chromatics', contents: encodeNativeProject(createNativeProject(score)) })
  vi.mocked(window.inC.midi.save).mockResolvedValueOnce({ fileName: 'ensemble.mid' }).mockResolvedValueOnce({ fileName: 'flute.mid' })
  const { App } = await import('./App')
  render(<App />)
  openStudioWorkspace('파일')
  fireEvent.click(fileAction('프로젝트 열기'))
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(original))
  openStudioWorkspace('내보내기')
  fireEvent.click(exportAction('MIDI 내보내기'))
  const report = within(await screen.findByRole('region', { name: 'MIDI 경고 상세' }))
  expect(report.getByText(`MIDI 내보내기 경고 ${count - 15}개`)).toBeVisible()
  expect(report.getByText(/16번째 파트.*MIDI 채널을 다른 파트와 공유/)).toBeVisible()
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('경고 상세에서 파트 간 채널 공유를 확인해 주세요.')
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent('part[16]')
  const items = report.getAllByRole('listitem')
  fireEvent.click(within(items[0]).getByText('기술 정보'))
  expect(within(items[0]).getByText('part[16].midi-channel')).toBeVisible()
  expect(within(items[0]).getByText(/MIDI channel 1 is shared with part 1/)).toBeVisible()
  expect(vi.mocked(window.inC.midi.save).mock.calls[0][0].contents).toEqual(Array.from(serializeMidi(original)))
  const selection = screen.getByTestId('notation-preview').getAttribute('data-selected-event-address')
  fireEvent.keyDown(within(items[0]).getByText('기술 정보'), { key: 'Enter', code: 'Enter' })
  fireEvent.keyDown(within(items[0]).getByText('기술 정보'), { key: ' ', code: 'Space' })
  expect(playbackMockState.play).not.toHaveBeenCalled()
  expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-address', selection!)
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
  chooseOutputView('악보 보기', 'part')
  chooseOutputView('파트보 선택', 'P16')
  // The earlier report belongs to the earlier full-score file until a new
  // successful copy replaces it; changing view must not reinterpret its owner.
  expect(report.getByText('ensemble.mid')).toBeVisible()
  expect(report.getByText('part[16].midi-channel')).toBeVisible()
  openStudioWorkspace('내보내기')
  fireEvent.click(exportAction('MIDI 내보내기'))
  await waitFor(() => expect(window.inC.midi.save).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(screen.queryByRole('region', { name: 'MIDI 경고 상세' })).not.toBeInTheDocument())
  expect(vi.mocked(window.inC.midi.save).mock.calls[1][0].contents).toEqual(Array.from(serializeMidi(playbackMockState.lastPreviewScore!)))
  expect(playbackMockState.lastPreviewScore!.parts.map(part => part.id)).toEqual(['P16'])
  expect(playbackMockState.lastScore).toEqual(original)
  openStudioWorkspace('파일')
  const { project: saved } = await saveFromFileTools()
  expect(saved.score).toEqual(original)
  expect(saved.view).toEqual({ mode: 'part', partId: 'P16' })
 })
})

describe('MIDI structural snapshot ownership', () => {
 registerAppTestHooks()
 it.each(['deleted', 'undo-restored'] as const)('export.midi-structural-snapshot %s keeps file diagnostics separate from the current part count', async action => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const { createMidiChannelFixture } = await import('../../testing/midi-channel-fixture')
  const { score } = createMidiChannelFixture(16)
  vi.mocked(window.inC.project.open).mockResolvedValue({ filePath: '/scores/structural-midi.chromatics', fileName: 'structural-midi.chromatics', contents: encodeNativeProject(createNativeProject(score)) })
  const pending = holdNext(window.inC.midi.save)
  const { App } = await import('./App')
  render(<App />)
  openStudioWorkspace('파일')
  fireEvent.click(fileAction('프로젝트 열기'))
  await waitFor(() => expect(playbackMockState.lastScore?.parts).toHaveLength(16))
  const source = structuredClone(playbackMockState.lastScore!)
  await requestCopy('midi')
  const bytes = [...vi.mocked(window.inC.midi.save).mock.calls[0][0].contents]
  expect(bytes).toEqual(Array.from(serializeMidi(source)))
  const current = await changePartsDuringCopy(source, action)
  const dirty = document.querySelector('.studio-document__state')!.textContent
  const selected = screen.getByTestId('notation-preview').getAttribute('data-selected-event-address')
  await act(async () => pending.resolve({ fileName: 'source-sixteen.mid' }))
  const report = within(await screen.findByRole('region', { name: 'MIDI 경고 상세' }))
  expect(report.getByText('source-sixteen.mid')).toBeVisible()
  expect(report.getByText('MIDI 내보내기 경고 1개')).toBeVisible()
  expect(report.getByText(/16번째 파트가 MIDI 채널을 다른 파트와 공유/)).toBeVisible()
  if (action === 'deleted') expect(document.querySelector('.studio-status__result')).toHaveTextContent('내보내기 시작 이후의 수정 내용은 포함되지 않았습니다.')
  else expect(document.querySelector('.studio-status__result')).not.toHaveTextContent('수정 내용은 포함되지 않았습니다.')
  expect(playbackMockState.lastScore).toEqual(current)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent(dirty!)
  expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-address', selected!)
  expect(vi.mocked(window.inC.midi.save).mock.calls[0][0].contents).toEqual(bytes)
  openStudioWorkspace('파일')
  const { project: saved } = await saveFromFileTools()
  expect(saved.score).toEqual(current)
 })
})
