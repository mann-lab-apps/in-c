import { describe, expect, it } from 'vitest'
import { createDuration, createMeasure, createNote, createPart, createScore,
  createStaff, createTimePosition, createVoice } from '../../../score-core'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../../../project/schema'
import { guitarRoot } from './guitar-sampler'
import { collectPitches } from './piano-cache-plan'
import { expressPianoScore } from './piano-expression'
import { createPianoCommands, createLoopPianoCommands } from './piano-transport'
import { createPlaybackTimeline } from './timeline'

function duo() {
  return createScore({ parts: ['one', 'two'].map((id, i) => createPart({
    id, name: i ? 'Guitar' : 'Piano', playbackInstrument: i ? undefined : 'classical-guitar',
    staves: [createStaff({ id: id + 's', measures: [createMeasure({ id: id + 'm', number: 1,
      timeSignature: { beats: 4, beatType: 4 },
      voices: [createVoice({ id: id + 'v', events: [createNote({ id: id + 'n',
        position: createTimePosition(0), duration: createDuration('quarter'),
        pitch: { step: 'C', octave: 3 + i } })] })] })] })]
  })) })
}

describe('part instruments on a shared playback clock', () => {
  it('round trips an explicit selection, defaults by field absence and rejects unknown instruments', () => {
    const saved = encodeNativeProject(createNativeProject(duo()))
    const score = decodeNativeProject(saved).score
    expect(score.parts.map(p => p.playbackInstrument)).toEqual(['classical-guitar', undefined])
    expect(collectPitches(createPlaybackTimeline(score))).toEqual([60])
    expect(() => decodeNativeProject(saved.replace('classical-guitar', 'unknown'))).toThrow()
    delete score.parts[0].playbackInstrument
    const previous = encodeNativeProject(createNativeProject(score))
    expect(previous).not.toContain('playbackInstrument')
    expect(collectPitches(createPlaybackTimeline(decodeNativeProject(previous).score)).sort()).toEqual([48, 60])
  })

  it('isolates piano expression and follows solo guitar inside a practice loop', () => {
    const score = duo()
    const timeline = createPlaybackTimeline(score)
    expect(collectPitches(timeline, 'classical-guitar')).toEqual([48])
    const events = expressPianoScore(score, timeline, true).events
    expect(events.find(e => e.instrument)).toEqual(timeline.events.find(e => e.instrument))
    const mixer = { one: { muted: false, solo: true, volume: .65 } }
    const commands = createLoopPianoCommands(timeline, 0, .5, 60, mixer)
    expect(commands.map(c => [c.pitch, c.time, c.guitarGain])).toEqual([[48, 0, .65], [48, .5, .65]])
  })

  it('applies written damper only to the piano, with a single simultaneous onset', () => {
    const timeline = createPlaybackTimeline(duo())
    timeline.pedalEvents = ['one', 'two'].map(partId => ({ partId, id: partId, startBeat: 0, value: 127 }))
    const commands = createPianoCommands(timeline, 0, 60, {})
    expect(commands.filter(c => c.type === 'on').map(c => c.time)).toEqual([0, 0])
    expect(commands.filter(c => c.type === 'off').map(c => [c.guitarGain, c.time]))
      .toEqual([[1, 1], [undefined, 4]])
    const resumed = createPianoCommands(timeline, 2, 60, {})
    expect(resumed.some(c => c.guitarGain)).toBe(false)
  })

  it('maps the interior to the nearest recorded key and rejects unsupported pitches', () => {
    for (let key = 31; key <= 84; key++) expect(Math.abs(guitarRoot(key) - key)).toBeLessThanOrEqual(1)
    expect([29, 88].map(guitarRoot)).toEqual([31, 84])
    for (const key of [28, 89, 60.5, NaN]) expect(() => guitarRoot(key)).toThrow(/음역/)
  })
})
