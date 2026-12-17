// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { parseMusicXml, serializeMusicXml } from '../../musicxml'
import { createDamperPassFixture } from '../../testing/damper-pass-fixture'
import { createDirectSoundTempoFixture } from '../../testing/direct-sound-tempo-fixture'
import { createSoundDynamicsFixture } from '../../testing/sound-dynamics-fixture'
import { createSoundPedalFixture } from '../../testing/sound-pedal-fixture'
import { createNotePassFixture } from '../../testing/note-pass-fixture'
import { createPizzicatoFixture } from '../../testing/pizzicato-fixture'
import { createMidiProgramFixture } from '../../testing/midi-program-fixture'
import { createPlayTechniqueFixture } from '../../testing/play-technique-fixture'
import { createSwingPlaybackFixture } from '../../testing/swing-playback-fixture'
import { createLyricExtensionFixture } from '../../testing/lyric-extension-fixture'
import { createLyricPassFixture } from '../../testing/lyric-pass-fixture'
import { makeNavigationSoundXml } from '../../testing/navigation-sound-fixture'
import { openStudioWorkspace, registerAppTestHooks } from './App.test-harness'

registerAppTestHooks()

const original = { path: '/scores/original.mxl', fileId: '1:2:1000' }
const copy = { path: '/scores/edited-copy.mxl', fileId: '1:3:2000' }

async function openImported(contents: string, route: 'direct' | 'recent', expectedTitle = '음표 반복 회차 조건') {
  const entry = { filePath: original.path, fileName: 'original.mxl', openedAt: '2026-12-08T00:00:00Z' }
  const file = { ...entry, contents, revision: 'original-revision', origin: original }
  if (route === 'direct') {
    window.history.replaceState({}, '', '/?fixture=release-test')
    vi.mocked(window.inC.musicXml.open).mockResolvedValueOnce(file)
  } else {
    vi.mocked(window.inC.recentMusicXml.list).mockResolvedValueOnce([entry])
    vi.mocked(window.inC.recentMusicXml.open).mockResolvedValueOnce(file)
  }
  const { App } = await import('./App')
  render(<App />)
  if (route === 'direct') {
    openStudioWorkspace('파일')
    const fileTools = within(screen.getByRole('region', { name: '파일 및 선택 도구' }))
    fireEvent.click(fileTools.getByRole('button', { name: 'MusicXML 가져오기' }))
  } else {
    const recent = within(await screen.findByRole('region', { name: '최근 악보 파일' }))
    fireEvent.click(await recent.findByRole('button', { name: /original\.mxl/ }))
  }
  return waitFor(() => {
    const titleArea = document.querySelector<HTMLElement>('.score-canvas .score-title')!
    const title = within(titleArea).getByRole('button', { name: '악보 제목 수정' })
    expect(title).toHaveTextContent(expectedTitle)
    return title
  })
}

function editTitle(button: HTMLElement, text: string) {
  fireEvent.click(button)
  const input = within(document.querySelector<HTMLElement>('.score-canvas')!).getByRole('textbox', { name: '악보 제목' })
  fireEvent.change(input, { target: { value: text } })
  fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
}

async function saveShortcut() {
  await act(async () => {
    fireEvent.keyDown(window, { key: 's', code: 'KeyS', ctrlKey: true })
  })
}

it.each(['dacapo', 'forward-repeat'] as const)('protects an imported source with an unsupported %s sound', async attribute => {
  const midMeasure = attribute === 'dacapo'
  const xml = makeNavigationSoundXml({ attribute, value: 'yes', midMeasure, container: midMeasure ? 'direct' : 'direction' })
  const source = midMeasure ? xml.replace('dacapo="yes"', 'dacapo="yes" time-only="2"') : xml
  const title = await openImported(source, midMeasure ? 'direct' : 'recent', `재생 이동 안내 검증 ${attribute}`)
  const warning = screen.getByRole('region', { name: 'MusicXML 경고 상세' })
  const label = midMeasure ? 'D.C. 재생 이동' : '표시 없는 반복 시작'
  const navigationItem = within(warning).getAllByRole('listitem').find(item => item.textContent?.includes(label))
  expect(navigationItem).toBeDefined()
  fireEvent.click(within(navigationItem!).getByRole('button', { name: '기술 정보' }))
  expect(navigationItem).toHaveTextContent(midMeasure ? 'time-only="2"' : '.direction[1].sound.forward-repeat')
  expect(document.querySelector('.editor-status')).toHaveTextContent('다른 경로에 저장합니다')

  editTitle(title, '재생 이동 원본의 사본')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()

  const [request] = save.mock.calls[0]
  expect(request).not.toHaveProperty('filePath')
  expect(request.protectedOrigin).toEqual(original)
  expect(request.contents).not.toContain(`${attribute}="yes"`)
  expect(parseMusicXml(request.contents).title).toBe('재생 이동 원본의 사본')
})

