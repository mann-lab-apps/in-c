// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createPizzicatoFixture } from '../../testing/pizzicato-fixture'
import { parseMusicXml } from '../../musicxml'
import { serializeMidi } from './midi/serialize-midi'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { expectSavedProject, importMusicXmlFixture, importWarningReport } from './App.warning-harness'

// Resolve the current public surface after workspace/document remounts; never cache old fields.
registerAppTestHooks()
it.each(['note-secondary', 'direction-pair', 'measure-no'] as const)('explains the source scope and value of %s without editing music', async kind => {
  const { xml, plain, expected } = createPizzicatoFixture(kind), score = parseMusicXml(plain)
  const report = await importWarningReport('pizzicato.musicxml', xml)
  for (const item of expected) {
    const scope = item.scope === 'note' ? '이 음표' : '이후 음표', action = item.value === 'yes' ? '피치카토' : item.scope === 'note' ? '피치카토 해제' : '아르코'
    expect(report.getByText(new RegExp(`${item.partNumber}번째 파트 · 7마디 · ${scope}의 ${action} 지정은 보존하지 못했습니다`))).toBeVisible()
    const row = report.getAllByRole('listitem').find(n => n.textContent?.includes(item.path))!
    expect(within(row).getByText(item.path)).not.toBeVisible()
    const button = within(row).getByRole('button', { name: '기술 정보' });fireEvent.click(button)
    expect(within(row).getByText(item.path)).toBeVisible()
    expect(within(row).getByText(new RegExp(`Unrepresented ${item.scope} pizzicato="${item.value}"`))).toBeVisible()
    fireEvent.keyDown(button, { key: 'Enter', code: 'Enter' });fireEvent.keyDown(button, { key: ' ', code: 'Space' })
  }
  expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/Unrepresented|part\[/)
  expect(playbackMockState.play).not.toHaveBeenCalled();expect(playbackMockState.lastScore).toEqual(score)
  expect(serializeMidi(playbackMockState.lastScore!)).toEqual(serializeMidi(score))
  const selection = screen.getByTestId('notation-preview').getAttribute('data-selected-event-address')
  fireEvent.click(screen.getByRole('button', { name: '악보 제목 수정' }));fireEvent.change(screen.getByRole('textbox', { name: '악보 제목' }), { target: { value: '지정 확인 후 편집' } });fireEvent.keyDown(screen.getByRole('textbox', { name: '악보 제목' }), { key: 'Enter' })
  const changed = { ...score, title: '지정 확인 후 편집' };expect(playbackMockState.lastScore).toEqual(changed)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true });expect(playbackMockState.lastScore).toEqual(score)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: true });expect(playbackMockState.lastScore).toEqual(changed)
  expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-address', selection!)
  await expectSavedProject(changed)
  expect(document.querySelector('.editor-status')).toHaveTextContent('1회 수정')
})
it('keeps an ordinary score free of a plucking notice', async () => {
  const { xml } = createPizzicatoFixture('control')
  await importMusicXmlFixture('control.musicxml', xml)
  await waitFor(() => expect(playbackMockState.lastScore).toEqual(parseMusicXml(xml)))
  expect(screen.queryByRole('region', { name: 'MusicXML 경고 상세' })).not.toBeInTheDocument()
})
