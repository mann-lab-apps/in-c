// @vitest-environment jsdom
import { useLayoutEffect } from 'react'
import { createPlaybackTimeline } from './timeline'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createWholeChordTieScore } from '../../../testing/chord-tie-fixture'
import { createImplicitTempoUnitFixture } from '../../../testing/implicit-tempo-unit-fixture'
import { useScorePlayback, type PlaybackPartMixerMap } from './useScorePlayback'

const state = vi.hoisted(() => ({ samplers: [] as any[], transports: [] as any[], contexts: [] as any[], resumes: [] as (() => Promise<void>)[] }))
vi.mock('./piano-sampler', () => ({ PianoSampler: class {
  ready = false
  pending?: Promise<void>
  release?: () => void
  stopAll = vi.fn()
  dispose = vi.fn()
  noteOn = vi.fn()
  noteOff = vi.fn()
  setSustain = vi.fn()
  constructor() { state.samplers.push(this) }
  hasPitches() { return this.ready }
  preparePitches() {
    if (this.ready) return Promise.resolve()
    return this.pending ??= new Promise<void>(resolve => { this.release = () => { this.ready = true; resolve() } })
  }
} }))
vi.mock('./piano-transport', async importOriginal => ({
  ...await importOriginal<typeof import('./piano-transport')>(),
  PianoTransport: class {
  start = vi.fn(() => 0)
  reschedule = vi.fn((_timeline, _beat, _tempo, _mixer, _sustain, _loop, at: number) => at)
  stop = vi.fn()
  finish = vi.fn()
  capturePause = vi.fn()
  constructor() { state.transports.push(this) }
} }))