it('keeps same-path saves for inactive repeat instructions', async () => {
  const attribute = 'forward-repeat'
  const xml = makeNavigationSoundXml({ attribute, value: 'no' })
  const title = await openImported(xml, 'direct', `재생 이동 안내 검증 ${attribute}`)
  const warning = screen.getByRole('region', { name: 'MusicXML 경고 상세' })
  expect(warning).not.toHaveTextContent('표시 없는 반복 시작')
  expect(document.querySelector('.editor-status')).not.toHaveTextContent('다른 경로에 저장합니다')
  editTitle(title, '비활성 재생 이동의 악보')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()
  expect(save.mock.calls[0][0]).toMatchObject({ filePath: original.path, expectedRevision: 'original-revision' })
})

it.each(['direct', 'recent'] as const)('protects repeat-specific lyrics after %s import', async route => {
  const title = await openImported(createLyricPassFixture('2'), route, '가사 반복 회차 조건')
  const warning = within(screen.getByRole('region', { name: 'MusicXML 경고 상세' }))
  const row = warning.getAllByRole('listitem').find(item => item.textContent?.includes('가사의 반복 회차 조건'))
  expect(row).toBeDefined()
  expect(row).toHaveTextContent('2번째 파트 · 7마디')
  fireEvent.click(within(row!).getByRole('button', { name: '기술 정보' }))
  expect(row).toHaveTextContent('part[2].measure[7].note[1].lyric[2].@time-only')
  expect(row).toHaveTextContent('"timeOnly":"2"')
  expect(document.querySelector('.editor-status')).toHaveTextContent('다른 경로에 저장합니다')
  editTitle(title, '편집한 가사 사본')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()
  const request = save.mock.calls[0][0]
  expect(request).not.toHaveProperty('filePath')
  expect(request.protectedOrigin).toEqual(original)
  expect(request.contents).toContain('다시 노래')
})

it('protects the original for explicit melisma endpoints from a recent MXL', async () => {
  const title = await openImported(createLyricExtensionFixture('segmented'), 'recent', '가사 멜리스마 이어짐')
  const report = within(screen.getByRole('region', { name: 'MusicXML 경고 상세' }))
  const rows = report.getAllByRole('listitem').filter(row => row.textContent?.includes('가사 멜리스마의 이어지는 위치'))
  expect(rows).toHaveLength(2)
  fireEvent.click(within(rows[1]).getByRole('button', { name: '기술 정보' }))
  expect(rows[1]).toHaveTextContent('2번째 파트 · 7마디')
  expect(rows[1]).toHaveTextContent('part[2].measure[7].note[2].lyric[1].extend.@type')
  expect(rows[1]).toHaveTextContent('"type":"stop"')
  expect(document.querySelector('.editor-status')).toHaveTextContent('다른 경로에 저장합니다')
  editTitle(title, '편집한 멜리스마')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()
  expect(save.mock.calls[0][0]).toMatchObject({ protectedOrigin: original })
  expect(save.mock.calls[0][0]).not.toHaveProperty('filePath')
  expect(save.mock.calls[0][0].contents).toContain('<extend/>')
})

it('keeps same-path saving for a supported melisma on an ordinary lyric', async () => {
  const title = await openImported(createLyricExtensionFixture('ordinary'), 'direct', '가사 멜리스마 이어짐')
  expect(document.querySelector('.editor-status')).not.toHaveTextContent('다른 경로에 저장합니다')
  editTitle(title, '기본 멜리스마 저장')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()
  expect(save.mock.calls[0][0]).toMatchObject({ filePath: original.path, expectedRevision: 'original-revision' })
  expect(save.mock.calls[0][0].contents).toContain('<extend/>')
})

