import { describe, expect, it } from 'vitest'

import {
  TICKS_PER_QUARTER,
  applyScoreCommand,
  createDuration,
  createFullMeasureRest,
  createMeasure,
  createNote,
  createPart,
  createRest,
  createScore,
  createStaff,
  createTimePosition,
  createVoice,
  pitchToMidi,
  resolveNotePitch,
  validateMeasureRhythm,
  type PitchStep,
  type Score,
  type VoiceEvent
} from '../../../score-core'
import { demoScore } from '../notation/demo-score'
import {
  buildDeleteCommand,
  buildDotCommand,
  buildDurationCommand,
  buildFilteredDeleteCommand,
  buildFilteredDeleteResult,
  buildFilteredRangeCopyResult,
  buildFilteredRangePasteCommand,
  buildNoteEntryCommand,
  buildRangeClipboard,
  buildRangePasteCommand,
  buildRangeRestCommand,
  buildRangeRestResult,
  buildRestEntryCommand,
  buildTupletGroupCommand,
  buildTupletGroupCommandResult,
  createEventSelection,
  createRangeSelection,
  getAdjacentEventId,
  getFilteredSelectedEventIds,
  getSelectedEventIds,
  locateEvent,
  locateMeasure
} from './editor-state'

describe('editor state', () => {
  it.each([
    { operation: 'R conversion', preserve: true },
    { operation: 'notes-filtered delete', preserve: false },
    { operation: 'plain delete', preserve: false }
  ] as const)('handles marked notes during range $operation', ({ operation, preserve }) => {
    const quarter = TICKS_PER_QUARTER
    const voice = createVoice({ id: 'voice-1', events: [
      createNote({ id: 'first', pitch: { step: 'F', octave: 4 }, fermata: true, breathMark: 'breath' }),
      createNote({ id: 'second', position: createTimePosition(quarter),
        pitch: { step: 'G', octave: 4 }, breathMark: 'caesura' }),
      createNote({ id: 'outside', position: createTimePosition(2 * quarter),
        pitch: { step: 'C', octave: 5 }, duration: createDuration('half') })
    ] })
    const peer = createVoice({ id: 'voice-2', events: [
      createNote({ id: 'peer-note', pitch: { step: 'A', octave: 3 }, duration: createDuration('half') }),
      createRest({ id: 'peer-rest', position: createTimePosition(2 * quarter),
        duration: createDuration('half'), breathMark: 'caesura' })
    ] })
    const measure = createMeasure({ voices: [voice, peer] })
    const score = createScore({ parts: [createPart({ staves: [createStaff({ measures: [measure] })] })] })
    score.hairpins = [{ id: 'peer-hairpin', type: 'crescendo', startEventId: 'peer-note', endEventId: 'peer-rest' }]
    const selection = createRangeSelection(score, 'first', 'second')!
    const snapshot = structuredClone(score)
    const command = preserve
      ? buildRangeRestCommand(score, selection)
      : operation === 'notes-filtered delete'
        ? buildFilteredDeleteCommand(score, selection, { eventTypes: 'notes' })
        : buildDeleteCommand(score, selection)
    const edit = applyScoreCommand(score, command!)
    const edited = edit.score.parts[0].staves[0].measures[0]
    const replaced = edited.voices[0].events.filter(event => event.position.tick < 2 * quarter)

    expect(replaced.every(event => event.type === 'rest')).toBe(true)
    if (preserve) {
      expect(replaced).toMatchObject(voice.events.slice(0, 2).map(({ id, position, duration, fermata, breathMark }) => ({
        type: 'rest', id, position, duration, fermata, breathMark
      })))
    } else {
      expect(replaced.every(event => !event.fermata && !event.breathMark)).toBe(true)
    }
    expect(edited.voices[0].events.at(-1)).toEqual(voice.events.at(-1))
    expect(edited.voices[1]).toEqual(peer)
    expect(edit.score.hairpins).toEqual(score.hairpins)
    expect(validateMeasureRhythm(edited).isExact).toBe(true)
    const undo = applyScoreCommand(edit.score, edit.undo)
    expect(undo.score).toEqual(snapshot)
    expect(applyScoreCommand(undo.score, undo.undo).score).toEqual(edit.score)
  })

  it.each([
    { operation: 'single delete', range: false, convert: false, fifths: 0, alter: 1, midi: 66 },
    { operation: 'single rest conversion', range: false, convert: true, fifths: 1, alter: 0, midi: 65 },
    { operation: 'range delete', range: true, convert: false, fifths: 0, alter: 1, midi: 66 },
    { operation: 'range rest conversion', range: true, convert: true, fifths: 1, alter: 0, midi: 65 }
  ] as const)('preserves unselected notes and graces after $operation', ({ range, convert, fifths, alter, midi }) => {
    const quarter = createDuration('quarter')
    const f = { step: 'F', octave: 4 } as const
    const events = [
      createNote({ id: 'source', pitch: { ...f, alter }, duration: quarter }),
      createNote({ id: 'middle', position: createTimePosition(TICKS_PER_QUARTER), pitch: { step: 'G', octave: 4 }, duration: quarter }),
      createNote({ id: 'tail', position: createTimePosition(2 * TICKS_PER_QUARTER),
        pitch: { step: 'A', octave: 4 }, pitches: [{ step: 'A', octave: 4 }, f],
        graceNotes: [{ pitch: f, slash: true }], duration: createDuration('half') })
    ]
    const measure = createMeasure({ keySignature: { fifths }, voices: [createVoice({ events })] })
    const score = createScore({ parts: [createPart({ staves: [createStaff({ measures: [measure] })] })] })
    const selection = range ? createRangeSelection(score, 'source', 'middle')! : createEventSelection(score, 'source')!
    const command = !convert ? buildDeleteCommand(score, selection) : range
      ? buildRangeRestCommand(score, selection) : buildRestEntryCommand(score, selection, quarter, () => 'rest')
    const { score: edited, undo } = applyScoreCommand(score, command!)
    const bar = edited.parts[0].staves[0].measures[0]
    const voice = bar.voices[0]
    const tail = voice.events.find(event => event.id === 'tail')
    expect(tail?.type).toBe('note')
    if (tail?.type !== 'note') throw new Error('Missing unselected chord')
    const resolved = (pitch: NonNullable<typeof tail.pitches>[number]) => pitchToMidi(resolveNotePitch(bar, voice, { ...tail, pitch }))
    expect(tail.position).toEqual(events[2].position)
    expect(tail.pitches?.map(resolved)).toEqual([69, midi])
    expect(tail.graceNotes?.map(grace => resolved(grace.pitch))).toEqual([midi])
    expect(tail.pitch.alter).toBeUndefined()
    expect(validateMeasureRhythm(bar).isExact).toBe(true)
    const restored = applyScoreCommand(edited, undo)
    expect(restored.score).toEqual(score)
    expect(applyScoreCommand(restored.score, restored.undo).score).toEqual(edited)
  })

  it.each(['rest', 'delete', 'notes-only delete'] as const)(
    'keeps a neighboring tremolo when a complete pair is selected for %s', operation => {
      const quarter = TICKS_PER_QUARTER
      const events = (['D', 'G', 'E', 'A'] as const).map((step, index) =>
        createNote({ id: step, position: createTimePosition(index * quarter), pitch: { step, octave: 4 } }))
      const first = { startEventId: 'D', endEventId: 'G', marks: 2 as const }
      const second = { startEventId: 'E', endEventId: 'A', marks: 3 as const }
      const voice = { ...createVoice({ events }), tremoloPairs: [first, second] }
      const measure = createMeasure({ voices: [voice] })
      const score = createScore({ parts: [createPart({ staves: [createStaff({ measures: [measure] })] })] })
      const plan = (selection: ReturnType<typeof createRangeSelection>) => {
        if (!selection) throw new Error('Expected a range')
        return operation === 'rest' ? buildRangeRestResult(score, selection)
          : buildFilteredDeleteResult(score, selection, { eventTypes: operation === 'delete' ? 'notes-and-rests' : 'notes' })
      }
      expect(plan(createRangeSelection(score, 'D', 'E'))).toEqual({ blockedByOpenTremolo: true })
      const { command } = plan(createRangeSelection(score, 'G', 'D'))
      const changed = applyScoreCommand(score, command!)
      const bar = changed.score.parts[0].staves[0].measures[0]
      const edited = bar.voices[0]
      expect(edited.tremoloPairs).toEqual([second])
      expect(edited.events.slice(-2)).toEqual(events.slice(-2))
      const rests = edited.events.filter(event => event.type === 'rest')
      expect(rests.map(event => event.duration.value)).toEqual(operation === 'delete' ? ['half'] : ['quarter', 'quarter'])
      expect(validateMeasureRhythm(bar).isExact).toBe(true)
      const restored = applyScoreCommand(changed.score, changed.undo)
      expect(restored.score).toEqual(score)
      expect(applyScoreCommand(restored.score, restored.undo).score).toEqual(changed.score)
    }
  )

  it.each(['room to expand', 'no room to expand'] as const)(
    'keeps both alternating tremolo endpoints through triplet application and removal with %s', tail => {
      const quarter = TICKS_PER_QUARTER
      const lead = createNote({ id: 'tuplet-pair-lead', pitch: { step: 'E', octave: 4 } })
      const first = createNote({ id: 'tuplet-pair-first', position: createTimePosition(quarter), pitch: { step: 'D', octave: 4 } })
      const second = createNote({ id: 'tuplet-pair-second', position: createTimePosition(2 * quarter), pitch: { step: 'F', octave: 4 } })
      const rest = { id: 'tuplet-pair-tail', position: createTimePosition(3 * quarter) }
      const after = tail === 'room to expand' ? createRest(rest) : createNote({ ...rest, pitch: { step: 'G', octave: 4 } })
      const pair = { startEventId: first.id, endEventId: second.id, marks: 2 as const }
      const voice = { ...createVoice({ events: [lead, first, second, after] }), tremoloPairs: [pair] }
      const measure = createMeasure({ voices: [voice] })
      const score = createScore({ parts: [createPart({ staves: [createStaff({ measures: [measure] })] })] })
      let next = 0
      const allocate = () => 'whole-tremolo-tuplet-' + ++next
      expect(buildTupletGroupCommandResult(score, createEventSelection(score, lead.id)!, allocate)).toEqual({
        blockedByTremoloPair: true
      })
      const apply = buildTupletGroupCommand(score, createEventSelection(score, first.id)!, allocate)
      expect(apply).toBeDefined()
      const grouped = applyScoreCommand(score, apply!)
      const groupedVoice = grouped.score.parts[0].staves[0].measures[0].voices[0]
      expect(groupedVoice.tremoloPairs).toEqual([pair])
      expect(groupedVoice.tuplets?.[0].eventIds.slice(0, 2)).toEqual([first.id, second.id])
      expect(groupedVoice.events[2].position.tick).toBe(quarter + 2 * quarter / 3)

      const remove = buildTupletGroupCommand(grouped.score, createEventSelection(grouped.score, second.id)!, allocate)
      expect(remove).toBeDefined()
      const ungrouped = applyScoreCommand(grouped.score, remove!)
      const result = ungrouped.score.parts[0].staves[0].measures[0]
      expect(result.voices[0].tremoloPairs).toEqual([pair])
      expect(result.voices[0].tuplets ?? []).toEqual([])
      expect(result.voices[0].events.slice(0, 3)).toEqual([lead, first, second])
      if (after.type === 'note') expect(result.voices[0].events.at(-1)).toEqual(after)
      expect(validateMeasureRhythm(result).isExact).toBe(true)
      const undone = applyScoreCommand(ungrouped.score, ungrouped.undo)
      expect(undone.score).toEqual(grouped.score)
      expect(applyScoreCommand(undone.score, undone.undo).score).toEqual(ungrouped.score)
    }
  )

  it('locates selected events and measures', () => {
    expect(locateEvent(demoScore, 'note-g4')).toMatchObject({
      eventIndex: 0,
      measureNumber: 2,
      address: {
        measureId: 'measure-2',
        voiceId: 'voice-1'
      }
    })
    expect(locateMeasure(demoScore, 'measure-2')).toMatchObject({
      measureNumber: 2,
      events: [
        { id: 'note-g4' },
        { id: 'note-a4' },
        { id: 'note-b4' },
        { id: 'note-c5' },
        { id: 'rest-half' }
      ]
    })
  })

  it('score-addressing.locates duplicate event ids by explicit voice address', () => {
    const score = scoreWithDuplicateEventIds()
    const celloAddress = {
      partId: 'cello',
      staffId: 'cello-staff',
      measureId: 'measure-1',
      voiceId: 'voice-1'
    }

    expect(locateEvent(score, 'shared')?.address.partId).toBe('violin')
    expect(locateEvent(score, 'shared', celloAddress)).toMatchObject({
      address: celloAddress,
      event: {
        id: 'shared',
        type: 'note',
        pitch: {
          step: 'G'
        }
      }
    })
  })

  it('score-addressing.selects duplicate event ids by same-staff voice address', () => {
    const score = scoreWithSameStaffDuplicateEventIds()
    const voiceTwoAddress = {
      partId: 'part-1',
      staffId: 'staff-1',
      measureId: 'measure-1',
      voiceId: 'voice-2'
    }

    expect(createEventSelection(score, 'shared-note', voiceTwoAddress)).toEqual({
      type: 'event',
      eventId: 'shared-note',
      address: voiceTwoAddress
    })
    expect(
      locateEvent(score, 'shared-note', voiceTwoAddress)?.event
    ).toMatchObject({
      id: 'shared-note',
      pitch: {
        step: 'G'
      }
    })
  })

  it('score-addressing.keeps duration edits scoped to the addressed voice', () => {
    const score = scoreWithDuplicateEventIds()
    const celloAddress = {
      partId: 'cello',
      staffId: 'cello-staff',
      measureId: 'measure-1',
      voiceId: 'voice-1'
    }
    const command = buildDurationCommand(
      score,
      {
        type: 'event',
        eventId: 'shared',
        address: celloAddress
      },
      createDuration('eighth'),
      () => 'released-rest'
    )
    const result = applyScoreCommand(score, command!)

    expect(
      locateEvent(result.score, 'shared', celloAddress)?.event.duration.value
    ).toBe('eighth')
    expect(
      locateEvent(result.score, 'shared', {
        partId: 'violin',
        staffId: 'violin-staff',
        measureId: 'measure-1',
        voiceId: 'voice-1'
      })?.event.duration.value
    ).toBe('quarter')
  })

  it('score-addressing.moves adjacent selection inside the active voice address', () => {
    const score = scoreWithDuplicateEventIds()
    const violinSelection = createEventSelection(score, 'shared')
    const celloAddress = {
      partId: 'cello',
      staffId: 'cello-staff',
      measureId: 'measure-1',
      voiceId: 'voice-1'
    }

    expect(violinSelection).toMatchObject({
      type: 'event',
      address: {
        partId: 'violin',
        staffId: 'violin-staff',
        voiceId: 'voice-1'
      }
    })
    expect(getAdjacentEventId(score, 'shared', 1, violinSelection.address)).toBe(
      'violin-next'
    )
    expect(getAdjacentEventId(score, 'shared', 1, celloAddress)).toBe('cello-next')
  })

  it('creates an ordered event range selection in one voice', () => {
    const selection = createRangeSelection(demoScore, 'note-g4', 'note-c5')

    expect(selection).toMatchObject({
      type: 'range',
      anchorEventId: 'note-g4',
      focusEventId: 'note-c5',
      eventIds: ['note-g4', 'note-a4', 'note-b4', 'note-c5'],
      address: {
        partId: 'piano',
        staffId: 'piano-staff',
        voiceId: 'voice-1'
      }
    })
    expect(getSelectedEventIds(selection!)).toEqual([
      'note-g4',
      'note-a4',
      'note-b4',
      'note-c5'
    ])
  })

  it('selection-filter.filters note and rest ids inside the addressed voice only', () => {
    const score = scoreWithSameStaffVoiceDuplicateRestIds()
    const voiceTwoAddress = {
      partId: 'part-1',
      staffId: 'staff-1',
      measureId: 'measure-1',
      voiceId: 'voice-2'
    }
    const selection = createRangeSelection(
      score,
      'shared-note',
      'shared-rest',
      voiceTwoAddress
    )

    expect(selection).toMatchObject({
      type: 'range',
      eventIds: ['shared-note', 'shared-rest'],
      address: voiceTwoAddress
    })
    expect(getFilteredSelectedEventIds(score, selection!, { eventTypes: 'notes' })).toEqual([
      'shared-note'
    ])
    expect(getFilteredSelectedEventIds(score, selection!, { eventTypes: 'rests' })).toEqual([
      'shared-rest'
    ])
    expect(
      getFilteredSelectedEventIds(score, selection!, { eventTypes: 'notes-and-rests' })
    ).toEqual(['shared-note', 'shared-rest'])
    expect(
      locateEvent(score, 'shared-note', voiceTwoAddress)?.event
    ).toMatchObject({
      type: 'note',
      pitch: {
        step: 'G'
      }
    })
  })

  it('selection-filter.note-only-delete converts only notes in the addressed voice range', () => {
    const score = scoreWithSameStaffVoiceDuplicateRestIds()
    const voiceTwoAddress = {
      partId: 'part-1',
      staffId: 'staff-1',
      measureId: 'measure-1',
      voiceId: 'voice-2'
    }
    const selection = createRangeSelection(
      score,
      'shared-note',
      'shared-rest',
      voiceTwoAddress
    )
    const command = buildFilteredDeleteCommand(score, selection!, {
      eventTypes: 'notes'
    })
    const result = applyScoreCommand(score, command!)
    const measure = result.score.parts[0].staves[0].measures[0]
    const voiceOne = measure.voices.find((voice) => voice.id === 'voice-1')
    const voiceTwo = measure.voices.find((voice) => voice.id === 'voice-2')

    expect(command).toMatchObject({
      type: 'voice-events.replace',
      target: voiceTwoAddress,
      editedEventId: 'shared-note'
    })
    expect(voiceOne?.events.map((event) => event.id)).toEqual([
      'shared-note',
      'shared-rest',
      'v1-rest'
    ])
    expect(voiceTwo?.events).toMatchObject([
      {
        id: 'shared-note',
        type: 'rest',
        position: { tick: 0 },
        duration: { value: 'quarter' }
      },
      {
        id: 'shared-rest',
        type: 'rest',
        position: { tick: TICKS_PER_QUARTER },
        duration: { value: 'quarter' }
      },
      {
        id: 'v2-rest',
        type: 'rest',
        position: { tick: TICKS_PER_QUARTER * 2 }
      }
    ])
    expect(validateMeasureRhythm(measure).isExact).toBe(true)
  })

  it('selection-filter.rest-only-delete rejects a note-only range and leaves other voices untouched', () => {
    const score = scoreWithSameStaffVoices()
    const voiceTwoAddress = {
      partId: 'part-1',
      staffId: 'staff-1',
      measureId: 'measure-1',
      voiceId: 'voice-2'
    }
    const selection = createRangeSelection(
      score,
      'v2-note-1',
      'v2-note-2',
      voiceTwoAddress
    )

    expect(buildFilteredDeleteResult(score, selection!, { eventTypes: 'rests' }))
      .toEqual({ deleteBlockedBy: 'filter-mismatch' })
  })

  it('distinguishes separated rests, an unchanged rest, and a successful merge after filtering', () => {
    const quarter = createDuration('quarter')
    const createScoreWithRestPositions = (positions: number[]) => {
      const events = [0, 1, 2, 3].map(index => {
        const event = { id: `event-${index}`, position: createTimePosition(index * TICKS_PER_QUARTER), duration: quarter }
        return positions.includes(index) ? createRest(event) : createNote({ ...event, pitch: { step: 'C', octave: 4 } })
      })
      const measure = createMeasure({ voices: [createVoice({ events })] })
      return createScore({ parts: [createPart({ staves: [createStaff({ measures: [measure] })] })] })
    }
    const filter = { eventTypes: 'rests' } as const
    const separated = createScoreWithRestPositions([0, 2])
    const separatedSelection = createRangeSelection(separated, 'event-0', 'event-2')!
    expect(buildFilteredDeleteResult(separated, separatedSelection, filter))
      .toEqual({ deleteBlockedBy: 'noncontiguous-range' })
    const isolatedSelection = createRangeSelection(separated, 'event-0', 'event-1')!
    expect(buildFilteredDeleteResult(separated, isolatedSelection, filter))
      .toEqual({ deleteBlockedBy: 'unchanged-rest' })

    const adjacent = createScoreWithRestPositions([1, 2])
    const adjacentSelection = createRangeSelection(adjacent, 'event-0', 'event-2')!
    const result = buildFilteredDeleteResult(adjacent, adjacentSelection, filter)
    expect(result.filteredEventCount).toBe(2)
    expect(result.command).toBeDefined()
    const applied = applyScoreCommand(adjacent, result.command!)
    const events = applied.score.parts[0].staves[0].measures[0].voices[0].events
    expect(events.map(event => [event.type, event.duration.value]))
      .toEqual([['note', 'quarter'], ['rest', 'half'], ['note', 'quarter']])
    expect(applyScoreCommand(applied.score, applied.undo).score).toEqual(adjacent)
  })

  it('keeps range selection ordered when extending backward', () => {
    expect(createRangeSelection(demoScore, 'note-c5', 'note-g4')).toMatchObject({
      type: 'range',
      anchorEventId: 'note-c5',
      focusEventId: 'note-g4',
      eventIds: ['note-g4', 'note-a4', 'note-b4', 'note-c5'],
      address: {
        partId: 'piano',
        staffId: 'piano-staff',
        voiceId: 'voice-1'
      }
    })
  })

  it('collapses a one-event range back to an event selection', () => {
    expect(createRangeSelection(demoScore, 'note-g4', 'note-g4')).toMatchObject({
      type: 'event',
      eventId: 'note-g4',
      address: {
        partId: 'piano',
        staffId: 'piano-staff',
        voiceId: 'voice-1'
      }
    })
  })

  it('replaces a selected rest with a keyboard-entered note', () => {
    const command = buildNoteEntryCommand(
      demoScore,
      { type: 'event', eventId: 'rest-half' },
      'A',
      createDuration('quarter'),
      () => 'unused'
    )

    expect(command).toMatchObject({
      type: 'voice-events.replace',
      editedEventId: 'rest-half',
      events: expect.arrayContaining([
        expect.objectContaining({
          type: 'note',
          id: 'rest-half',
          pitch: {
            step: 'A',
            octave: 4
          },
          duration: {
            value: 'quarter',
            dots: 0
          }
        })
      ])
    })
  })

  it('[note-input.convert-selected-note-to-rest] converts a selected note to a rest without moving or resizing it', () => {
    const original = readEvent(demoScore, 'note-g4')
    const restCommand = buildRestEntryCommand(
      demoScore,
      { type: 'event', eventId: 'note-g4' },
      original!.duration,
      () => 'unused'
    )
    const restResult = applyScoreCommand(demoScore, restCommand!)

    expect(readEvent(restResult.score, 'note-g4')).toMatchObject({
      type: 'rest',
      position: original!.position,
      duration: original!.duration
    })
    expect(
      restResult.score.parts[0].staves.flatMap((staff) => staff.measures)
        .every((measure) => validateMeasureRhythm(measure).isExact)
    ).toBe(true)
  })

  it('note-input.edit-selected-event-in-inspector changes duration and converts a selected note to a same-position rest', () => {
    const original = readEvent(demoScore, 'note-g4')
    const durationCommand = buildDurationCommand(
      demoScore,
      { type: 'event', eventId: 'note-g4' },
      createDuration('16th'),
      () => 'split-rest'
    )
    const durationResult = applyScoreCommand(demoScore, durationCommand!)
    const restCommand = buildRestEntryCommand(
      durationResult.score,
      { type: 'event', eventId: 'note-g4' },
      createDuration('16th'),
      () => 'unused'
    )
    const restResult = applyScoreCommand(durationResult.score, restCommand!)

    expect(readEvent(restResult.score, 'note-g4')).toMatchObject({
      type: 'rest',
      position: original!.position,
      duration: {
        value: '16th'
      }
    })
    expect(readEvent(restResult.score, 'split-rest')).toMatchObject({
      type: 'rest',
      position: {
        tick: TICKS_PER_QUARTER / 4
      }
    })
    expect(
      restResult.score.parts[0].staves.flatMap((staff) => staff.measures)
        .every((measure) => validateMeasureRhythm(measure).isExact)
    ).toBe(true)
  })

  it('turns a full-measure rest into an ordinary duration and fills the remainder', () => {
    const score = createScore()
    const command = buildDurationCommand(
      score,
      {
        type: 'event',
        eventId: 'measure-1-full-measure-rest'
      },
      createDuration('quarter'),
      () => 'remaining-rest'
    )
    const result = applyScoreCommand(score, command!)
    const measure = result.score.parts[0].staves[0].measures[0]

    expect(measure.voices[0].events).toMatchObject([
      {
        id: 'measure-1-full-measure-rest',
        type: 'rest',
        fullMeasure: undefined,
        duration: {
          value: 'quarter'
        }
      },
      {
        id: 'remaining-rest',
        type: 'rest',
        duration: {
          value: 'half',
          dots: 1
        }
      }
    ])
    expect(validateMeasureRhythm(measure).isExact).toBe(true)
  })

  it('keeps a selected mid-measure rest while pulling following events forward', () => {
    const score = scoreWith([
      note('note-1', 0, 'quarter'),
      rest('middle-rest', TICKS_PER_QUARTER, 'half'),
      note('note-2', TICKS_PER_QUARTER * 3, 'quarter')
    ])
    const command = buildDurationCommand(
      score,
      { type: 'event', eventId: 'middle-rest' },
      createDuration('quarter'),
      () => 'released-rest'
    )
    const result = applyScoreCommand(score, command!)
    const measure = result.score.parts[0].staves[0].measures[0]

    expect(command).toMatchObject({
      editedEventId: 'middle-rest'
    })
    expect(measure.voices[0].events).toMatchObject([
      {
        id: 'note-1',
        position: { tick: 0 }
      },
      {
        id: 'middle-rest',
        type: 'rest',
        position: { tick: TICKS_PER_QUARTER },
        duration: { value: 'quarter' }
      },
      {
        id: 'note-2',
        position: { tick: TICKS_PER_QUARTER * 2 }
      },
      {
        id: 'released-rest',
        type: 'rest',
        position: { tick: TICKS_PER_QUARTER * 3 },
        duration: { value: 'quarter' }
      }
    ])
    expect(validateMeasureRhythm(measure).isExact).toBe(true)
  })

  it('augmentation-dots.add-first-dot note-input.edit-selected-event-in-inspector adds and removes augmentation dots through rhythm transactions', () => {
    const add = buildDotCommand(
      demoScore,
      { type: 'event', eventId: 'note-c5' },
      1,
      () => 'dot-rest'
    )
    const added = applyScoreCommand(demoScore, add!)

    expect(readEvent(added.score, 'note-c5')).toMatchObject({
      type: 'note',
      duration: { value: 'eighth', dots: 1 }
    })
    expect(readEvent(added.score, 'rest-half')).toMatchObject({
      type: 'rest',
      position: { tick: TICKS_PER_QUARTER * 2.25 }
    })

    const remove = buildDotCommand(
      added.score,
      { type: 'event', eventId: 'note-c5' },
      -1,
      () => 'released-rest'
    )
    const removed = applyScoreCommand(added.score, remove!)

    expect(readEvent(removed.score, 'note-c5')).toMatchObject({
      duration: { value: 'eighth', dots: 0 }
    })
    expect(applyScoreCommand(added.score, added.undo).score).toEqual(demoScore)
  })

  it('augmentation-dots.add-second-dot adds a second augmentation dot', () => {
    const firstDot = buildDotCommand(
      demoScore,
      { type: 'event', eventId: 'note-c5' },
      1,
      () => 'first-dot-rest'
    )
    const dotted = applyScoreCommand(demoScore, firstDot!)
    const secondDot = buildDotCommand(
      dotted.score,
      { type: 'event', eventId: 'note-c5' },
      1,
      () => 'second-dot-rest'
    )
    const doubleDotted = applyScoreCommand(dotted.score, secondDot!)

    expect(readEvent(doubleDotted.score, 'note-c5')).toMatchObject({
      type: 'note',
      duration: { value: 'eighth', dots: 2 }
    })
    expect(
      validateMeasureRhythm(
        doubleDotted.score.parts[0].staves[0].measures[0]
      ).isExact
    ).toBe(true)
  })

  it('applies augmentation dots to rests with the same rhythm rules', () => {
    const shortenedNote = buildDurationCommand(
      demoScore,
      { type: 'event', eventId: 'note-c5' },
      createDuration('16th'),
      () => 'short-rest'
    )
    const prepared = applyScoreCommand(demoScore, shortenedNote!)
    const add = buildDotCommand(
      prepared.score,
      { type: 'event', eventId: 'short-rest' },
      1,
      () => 'rest-remainder'
    )
    const result = applyScoreCommand(prepared.score, add!)

    expect(readEvent(result.score, 'short-rest')).toMatchObject({
      type: 'rest',
      duration: { value: '16th', dots: 1 }
    })
    expect(
      validateMeasureRhythm(
        result.score.parts[0].staves[0].measures[1]
      ).isExact
    ).toBe(true)
  })

  it('augmentation-dots.reject-without-room rejects dot growth that would consume a note', () => {
    expect(
      buildDotCommand(
        demoScore,
        { type: 'event', eventId: 'note-c4' },
        1
      )
    ).toBeUndefined()
  })

  it('tuplets.group-selected-events turns only the selected tuplet span into a tuplet group', () => {
    const command = buildTupletGroupCommand(
      demoScore,
      { type: 'event', eventId: 'note-g4' },
      () => 'tuplet-remainder'
    )
    const result = applyScoreCommand(demoScore, command!)
    const measure = result.score.parts[0].staves[0].measures[1]
    const voice = measure.voices[0]

    expect(command).toMatchObject({
      type: 'voice-content.replace',
      editedEventId: 'note-g4'
    })
    expect(voice.events.slice(0, 4)).toMatchObject([
      {
        id: 'note-g4',
        duration: {
          value: 'eighth',
          tuplet: { actualNotes: 3, normalNotes: 2 }
        },
        position: { tick: 0 }
      },
      {
        id: 'note-a4',
        duration: {
          value: 'eighth',
          tuplet: { actualNotes: 3, normalNotes: 2 }
        },
        position: { tick: TICKS_PER_QUARTER / 3 }
      },
      {
        id: 'tuplet-remainder',
        type: 'rest',
        duration: {
          value: 'eighth',
          tuplet: { actualNotes: 3, normalNotes: 2 }
        },
        position: { tick: (TICKS_PER_QUARTER * 2) / 3 }
      },
      {
        id: 'note-b4',
        position: { tick: TICKS_PER_QUARTER },
        duration: { value: 'eighth' }
      }
    ])
    expect(voice.tuplets?.[0]).toMatchObject({
      eventIds: ['note-g4', 'note-a4', 'tuplet-remainder'],
      actualNotes: 3,
      normalNotes: 2
    })
    expect(validateMeasureRhythm(measure).isExact).toBe(true)
  })

  it('does not pull notes beyond the covered tuplet beats', () => {
    const command = buildTupletGroupCommand(
      demoScore,
      { type: 'event', eventId: 'note-c4' },
      () => 'generated-triplet-rest'
    )
    const result = applyScoreCommand(demoScore, command!)
    const measure = result.score.parts[0].staves[0].measures[0]
    const voice = measure.voices[0]

    expect(voice.events.slice(0, 4)).toMatchObject([
      {
        id: 'note-c4',
        duration: {
          value: 'quarter',
          tuplet: { actualNotes: 3, normalNotes: 2 }
        },
        position: { tick: 0 }
      },
      {
        id: 'note-d4',
        duration: {
          value: 'quarter',
          tuplet: { actualNotes: 3, normalNotes: 2 }
        },
        position: { tick: (TICKS_PER_QUARTER * 2) / 3 }
      },
      {
        id: 'generated-triplet-rest',
        type: 'rest',
        duration: {
          value: 'quarter',
          tuplet: { actualNotes: 3, normalNotes: 2 }
        },
        position: { tick: (TICKS_PER_QUARTER * 4) / 3 }
      },
      {
        id: 'note-e4',
        position: { tick: TICKS_PER_QUARTER * 2 },
        duration: { value: 'quarter' }
      }
    ])
    expect(voice.tuplets?.[0]).toMatchObject({
      eventIds: ['note-c4', 'note-d4', 'generated-triplet-rest']
    })
    expect(validateMeasureRhythm(measure).isExact).toBe(true)
  })

  it('tuplets.remove-existing-group toggles an existing tuplet group back to regular durations', () => {
    const apply = buildTupletGroupCommand(
      demoScore,
      { type: 'event', eventId: 'note-g4' },
      () => 'tuplet-remainder'
    )
    const applied = applyScoreCommand(demoScore, apply!)
    const remove = buildTupletGroupCommand(
      applied.score,
      { type: 'event', eventId: 'note-g4' },
      () => 'unused'
    )
    const removed = applyScoreCommand(applied.score, remove!)
    const measure = removed.score.parts[0].staves[0].measures[1]
    const voice = measure.voices[0]

    expect(remove).toMatchObject({
      type: 'voice-content.replace',
      editedEventId: 'note-g4'
    })
    expect(voice.tuplets).toEqual([])
    expect(voice.events.slice(0, 4)).toMatchObject([
      {
        id: 'note-g4',
        duration: { value: 'eighth' },
        position: { tick: 0 }
      },
      {
        id: 'note-a4',
        duration: { value: 'eighth' },
        position: { tick: TICKS_PER_QUARTER / 2 }
      },
      {
        id: 'note-b4',
        duration: { value: 'eighth' },
        position: { tick: TICKS_PER_QUARTER }
      },
      {
        id: 'note-c5',
        position: { tick: TICKS_PER_QUARTER * 1.5 }
      }
    ])
    expect(validateMeasureRhythm(measure).isExact).toBe(true)
  })

  it('tuplets.edit-member-duration absorbs trailing tuplet rests for an eighth-plus-quarter group', () => {
    const apply = buildTupletGroupCommand(
      demoScore,
      { type: 'event', eventId: 'note-g4' },
      () => 'tuplet-remainder'
    )
    const applied = applyScoreCommand(demoScore, apply!)
    const changeDuration = buildDurationCommand(
      applied.score,
      { type: 'event', eventId: 'note-a4' },
      createDuration('quarter')
    )
    const changed = applyScoreCommand(applied.score, changeDuration!)
    const measure = changed.score.parts[0].staves[0].measures[1]
    const voice = measure.voices[0]

    expect(changeDuration).toMatchObject({
      type: 'voice-content.replace',
      editedEventId: 'note-a4'
    })
    expect(voice.events.slice(0, 3)).toMatchObject([
      {
        id: 'note-g4',
        duration: {
          value: 'eighth',
          tuplet: { actualNotes: 3, normalNotes: 2 }
        },
        position: { tick: 0 }
      },
      {
        id: 'note-a4',
        duration: {
          value: 'quarter',
          tuplet: { actualNotes: 3, normalNotes: 2 }
        },
        position: { tick: TICKS_PER_QUARTER / 3 }
      },
      {
        id: 'note-b4',
        duration: { value: 'eighth' },
        position: { tick: TICKS_PER_QUARTER }
      }
    ])
    expect(voice.events.some((event) => event.id === 'tuplet-remainder')).toBe(
      false
    )
    expect(voice.tuplets?.[0]).toMatchObject({
      eventIds: ['note-g4', 'note-a4'],
      actualNotes: 3,
      normalNotes: 2
    })
    expect(validateMeasureRhythm(measure).isExact).toBe(true)
  })

  it('tuplets.edit-member-duration restores tuplet rests when shrinking a mixed group member', () => {
    const apply = buildTupletGroupCommand(
      demoScore,
      { type: 'event', eventId: 'note-g4' },
      () => 'tuplet-remainder'
    )
    const applied = applyScoreCommand(demoScore, apply!)
    const growDuration = buildDurationCommand(
      applied.score,
      { type: 'event', eventId: 'note-a4' },
      createDuration('quarter')
    )
    const grown = applyScoreCommand(applied.score, growDuration!)
    const shrinkDuration = buildDurationCommand(
      grown.score,
      { type: 'event', eventId: 'note-a4' },
      createDuration('eighth'),
      idSequence('restored-triplet-rest')
    )
    const shrunk = applyScoreCommand(grown.score, shrinkDuration!)
    const measure = shrunk.score.parts[0].staves[0].measures[1]
    const voice = measure.voices[0]

    expect(shrinkDuration).toMatchObject({
      type: 'voice-content.replace',
      editedEventId: 'note-a4'
    })
    expect(voice.events.slice(0, 4)).toMatchObject([
      {
        id: 'note-g4',
        duration: {
          value: 'eighth',
          tuplet: { actualNotes: 3, normalNotes: 2 }
        },
        position: { tick: 0 }
      },
      {
        id: 'note-a4',
        duration: {
          value: 'eighth',
          tuplet: { actualNotes: 3, normalNotes: 2 }
        },
        position: { tick: TICKS_PER_QUARTER / 3 }
      },
      {
        id: 'restored-triplet-rest-1',
        type: 'rest',
        duration: {
          value: 'eighth',
          tuplet: { actualNotes: 3, normalNotes: 2 }
        },
        position: { tick: (TICKS_PER_QUARTER * 2) / 3 }
      },
      {
        id: 'note-b4',
        duration: { value: 'eighth' },
        position: { tick: TICKS_PER_QUARTER }
      }
    ])
    expect(voice.tuplets?.[0]).toMatchObject({
      eventIds: ['note-g4', 'note-a4', 'restored-triplet-rest-1'],
      actualNotes: 3,
      normalNotes: 2
    })
    expect(validateMeasureRhythm(measure).isExact).toBe(true)
  })

  it('tuplets.remove-existing-group toggles a mixed group back when right rest space exists', () => {
    const quarter = TICKS_PER_QUARTER
    const score = createScore({
      parts: [
        createPart({
          staves: [
            createStaff({
              measures: [
                createMeasure({
                  id: 'measure-1',
                  voices: [
                    createVoice({
                      id: 'voice-1',
                      events: [
                        createNote({
                          id: 'triplet-eighth',
                          position: createTimePosition(0),
                          duration: {
                            ...createDuration('eighth'),
                            tuplet: { actualNotes: 3, normalNotes: 2 }
                          },
                          pitch: { step: 'C', octave: 4 }
                        }),
                        createNote({
                          id: 'triplet-quarter',
                          position: createTimePosition(quarter / 3),
                          duration: {
                            ...createDuration('quarter'),
                            tuplet: { actualNotes: 3, normalNotes: 2 }
                          },
                          pitch: { step: 'D', octave: 4 }
                        }),
                        createRest({
                          id: 'right-rest',
                          position: createTimePosition(quarter),
                          duration: createDuration('half', 1)
                        })
                      ],
                      tuplets: [
                        {
                          id: 'tuplet-1',
                          eventIds: ['triplet-eighth', 'triplet-quarter'],
                          actualNotes: 3,
                          normalNotes: 2
                        }
                      ]
                    })
                  ]
                })
              ]
            })
          ]
        })
      ]
    })
    const remove = buildTupletGroupCommand(
      score,
      { type: 'event', eventId: 'triplet-quarter' },
      idSequence('split-right-rest')
    )
    const removed = applyScoreCommand(score, remove!)
    const measure = removed.score.parts[0].staves[0].measures[0]
    const voice = measure.voices[0]

    expect(remove).toMatchObject({
      type: 'voice-content.replace',
      editedEventId: 'triplet-eighth'
    })
    expect(voice.tuplets).toEqual([])
    expect(voice.events).toMatchObject([
      {
        id: 'triplet-eighth',
        duration: { value: 'eighth', tuplet: undefined },
        position: { tick: 0 }
      },
      {
        id: 'triplet-quarter',
        duration: { value: 'quarter', tuplet: undefined },
        position: { tick: quarter / 2 }
      },
      {
        id: 'right-rest',
        type: 'rest',
        duration: { value: 'half' },
        position: { tick: quarter * 1.5 }
      },
      {
        id: 'split-right-rest-1',
        type: 'rest',
        duration: { value: 'eighth' },
        position: { tick: quarter * 3.5 }
      }
    ])
    expect(validateMeasureRhythm(measure).isExact).toBe(true)
  })

  it('creates a tuplet group when the tuplet span fits without 3 pre-existing events', () => {
    const quarter = TICKS_PER_QUARTER
    const score = createScore({
      parts: [
        createPart({
          staves: [
            createStaff({
              measures: [
                createMeasure({
                  id: 'measure-1',
                  voices: [
                    createVoice({
                      id: 'voice-1',
                      events: [
                        createRest({
                          id: 'rest-before',
                          position: createTimePosition(0),
                          duration: createDuration('half')
                        }),
                        createNote({
                          id: 'note-third-beat',
                          position: createTimePosition(quarter * 2),
                          duration: createDuration('quarter'),
                          pitch: { step: 'C', octave: 4 }
                        }),
                        createRest({
                          id: 'rest-fourth-beat',
                          position: createTimePosition(quarter * 3),
                          duration: createDuration('quarter')
                        })
                      ]
                    })
                  ]
                })
              ]
            })
          ]
        })
      ]
    })
    const command = buildTupletGroupCommand(
      score,
      { type: 'event', eventId: 'note-third-beat' },
      idSequence('generated-triplet-rest')
    )
    const result = applyScoreCommand(score, command!)
    const measure = result.score.parts[0].staves[0].measures[0]
    const voice = measure.voices[0]

    expect(voice.events.slice(1)).toMatchObject([
      {
        id: 'note-third-beat',
        type: 'note',
        duration: {
          value: 'quarter',
          tuplet: { actualNotes: 3, normalNotes: 2 }
        },
        position: { tick: quarter * 2 }
      },
      {
        type: 'rest',
        duration: {
          value: 'quarter',
          tuplet: { actualNotes: 3, normalNotes: 2 }
        },
        position: { tick: quarter * 2 + (quarter * 2) / 3 }
      },
      {
        type: 'rest',
        duration: {
          value: 'quarter',
          tuplet: { actualNotes: 3, normalNotes: 2 }
        },
        position: { tick: quarter * 2 + (quarter * 4) / 3 }
      }
    ])
    expect(voice.tuplets?.[0]).toMatchObject({
      eventIds: [
        'note-third-beat',
        'generated-triplet-rest-1',
        'generated-triplet-rest-2'
      ],
      actualNotes: 3,
      normalNotes: 2
    })
    expect(validateMeasureRhythm(measure).isExact).toBe(true)
  })

  it('toggles a compact tuplet span back inside its occupied time', () => {
    const quarter = TICKS_PER_QUARTER
    const score = createScore({
      parts: [
        createPart({
          staves: [
            createStaff({
              measures: [
                createMeasure({
                  id: 'measure-1',
                  voices: [
                    createVoice({
                      id: 'voice-1',
                      events: [
                        createRest({
                          id: 'rest-before',
                          position: createTimePosition(0),
                          duration: createDuration('half')
                        }),
                        createNote({
                          id: 'note-third-beat',
                          position: createTimePosition(quarter * 2),
                          duration: createDuration('quarter'),
                          pitch: { step: 'C', octave: 4 }
                        }),
                        createRest({
                          id: 'rest-fourth-beat',
                          position: createTimePosition(quarter * 3),
                          duration: createDuration('quarter')
                        })
                      ]
                    })
                  ]
                })
              ]
            })
          ]
        })
      ]
    })
    const apply = buildTupletGroupCommand(
      score,
      { type: 'event', eventId: 'note-third-beat' },
      idSequence('generated-triplet-rest')
    )
    const applied = applyScoreCommand(score, apply!)
    const remove = buildTupletGroupCommand(
      applied.score,
      { type: 'event', eventId: 'note-third-beat' },
      idSequence('unused')
    )
    const removed = applyScoreCommand(applied.score, remove!)
    const measure = removed.score.parts[0].staves[0].measures[0]
    const voice = measure.voices[0]

    expect(remove).toMatchObject({
      type: 'voice-content.replace',
      editedEventId: 'note-third-beat'
    })
    expect(voice.tuplets).toEqual([])
    expect(voice.events.slice(1)).toMatchObject([
      {
        id: 'note-third-beat',
        type: 'note',
        duration: { value: 'quarter', tuplet: undefined },
        position: { tick: quarter * 2 }
      },
      {
        id: 'generated-triplet-rest-1',
        type: 'rest',
        duration: { value: 'quarter', tuplet: undefined },
        position: { tick: quarter * 3 }
      }
    ])
    expect(validateMeasureRhythm(measure).isExact).toBe(true)
  })

  it('tuplets.reject-relation-breaking-edit does not create a tuplet group when the span crosses a measure boundary', () => {
    expect(
      buildTupletGroupCommand(
        demoScore,
        { type: 'event', eventId: 'note-f-sharp-4' },
        idSequence('unused')
      )
    ).toBeUndefined()
  })

  it('builds delete commands and traverses events in score order', () => {
    expect(getAdjacentEventId(demoScore, 'note-f-sharp-4', 1)).toBe('note-g4')
    expect(getAdjacentEventId(demoScore, 'note-c4', -1)).toBeUndefined()
    const command = buildDeleteCommand(demoScore, {
      type: 'event',
      eventId: 'note-d4'
    })

    expect(command).toMatchObject({
      type: 'voice-events.replace'
    })
    if (command?.type !== 'voice-events.replace') {
      throw new Error('Expected a voice event replacement command')
    }
    expect(command.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'note-c4',
          type: 'note',
          duration: expect.objectContaining({ value: 'quarter' }),
          ties: undefined
        }),
        expect.objectContaining({
          id: 'note-d4',
          type: 'rest',
          duration: expect.objectContaining({ value: 'quarter' })
        })
      ])
    )
  })

  it('range-editing.delete-same-measure deletes a same-measure range as one undoable rhythm edit', () => {
    const score = scoreWith([
      note('note-1', 0, 'quarter'),
      rest('rest-1', TICKS_PER_QUARTER, 'quarter'),
      rest('rest-2', TICKS_PER_QUARTER * 2, 'quarter'),
      note('note-2', TICKS_PER_QUARTER * 3, 'quarter')
    ])
    const selection = createRangeSelection(score, 'rest-1', 'rest-2')
    const command = buildDeleteCommand(score, selection!)
    const result = applyScoreCommand(score, command!)
    const measure = result.score.parts[0].staves[0].measures[0]

    expect(selection).toMatchObject({
      type: 'range',
      eventIds: ['rest-1', 'rest-2']
    })
    expect(command).toMatchObject({
      type: 'voice-events.replace'
    })
    expect(measure.voices[0].events).toHaveLength(3)
    expect(measure.voices[0].events).toMatchObject([
      {
        id: 'note-1',
        type: 'note',
        duration: { value: 'quarter' },
        ties: undefined
      },
      {
        id: 'rest-1',
        type: 'rest',
        position: { tick: TICKS_PER_QUARTER },
        duration: { value: 'half' }
      },
      {
        id: 'note-2',
        type: 'note',
        position: { tick: TICKS_PER_QUARTER * 3 }
      }
    ])
    expect(validateMeasureRhythm(measure).isExact).toBe(true)
    expect(applyScoreCommand(result.score, result.undo).score).toEqual(score)
  })

  it('range-editing.reject-cross-measure-delete rejects range deletion across measure boundaries', () => {
    const selection = createRangeSelection(demoScore, 'note-f-sharp-4', 'note-g4')

    expect(selection).toMatchObject({
      type: 'range'
    })
    expect(buildDeleteCommand(demoScore, selection!)).toBeUndefined()
  })

  it('range-editing.copy-paste-same-length copies and pastes a same-length simple range', () => {
    const score = scoreWith([
      note('note-1', 0, 'quarter'),
      note('note-2', TICKS_PER_QUARTER, 'quarter'),
      rest('rest-1', TICKS_PER_QUARTER * 2, 'quarter'),
      rest('rest-2', TICKS_PER_QUARTER * 3, 'quarter')
    ])
    const source = createRangeSelection(score, 'note-1', 'note-2')
    const target = createRangeSelection(score, 'rest-1', 'rest-2')
    const clipboard = buildRangeClipboard(score, source!)
    const command = buildRangePasteCommand(
      score,
      target!,
      clipboard!,
      idSequence('pasted')
    )
    const result = applyScoreCommand(score, command!)
    const measure = result.score.parts[0].staves[0].measures[0]

    expect(clipboard).toMatchObject({
      durationTicks: TICKS_PER_QUARTER * 2,
      eventCount: 2
    })
    expect(measure.voices[0].events).toMatchObject([
      { id: 'note-1', type: 'note', position: { tick: 0 } },
      {
        id: 'note-2',
        type: 'note',
        position: { tick: TICKS_PER_QUARTER }
      },
      {
        id: 'pasted-1',
        type: 'note',
        position: { tick: TICKS_PER_QUARTER * 2 }
      },
      {
        id: 'pasted-2',
        type: 'note',
        position: { tick: TICKS_PER_QUARTER * 3 }
      }
    ])
    expect(validateMeasureRhythm(measure).isExact).toBe(true)
    expect(applyScoreCommand(result.score, result.undo).score).toEqual(score)
  })

  it('range-editing.same-staff-voice-delete keeps range deletion scoped to voice 2', () => {
    const score = scoreWithSameStaffVoices()
    const voiceTwoAddress = {
      partId: 'part-1',
      staffId: 'staff-1',
      measureId: 'measure-1',
      voiceId: 'voice-2'
    }
    const selection = createRangeSelection(
      score,
      'v2-note-1',
      'v2-note-2',
      voiceTwoAddress
    )
    const command = buildDeleteCommand(score, selection!)
    const result = applyScoreCommand(score, command!)
    const measure = result.score.parts[0].staves[0].measures[0]
    const voiceOne = measure.voices.find((voice) => voice.id === 'voice-1')
    const voiceTwo = measure.voices.find((voice) => voice.id === 'voice-2')

    expect(selection).toMatchObject({
      type: 'range',
      address: voiceTwoAddress,
      eventIds: ['v2-note-1', 'v2-note-2']
    })
    expect(command).toMatchObject({
      type: 'voice-events.replace',
      target: voiceTwoAddress
    })
    expect(voiceOne?.events.map((event) => event.id)).toEqual([
      'v1-note-1',
      'v1-note-2',
      'v1-rest'
    ])
    expect(voiceTwo?.events).toMatchObject([
      {
        id: 'v2-note-1',
        type: 'rest',
        position: { tick: 0 },
        duration: { value: 'whole' }
      }
    ])
    expect(validateMeasureRhythm(measure).isExact).toBe(true)
    expect(applyScoreCommand(result.score, result.undo).score).toEqual(score)
  })

  it('range-editing.same-staff-voice-copy-paste targets the addressed voice', () => {
    const score = scoreWithSameStaffVoices()
    const voiceOneAddress = {
      partId: 'part-1',
      staffId: 'staff-1',
      measureId: 'measure-1',
      voiceId: 'voice-1'
    }
    const voiceTwoAddress = {
      ...voiceOneAddress,
      voiceId: 'voice-2'
    }
    const source = createRangeSelection(
      score,
      'v1-note-1',
      'v1-note-2',
      voiceOneAddress
    )
    const target = createRangeSelection(
      score,
      'v2-note-1',
      'v2-note-2',
      voiceTwoAddress
    )
    const clipboard = buildRangeClipboard(score, source!)
    const command = buildRangePasteCommand(
      score,
      target!,
      clipboard!,
      idSequence('voice-2-paste')
    )
    const result = applyScoreCommand(score, command!)
    const measure = result.score.parts[0].staves[0].measures[0]
    const voiceOne = measure.voices.find((voice) => voice.id === 'voice-1')
    const voiceTwo = measure.voices.find((voice) => voice.id === 'voice-2')

    expect(command).toMatchObject({
      type: 'voice-events.replace',
      target: voiceTwoAddress,
      editedEventId: 'voice-2-paste-1'
    })
    expect(voiceOne?.events.map((event) => event.id)).toEqual([
      'v1-note-1',
      'v1-note-2',
      'v1-rest'
    ])
    expect(voiceTwo?.events).toMatchObject([
      {
        id: 'voice-2-paste-1',
        type: 'note',
        pitch: { step: 'C' },
        position: { tick: 0 }
      },
      {
        id: 'voice-2-paste-2',
        type: 'note',
        pitch: { step: 'D' },
        position: { tick: TICKS_PER_QUARTER }
      },
      {
        id: 'v2-rest',
        type: 'rest',
        position: { tick: TICKS_PER_QUARTER * 2 }
      }
    ])
    expect(validateMeasureRhythm(measure).isExact).toBe(true)
    expect(applyScoreCommand(result.score, result.undo).score).toEqual(score)
  })

  it('selection-filter.note-only-copy-paste targets filtered events in the addressed voice', () => {
    const score = scoreWithSameStaffVoices()
    const voiceOneAddress = {
      partId: 'part-1',
      staffId: 'staff-1',
      measureId: 'measure-1',
      voiceId: 'voice-1'
    }
    const voiceTwoAddress = {
      ...voiceOneAddress,
      voiceId: 'voice-2'
    }
    const source = createRangeSelection(
      score,
      'v1-note-1',
      'v1-rest',
      voiceOneAddress
    )
    const target = createRangeSelection(
      score,
      'v2-note-1',
      'v2-rest',
      voiceTwoAddress
    )
    const { clipboard } = buildFilteredRangeCopyResult(score, source!, {
      eventTypes: 'notes'
    })
    const command = buildFilteredRangePasteCommand(
      score,
      target!,
      clipboard!,
      idSequence('filtered-voice-2-paste'),
      { eventTypes: 'notes' }
    )
    const result = applyScoreCommand(score, command!)
    const measure = result.score.parts[0].staves[0].measures[0]
    const voiceOne = measure.voices.find((voice) => voice.id === 'voice-1')
    const voiceTwo = measure.voices.find((voice) => voice.id === 'voice-2')

    expect(source).toMatchObject({
      type: 'range',
      eventIds: ['v1-note-1', 'v1-note-2', 'v1-rest']
    })
    expect(clipboard).toMatchObject({
      durationTicks: TICKS_PER_QUARTER * 2,
      eventCount: 2
    })
    expect(command).toMatchObject({
      type: 'voice-events.replace',
      target: voiceTwoAddress,
      editedEventId: 'filtered-voice-2-paste-1'
    })
    expect(voiceOne?.events.map((event) => event.id)).toEqual([
      'v1-note-1',
      'v1-note-2',
      'v1-rest'
    ])
    expect(voiceTwo?.events).toMatchObject([
      {
        id: 'filtered-voice-2-paste-1',
        type: 'note',
        pitch: { step: 'C' },
        position: { tick: 0 }
      },
      {
        id: 'filtered-voice-2-paste-2',
        type: 'note',
        pitch: { step: 'D' },
        position: { tick: TICKS_PER_QUARTER }
      },
      {
        id: 'v2-rest',
        type: 'rest',
        position: { tick: TICKS_PER_QUARTER * 2 }
      }
    ])
    expect(validateMeasureRhythm(measure).isExact).toBe(true)
    expect(applyScoreCommand(result.score, result.undo).score).toEqual(score)
  })

  it('selection-filter.copy rejects filtered events that would leave rhythmic gaps', () => {
    const score = scoreWith([
      note('note-1', 0, 'quarter'),
      rest('rest-1', TICKS_PER_QUARTER, 'quarter'),
      note('note-2', TICKS_PER_QUARTER * 2, 'quarter'),
      rest('rest-2', TICKS_PER_QUARTER * 3, 'quarter')
    ])
    const selection = createRangeSelection(score, 'note-1', 'note-2')

    expect(buildFilteredRangeCopyResult(score, selection!, { eventTypes: 'notes' }))
      .toEqual({ blockedBy: 'filtered-gap' })
    expect(buildFilteredRangeCopyResult(score, selection!, { eventTypes: 'notes-and-rests' }).clipboard?.eventCount)
      .toBe(3)
    const narrowed = createRangeSelection(score, 'rest-1', 'note-2')!
    expect(buildFilteredRangeCopyResult(score, narrowed, { eventTypes: 'notes' }).clipboard?.eventCount).toBe(1)
    const tied = structuredClone(score)
    const events = tied.parts[0].staves[0].measures[0].voices[0].events
    if (events[0].type !== 'note') throw new Error('Expected a note')
    events[0].ties = { start: true }
    expect(buildFilteredRangeCopyResult(tied, selection!, { eventTypes: 'notes' })).toEqual({})
  })

  it('copies a single whole note and pastes it over a full-measure rest', () => {
    const score = createScore({
      parts: [
        createPart({
          staves: [
            createStaff({
              measures: [
                createMeasure({
                  id: 'measure-1',
                  number: 1,
                  voices: [
                    createVoice({
                      events: [
                        note('whole-note', 0, 'whole')
                      ]
                    })
                  ]
                }),
                createMeasure({
                  id: 'measure-2',
                  number: 2,
                  voices: [
                    createVoice({
                      events: [
                        createFullMeasureRest({
                          id: 'measure-2-full-rest'
                        })
                      ]
                    })
                  ]
                })
              ]
            })
          ]
        })
      ]
    })
    const clipboard = buildRangeClipboard(score, {
      type: 'event',
      eventId: 'whole-note'
    })
    const command = buildRangePasteCommand(
      score,
      {
        type: 'event',
        eventId: 'measure-2-full-rest'
      },
      clipboard!,
      idSequence('pasted-whole')
    )
    const result = applyScoreCommand(score, command!)
    const measure = result.score.parts[0].staves[0].measures[1]

    expect(clipboard).toMatchObject({
      durationTicks: TICKS_PER_QUARTER * 4,
      eventCount: 1
    })
    expect(measure.voices[0].events).toMatchObject([
      {
        id: 'pasted-whole-1',
        type: 'note',
        position: { tick: 0 },
        duration: { value: 'whole' }
      }
    ])
    expect(validateMeasureRhythm(measure).isExact).toBe(true)
  })

  it('copies a single whole note and pastes it over another whole-note range', () => {
    const score = createScore({
      parts: [
        createPart({
          staves: [
            createStaff({
              measures: [
                createMeasure({
                  id: 'measure-1',
                  number: 1,
                  voices: [
                    createVoice({
                      events: [
                        note('source-whole-note', 0, 'whole')
                      ]
                    })
                  ]
                }),
                createMeasure({
                  id: 'measure-2',
                  number: 2,
                  voices: [
                    createVoice({
                      events: [
                        createNote({
                          id: 'target-whole-note',
                          position: createTimePosition(0),
                          pitch: { step: 'G', octave: 4 },
                          duration: createDuration('whole')
                        })
                      ]
                    })
                  ]
                })
              ]
            })
          ]
        })
      ]
    })
    const clipboard = buildRangeClipboard(score, {
      type: 'event',
      eventId: 'source-whole-note'
    })
    const command = buildRangePasteCommand(
      score,
      {
        type: 'event',
        eventId: 'target-whole-note'
      },
      clipboard!,
      idSequence('pasted-whole-note')
    )
    const result = applyScoreCommand(score, command!)
    const measure = result.score.parts[0].staves[0].measures[1]

    expect(command).toBeDefined()
    expect(measure.voices[0].events).toMatchObject([
      {
        id: 'pasted-whole-note-1',
        type: 'note',
        position: { tick: 0 },
        duration: { value: 'whole' },
        pitch: { step: 'C', octave: 4 }
      }
    ])
    expect(validateMeasureRhythm(measure).isExact).toBe(true)
  })

  it('range-editing.reject-different-length-paste rejects range paste when the target range has a different duration', () => {
    const score = scoreWith([
      note('note-1', 0, 'eighth'),
      note('note-2', TICKS_PER_QUARTER / 2, 'eighth'),
      rest('target-rest-1', TICKS_PER_QUARTER, 'quarter'),
      rest('target-rest-2', TICKS_PER_QUARTER * 2, 'quarter'),
      rest('tail-rest', TICKS_PER_QUARTER * 3, 'quarter')
    ])
    const source = createRangeSelection(score, 'note-1', 'note-2')
    const target = createRangeSelection(score, 'target-rest-1', 'target-rest-2')
    const clipboard = buildRangeClipboard(score, source!)

    expect(buildRangePasteCommand(
      score,
      target!,
      clipboard!,
      idSequence('unused')
    )).toBeUndefined()
  })

  it('range-editing.convert-notes-to-rests converts selected notes in a range to rests as one edit', () => {
    const score = scoreWith([
      note('note-1', 0, 'quarter'),
      note('note-2', TICKS_PER_QUARTER, 'quarter'),
      rest('rest-1', TICKS_PER_QUARTER * 2, 'quarter'),
      note('note-3', TICKS_PER_QUARTER * 3, 'quarter')
    ])
    const selection = createRangeSelection(score, 'note-1', 'rest-1')
    const command = buildRangeRestCommand(score, selection!)
    const result = applyScoreCommand(score, command!)
    const measure = result.score.parts[0].staves[0].measures[0]

    expect(command).toMatchObject({
      type: 'voice-events.replace',
      editedEventId: 'note-1'
    })
    expect(measure.voices[0].events).toMatchObject([
      { id: 'note-1', type: 'rest', position: { tick: 0 } },
      {
        id: 'note-2',
        type: 'rest',
        position: { tick: TICKS_PER_QUARTER }
      },
      {
        id: 'rest-1',
        type: 'rest',
        position: { tick: TICKS_PER_QUARTER * 2 }
      },
      {
        id: 'note-3',
        type: 'note',
        position: { tick: TICKS_PER_QUARTER * 3 }
      }
    ])
    expect(validateMeasureRhythm(measure).isExact).toBe(true)
    expect(applyScoreCommand(result.score, result.undo).score).toEqual(score)
  })

  it('rejects range rest conversion when no selected notes change', () => {
    const score = scoreWith([
      rest('rest-1', 0, 'quarter'),
      rest('rest-2', TICKS_PER_QUARTER, 'quarter'),
      note('note-1', TICKS_PER_QUARTER * 2, 'half')
    ])
    const selection = createRangeSelection(score, 'rest-1', 'rest-2')

    expect(buildRangeRestCommand(score, selection!)).toBeUndefined()
  })

  it('range-editing.reject-unsafe-rest-conversion rejects range rest conversion when selected notes are tied', () => {
    const score = scoreWith([
      createNote({
        id: 'note-1',
        position: createTimePosition(0),
        pitch: { step: 'C', octave: 4 },
        duration: createDuration('quarter'),
        ties: { start: true }
      }),
      createNote({
        id: 'note-2',
        position: createTimePosition(TICKS_PER_QUARTER),
        pitch: { step: 'C', octave: 4 },
        duration: createDuration('quarter'),
        ties: { stop: true }
      }),
      rest('rest-1', TICKS_PER_QUARTER * 2, 'half')
    ])
    const selection = createRangeSelection(score, 'note-1', 'note-2')

    expect(buildRangeRestCommand(score, selection!)).toBeUndefined()
  })
})

