import { expect, it } from 'vitest'
import { createMeasure, createStaff } from '../../../score-core'
import { createMultiMeasureTupletFixture } from '../../../testing/multi-measure-tuplet-fixture'
import { createEventSelection, createMeasureSelection, extendSelectionToMeasure, getSelectedEventIds } from './editor-state'

it('keeps the starting bar when changing direction, shrinking, or returning to it', () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  const bars = score.parts[0].staves[0].measures
  const start = createMeasureSelection(score, 'source-b')
  const backwards = extendSelectionToMeasure(score, start, 'source-a')!
  expect(backwards).toMatchObject({
    type: 'range', anchorEventId: 'b-space', focusEventId: 'inner-0', address: { measureId: 'source-b' }
  })
  const forwards = extendSelectionToMeasure(score, backwards, 'target-b')!
  expect(forwards).toMatchObject({
    type: 'range', anchorEventId: 'tie-to', address: { measureId: 'source-b' }
  })
  const shrunk = extendSelectionToMeasure(score, forwards, 'target-a')!
  expect(getSelectedEventIds(shrunk)).toEqual(bars.slice(1, 3).flatMap(bar => bar.voices[0].events.map(event => event.id)))
  expect(extendSelectionToMeasure(score, shrunk, 'source-b')).toEqual(start)
})

it('follows the selected voice and rejects gaps and other staves', () => {
  const score = createMultiMeasureTupletFixture({ nested: true })
  const part = score.parts[0]
  const [first, second] = part.staves[0].measures
  part.staves.push(createStaff({ id: 'other-staff', measures: [createMeasure({ id: 'other-bar' })] }))
  const anchor = createEventSelection(score, 'peer-source-a')
  const peers = extendSelectionToMeasure(score, anchor, 'target-a')!
  expect(getSelectedEventIds(peers)).toEqual(['peer-source-a', 'peer-source-b', 'peer-target-a'])
  expect(extendSelectionToMeasure(score, peers, 'source-a')).toEqual({
    type: 'measure', measureId: first.id, address: anchor.address
  })
  expect(extendSelectionToMeasure(score, peers, 'other-bar')).toBeUndefined()
  second.voices.pop()
  expect(extendSelectionToMeasure(score, anchor, 'target-a')).toBeUndefined()
  expect(extendSelectionToMeasure(score, anchor, 'source-b')).toBeUndefined()
})