it('retains same-path saving for ordinary numbered verses', async () => {
  const title = await openImported(createLyricPassFixture(), 'direct', '가사 반복 회차 조건')
  expect(document.querySelector('.editor-status')).not.toHaveTextContent('다른 경로에 저장합니다')
  editTitle(title, '같은 경로의 일반 가사')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()
  expect(save.mock.calls[0][0]).toMatchObject({ filePath: original.path, expectedRevision: 'original-revision' })
})

it('asks for a separate MusicXML path, preserves the edit through cancel and uses the new path after saving', async () => {
  const { xml } = createNotePassFixture('secondary')
  const title = await openImported(xml, 'direct')
  const before = screen.getByTestId('notation-preview').getAttribute('data-selected-event-address')
  const autosavesClearedBeforeSave = vi.mocked(window.inC.autosave.clear).mock.calls.length
  editTitle(title, '사본 제목')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()
  const [cancelled] = save.mock.calls[0]
  expect(cancelled).not.toHaveProperty('filePath')
  expect(cancelled.protectedOrigin).toEqual(original)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
  expect(screen.getByRole('region', { name: 'MusicXML 경고 상세' })).toHaveTextContent('반복 회차 조건')
  expect(window.inC.autosave.clear).toHaveBeenCalledTimes(autosavesClearedBeforeSave)
  expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-address', before!)

  save.mockResolvedValueOnce({ filePath: copy.path, fileName: 'edited-copy.mxl', revision: 'copy-revision', origin: copy })
  await saveShortcut()
  expect(save.mock.calls[1][0]).toEqual(cancelled)
  expect(parseMusicXml(save.mock.calls[1][0].contents).title).toBe('사본 제목')
  expect(save.mock.calls[1][0].contents).not.toContain('time-only')
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('변경 없음')

  editTitle(screen.getByRole('button', { name: '악보 제목 수정' }), '사본에서 다음 편집')
  save.mockResolvedValueOnce(null)
  await saveShortcut()
  expect(save.mock.calls[2][0]).toMatchObject({ filePath: copy.path, expectedRevision: 'copy-revision' })
  expect(parseMusicXml(save.mock.calls[2][0].contents).title).toBe('사본에서 다음 편집')
})

it.each(['recent-note', 'direct-tie'] as const)('protects the source after opening %s', async variant => {
  const conditionalTieOnly = variant === 'direct-tie'
  const source = createNotePassFixture(conditionalTieOnly ? 'tie-and-note' : 'secondary')
  const button = await openImported(conditionalTieOnly ? source.plain : source.xml, conditionalTieOnly ? 'direct' : 'recent')
  expect(screen.getByRole('region', { name: 'MusicXML 경고 상세' })).toHaveTextContent(/반복 (회차|차수)/)
  expect(document.querySelector('.editor-status')).toHaveTextContent(conditionalTieOnly
    ? '경고 상세에서 반복 차수별 타이 조건을 확인'
    : '경고 상세에서 음표의 반복 회차 조건 손실을 확인')
  expect(document.querySelector('.editor-status')).toHaveTextContent('다른 경로에 저장합니다')
  editTitle(button, '새 편집')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()
  expect(save.mock.calls[0][0]).not.toHaveProperty('filePath')
  expect(save.mock.calls[0][0].protectedOrigin).toEqual(original)
})

it.each([false, true])('keeps the existing same-path save for repeat notation without pass conditions, other warning=%s', async otherWarning => {
  const { xml } = createNotePassFixture('control')
  const source = otherWarning ? xml.replace('<note>', '<note dynamics="70">') : xml
  const button = await openImported(source, 'direct')
  editTitle(button, '같은 경로')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()
  expect(save.mock.calls[0][0]).toMatchObject({ filePath: original.path, expectedRevision: 'original-revision' })
})

it.each(['direct', 'direction'] as const)('explains the %s tempo condition loss and protects the original', async kind => {
  const { title, xml } = createDirectSoundTempoFixture(kind)
  const button = await openImported(xml.replace('tempo="60"', 'tempo="60" time-only="2"'), 'direct', title)

  expect(screen.getByRole('region', { name: 'MusicXML 경고 상세' })).toHaveTextContent('빠르기의 반복 회차 조건')
  expect(document.querySelector('.editor-status')).toHaveTextContent('다른 경로에 저장합니다')
  editTitle(button, '빠르기 사본')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()

  expect(save.mock.calls[0][0]).not.toHaveProperty('filePath')
  expect(save.mock.calls[0][0].protectedOrigin).toEqual(original)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
})