function readEvent(score: Score, eventId: string) {
  return score.parts
    .flatMap((part) => part.staves)
    .flatMap((staff) => staff.measures)
    .flatMap((measure) => measure.voices)
    .flatMap((voice) => voice.events)
    .find((event) => event.id === eventId)
}

function scoreWith(events: VoiceEvent[]): Score {
  return createScore({
    parts: [
      createPart({
        staves: [
          createStaff({
            measures: [
              createMeasure({
                voices: [
                  createVoice({
                    events
                  })
                ]
              })
            ]
          })
        ]
      })
    ]
  })
}

function scoreWithSameStaffVoices(): Score {
  return createScore({
    parts: [
      createPart({
        id: 'part-1',
        staves: [
          createStaff({
            id: 'staff-1',
            measures: [
              createMeasure({
                id: 'measure-1',
                voices: [
                  createVoice({
                    id: 'voice-1',
                    events: [
                      noteWithPitch('v1-note-1', 0, 'quarter', 'C'),
                      noteWithPitch(
                        'v1-note-2',
                        TICKS_PER_QUARTER,
                        'quarter',
                        'D'
                      ),
                      rest('v1-rest', TICKS_PER_QUARTER * 2, 'half')
                    ]
                  }),
                  createVoice({
                    id: 'voice-2',
                    events: [
                      noteWithPitch('v2-note-1', 0, 'quarter', 'G'),
                      noteWithPitch(
                        'v2-note-2',
                        TICKS_PER_QUARTER,
                        'quarter',
                        'A'
                      ),
                      rest('v2-rest', TICKS_PER_QUARTER * 2, 'half')
                    ]
                  })
                ]
              })
            ]
          })
        ]
      })
    ]
  })
}