let frames: Map<number, FrameRequestCallback>
beforeEach(() => {
  state.samplers.length = state.transports.length = state.contexts.length = state.resumes.length = 0
  frames = new Map()
  let id = 0
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++id, callback); return id })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  vi.stubGlobal('AudioContext', class {
    currentTime = 0
    close = vi.fn(() => Promise.resolve())
    resume = vi.fn(() => state.resumes.shift()?.() ?? Promise.resolve())
    constructor() { state.contexts.push(this) }
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
function setup() {
  const score = createWholeChordTieScore(false)
  const mixer: PlaybackPartMixerMap = {}
  return { score, ...renderHook(({ value, mix }) => useScorePlayback(value, mix), { initialProps: { value: score, mix: mixer } }) }
}
async function ready(result: { current: ReturnType<typeof useScorePlayback> }) {
  await act(async () => { result.current.play() })
  await act(async () => { state.samplers[0].release() })
}

it('piano.lifecycle cancels loading with rewind and permits a cached retry without late playback', async () => {
  const { result } = setup()
  await act(async () => { result.current.play() })
  expect(result.current.audioState).toBe('loading')
  act(() => result.current.jumpToStart())
  expect(result.current.audioState).toBe('idle')
  await act(async () => { state.samplers[0].release() })
  expect(state.transports).toHaveLength(0)
  expect(result.current.status).toBe('stopped')
  await act(async () => { result.current.play() })
  expect(result.current.status).toBe('playing')
  expect(state.transports[0].start).toHaveBeenCalledTimes(1)
})

it('piano.lifecycle stop invalidates pending load; pause/resume and sustain reuse the ready sampler', async () => {
  const { result } = setup()
  await act(async () => { result.current.play() })
  act(() => result.current.stop())
  await act(async () => { state.samplers[0].release() })
  expect(state.transports).toHaveLength(0)
  await act(async () => { result.current.play() })
  act(() => { state.contexts[0].currentTime = 0.5; result.current.pause() })
  expect(result.current.status).toBe('paused')
  expect(result.current.positionBeat).toBe(1)
  expect(frames.size).toBe(0)
  act(() => result.current.setSustain(true))
  await act(async () => { result.current.play() })
  expect(state.transports[0].start.mock.calls.at(-1)?.[1]).toBe(1)
  expect(state.transports[0].start.mock.calls.at(-1)?.[4]).toBe(true)
  act(() => { result.current.setSustain(false); result.current.stop() })
  expect(state.samplers[0].setSustain).toHaveBeenLastCalledWith(false)
  expect(frames.size).toBe(0)
  expect(result.current.activeEvent).toBeUndefined()
})

it.each([true, false])('piano.lifecycle retains only an eligible manual hold across a pending resume (%s)', async retain => {
  const { result } = setup()
  await ready(result)
  const transport = state.transports[0]
  const held = new Map([['0:0:0', { offsetSeconds: .37, velocity: 80 }]])
  const mixer = { p: { muted: false, solo: false, volume: .7 } }
  transport.capturePause.mockReturnValue({ voices: held, mixer })
  act(() => {
    result.current.setSustain(true)
    state.contexts[0].currentTime = .5
    result.current.pause()
  })
  expect(transport.capturePause).toHaveBeenCalledOnce()
  let finish!: () => void
  state.resumes.push(() => new Promise<void>(resolve => { finish = resolve }))
  await act(async () => { result.current.play() })
  if (retain) {
    // The newer Play still owns the same paused position.
    await act(async () => { result.current.play() })
    await act(async () => { finish() })
  } else {
    act(() => {
      result.current.setSustain(false)
      result.current.setSustain(true)
    })
    await act(async () => { finish() })
  }
  expect(transport.start).toHaveBeenCalledTimes(2)
  expect(transport.start.mock.calls.at(-1)?.slice(4)).toEqual([true, undefined, { voices: retain ? held : undefined, mixer }])
  expect(result.current.status).toBe('playing')
})

it('piano.lifecycle failed mixer restart stops the cursor and permits retry at the retained position', async () => {
  const { result, rerender, score } = setup()
  await ready(result)
  state.contexts[0].currentTime = 0.5
  state.resumes.push(() => Promise.reject(new Error('owned restart failure')))
  await act(async () => { rerender({ value: score, mix: { 'tie-part': { muted: false, solo: false, volume: .5 } } }) })
  expect(result.current.audioError).toBe('owned restart failure')
  expect(result.current.status).toBe('stopped')
  expect(frames.size).toBe(0)
  await act(async () => { result.current.play() })
  expect(result.current.status).toBe('playing')
  expect(result.current.audioError).toBe('')
})

it.each(['resume', 'prepare', 'schedule'] as const)(
  'retries an interrupted live mixer change with the voices at %s failure', async phase => {
    const { result, rerender, score } = setup()
    await ready(result)
    const transport = state.transports[0], context = state.contexts[0]
    const held = { voices: new Map([['0:0:0', { offsetSeconds: .5, velocity: 108 }]]), mixer: {} }
    transport.capturePause.mockReturnValue(held)
    act(() => result.current.setSustain(true))
    context.currentTime = .5
    const fault = new Error(phase)
    if (phase === 'resume') state.resumes.push(() => Promise.reject(fault))
    if (phase === 'prepare') vi.spyOn(state.samplers[0], 'preparePitches').mockRejectedValueOnce(fault)
    if (phase === 'schedule') transport.reschedule.mockImplementationOnce(() => { throw fault })
    const mix = { 'tie-part': { muted: false, solo: false, volume: .6 } }
    await act(async () => { rerender({ value: score, mix }) })
    expect(result.current.audioError).toBe(phase)
    expect(result.current.status).toBe('paused')
    expect(result.current.positionBeat).toBeCloseTo(1)
    expect(frames.size).toBe(0)
    context.currentTime = 2
    await act(async () => result.current.play())
    expect(transport.start.mock.calls.at(-1).slice(1)).toEqual([1, 120, mix, true, undefined, held])
    expect(result.current.audioError).toBe('')
  })

it('uses the old clock at a delayed tempo failure and the requested tempo on retry', async () => {
  const { result } = setup()
  await ready(result)
  const transport = state.transports[0], context = state.contexts[0]
  const held = { voices: new Map([['0:0:0', { offsetSeconds: .75, velocity: 108 }]]), mixer: {} }
  transport.capturePause.mockReturnValue(held)
  let reject!: (error: Error) => void
  state.resumes.push(() => new Promise<void>((_, fail) => { reject = fail }))
  context.currentTime = .5
  await act(async () => result.current.setTempo(180))
  context.currentTime = .75
  await act(async () => reject(new Error('tempo')))
  expect(result.current.positionBeat).toBeCloseTo(1.5)
  expect(transport.capturePause).toHaveBeenCalledWith(.75)
  await act(async () => result.current.play())
  expect(transport.start.mock.calls.at(-1).slice(1)).toEqual([1.5, 180, {}, false, undefined, held])
})

it.each(['stop', 'release'] as const)('honors %s between a failed live change and replay', async action => {
  const { result } = setup()
  await ready(result)
  const transport = state.transports[0]
  act(() => result.current.setSustain(true))
  const manual = { offsetSeconds: .4, velocity: 96 }
  const written = { ...manual, writtenHold: true }
  transport.capturePause.mockReturnValue({ voices: new Map([['manual', manual], ['written', written]]), mixer: {} })
  state.contexts[0].currentTime = .4
  state.resumes.push(() => Promise.reject(new Error('device unavailable')))
  await act(async () => result.current.setTempo(150))
  expect(result.current.status).toBe('paused')
  act(() => {
    if (action === 'stop') result.current.stop()
    else {
      result.current.setSustain(false)
      result.current.setSustain(true)
    }
  })
  await act(async () => result.current.play())
  const last = transport.start.mock.calls.at(-1)
  expect(last[1]).toBeCloseTo(action === 'stop' ? 0 : .8)
  expect(last[6]).toEqual(action === 'stop' ? undefined : { voices: new Map([['written', written]]), mixer: {} })
})

it('keeps the running audio clock while live tempo and mixer changes wait for audio', async () => {
  const { result, rerender, score } = setup()
  await ready(result)
  const transport = state.transports[0], context = state.contexts[0]
  const mix = { 'tie-part': { muted: false, solo: false, volume: .5 } }
  const snapshot = { voices: new Map(), mixer: {} }
  transport.capturePause.mockReturnValue(snapshot)
  let rejectOlder!: (error: Error) => void
  let acceptLatest!: () => void
  state.resumes.push(
    () => new Promise<void>((_, reject) => { rejectOlder = reject }),
    () => new Promise<void>(resolve => { acceptLatest = resolve })
  )

  context.currentTime = .5
  await act(async () => { result.current.setTempo(180) })
  await act(async () => { rerender({ value: score, mix }) })
  expect(transport.stop).not.toHaveBeenCalled()
  expect(transport.start).toHaveBeenCalledOnce()

  context.currentTime = .75
  await act(async () => { acceptLatest() })
  expect(transport.reschedule).toHaveBeenCalledOnce()
  expect(transport.reschedule.mock.calls[0].slice(1)).toEqual([1.5, 180, mix, false, undefined, .75, snapshot])
  await act(async () => { rejectOlder(new Error('stale tempo device failure')) })
  expect(transport.reschedule).toHaveBeenCalledOnce()
  expect(result.current.status).toBe('playing')
  expect(result.current.audioError).toBe('')

  act(() => { context.currentTime = 1; result.current.pause() })
  expect(result.current.positionBeat).toBeCloseTo(2.25)
})

it('updates a live setting in the initial lookahead without advancing the first attack', async () => {
  const { result } = setup()
  await ready(result)
  const transport = state.transports[0], context = state.contexts[0]
  transport.start.mockReturnValue(.53)
  context.currentTime = .5
  await act(async () => { result.current.playFromEvent('missing-event') })
  context.currentTime = .51
  await act(async () => { result.current.setTempo(150) })
  expect(transport.reschedule.mock.calls[0].slice(1)).toEqual([0, 150, {}, false, undefined, .53, undefined])
})

it('invalidates a live audio settings response when playback reaches the end', async () => {
  const { result } = setup()
  await ready(result)
  let complete!: () => void
  state.resumes.push(() => new Promise<void>(resolve => { complete = resolve }))
  await act(async () => { result.current.setTempo(150) })
  act(() => {
    state.contexts[0].currentTime = result.current.totalBeats / 2 + .5
    const pending = [...frames.values()]
    frames.clear()
    pending.forEach(callback => callback(0))
  })
  await act(async () => { complete() })
  expect(state.transports[0].finish).toHaveBeenCalledOnce()
  expect(state.transports[0].reschedule).not.toHaveBeenCalled()
  expect(result.current.status).toBe('stopped')
  expect(result.current.positionBeat).toBe(0)
})

it('piano.lifecycle document replacement clears a previous document audio failure', async () => {
  const { result, rerender } = setup()
  state.resumes.push(() => Promise.reject(new Error('old document device failure')))
  await act(async () => { result.current.play() })
  expect(result.current.audioState).toBe('error')
  await act(async () => { rerender({ value: createWholeChordTieScore(true), mix: {} }) })
  expect(result.current.audioError).toBe('')
  expect(result.current.audioState).toBe('idle')
  expect(result.current.status).toBe('stopped')
})

it('piano.lifecycle an old resume rejection cannot replace a newer successful owner', async () => {
  const { result } = setup()
  let reject!: (error: Error) => void
  state.resumes.push(() => new Promise<void>((_, no) => { reject = no }))
  await act(async () => { result.current.play() })
  act(() => result.current.stop())
  await ready(result)
  await act(async () => { reject(new Error('stale failure')) })
  expect(result.current.status).toBe('playing')
  expect(result.current.audioState).toBe('ready')
  expect(result.current.audioError).toBe('')
})

it('piano.lifecycle unmount disposes audio and ignores pending completion', async () => {
  const { result, unmount } = setup()
  await act(async () => { result.current.play() })
  const sampler = state.samplers[0], context = state.contexts[0]
  unmount()
  await act(async () => { sampler.release() })
  expect(sampler.dispose).toHaveBeenCalledTimes(1)
  expect(context.close).toHaveBeenCalledTimes(1)
  expect(state.transports).toHaveLength(0)
  expect(frames.size).toBe(0)
})

it.each([
  { name: 'dotted quarter', tempo: { bpm: 97, beatUnit: 'quarter', dots: 1 }, quarterBpm: 145.5 },
  { name: 'half above the authoring limit', tempo: { bpm: 200, beatUnit: 'half' }, quarterBpm: 400 },
  { name: 'eighth below the authoring limit', tempo: { bpm: 40, beatUnit: 'eighth' }, quarterBpm: 20 },
  { name: 'dotted half', tempo: { bpm: 88, beatUnit: 'half', dots: 1 }, quarterBpm: 264 },
  { name: 'explicit quarter control', tempo: { bpm: 97, beatUnit: 'quarter' }, quarterBpm: 97 },
  { name: 'implicit quarter control', tempo: { bpm: 96 }, quarterBpm: 96 }
] as const)('piano.derived-tempo preserves $name for transport and cursor', async ({ tempo, quarterBpm }) => {
  const score = createWholeChordTieScore(false)
  score.tempo = tempo
  const before = structuredClone(score)
  const { result } = renderHook(() => useScorePlayback(score))
  expect(result.current.tempo).toBe(quarterBpm)
  await ready(result)
  expect(state.transports[0].start.mock.calls[0][2]).toBe(quarterBpm)
  act(() => { state.contexts[0].currentTime = 0.5; result.current.pause() })
  expect(result.current.positionBeat).toBeCloseTo(quarterBpm / 120, 10)
  expect(score).toEqual(before)
})

it('piano.derived-tempo keeps manual transport normalization separate from score conversion', () => {
  const { result } = setup()
  act(() => result.current.setTempo(310.7))
  expect(result.current.tempo).toBe(240)
  act(() => result.current.setTempo(39.1))
  expect(result.current.tempo).toBe(40)
  act(() => result.current.setTempo(97.4))
  expect(result.current.tempo).toBe(97)
})

it.each([
  { tempo: { bpm: 97, beatUnit: 'quarter', dots: 1 }, quarterBpm: 145.5 },
  { tempo: { bpm: 200, beatUnit: 'half' }, quarterBpm: 400 },
  { tempo: { bpm: 120, beatUnit: 'quarter' }, quarterBpm: 120 }
] as const)('piano.selected-derived-tempo resumes the performed beat at $quarterBpm without rewinding selection', async ({ tempo, quarterBpm }) => {
  const score = createImplicitTempoUnitFixture('global-implicit')
  score.tempo = tempo
  const before = structuredClone(score)
  const part = score.parts[0], staff = part.staves[0], measure = staff.measures[1], voice = measure.voices[0]
  const event = voice.events[0]
  const { result } = renderHook(() => useScorePlayback(score))
  await act(async () => result.current.playFromEvent(event.id, { partId: part.id, staffId: staff.id, measureId: measure.id, voiceId: voice.id }))
  await act(async () => state.samplers[0].release())
  const transport = state.transports[0]
  expect(transport.start.mock.calls[0].slice(1, 3)).toEqual([4, quarterBpm])
  expect(result.current.positionBeat).toBe(4)
  expect(result.current.activeEventId).toBe(event.id)

  act(() => { state.contexts[0].currentTime = 0.15; result.current.pause() })
  const retainedBeat = 4 + quarterBpm * 0.15 / 60
  expect(result.current.positionBeat).toBeCloseTo(retainedBeat, 10)
  expect(result.current.status).toBe('paused')
  transport.start.mockReturnValue(0.15)
  await act(async () => result.current.play())
  expect(transport.start).toHaveBeenCalledTimes(2)
  expect(transport.start.mock.calls[1][1]).toBeCloseTo(retainedBeat, 10)
  expect(transport.start.mock.calls[1][2]).toBe(quarterBpm)
  act(() => { state.contexts[0].currentTime = 0.20; result.current.pause() })
  expect(result.current.positionBeat).toBeCloseTo(4 + quarterBpm * 0.20 / 60, 10)
  expect(score).toEqual(before)
})

it.each(['audio device', 'sample preparation', 'first schedule'])(
  'retains the paused cursor and voices after a failed %s and an explicit retry', async phase => {
    const { result } = setup()
    await ready(result)
    const transport = state.transports[0]
    const snapshot = { voices: new Map([['0:0:0', { offsetSeconds: .5, velocity: 88 }]]), mixer: {} }
    transport.capturePause.mockReturnValue(snapshot)
    act(() => {
      result.current.setSustain(true)
      state.contexts[0].currentTime = .5
      result.current.pause()
    })
    const event = result.current.activeEvent
    const error = new Error(phase)
    if (phase === 'audio device') state.resumes.push(() => Promise.reject(error))
    if (phase === 'sample preparation') vi.spyOn(state.samplers[0], 'preparePitches').mockRejectedValueOnce(error)
    if (phase === 'first schedule') transport.start.mockImplementationOnce(() => { throw error })
    await act(async () => { result.current.play() })
    expect(result.current.audioError).toBe(phase)
    expect(result.current.status).toBe('paused')
    expect(result.current.activeEvent).toBe(event)
    expect(result.current.positionBeat).toBe(1)
    expect(frames.size).toBe(0)
    await act(async () => { result.current.play() })
    expect(transport.start.mock.calls.at(-1)[6]).toBe(snapshot)
    expect(result.current.status).toBe('playing')
    expect(result.current.audioError).toBe('')
  }
)

it('cancels partially scheduled piano previews without discarding paused playback', async () => {
  const { result } = setup()
  await ready(result)
  const transport = state.transports[0], piano = state.samplers[0]
  const snapshot = { voices: new Map([['0:0:0', { offsetSeconds: .5, velocity: 88, writtenHold: true }]]) }
  transport.capturePause.mockReturnValue(snapshot)
  act(() => { state.contexts[0].currentTime = .5; result.current.pause() })
  piano.stopAll.mockClear()
  piano.noteOff.mockImplementationOnce(() => { throw new Error('preview scheduling') })
  await act(async () => { await result.current.previewNote() })
  expect(result.current.audioError).toBe('preview scheduling')
  expect(result.current.previewing).toBe(false)
  expect(piano.stopAll.mock.invocationCallOrder.at(-1)).toBeGreaterThan(piano.noteOff.mock.invocationCallOrder[0])
  expect(result.current.status).toBe('paused')
  await act(async () => { result.current.play() })
  expect(transport.start.mock.calls.at(-1)[6]).toBe(snapshot)
})

it.each(['stop', 'jumpToStart'] as const)('clears the failed resume on explicit %s', async action => {
  const { result } = setup()
  await ready(result)
  const transport = state.transports[0]
  transport.capturePause.mockReturnValue({ voices: new Map([['0:0:0', { offsetSeconds: .5, velocity: 72 }]]) })
  act(() => { state.contexts[0].currentTime = .5; result.current.pause() })
  state.resumes.push(() => Promise.reject(new Error('not ready')))
  await act(async () => { result.current.play() })
  expect(result.current.status).toBe('paused')
  act(() => result.current[action]())
  await act(async () => { result.current.play() })
  const last = transport.start.mock.calls.at(-1)
  expect(last[1]).toBe(0)
  expect(last[6]).toBeUndefined()
})

it('ignores an older failed resume after another play took ownership', async () => {
  const { result } = setup()
  await ready(result)
  const transport = state.transports[0]
  const snapshot = { voices: new Map([['0:0:0', { offsetSeconds: .5, velocity: 72 }]]) }
  transport.capturePause.mockReturnValue(snapshot)
  act(() => { state.contexts[0].currentTime = .5; result.current.pause() })
  let reject!: (error: Error) => void
  state.resumes.push(() => new Promise<void>((_, fail) => { reject = fail }))
  await act(async () => { result.current.play() })
  await act(async () => { result.current.play() })
  await act(async () => { reject(new Error('obsolete')) })
  expect(result.current.audioError).toBe('')
  expect(result.current.status).toBe('playing')
  expect(transport.start.mock.calls.at(-1)[6]).toBe(snapshot)
  expect(frames.size).toBe(1)
})

it('starts the new timeline on the first commit, before passive effects, and cancels an old load on edit', async () => {
  const original = createWholeChordTieScore(false)
  const next = createPlaybackTimeline(original)
  const { result, rerender } = renderHook(({ score, immediate }) => {
    const playback = useScorePlayback(score, undefined, undefined, immediate ? next : undefined)
    useLayoutEffect(() => {
      if (immediate) playback.play()
    }, [immediate])
    return playback
  }, { initialProps: { score: original, immediate: false } })
  await act(async () => { result.current.play() })
  rerender({ score: { ...original }, immediate: false })
  await act(async () => { state.samplers[0].release() })
  expect(state.transports).toHaveLength(0)
  await act(async () => { rerender({ score: original, immediate: true }) })
  expect(state.transports[0].start).toHaveBeenCalledTimes(1)
  expect(state.transports[0].start.mock.calls[0][0]).toBe(next)
  expect(result.current.status).toBe('playing')
})