it('saves an ordinary sound tempo to the path it was opened from', async () => {
  const { title, xml } = createDirectSoundTempoFixture('direct')
  const button = await openImported(xml, 'direct', title)
  editTitle(button, '빠르기 저장')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()

  expect(save.mock.calls[0][0]).toMatchObject({ filePath: original.path, expectedRevision: 'original-revision' })
})

it.each(['direct', 'direction'] as const)('reports a %s damper condition and protects the source on save', async kind => {
  const { title, xml } = createDamperPassFixture(kind)
  const button = await openImported(xml, 'direct', title)
  expect(screen.getByRole('region', { name: 'MusicXML 경고 상세' })).toHaveTextContent('댐퍼 페달의 반복 회차 조건')
  expect(document.querySelector('.editor-status')).toHaveTextContent('다른 경로에 저장합니다')

  editTitle(button, '페달 사본')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()

  expect(save.mock.calls[0][0]).not.toHaveProperty('filePath')
  expect(save.mock.calls[0][0].protectedOrigin).toEqual(original)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
})

it('saves ordinary damper instructions to the path they were opened from', async () => {
  const { title, plain } = createDamperPassFixture('direct')
  const button = await openImported(plain, 'direct', title)
  editTitle(button, '페달 저장')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()

  expect(save.mock.calls[0][0]).toMatchObject({ filePath: original.path, expectedRevision: 'original-revision' })
})

it.each([
  ['soft-pedal', 'measure', '소프트 페달'],
  ['sostenuto-pedal', 'direction', '소스테누토 페달']
] as const)('explains %s repeat condition loss and protects its original', async (attribute, source, label) => {
  const xml = createSoundPedalFixture({ [attribute]: '0', 'time-only': '2' }, source)
  const button = await openImported(xml, 'direct', '소프트·소스테누토 재생 지시')
  const warning = screen.getByRole('region', { name: 'MusicXML 경고 상세' })
  expect(warning).toHaveTextContent(`${label}의 반복 회차 조건`)
  fireEvent.click(within(warning).getByRole('button', { name: '기술 정보' }))
  expect(warning).toHaveTextContent(`${attribute}="0" time-only="2"`)
  expect(document.querySelector('.editor-status')).toHaveTextContent('다른 경로에 저장합니다')

  editTitle(button, '별도 페달 사본')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()

  expect(save.mock.calls[0][0]).not.toHaveProperty('filePath')
  expect(save.mock.calls[0][0].protectedOrigin).toEqual(original)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
})

it('retains the prior save path when an unsupported pedal has no repeat condition', async () => {
  const xml = createSoundPedalFixture({ 'soft-pedal': '0' }, 'measure')
  const button = await openImported(xml, 'direct', '소프트·소스테누토 재생 지시')
  editTitle(button, '일반 경고 저장')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()
  expect(save.mock.calls[0][0]).toMatchObject({ filePath: original.path, expectedRevision: 'original-revision' })
})

it.each(['direct', 'symbolic'] as const)('reports the %s playback dynamics condition and protects its original', async kind => {
  const { title, xml } = createSoundDynamicsFixture(kind, '0')
  const button = await openImported(xml.replace('dynamics="0"', 'dynamics="0" time-only="2"'), 'direct', title)
  const warning = screen.getByRole('region', { name: 'MusicXML 경고 상세' })
  expect(warning).toHaveTextContent('재생 셈여림의 반복 회차 조건')
  fireEvent.click(within(warning).getByRole('button', { name: '기술 정보' }))
  expect(warning).toHaveTextContent('dynamics="0" time-only="2"')
  expect(document.querySelector('.editor-status')).toHaveTextContent('다른 경로에 저장합니다')

  editTitle(button, '재생 셈여림 사본')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()

  expect(save.mock.calls[0][0]).not.toHaveProperty('filePath')
  expect(save.mock.calls[0][0].protectedOrigin).toEqual(original)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
})

it('retains the prior save path when the playback dynamics warning has no repeat condition', async () => {
  const { title, xml } = createSoundDynamicsFixture('symbolic')
  const button = await openImported(xml, 'direct', title)
  editTitle(button, '일반 셈여림 경고 저장')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()

  expect(save.mock.calls[0][0]).toMatchObject({ filePath: original.path, expectedRevision: 'original-revision' })
})

