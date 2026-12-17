// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { serializeMusicXml } from '../../musicxml'
import { createNativeProject, MAX_PROJECT_BYTES } from '../../project/schema'
import { createPartSpanResetFixture } from '../../testing/part-span-reset-fixture'
import { chooseScoreView, openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'

registerAppTestHooks()

const openScoreView = () => {
  const menu = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
  fireEvent.click(menu.getByRole('button', { name: '보기' }))
  fireEvent.click(menu.getByRole('menuitem', { name: '총보·파트보 보기' }))
}

it.each([false, true])('explains the separate MusicXML destination after recovery with a project: %s', async hasProject => {
  const score = createPartSpanResetFixture().score
  const musicXmlOrigin = { path: '/fixture/original.mxl', fileId: '4:12:1732300624000000000' }
  vi.mocked(window.inC.autosave.read).mockResolvedValueOnce({
    score, musicXmlOrigin, ...(hasProject ? { project: createNativeProject(score) } : {}),
    metadata: { title: score.title, updatedAt: '2026-12-15T06:00:00Z', version: 'test' }
  })

  const { App } = await import('./App')
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: '복구본 열기' }))
  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
  expect(status).toHaveTextContent('MusicXML 원본은 보호됩니다. MusicXML을 저장하거나 내보낼 때는 별도 경로를 선택해 주세요.')
  if (hasProject) expect(status).toHaveTextContent('새 프로젝트 파일로 저장해 주세요.')

  vi.mocked(window.inC.musicXml.save).mockResolvedValueOnce({
    filePath: '/fixture/recovered.mxl', fileName: 'recovered.mxl'
  })
  openStudioWorkspace('파일')
  fireEvent.click(screen.getByRole('button', { name: 'MusicXML로 저장' }))
  const request = vi.mocked(window.inC.musicXml.save).mock.lastCall?.[0]
  expect(request?.filePath).toBeUndefined()
  expect(request?.protectedOrigin).toEqual(musicXmlOrigin)
  await waitFor(() => expect(screen.getByRole('status', { name: '편집 및 파일 상태' }))
    .toHaveTextContent('recovered.mxl에 저장했습니다.'))

  vi.mocked(window.inC.musicXml.exportCopy).mockRejectedValueOnce(new Error('열거나 저장한 원본 악보와 다른 경로로 내보내 주세요.'))
  openStudioWorkspace('내보내기')
  fireEvent.click(screen.getByRole('button', { name: 'MusicXML 내보내기' }))
  await screen.findByText('원본 악보를 보존했습니다. 내보내기를 다시 실행하고 별도 경로를 선택해 주세요.')
})

it.each([
  ['musicxml', 'success'], ['musicxml', 'failure'], ['native', 'success'], ['native', 'failure'],
] as const)('ignores the old %s save and recent receipt after opening a different score (%s)', async (format, outcome) => {
  const score = createPartSpanResetFixture().score
  const other = { ...score, title: 'Next open score' }
  const original = { path: '/fixture/original.mxl', fileId: '4:12:1732300624000000000' }
  const savedName = format === 'native' ? 'saved-copy.chromatics' : 'saved-copy.mxl'
  const savedFile = { filePath: `/fixture/${savedName}`, fileName: savedName }
  const saved = { ...savedFile, recent: outcome === 'success'
    ? { files: [{ ...savedFile, openedAt: '2026-12-15T06:00:00Z', ...(format === 'native' ? { format } : {}) }] }
    : { error: 'Saved file recent index failed' }
  }
  const next = { filePath: '/other/other.mxl', fileName: 'other.mxl' }
  vi.mocked(window.inC.autosave.read).mockResolvedValueOnce({
    score, musicXmlOrigin: original,
    ...(format === 'native' ? { project: createNativeProject(score) } : {}),
    metadata: { title: score.title, updatedAt: '2026-12-15T06:00:00Z', version: 'test' }
  })
  vi.mocked(window.inC.musicXml.open).mockResolvedValueOnce({
    ...next, contents: serializeMusicXml(other)
  })
  let finishSave!: () => void
  const save = vi.mocked(format === 'native' ? window.inC.project.save : window.inC.musicXml.save)
  save.mockImplementationOnce(() => new Promise(resolve => {
    finishSave = () => resolve(saved)
  }))
  vi.spyOn(window, 'confirm').mockReturnValue(true)

  const { App } = await import('./App')
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: '복구본 열기' }))
  openStudioWorkspace('파일')
  fireEvent.click(screen.getByRole('button', { name: format === 'native' ? '프로젝트 저장' : 'MusicXML로 저장' }))
  expect(save).toHaveBeenCalledTimes(1)
  if (format === 'musicxml') expect(save.mock.lastCall?.[0]).toMatchObject({ protectedOrigin: original })
  fireEvent.click(screen.getByRole('button', { name: 'MusicXML 가져오기' }))
  const recent = vi.mocked(window.inC.recentMusicXml.add)
  await waitFor(() => expect(recent).toHaveBeenCalledWith(next))
  expect(playbackMockState.lastScore?.title).toBe(other.title)
  const status = screen.getByRole('status', { name: '편집 및 파일 상태' })
  const currentStatus = status.textContent
  const clearCount = vi.mocked(window.inC.autosave.clear).mock.calls.length
  await act(async () => finishSave())

  expect(recent).toHaveBeenCalledTimes(1)
  expect(status.textContent).toBe(currentStatus)
  expect(playbackMockState.lastScore?.title).toBe(other.title)
  expect(window.inC.autosave.clear).toHaveBeenCalledTimes(clearCount)
})

