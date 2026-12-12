import { Tuplet, type StaveNote } from 'vexflow'
import type { TupletGroup } from '../../../score-core'

export function createNotationTuplet(notes: StaveNote[], options: ConstructorParameters<typeof Tuplet>[1]): Tuplet {
  // The renderer already resolves clef and voice rest positions. VexFlow's
  // constructor aligns every default-line rest to the adjacent pitched note,
  // even when there is no beam over the rest. Keep our existing staff/voice
  // placement while retaining the normal tuplet attachment and rhythm.
  const rests = notes.filter(note => note.isRest()).map(note => ({
    note, lines: note.getKeyProps().map(key => key.line)
  }))
  const tuplet = new Tuplet(notes, options)
  for (const { note, lines } of rests) lines.forEach((line, index) => {
    if (note.getKeyProps()[index]!.line !== line) note.setKeyLine(index, line)
  })
  return tuplet
}

export function fullyCoveredTupletOffset(group: TupletGroup, groups: readonly TupletGroup[]): number {
  const childEvents = new Set(groups.filter(child => child.parentId === group.id).flatMap(child => child.eventIds))
  // VexFlow detects nesting by the difference between the lowest and highest
  // stack depths in the outer group. A group fully covered by children has a
  // constant stack depth, so its outer bracket needs the offset explicitly.
  return childEvents.size && group.eventIds.every(id => childEvents.has(id))
    ? -Tuplet.NESTING_OFFSET : 0
}