it.each([
  ['measure-yes', 'yes', '피치카토'],
  ['direction-no', 'no', '아르코']
] as const)('shows repeat-specific %s plucking and protects the original', async (kind, value, label) => {
  const { xml } = createPizzicatoFixture(kind)
  const conditional = xml.replace(`pizzicato="${value}"`, `pizzicato="${value}" time-only="2"`)
  const button = await openImported(conditional, 'direct', '피치카토·아르코 교환 지시')
  const warning = screen.getByRole('region', { name: 'MusicXML 경고 상세' })
  expect(warning).toHaveTextContent(`${label}의 반복 회차 조건`)
  fireEvent.click(within(warning).getByRole('button', { name: '기술 정보' }))
  expect(warning).toHaveTextContent(`pizzicato="${value}" time-only="2"`)
  expect(document.querySelector('.editor-status')).toHaveTextContent('다른 경로에 저장합니다')

  editTitle(button, '피치카토·아르코 사본')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()

  expect(save.mock.calls[0][0]).not.toHaveProperty('filePath')
  expect(save.mock.calls[0][0].protectedOrigin).toEqual(original)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
})

it('keeps the opened save path for a plucking warning without a repeat condition', async () => {
  const { xml } = createPizzicatoFixture('direction-no')
  const button = await openImported(xml, 'direct', '피치카토·아르코 교환 지시')
  editTitle(button, '일반 아르코 저장')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()

  expect(save.mock.calls[0][0]).toMatchObject({ filePath: original.path, expectedRevision: 'original-revision' })
})

it.each(['direct', 'direction'] as const)('protects the original with repeat-scoped MIDI in %s', async kind => {
  const { xml, title } = createMidiProgramFixture(kind)
  const sound = xml.replace('<sound>', '<sound time-only="2">')
  const conditional = kind === 'direction'
    ? sound.replace(/<midi-instrument[^>]*>.*?<\/midi-instrument>/,
      '<midi-device id="P2-I1" port="3">Studio Out</midi-device>')
    : sound
  const button = await openImported(conditional, 'direct', title)
  const warning = screen.getByRole('region', { name: 'MusicXML 경고 상세' })
  expect(warning).toHaveTextContent('MIDI 악기·장치 설정의 반복 회차 조건')
  fireEvent.click(within(warning).getByRole('button', { name: '기술 정보' }))
  expect(warning).toHaveTextContent('time-only="2"')
  expect(warning).toHaveTextContent(kind === 'direction' ? 'port="3"' : 'program (73)')
  expect(document.querySelector('.editor-status')).toHaveTextContent('다른 경로에 저장합니다')

  editTitle(button, 'MIDI 조건이 있는 악보 사본')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()

  expect(save.mock.calls[0][0]).not.toHaveProperty('filePath')
  expect(save.mock.calls[0][0].protectedOrigin).toEqual(original)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
})

it.each(['initial', 'direct'] as const)('keeps the original path for ordinary MIDI metadata in %s', async kind => {
  const { xml, title } = createMidiProgramFixture(kind)
  const button = await openImported(xml, 'direct', title)
  editTitle(button, '일반 MIDI 설정의 악보')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()

  expect(save.mock.calls[0][0]).toMatchObject({ filePath: original.path, expectedRevision: 'original-revision' })
})

it.each(['direct', 'direction'] as const)('reports the %s play condition and protects its original', async kind => {
  const mixer = { P1: { muted: false, solo: false, volume: 0.37 }, P2: { muted: true, solo: false, volume: 0.72 } }
  localStorage.setItem('chromatics.part-mixer.v1', JSON.stringify(mixer))
  const { xml, title } = createPlayTechniqueFixture(kind)
  const button = await openImported(xml.replace('<sound>', '<sound time-only="2">'), 'direct', title)
  const warning = screen.getByRole('region', { name: 'MusicXML 경고 상세' })
  expect(warning).toHaveTextContent('재생 연주법의 반복 회차 조건')
  fireEvent.click(within(warning).getByRole('button', { name: '기술 정보' }))
  expect(warning).toHaveTextContent('time-only="2"')
  expect(warning).toHaveTextContent(kind === 'direct' ? 'instrument="P1-I1"' : 'instrument="P2-I1"')
  expect(document.querySelector('.editor-status')).toHaveTextContent('다른 경로에 저장합니다')
  expect(JSON.parse(localStorage.getItem('chromatics.part-mixer.v1')!)).toEqual(mixer)

  editTitle(button, '재생 연주법 사본')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()

  expect(save.mock.calls[0][0]).not.toHaveProperty('filePath')
  expect(save.mock.calls[0][0].protectedOrigin).toEqual(original)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
})