function scoreWithSameStaffDuplicateEventIds(): Score {
  return createScore({
    parts: [
      createPart({
        id: 'part-1',
        staves: [
          createStaff({
            id: 'staff-1',
            measures: [
              createMeasure({
                id: 'measure-1',
                voices: [
                  createVoice({
                    id: 'voice-1',
                    events: [
                      noteWithPitch('shared-note', 0, 'quarter', 'C'),
                      rest('v1-rest', TICKS_PER_QUARTER, 'half')
                    ]
                  }),
                  createVoice({
                    id: 'voice-2',
                    events: [
                      noteWithPitch('shared-note', 0, 'quarter', 'G'),
                      rest('v2-rest', TICKS_PER_QUARTER, 'half')
                    ]
                  })
                ]
              })
            ]
          })
        ]
      })
    ]
  })
}

function scoreWithSameStaffVoiceDuplicateRestIds(): Score {
  return createScore({
    parts: [
      createPart({
        id: 'part-1',
        staves: [
          createStaff({
            id: 'staff-1',
            measures: [
              createMeasure({
                id: 'measure-1',
                voices: [
                  createVoice({
                    id: 'voice-1',
                    events: [
                      noteWithPitch('shared-note', 0, 'quarter', 'C'),
                      rest('shared-rest', TICKS_PER_QUARTER, 'quarter'),
                      rest('v1-rest', TICKS_PER_QUARTER * 2, 'half')
                    ]
                  }),
                  createVoice({
                    id: 'voice-2',
                    events: [
                      noteWithPitch('shared-note', 0, 'quarter', 'G'),
                      rest('shared-rest', TICKS_PER_QUARTER, 'quarter'),
                      rest('v2-rest', TICKS_PER_QUARTER * 2, 'half')
                    ]
                  })
                ]
              })
            ]
          })
        ]
      })
    ]
  })
}

