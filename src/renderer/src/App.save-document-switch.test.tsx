// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { invalidRecentIndexMessage } from '../../desktop-recent-index'
import { savedScoreFileUnavailableMessage } from '../../desktop-save-status'
import { serializeMusicXml } from '../../musicxml'
import { encodeNativeProject } from '../../project/schema'
import { selectedTextSaveDraftFixture } from '../../testing/selected-text-save-draft-fixture'
import { openStudioWorkspace, playbackMockState, registerAppTestHooks } from './App.test-harness'

registerAppTestHooks()

const openDocument = async (title: string) => {
  fireEvent.click(screen.getByRole('button', { name: '프로젝트 열기' }))
  await waitFor(() => expect(playbackMockState.lastScore?.title).toBe(title))
}

const editTitle = (title: string) => {
  fireEvent.click(screen.getByRole('button', { name: '악보 제목 수정' }))
  const input = screen.getByRole('textbox', { name: '악보 제목' })
  fireEvent.change(input, { target: { value: title } })
  fireEvent.keyDown(input, { key: 'Enter' })
}

const fileStatus = () => screen.getByRole('status', { name: '편집 및 파일 상태' })

it('allows the first MusicXML save after switching documents before a Native save responds', async () => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const project = selectedTextSaveDraftFixture('staffTexts', 'change').project
  vi.mocked(window.inC.project.open)
    .mockResolvedValueOnce({ filePath: '/scores/A/same.chromatics', fileName: 'same.chromatics', contents: encodeNativeProject({ ...project, score: { ...project.score, title: 'Old score' } }) })
    .mockResolvedValueOnce({ filePath: '/scores/B/same.chromatics', fileName: 'same.chromatics', contents: encodeNativeProject({ ...project, score: { ...project.score, title: 'Current score' } }) })
  type NativeSave = NonNullable<Awaited<ReturnType<typeof window.inC.project.save>>>
  let finishOld!: (result: NativeSave) => void
  type MusicXmlSave = NonNullable<Awaited<ReturnType<typeof window.inC.musicXml.save>>>
  let finishCurrent!: (result: MusicXmlSave) => void
  const saveNative = vi.mocked(window.inC.project.save)
  const saveMusicXml = vi.mocked(window.inC.musicXml.save)
  saveNative.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve }))
  saveMusicXml.mockImplementationOnce(() => new Promise(resolve => { finishCurrent = resolve }))

  const { App } = await import('./App')
  render(<App />)
  openStudioWorkspace('파일')
  await openDocument('Old score')
  const native = screen.getByRole('button', { name: '프로젝트 저장' })
  fireEvent.click(native)
  await waitFor(() => expect(saveNative).toHaveBeenCalledOnce())
  await openDocument('Current score')
  editTitle('Edited current score')
  const xml = screen.getByRole('button', { name: 'MusicXML로 저장' })
  expect(xml).toBeEnabled()
  fireEvent.click(xml)
  await waitFor(() => expect(saveMusicXml).toHaveBeenCalledOnce())
  expect(saveMusicXml.mock.calls[0]![0].contents).toContain('Edited current score')
  await act(async () => finishOld({ filePath: '/scores/A/same.chromatics', fileName: 'same.chromatics' }))
  expect(xml).toBeDisabled()
  expect(native).toBeDisabled()
  expect(fileStatus()).toHaveTextContent('MusicXML을 저장하는 중입니다.')
  fireEvent.click(native)
  expect(saveNative).toHaveBeenCalledOnce()

  await act(async () => finishCurrent({ filePath: '/scores/B/same.musicxml', fileName: 'same.musicxml' }))
  expect(xml).toBeEnabled()
  expect(fileStatus()).toHaveTextContent('same.musicxml')
  expect(window.inC.autosave.clear).not.toHaveBeenCalled()
})

