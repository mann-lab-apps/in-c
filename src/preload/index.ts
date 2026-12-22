import { contextBridge, ipcRenderer } from 'electron'
import { studioDisplayName } from '../desktop-identity'
import type { SavedScoreFileVersion } from '../desktop-save-status'
import type { NativeProject } from '../project/schema'
import type { NativeBackupEntry } from '../project/backups'
import type { PngExportInput, PngExportResult } from '../image-export/png'
import type { AutosaveClearRequest, MusicXmlOrigin, RecoveryOwnership } from '../main/autosave-files'
import type { RecentFileInput, RecentIndexRepair, RecentSaveReceipt } from '../main/recent-files'
export type { MusicXmlOrigin }

const openMusicXmlChannel = 'musicxml:open'
const saveMusicXmlChannel = 'musicxml:save'
const exportMusicXmlChannel = 'musicxml:export'
const savePdfChannel = 'pdf:save'
const saveMidiChannel = 'midi:save'
const readAutosaveChannel = 'autosave:read'
const writeAutosaveChannel = 'autosave:write'
const clearAutosaveChannel = 'autosave:clear'
const listRecentMusicXmlChannel = 'recent-musicxml:list'
const addRecentMusicXmlChannel = 'recent-musicxml:add'
const openRecentMusicXmlChannel = 'recent-musicxml:open'
const removeRecentMusicXmlChannel = 'recent-musicxml:remove'
const repairRecentMusicXmlChannel = 'recent-musicxml:repair'
const getConcertPostersChannel = 'promotions:get-concert-posters'

interface RecentMusicXmlFile {
  filePath: string
  fileName: string
  openedAt: string
  format?: 'native'
}

export interface ScoreFile {
  filePath: string
  fileName: string
  revision?: string
}

export type SavedScoreFile = ScoreFile & { recent?: RecentSaveReceipt }
type OpenScoreFile = ScoreFile & { contents: string }
type SaveScoreFileInput = { filePath?: string; expectedRevision?: string; suggestedName: string; contents: string }
type MusicXmlFile = ScoreFile & { origin?: MusicXmlOrigin }

const api = {
  appName: studioDisplayName,
  verifySavedScoreFile: (file: SavedScoreFileVersion) =>
    ipcRenderer.invoke('score-file:verify-save', file) as Promise<void>,
  png: {
    save: (input: PngExportInput) => ipcRenderer.invoke('png:save', input) as Promise<PngExportResult | null>
  },
  project: {
    listBackups: () => ipcRenderer.invoke('project:list-backups') as Promise<NativeBackupEntry[]>,
    readBackup: (id: string) => ipcRenderer.invoke('project:read-backup', id) as Promise<{ contents: string }>,
    open: () => ipcRenderer.invoke('project:open') as Promise<OpenScoreFile | null>,
    save: (input: SaveScoreFileInput & { revisionPath?: string }) => ipcRenderer.invoke('project:save', input) as Promise<SavedScoreFile | null>
  },
  versions: {
    node: process.versions.node,
    chrome: process.versions.chrome,
    electron: process.versions.electron
  },
  musicXml: {
    exportCopy: (input: { filePath?: string; suggestedName: string; contents: string; protectedOrigin?: MusicXmlOrigin }) =>
      ipcRenderer.invoke(exportMusicXmlChannel, input) as Promise<{
        filePath: string
        fileName: string
      } | null>,
    open: () => ipcRenderer.invoke(openMusicXmlChannel) as Promise<(MusicXmlFile & { contents: string }) | null>,
    save: (input: SaveScoreFileInput & { protectedOrigin?: MusicXmlOrigin }) =>
      ipcRenderer.invoke(saveMusicXmlChannel, input) as Promise<(SavedScoreFile & MusicXmlFile) | null>
  },
  pdf: {
    save: (input: { filePath?: string; suggestedName: string }) =>
      ipcRenderer.invoke(savePdfChannel, input) as Promise<{
        filePath?: string
        fileName: string
      } | null>
  },
  midi: {
    save: (input: {
      filePath?: string
      suggestedName: string
      contents: number[]
    }) =>
      ipcRenderer.invoke(saveMidiChannel, input) as Promise<{
        filePath?: string
        fileName: string
      } | null>
  },
  autosave: {
    read: () =>
      ipcRenderer.invoke(readAutosaveChannel) as Promise<{
        score: unknown
        project?: NativeProject
        musicXmlOrigin?: MusicXmlOrigin
        metadata: {
          title: string
          updatedAt: string
          version: string
        }
      } & Partial<RecoveryOwnership> | null>,
    write: (input: {
      score: unknown; title: string; project?: NativeProject; allowScoreOnlyFallback?: boolean
      musicXmlOrigin?: MusicXmlOrigin
    } & Partial<RecoveryOwnership>) =>
      ipcRenderer.invoke(writeAutosaveChannel, input) as Promise<{
        title: string
        updatedAt: string
        version: string
      }>,
    clear: (input?: AutosaveClearRequest) => ipcRenderer.invoke(clearAutosaveChannel, input) as Promise<void>
  },
  recentMusicXml: {
    list: () =>
      ipcRenderer.invoke(listRecentMusicXmlChannel) as Promise<
        RecentMusicXmlFile[]
      >,
    repair: () => ipcRenderer.invoke(repairRecentMusicXmlChannel) as Promise<RecentIndexRepair>,
    add: (input: RecentFileInput) =>
      ipcRenderer.invoke(
        addRecentMusicXmlChannel,
        input
      ) as Promise<RecentMusicXmlFile[]>,
    open: (input: { filePath: string }) =>
      ipcRenderer.invoke(openRecentMusicXmlChannel, input) as Promise<OpenScoreFile & { origin?: MusicXmlOrigin }>,
    remove: (input: { filePath: string }) =>
      ipcRenderer.invoke(
        removeRecentMusicXmlChannel,
        input
      ) as Promise<RecentMusicXmlFile[]>
  },
  promotions: {
    getConcertPosters: () =>
      ipcRenderer.invoke(getConcertPostersChannel) as Promise<unknown>
  }
}

contextBridge.exposeInMainWorld('inC', api)

export type InCApi = typeof api