it.each(['success', 'failure'] as const)('refreshes the recovery origin after a newer edit (%s)', async outcome => {
  const score = createPartSpanResetFixture().score
  const filePath = '/fixture/replaced.mxl'
  const previousOrigin = { path: filePath, fileId: '4:12:1732300624000000000' }
  const savedOrigin = { path: filePath, fileId: '4:13:1732300625000000000' }
  const file = { filePath, fileName: 'replaced.mxl' }
  vi.mocked(window.inC.musicXml.open).mockResolvedValueOnce({
    ...file, contents: serializeMusicXml(score), origin: previousOrigin
  })
  let finishSave!: () => void
  vi.mocked(window.inC.musicXml.save).mockImplementationOnce(() => new Promise(resolve => {
    finishSave = () => resolve({ ...file, origin: savedOrigin })
  }))

  const { App } = await import('./App')
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'MusicXML 가져오기' }))
  await waitFor(() => expect(playbackMockState.lastScore?.title).toBe(score.title))
  const editTitle = async (value: string) => {
    const canvas = within(document.querySelector<HTMLElement>('.score-canvas')!)
    fireEvent.click(await canvas.findByRole('button', { name: '악보 제목 수정' }))
    const title = canvas.getByRole('textbox', { name: '악보 제목' })
    fireEvent.change(title, { target: { value } })
    fireEvent.keyDown(title, { key: 'Enter' })
  }
  await editTitle('Saved snapshot')
  openStudioWorkspace('파일')
  fireEvent.click(screen.getByRole('button', { name: 'MusicXML로 저장' }))
  expect(finishSave).toBeTypeOf('function')
  expect(vi.mocked(window.inC.musicXml.save).mock.lastCall?.[0].contents).toContain('Saved snapshot')

  await editTitle('Newer unsaved edit')
  const write = vi.mocked(window.inC.autosave.write)
  await waitFor(() => expect(write.mock.lastCall?.[0]).toMatchObject({
    title: 'Newer unsaved edit', musicXmlOrigin: previousOrigin
  }), { timeout: 3500 })
  if (outcome === 'failure') write.mockRejectedValueOnce(new Error('Owned origin refresh failure'))
  await act(async () => finishSave())

  expect(screen.getByRole('status', { name: '편집 및 파일 상태' }))
    .toHaveTextContent(outcome === 'success'
      ? '저장 중 추가한 변경사항은 아직 저장되지 않았습니다.'
      : 'MusicXML 파일은 저장했지만 자동저장 복구본의 원본 정보를 갱신하지 못했습니다.')
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
  expect(write.mock.lastCall?.[0]).toMatchObject({
    title: 'Newer unsaved edit', score: { title: 'Newer unsaved edit' }, musicXmlOrigin: savedOrigin
  })
  expect(window.inC.autosave.clear).not.toHaveBeenCalled()
})