it.each([false,true])('late cleanup only rewrites recovery for a newer unsaved edit (newer edit=%s)', async newerEdit => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const project = selectedTextSaveDraftFixture('staffTexts', 'change').project
  const documents = [{ directory: 'A', title: 'Old score' }, { directory: 'B', title: 'Current score' }]
  for (const { directory, title } of documents) {
    const file = { filePath: `/scores/${directory}/same.chromatics`, fileName: 'same.chromatics' }
    vi.mocked(window.inC.project.open).mockResolvedValueOnce({
      ...file, contents: encodeNativeProject({ ...project, score: { ...project.score, title } })
    })
    vi.mocked(window.inC.project.save).mockResolvedValueOnce(file)
  }
  let finishOld!: () => void
  let finishCurrent!: () => void
  const clear = vi.mocked(window.inC.autosave.clear)
  clear.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve }))
  clear.mockImplementationOnce(() => new Promise(resolve => { finishCurrent = resolve }))

  const { App } = await import('./App')
  render(<App />)
  openStudioWorkspace('파일')
  await openDocument('Old score')
  const save = screen.getByRole('button', { name: '프로젝트 저장' })
  fireEvent.click(save)
  await waitFor(() => expect(clear).toHaveBeenCalledOnce())
  await openDocument('Current score')
  editTitle('Current saved edit')
  expect(save).toBeEnabled()
  fireEvent.click(save)
  await waitFor(() => expect(clear).toHaveBeenCalledTimes(2))
  if (newerEdit) editTitle('Newer unsaved edit')

  await act(async () => finishOld())
  const write = vi.mocked(window.inC.autosave.write)
  if (newerEdit) {
    expect(write).toHaveBeenCalledOnce()
    expect(write.mock.calls[0]![0]).toMatchObject({ score: { title: 'Newer unsaved edit' } })
  } else {
    expect(write).not.toHaveBeenCalled()
  }
  expect(save).toBeDisabled()
  await act(async () => finishCurrent())
  expect(save).toBeEnabled()
  if (newerEdit) {
    expect(fileStatus()).toHaveTextContent('저장 중 변경사항은 아직 저장되지 않았습니다.')
  } else {
    expect(write).not.toHaveBeenCalled()
    expect(fileStatus()).toHaveTextContent('same.chromatics에 저장했습니다.')
  }
})


it.each([false, true])('late success requests cleanup for only the saved document recovery (next score edited=%s)', async editNext => {
  const project = selectedTextSaveDraftFixture('staffTexts', 'change').project
  vi.mocked(window.inC.project.open)
    .mockResolvedValueOnce({ filePath: '/scores/A/same.chromatics', fileName: 'same.chromatics', contents: encodeNativeProject({ ...project, score: { ...project.score, title: 'First score' } }) })
    .mockResolvedValueOnce({ filePath: '/scores/B/same.chromatics', fileName: 'same.chromatics', contents: encodeNativeProject({ ...project, score: { ...project.score, title: 'Second score' } }) })
  type Result = NonNullable<Awaited<ReturnType<typeof window.inC.project.save>>>
  let finish!: (result: Result) => void
  const save = vi.mocked(window.inC.project.save)
  save.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const write = vi.mocked(window.inC.autosave.write)

  const { App } = await import('./App')
  render(<App />)
  await openDocument('First score')
  editTitle('Same edited score')
  await waitFor(() => expect(write).toHaveBeenCalledOnce(), { timeout: 3000 })
  const firstId = write.mock.calls[0]![0].recoveryId
  expect(firstId).toEqual(expect.any(String))
  openStudioWorkspace('파일')
  fireEvent.click(screen.getByRole('button', { name: '프로젝트 저장' }))
  await waitFor(() => expect(save).toHaveBeenCalledOnce())
  await openDocument('Second score')
  if (editNext) {
    editTitle('Same edited score')
    await waitFor(() => expect(write).toHaveBeenCalledTimes(2), { timeout: 3000 })
    expect(write.mock.calls[1]![0].recoveryId).not.toBe(firstId)
  }

  const filePath = '/scores/A/same.chromatics'
  const revision = 'committed-source'
  await act(async () => finish({ filePath, fileName: 'same.chromatics', revision }))
  expect(window.inC.autosave.clear).toHaveBeenCalledExactlyOnceWith({
    expectedRecoveryId: firstId, savedFile: { filePath, revision, format: 'native' }
  })
  expect(fileStatus()).not.toHaveTextContent('same.chromatics에 저장했습니다.')
  expect(playbackMockState.lastScore?.title).toBe(editNext ? 'Same edited score' : 'Second score')
})


it('saving the current document before its first autosave only requests its own recovery cleanup', async () => {
  const project = selectedTextSaveDraftFixture('staffTexts', 'change').project
  const filePath = '/scores/B/same.chromatics'
  vi.mocked(window.inC.project.open)
    .mockResolvedValueOnce({ filePath: '/scores/A/same.chromatics', fileName: 'same.chromatics', contents: encodeNativeProject({ ...project, score: { ...project.score, title: 'First score' } }) })
    .mockResolvedValueOnce({ filePath, fileName: 'same.chromatics', contents: encodeNativeProject({ ...project, score: { ...project.score, title: 'Second score' } }) })
  vi.mocked(window.inC.project.save).mockResolvedValue({ filePath, fileName: 'same.chromatics', revision: 'stored' })
  const write = vi.mocked(window.inC.autosave.write)

  const { App } = await import('./App')
  render(<App />)
  await openDocument('First score')
  editTitle('First unsaved edit')
  await waitFor(() => expect(write).toHaveBeenCalledOnce(), { timeout: 3000 })
  const firstDocument = write.mock.calls[0]![0].recoveryDocumentId
  expect(firstDocument).toEqual(expect.any(String))

  openStudioWorkspace('파일')
  await openDocument('Second score')
  editTitle('Second saved edit')
  fireEvent.click(screen.getByRole('button', { name: '프로젝트 저장' }))
  await waitFor(() => expect(fileStatus()).toHaveTextContent('same.chromatics에 저장했습니다.'))
  expect(write).toHaveBeenCalledOnce()
  const clear = vi.mocked(window.inC.autosave.clear)
  expect(clear).toHaveBeenCalledOnce()
  const match = clear.mock.calls[0]![0]
  expect(match).toHaveProperty('expectedRecoveryDocumentId', expect.any(String))
  expect(match).not.toHaveProperty('expectedRecoveryDocumentId', firstDocument)
})


