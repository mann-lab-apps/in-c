// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { parseMusicXml, serializeMusicXml } from '../../musicxml'
import { createCreditImageFixture } from '../../testing/credit-image-fixture'
import { openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'
import { serializeMidi } from './midi/serialize-midi'

registerAppTestHooks()

it.each(['musicxml', 'mxl'])('saves a global first-beat edit made on P2 back to the opened %s', async extension => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const score = parseMusicXml(createCreditImageFixture('control'))
  score.tempo = { bpm: 120, beatUnit: 'quarter' }
  const fileName = 'score.' + extension
  const filePath = '/fixture/' + fileName
  vi.mocked(window.inC.musicXml.open).mockResolvedValueOnce({ fileName, filePath, contents: serializeMusicXml(score) })
  const { App } = await import('./App')
  render(<App />)
  openStudioWorkspace('파일')
  fireEvent.click(screen.getByRole('button', { name: 'MusicXML 가져오기' }))
  await waitFor(() => expect(playbackMockState.lastScore?.parts).toHaveLength(2))
  const note = playbackMockState.lastScore!.parts[1].staves[0].measures[0].voices[0].events[0]
  fireEvent.click(screen.getByRole('button', { name: note.id + ' 선택' }))
  const preview = screen.getByTestId('notation-preview')
  const selection = preview.getAttribute('data-selected-event-address')
  openStudioWorkspace('악보')
  const tempo = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  tempo.focus()
  fireEvent.change(tempo, { target: { value: '96' } })
  fireEvent.keyDown(tempo, { key: 'Enter' })
  await waitFor(() => expect(playbackMockState.lastScore?.tempoEvents?.[0]).toMatchObject({
    measureId: playbackMockState.lastScore!.parts[1].staves[0].measures[0].id, tick: 0, bpm: 96
  }))
  const edited = structuredClone(playbackMockState.lastScore!)
  vi.mocked(window.inC.musicXml.save).mockResolvedValueOnce({ fileName, filePath })
  fireEvent.keyDown(window, { key: 's', code: 'KeyS', ctrlKey: true })
  await waitFor(() => expect(document.querySelector('.editor-status')).toHaveTextContent(fileName + '에 저장했습니다.'))
  const [request] = vi.mocked(window.inC.musicXml.save).mock.calls[0]
  expect(request.filePath).toBe(filePath)
  const reopened = parseMusicXml(request.contents)
  expect(reopened.tempoEvents).toMatchObject([{ tick: 0, bpm: 96 }])
  expect(serializeMidi(reopened)).toEqual(serializeMidi(edited))
  expect(playbackMockState.lastScore).toEqual(edited)
  expect(preview).toHaveAttribute('data-selected-event-address', selection!)

  vi.mocked(window.inC.musicXml.open).mockResolvedValueOnce({ fileName, filePath, contents: request.contents })
  openStudioWorkspace('파일')
  fireEvent.click(screen.getByRole('button', { name: 'MusicXML 가져오기' }))
  await waitFor(() => expect(playbackMockState.lastScore?.tempoEvents).toEqual(reopened.tempoEvents))
  fireEvent.click(screen.getByRole('button', { name: note.id + ' 선택' }))
  openStudioWorkspace('악보')
  const reopenedTempo = screen.getByRole('spinbutton', { name: '위치별 빠르기 BPM' })
  expect(reopenedTempo).toHaveValue(96)
  reopenedTempo.focus()
  fireEvent.change(reopenedTempo, { target: { value: '108' } })
  fireEvent.keyDown(reopenedTempo, { key: 'Enter' })
  await waitFor(() => expect(playbackMockState.lastScore?.tempoEvents).toEqual([
    { ...reopened.tempoEvents![0], bpm: 108, text: '♩ = 108' }
  ]))
})
