import { expect, it } from 'vitest'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../../../project/schema'
import { TICKS_PER_QUARTER as T, applyScoreCommand } from '../../../score-core'
import {
  createClipboardDocumentsFixture, createClipboardRestDocumentsFixture
} from '../../../testing/clipboard-documents-fixture'
import {
  buildCompleteMeasureCutResult, buildRangeClipboard, buildRangePasteResult,
  captureCutClipboard, createEventSelection, createRangeSelection
} from './editor-state'

it('preserves a note-anchored destination hairpin across documents during ordinary single-note paste', () => {
  const { source, destination } = createClipboardRestDocumentsFixture()
  source.hairpins = [{
    id: 'short-wedge', type: 'crescendo', startEventId: 'source-start',
    endEventId: 'source-start', endAnchor: 'release'
  }]
  destination.hairpins = [{ ...source.hairpins[0], engraving: { height: 2 } }]
  const clipboard = buildRangeClipboard(source, createEventSelection(source, 'source-start'))!
  let id = 0
  const result = buildRangePasteResult(destination, createEventSelection(destination, 'source-start'),
    clipboard, () => 'pasted-' + ++id, { acrossDocuments: true })
  expect(result).toMatchObject({ addedHairpinCount: 1, reconnectedHairpinCount: 1 })
  const pasted = applyScoreCommand(destination, result.command!)
  expect(pasted.score.hairpins).toContainEqual({
    ...destination.hairpins[0], startEventId: 'pasted-1', endEventId: 'pasted-1'
  })
  expect(applyScoreCommand(pasted.score, pasted.undo).score).toEqual(destination)
})

it('blocks a destination ending outside the range even when the pasted phrase came from another file', () => {
  const { source, destination } = createClipboardDocumentsFixture()
  destination.hairpins![0].endTime!.tick = 4 * T
  const copy = createRangeSelection(source, 'inner-0', 'b-4')!
  const target = createRangeSelection(destination, 'inner-0', 'b-4')!
  const clipboard = buildRangeClipboard(source, copy)!
  expect(buildRangePasteResult(destination, target, clipboard, () => 'unused', { acrossDocuments: true }))
    .toEqual({ blockedBySpanAnchor: true })
})

it('moves a cut phrase into a second score with matching IDs and leaves each edit independently undoable', () => {
  const { source, destination } = createClipboardDocumentsFixture()
  const originalText = encodeNativeProject(createNativeProject(destination))
  const selection = createRangeSelection(source, 'inner-0', 'b-4')!
  const clipboard = captureCutClipboard(source, buildRangeClipboard(source, selection)!)
  const cut = applyScoreCommand(source, buildCompleteMeasureCutResult(source, selection, clipboard).command!)
  expect(cut.score.hairpins).toEqual([])
  expect(cut.score.slurs).toEqual([])
  expect(applyScoreCommand(cut.score, cut.undo).score).toEqual(source)

  let id = 0
  const target = createRangeSelection(destination, 'inner-0', 'b-4')!
  const result = buildRangePasteResult(destination, target, clipboard, () => 'moved-' + ++id, { acrossDocuments: true })
  expect(result).toMatchObject({ reconnectedHairpinCount: 1, reconnectedSlurCount: 1 })
  const moved = applyScoreCommand(destination, result.command!)
  expect(encodeNativeProject(createNativeProject(destination))).toBe(originalText)
  expect(decodeNativeProject(encodeNativeProject(createNativeProject(moved.score))).score).toEqual(moved.score)
  expect(applyScoreCommand(moved.score, moved.undo).score).toEqual(destination)
})