it.each([
  { name: 'a newer Native edit', format: 'native', openNative: true, newestEdit: true, recentFailed: false },
  { name: 'a newer MusicXML edit', format: 'musicxml', openNative: false, newestEdit: true, recentFailed: false },
  { name: 'a retained Native project', format: 'musicxml', openNative: true, newestEdit: false, recentFailed: false },
  { name: 'a failed recent index update', format: 'native', openNative: true, newestEdit: true, recentFailed: true },
  { name: 'a failed recovery origin update', format: 'musicxml', openNative: false, newestEdit: true, recentFailed: false, recoveryFailed: true }
])('verifies the saved file with $name', async ({
  format, openNative, newestEdit, recentFailed, recoveryFailed
}) => {
  window.history.replaceState({}, '', '/?fixture=release-test')
  const project = selectedTextSaveDraftFixture('staffTexts', 'change').project
  const title = 'Existing document'
  project.score.title = title
  const persisted = {
    filePath: format === 'native' ? '/scores/current.chromatics' : '/scores/current.mxl',
    fileName: format === 'native' ? 'current.chromatics' : 'current.mxl',
    revision: 'saved-revision',
    ...(recentFailed ? { recent: { error: invalidRecentIndexMessage } } : {}),
    ...(recoveryFailed ? { origin: { path: '/scores/current.mxl', fileId: 'newly-written-file' } } : {})
  }
  if (openNative) {
    vi.mocked(window.inC.project.open).mockResolvedValueOnce({
      filePath: '/scores/current.chromatics', fileName: 'current.chromatics', contents: encodeNativeProject(project)
    })
  } else {
    vi.mocked(window.inC.musicXml.open).mockResolvedValueOnce({
      ...persisted, origin: undefined, contents: serializeMusicXml(project.score)
    })
  }
  let finishSave!: () => void
  const save = () => new Promise<typeof persisted>(resolve => {
    finishSave = () => resolve(persisted)
  })
  if (format === 'native') vi.mocked(window.inC.project.save).mockImplementationOnce(save)
  else vi.mocked(window.inC.musicXml.save).mockImplementationOnce(save)
  const verify = vi.mocked(window.inC.verifySavedScoreFile)
  verify.mockRejectedValueOnce(new Error(savedScoreFileUnavailableMessage))

  const { App } = await import('./App')
  render(<App />)
  openStudioWorkspace('파일')
  if (openNative) await openDocument(title)
  else {
    fireEvent.click(screen.getByRole('button', { name: 'MusicXML 가져오기' }))
    await waitFor(() => expect(playbackMockState.lastScore?.title).toBe(title))
  }
  editTitle('First edited title')
  fireEvent.click(screen.getByRole('button', { name: format === 'native' ? '프로젝트 저장' : 'MusicXML로 저장' }))
  await waitFor(() => expect(finishSave).toBeTypeOf('function'))
  if (newestEdit) editTitle('Newer title before the response')
  const write = vi.mocked(window.inC.autosave.write)
  if (recoveryFailed) write.mockRejectedValueOnce(new Error('Read-only recovery directory'))
  await act(async () => finishSave())

  if (recoveryFailed) expect(write).toHaveBeenCalledWith(expect.objectContaining({ musicXmlOrigin: persisted.origin }))

  expect(verify).toHaveBeenCalledExactlyOnceWith({
    filePath: persisted.filePath, revision: persisted.revision, ...(format === 'native' ? { format } : {})
  })
  expect(window.inC.autosave.clear).not.toHaveBeenCalled()
  expect(fileStatus()).toHaveTextContent(savedScoreFileUnavailableMessage)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent('저장하지 않은 변경')
  expect(playbackMockState.lastScore?.title).toBe(newestEdit ? 'Newer title before the response' : 'First edited title')
})