it.each(['direct', 'note-mute'] as const)('keeps the opened save path for ordinary play in %s', async kind => {
  const { xml, title } = createPlayTechniqueFixture(kind)
  const button = await openImported(xml, 'direct', title)
  editTitle(button, '일반 재생 연주법')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()

  expect(save.mock.calls[0][0]).toMatchObject({ filePath: original.path, expectedRevision: 'original-revision' })
})

it('shows repeat-specific swing and protects the opened MusicXML origin', async () => {
  const score = createSwingPlaybackFixture()
  score.title = '회차별 스윙'
  score.rhythmFeel = { unit: 'eighth', text: 'Swing' }
  const source = serializeMusicXml(score).replace('<sound>', '<sound time-only="2">')
  const button = await openImported(source, 'direct', score.title)
  const warning = screen.getByRole('region', { name: 'MusicXML 경고 상세' })
  expect(warning).toHaveTextContent('스윙·스트레이트의 반복 회차 조건')
  fireEvent.click(within(warning).getByRole('button', { name: '기술 정보' }))
  expect(warning).toHaveTextContent('time-only="2"')
  expect(warning).toHaveTextContent('.sound[1].swing')
  expect(document.querySelector('.editor-status')).toHaveTextContent('다른 경로에 저장합니다')

  editTitle(button, '스윙 사본')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()

  expect(save.mock.calls[0][0]).not.toHaveProperty('filePath')
  expect(save.mock.calls[0][0].protectedOrigin).toEqual(original)
})

it.each(['ratio', 'staff'] as const)('protects a loss of unconditional swing on %s import', async kind => {
  const score = createSwingPlaybackFixture()
  score.title = '지원 범위 밖 스윙'
  score.rhythmFeel = { unit: 'eighth', text: 'Swing' }
  const xml = serializeMusicXml(score)
  const source = kind === 'ratio'
    ? xml.replace('<first>2</first>', '<first>5</first>').replace('<second>1</second>', '<second>3</second>')
    : xml.replace('<sound>', '<direction><direction-type><words>Swing</words></direction-type><staff>1</staff><sound>')
      .replace('</sound>', '</sound></direction>')
  const button = await openImported(source, kind === 'ratio' ? 'direct' : 'recent', score.title)
  const warning = screen.getByRole('region', { name: 'MusicXML 경고 상세' })
  expect(warning).toHaveTextContent('원본의 스윙·스트레이트 재생 지시를 보존하지 못했습니다')
  fireEvent.click(within(warning).getByRole('button', { name: '기술 정보' }))
  expect(warning).toHaveTextContent('"swing-type":"eighth"')
  expect(warning).toHaveTextContent(kind === 'ratio' ? '"first":"5","second":"3"' : '"staff":"1"')
  expect(document.querySelector('.editor-status')).toHaveTextContent('다른 경로에 저장합니다')

  editTitle(button, '지원 범위 밖 스윙의 사본')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()

  const [request] = save.mock.calls[0]
  expect(request).not.toHaveProperty('filePath')
  expect(request.protectedOrigin).toEqual(original)
  const copied = parseMusicXml(request.contents)
  expect(copied.swingPlayback).toBeUndefined()
  expect(copied.rhythmFeel?.text).toBe('Swing')
})

it('keeps the original save path for whole-score swing with the default unit', async () => {
  const score = createSwingPlaybackFixture()
  score.title = '일반 스윙'
  const source = serializeMusicXml(score).replace('<swing-type>eighth</swing-type>', '')
  const button = await openImported(source, 'direct', score.title)
  expect(screen.queryByRole('region', { name: 'MusicXML 경고 상세' })).not.toBeInTheDocument()
  editTitle(button, '일반 스윙 저장')
  const save = vi.mocked(window.inC.musicXml.save)
  save.mockResolvedValueOnce(null)
  await saveShortcut()
  expect(save.mock.calls[0][0]).toMatchObject({ filePath: original.path, expectedRevision: 'original-revision' })
})