function scoreWithDuplicateEventIds(): Score {
  return createScore({
    parts: [
      createPart({
        id: 'violin',
        name: 'Violin',
        staves: [
          createStaff({
            id: 'violin-staff',
            measures: [
              createMeasure({
                id: 'measure-1',
                voices: [
                  createVoice({
                    events: [
                      noteWithPitch('shared', 0, 'quarter', 'C'),
                      noteWithPitch(
                        'violin-next',
                        TICKS_PER_QUARTER,
                        'quarter',
                        'D'
                      ),
                      rest('violin-rest', TICKS_PER_QUARTER * 2, 'half')
                    ]
                  })
                ]
              })
            ]
          })
        ]
      }),
      createPart({
        id: 'cello',
        name: 'Cello',
        staves: [
          createStaff({
            id: 'cello-staff',
            measures: [
              createMeasure({
                id: 'measure-1',
                voices: [
                  createVoice({
                    events: [
                      noteWithPitch('shared', 0, 'quarter', 'G'),
                      noteWithPitch(
                        'cello-next',
                        TICKS_PER_QUARTER,
                        'quarter',
                        'A'
                      ),
                      rest('cello-rest', TICKS_PER_QUARTER * 2, 'half')
                    ]
                  })
                ]
              })
            ]
          })
        ]
      })
    ]
  })
}

function note(
  id: string,
  tick: number,
  value: Parameters<typeof createDuration>[0]
) {
  return noteWithPitch(id, tick, value, 'C')
}

function noteWithPitch(
  id: string,
  tick: number,
  value: Parameters<typeof createDuration>[0],
  step: PitchStep
) {
  return createNote({
    id,
    position: createTimePosition(tick),
    pitch: {
      step,
      octave: 4
    },
    duration: createDuration(value)
  })
}

function rest(
  id: string,
  tick: number,
  value: Parameters<typeof createDuration>[0]
) {
  return createRest({
    id,
    position: createTimePosition(tick),
    duration: createDuration(value)
  })
}

function idSequence(prefix: string): () => string {
  let index = 0

  return () => `${prefix}-${++index}`
}