it.each([
  { view: 'part', storedLayout: false },
  { view: 'score', storedLayout: false },
  { view: 'score', storedLayout: true }
] as const)(
  'recovers MusicXML view $view with stored part layout $storedLayout',
  async ({ view, storedLayout }) => {
    const score = createPartSpanResetFixture().score
    const filePath = '/fixture/two-part.musicxml'
    if (storedLayout) {
      window.localStorage.setItem('chromatics.part-page-setup.v1', JSON.stringify({
        [filePath]: { P2: { pageSize: 'letter' } }
      }))
    }
    vi.mocked(window.inC.musicXml.open).mockResolvedValueOnce({
      filePath,
      fileName: 'two-part.musicxml',
      contents: serializeMusicXml(score)
    })
    const { App } = await import('./App')
    const scoreViewPanel = () => document.querySelector<HTMLElement>('section[aria-label="총보와 파트보 보기"]')!
    const first = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'MusicXML 가져오기' }))
    await waitFor(() => expect(playbackMockState.lastScore?.title).toBe(score.title))
    openScoreView()
    chooseScoreView('악보 보기', 'part', scoreViewPanel())
    chooseScoreView('파트보 선택', 'P2', scoreViewPanel())
    if (view === 'score') chooseScoreView('악보 보기', 'score', scoreViewPanel())

    const metadata = within(document.querySelector<HTMLElement>('.studio-metadata-actions')!)
    fireEvent.click(metadata.getByRole('button', { name: '악보 정보' }))
    fireEvent.click(metadata.getByRole('button', { name: '악보 제목 편집' }))
    const title = screen.getByRole('textbox', { name: '악보 제목' })
    fireEvent.change(title, { target: { value: 'Edited before recovery' } })
    fireEvent.keyDown(title, { key: 'Enter' })
    const write = vi.mocked(window.inC.autosave.write)
    await waitFor(() => expect(write).toHaveBeenCalled(), { timeout: 3500 })
    const latest = write.mock.lastCall![0]
    expect(latest.score).toMatchObject({ title: 'Edited before recovery' })
    expect(latest.allowScoreOnlyFallback).toBe(view === 'part' || storedLayout ? true : undefined)
    if (view === 'part') expect(latest.project?.view).toEqual({ mode: 'part', partId: 'P2' })
    else if (storedLayout) {
      expect(latest.project?.view).toEqual({ mode: 'score' })
      expect(latest.project?.partLayouts).toMatchObject([
        { partId: 'P2', layout: { pageSetup: { pageSize: 'letter' } } }
      ])
    } else expect(latest.project).toBeUndefined()

    first.unmount()
    vi.mocked(window.inC.autosave.read).mockResolvedValueOnce({
      score: latest.score, project: latest.project,
      metadata: { title: 'Edited before recovery', updatedAt: '2026-12-05T03:30:00Z', version: 'test' }
    })
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '복구본 열기' }))
    await waitFor(() => expect(playbackMockState.lastScore?.title).toBe('Edited before recovery'))
    openScoreView()
    expect(within(scoreViewPanel()).getByRole('combobox', { name: '악보 보기' }))
      .toHaveTextContent(view === 'part' ? '파트보' : '총보')
    if (storedLayout) {
      chooseScoreView('악보 보기', 'part', scoreViewPanel())
      chooseScoreView('파트보 선택', 'P2', scoreViewPanel())
      openStudioWorkspace('내보내기')
      const pageSetup = within(document.querySelector<HTMLElement>('section[aria-label="PDF 페이지 설정"]')!)
      expect(pageSetup.getByRole('combobox', { name: 'PDF 용지' })).toHaveTextContent('Letter')
    }
    if (view === 'part') {
      expect(screen.getByTestId('notation-preview').getAttribute('data-selected-event-address'))
        .toMatch(/^P2:/)
    }
  }
)

it('uses the visible fallback part for MusicXML recovery after deleting the active part', async () => {
  const score = createPartSpanResetFixture().score
  vi.mocked(window.inC.musicXml.open).mockResolvedValueOnce({
    filePath: '/fixture/two-part.musicxml',
    fileName: 'two-part.musicxml',
    contents: serializeMusicXml(score)
  })
  const { App } = await import('./App')
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'MusicXML 가져오기' }))
  await waitFor(() => expect(playbackMockState.lastScore?.title).toBe(score.title))

  openScoreView()
  chooseScoreView('악보 보기', 'part')
  chooseScoreView('파트보 선택', 'P2')
  openStudioWorkspace('악보')
  fireEvent.click(screen.getByRole('button', { name: '파트 삭제' }))
  await waitFor(() => expect(playbackMockState.lastScore?.parts.map(part => part.id)).toEqual(['P1']))

  const write = vi.mocked(window.inC.autosave.write)
  await waitFor(() => expect(write).toHaveBeenCalled(), { timeout: 3500 })
  expect(write.mock.lastCall![0].project?.view).toEqual({ mode: 'part', partId: 'P1' })
})


it('writes score-only recovery when staff text alone exceeds the Native limit', async () => {
  const score = createPartSpanResetFixture().score
  const measureId = score.parts[0].staves[0].measures[0].id
  const text = 'a'.repeat(8192)
  score.staffTexts = Array.from({ length: Math.floor(MAX_PROJECT_BYTES / text.length) + 1 },
    (_, index) => ({ id: `oversized-recovery-${index}`, measureId, text }))
  const musicXmlOrigin = { path: '/fixture/two-part.mxl', fileId: '4:12:1732300624000000000' }

  vi.mocked(window.inC.autosave.read).mockResolvedValueOnce({
    score, musicXmlOrigin,
    metadata: { title: score.title, updatedAt: '2026-12-07T00:00:00Z', version: 'test' }
  })
  const { App } = await import('./App')
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: '복구본 열기' }))
  await waitFor(() => expect(playbackMockState.lastScore?.title).toBe(score.title))
  openScoreView()
  chooseScoreView('악보 보기', 'part')
  chooseScoreView('파트보 선택', 'P2')

  fireEvent.click(screen.getByRole('button', { name: '악보 정보' }))
  fireEvent.click(screen.getByRole('button', { name: '악보 제목 편집' }))
  const title = screen.getByRole('textbox', { name: '악보 제목' })
  fireEvent.change(title, { target: { value: 'Edited oversized score' } })
  fireEvent.keyDown(title, { key: 'Enter' })

  const write = vi.mocked(window.inC.autosave.write)
  await waitFor(() => expect(write.mock.lastCall?.[0].title).toBe('Edited oversized score'), { timeout: 3500 })
  const latest = write.mock.lastCall![0]
  expect(latest.project).toBeUndefined()
  expect(latest.score).toEqual({ ...score, title: 'Edited oversized score' })
  expect(latest.musicXmlOrigin).toEqual(musicXmlOrigin)
})
