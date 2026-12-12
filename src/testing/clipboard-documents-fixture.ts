import { createCrossbarRangeFixture } from './crossbar-range-fixture'
import { createPartialBarRestFixture } from './partial-bar-rest-fixture'

export function createClipboardDocumentsFixture() {
  const source = createCrossbarRangeFixture()
  source.title = '원본 악구'
  source.hairpins = source.hairpins!.slice(0, 1)
  const destination = structuredClone(source)
  destination.title = '대상 악구'
  destination.slurs![0].number = 3
  destination.slurs![0].engraving = { offsetY: -2 }
  destination.hairpins![0].engraving = { offsetY: 2 }
  return { source, destination }
}

export function createClipboardRestDocumentsFixture() {
  const source = createPartialBarRestFixture()
  source.title = '원본 쉼표'
  source.hairpins = [{
    id: 'shared-wedge', type: 'diminuendo', startEventId: 'source-rest',
    endEventId: 'source-rest', endAnchor: 'release', engraving: { offsetY: 2 }
  }]
  const destination = structuredClone(source)
  destination.title = '대상 쉼표'
  return { source, destination }
}
