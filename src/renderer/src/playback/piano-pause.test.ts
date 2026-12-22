import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PianoSampler } from './piano-sampler'
import { PianoTransport, writtenPedalHolds, type PianoMixer } from './piano-transport'
import type { PlaybackTimeline } from './timeline'

function rig(short = false) {
  const param = () => ({ value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), cancelAndHoldAtTime: vi.fn() })
  const layers: { velocity: number; offset: number }[] = []
  const context = {
    currentTime: 0, destination: {},
    createGain: () => ({ gain: param(), connect: vi.fn(), disconnect: vi.fn() }),
    createDynamicsCompressor: () => ({ threshold: param(), knee: param(), ratio: param(),
      attack: param(), release: param(), connect: vi.fn(), disconnect: vi.fn() }),
    createWaveShaper: () => ({ connect: vi.fn(), disconnect: vi.fn() }),
    createBufferSource: () => ({
      playbackRate: param(), buffer: { velocity: 0 }, connect: vi.fn(), stop: vi.fn(),
      start(_at: number, offset: number) { layers.push({ velocity: this.buffer.velocity, offset }) }
    })
  }
  const sampler = new PianoSampler(context as unknown as BaseAudioContext, 'https://example.test/piano/')
  const samples = [16, 48, 88, 120].map(velocity => ({ file: String(velocity), rootPitch: 60, velocity }))
  Object.assign(sampler, { manifest: { samples }, buffers: new Map(samples.map(({ file, velocity }) =>
    [file, { velocity, duration: short && velocity === 48 ? .3 : 4 }])) })
  return { transport: new PianoTransport(sampler), context, layers }
}

const event = (partId: string, velocity = 48, durationBeats = .5) => ({
  eventId: partId, partId, staffId: 's', voiceId: 'v', measureId: 'm', startBeat: 0,
  durationBeats, frequency: 261.6255653, velocityStart: velocity / 127 * .24,
  velocityEnd: 104 / 127 * .24, sampleHairpinVelocity: true as const
})
const score: PlaybackTimeline = { events: [event('A')], totalBeats: 4, tempoEvents: [],
  pedalEvents: [{ id: 'on', partId: 'A', startBeat: 0, value: 127 }, { id: 'off', partId: 'A', startBeat: 1.4, value: 0 }] }
const mix = (volume: number, muted = false): PianoMixer => ({ A: { volume, muted, solo: false } })
beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

it.each([.2, .8])('preserves the attack layer and elapsed sample time across paused settings at beat %s', beat => {
  const { transport, context, layers } = rig()
  context.currentTime = transport.start(score, 0, 120, {}) + beat / 2
  const held = transport.capturePause()
  transport.stop()
  layers.length = 0
  transport.start(score, beat, 72, mix(.65), false, undefined, held)
  expect(layers).toEqual([{ velocity: 48, offset: expect.closeTo(beat / 2, 8) }])
})

it.each([false, true])('distinguishes an exhausted sample from a previously muted part (%s)', muted => {
  const { transport, context, layers } = rig(true)
  const long = { ...score, events: [event('A', 48, 2), event('B', 88, 2)], pedalEvents: [] }
  context.currentTime = transport.start(long, 0, 120, mix(1, muted)) + .4
  const held = transport.capturePause()
  transport.stop()
  layers.length = 0
  transport.start(long, .8, 240, {}, false, undefined, held)
  expect(layers).toEqual([...(muted ? [{ velocity: 48, offset: .2 }] : []), { velocity: 88, offset: .4 }])
})

it('releasing and pressing the pedal during pause retains only the written hold and key', () => {
  const { transport, context, layers } = rig()
  const three = { ...score, events: [event('A'), event('B', 88, 2), event('C', 120)] }
  context.currentTime = transport.start(three, 0, 120, {}, true) + .4
  const held = transport.capturePause()
  expect(held.voices?.size).toBe(3)
  transport.stop()
  layers.length = 0
  transport.start(three, .8, 60, {}, true, undefined, { ...held, voices: writtenPedalHolds(held.voices) })
  expect(layers).toEqual([{ velocity: 48, offset: .4 }, { velocity: 88, offset: .4 }])
})

it.each(['pause', 'mixer'])('keeps the current sample during the lead before resume (%s)', action => {
  const { transport, context, layers } = rig()
  context.currentTime = transport.start(score, 0, 120, {}) + .4
  const held = transport.capturePause()
  transport.stop()
  const start = transport.start(score, .8, 60, {}, false, undefined, held)
  context.currentTime = start - .02
  layers.length = 0
  if (action === 'pause') {
    const again = transport.capturePause()
    transport.stop()
    transport.start(score, .8, 60, mix(.6), false, undefined, again)
  } else {
    transport.reschedule(score, .8, 60, mix(.6), false, undefined, start)
  }
  expect(layers).toEqual([{ velocity: 48, offset: .4 }])
})
