import { describe, expect, it, vi } from 'vitest'
import { PianoSampler, pianoSampleUrl, selectPianoSamples, type PianoSample } from './piano-sampler'
import { PianoTransport } from './piano-transport'
import type { PlaybackTimeline } from './timeline'

const samples: PianoSample[] = [16, 48, 88, 120].map(velocity => ({
  file: `C4v${velocity}.ogg`, rootPitch: 60, velocity, sha256: '0'.repeat(64)
}))

function prepared(sampleDurations: Record<number, number> = {}) {
  const param = () => ({ value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(),
    cancelAndHoldAtTime: vi.fn(), cancelScheduledValues: vi.fn() })
  const nodes: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>;
    onended?: () => void }[] = []
  const gains: { gain: ReturnType<typeof param>; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[] = []
  const context = {
    currentTime: 0, destination: {},
    createGain: () => { const node = { gain: param(), connect: vi.fn(), disconnect: vi.fn() }
      gains.push(node); return node },
    createDynamicsCompressor: () => ({ threshold: param(), knee: param(), ratio: param(),
      attack: param(), release: param(), connect: vi.fn(), disconnect: vi.fn() }),
    createWaveShaper: () => ({ curve: undefined, oversample: 'none', connect: vi.fn(), disconnect: vi.fn() }),
    createBufferSource: () => {
      const node = { buffer: undefined, playbackRate: param(), connect: vi.fn(), disconnect: vi.fn(),
        start: vi.fn(), stop: vi.fn(), onended: undefined }
      nodes.push(node); return node
    }
  }
  const sampler = new PianoSampler(context as unknown as BaseAudioContext, 'https://local/piano/manifest.json')
  sampler.manifest = { version: 1, id: 'unit-fixture', samples, attribution: 'Test',
    license: 'CC-BY-3.0', licenseUrl: 'https://example.org', changes: 'test' }
  Object.assign(sampler, { buffers: new Map(samples.map(s => [s.file, { duration: sampleDurations[s.velocity] ?? 12 }])) })
  return { sampler, nodes, gains, context }
}

describe('piano sampler lifecycle', () => {
  it.each([1, 2])('detaches a rejected layer %i and cancels its siblings before a retry', failing => {
    const { sampler, context, nodes } = prepared()
    const create = context.createBufferSource
    const layers: ReturnType<typeof create>[] = []
    vi.spyOn(context, 'createBufferSource').mockImplementation(() => {
      const layer = create()
      layers.push(layer)
      if (layers.length === failing) layer.start.mockImplementationOnce(() => { throw new Error('layer') })
      return layer
    })
    expect(() => sampler.noteOn('test', 60, 68, .03)).toThrow('layer')
    expect(layers[failing - 1].disconnect).toHaveBeenCalledOnce()
    if (failing === 2) {
      expect(nodes[0].stop).toHaveBeenCalledWith(0)
      nodes[0].onended?.()
    }
    sampler.stopAll()
    expect(layers[failing - 1].stop).not.toHaveBeenCalled()
    sampler.noteOn('test', 60, 68, .05)
    expect(sampler.captureSoundingVoices(.1).size).toBe(1)
  })

  it.each(['before', 'after'])('keeps the earlier release with a loop limit applied %s note-off', order => {
    const { sampler, nodes } = prepared()
    sampler.noteOn('short', 60, 64, .1)
    if (order === 'before') sampler.limitNoteAt('short', 4)
    sampler.noteOff('short', .5)
    if (order === 'after') sampler.limitNoteAt('short', 4)
    expect(nodes).toHaveLength(2)
    for (const node of nodes) expect(node.stop).toHaveBeenLastCalledWith(.73)
  })

  it.each(['before', 'after'])('keeps the loop fade separate when the boundary is set %s key release', order => {
    const { sampler, nodes, gains } = prepared()
    sampler.noteOn('chord', 60, 64, .03)
    const layers = gains.slice(-2)
    if (order === 'before') sampler.limitNoteAt('chord', .657)
    sampler.noteOff('chord', .45)
    if (order === 'after') sampler.limitNoteAt('chord', .657)
    const boundary = gains.at(-1)!
    for (const layer of layers) {
      expect(layer.gain.cancelAndHoldAtTime.mock.calls).toEqual([[.45]])
      expect(layer.connect).toHaveBeenLastCalledWith(boundary)
    }
    expect(boundary.gain.setValueAtTime).toHaveBeenCalledWith(1, .652)
    expect(boundary.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, .657)
    sampler.setSustain(true, .3)
    sampler.setSustain(false, .52)
    expect(boundary.gain.linearRampToValueAtTime).toHaveBeenCalledTimes(1)
    for (const node of nodes) expect(node.stop).toHaveBeenLastCalledWith(.657)
    nodes[0].onended?.()
    expect(boundary.disconnect).not.toHaveBeenCalled()
    nodes[1].onended?.()
    expect(boundary.disconnect).toHaveBeenCalledOnce()
  })

  it('tightens a loop fade in place without extending a release or a shorter sample', () => {
    const { sampler, nodes, gains } = prepared({ 48: .3 })
    sampler.noteOn('held', 60, 64, .1)
    const count = gains.length
    sampler.noteOff('held', .5)
    sampler.limitNoteAt('held', 1.2)
    sampler.limitNoteAt('held', 1.5)
    sampler.limitNoteAt('held', 1.2)
    sampler.limitNoteAt('held', .8)
    expect(gains).toHaveLength(count + 1)
    const level = gains.at(-1)!.gain
    expect(level.linearRampToValueAtTime.mock.calls).toEqual([[0, 1.2], [0, .8]])
    expect(level.cancelScheduledValues).toHaveBeenCalledTimes(2)
    expect(nodes[1].stop).toHaveBeenLastCalledWith(.73)
    sampler.setSustain(true, .4)
    expect(nodes[0].stop).toHaveBeenLastCalledWith(.4)
    expect(nodes[1].stop).toHaveBeenLastCalledWith(.8)
  })

  it('restores the loop limit on pedal catch and releases early again on pedal up', () => {
    const { sampler, nodes } = prepared()
    sampler.noteOn('pedal', 60, 48, .1)
    sampler.limitNoteAt('pedal', 4)
    sampler.noteOff('pedal', .5)
    sampler.setSustain(true, .4)
    expect(nodes[0].stop).toHaveBeenLastCalledWith(4)
    sampler.setSustain(false, .8)
    expect(nodes[0].stop).toHaveBeenLastCalledWith(1.03)
  })

  it('cancels even a voice retired by polyphony before its future loop attack',()=>{
    const {sampler,nodes}=prepared()
    for(let i=0;i<130;i++){sampler.noteOn('lap-'+i,60,48,.5);sampler.limitNoteAt('lap-'+i,.6)}
    sampler.stopAll()
    for(const node of nodes)expect(node.stop.mock.calls.at(-1)?.[0]).toBeLessThan(.02)
  })
  it('keeps a loop boundary voice cancellable and prevents pedal release from extending it',()=>{
    const {sampler,nodes,context}=prepared()
    sampler.setSustain(true);sampler.noteOn('lap0',60,48,.1);sampler.limitNoteAt('lap0',1)
    sampler.noteOff('lap0',.5);sampler.setSustain(false,.7)
    expect(nodes[0].stop.mock.calls.every(call=>call[0]<=1)).toBe(true)
    sampler.setSustain(true,.6);expect(nodes[0].stop.mock.calls.at(-1)?.[0]).toBeLessThanOrEqual(1)
    expect(sampler.activeVoices).toBe(1);context.currentTime=.2;sampler.stopAll()
    expect(nodes[0].stop.mock.calls.at(-1)?.[0]).toBeLessThan(.3);expect(sampler.activeVoices).toBe(0)
  })

  it('does not extend the old loop source when the live settings fade reaches the boundary', () => {
    const { sampler, nodes, context } = prepared()
    sampler.noteOn('last-lap-note', 60, 48, .5)
    sampler.limitNoteAt('last-lap-note', 1)
    context.currentTime = .999
    sampler.stopAll(.002)
    expect(nodes[0].stop).toHaveBeenLastCalledWith(1)
  })

  it('escapes sharp-note filenames in both web and packaged file URLs', () => {
    expect(pianoSampleUrl('D#4v11.ogg', 'file:///app/piano/manifest.json'))
      .toBe('file:///app/piano/D%234v11.ogg')
  })

  it('crossfades actual layers with weights summing to one', () => {
    const layers = selectPianoSamples(samples, 61, 64)
    expect(layers.map(l => l.sample.velocity)).toEqual([48, 88])
    expect(layers.reduce((sum, l) => sum + l.weight, 0)).toBeCloseTo(1)
  })

  it.each([false, true])('starts a stop fade at the held level before a queued release (loop %s)', loop => {
    const { sampler, gains, context } = prepared()
    sampler.noteOn('queued', 60, 48, .05, 0, [{ after: 0, velocity: 48 }, { after: .2, velocity: 80 }])
    const gain = gains.at(-1)!.gain
    if (loop) sampler.limitNoteAt('queued', .59)
    sampler.noteOff('queued', .42)
    context.currentTime = .35
    sampler.stopAll()
    expect(gain.setValueAtTime).toHaveBeenLastCalledWith(.35 + .65 * 80 / 127, .35)
    expect(gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, .35 + .015)
    context.currentTime = .36
    sampler.stopAll(.002)
    expect(gain.setValueAtTime).toHaveBeenCalledTimes(2)
  })

  it.each([.051, .16, .48])('keeps the running attack, hairpin or release level when stopping at %s', at => {
    const { sampler, gains, context } = prepared()
    sampler.noteOn('curve', 60, 48, .05, 0, [{ after: 0, velocity: 48 }, { after: .2, velocity: 80 }])
    const gain = gains.at(-1)!.gain
    sampler.noteOff('curve', .42)
    context.currentTime = at
    sampler.stopAll()
    expect(gain.setValueAtTime).toHaveBeenCalledTimes(1)
    expect(gain.cancelAndHoldAtTime).toHaveBeenLastCalledWith(at)
  })

  it('anchors a hairpin ending on the exact release frame before fading out', () => {
    const { sampler, gains } = prepared()
    const end = 15487 / 44100
    sampler.noteOn('phrase', 60, 48, .05, 0, [{ after: 0, velocity: 48 }, { after: end - .05, velocity: 104 }])
    const gain = gains.at(-1)!.gain
    sampler.noteOff('phrase', end)
    expect(gain.setValueAtTime).toHaveBeenLastCalledWith(.35 + .65 * 104 / 127, end)
    expect(gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, end + .22)
  })

  it('stops at the live gain when the scheduled release cuts through a hairpin', () => {
    const { sampler, gains, context } = prepared()
    sampler.noteOn('cut', 60, 48, .05, 0, [{ after: 0, velocity: 48 }, { after: .36, velocity: 104 }])
    const gain = gains.at(-1)!.gain
    sampler.noteOff('cut', .36)
    context.currentTime = .35
    gain.value = .83
    sampler.stopAll(.002)
    expect(gain.setValueAtTime).toHaveBeenLastCalledWith(.83, .35)
    expect(gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, .35 + .002)
  })

  it('anchors an ordinary sample through its future release and restores the hold when pedalled', () => {
    const { sampler, gains, nodes } = prepared()
    sampler.noteOn('held', 60, 48, .1)
    const gain = gains.at(-1)!.gain
    const level = .35 + .65 * 48 / 127
    expect(gain.linearRampToValueAtTime).toHaveBeenNthCalledWith(1, level, .1 + .002)
    expect(gain.linearRampToValueAtTime).toHaveBeenNthCalledWith(2, level, 12.1)

    sampler.noteOff('held', .5)
    expect(gain.cancelAndHoldAtTime).toHaveBeenLastCalledWith(.5)
    expect(gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, .72)
    sampler.setSustain(true, .4)
    expect(gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(level, 12.1)
    sampler.setSustain(false, 1)
    expect(gain.cancelAndHoldAtTime).toHaveBeenLastCalledWith(1)
    expect(nodes[0].stop).toHaveBeenLastCalledWith(1.23)
  })

  it('anchors the held level at a fractional-sample release on pedal retake', () => {
    const { sampler, gains, nodes } = prepared()
    const lift = .450651340996168
    const end = .760996168582375
    sampler.noteOn('caught', 60, 48, .03, 0, [{ after: 0, velocity: 48 }, { after: .3, velocity: 80 }])
    const envelope = gains.at(-1)!.gain
    sampler.noteOff('caught', lift)
    sampler.limitNoteAt('caught', end)
    sampler.setSustain(true, .234)
    expect(envelope.setValueAtTime).toHaveBeenLastCalledWith(.35 + .65 * 80 / 127, lift)
    expect(nodes[0].stop).toHaveBeenLastCalledWith(end)
    sampler.setSustain(false, .512)
    expect(envelope.setValueAtTime).toHaveBeenLastCalledWith(.35 + .65 * 80 / 127, .512)
    expect(envelope.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, .732)
    expect(nodes[0].stop).toHaveBeenLastCalledWith(.742)
  })

  it('keeps just the marked part held when manual pedal lifts inside an authored retake', () => {
    const { sampler, nodes, gains, context } = prepared()
    const transport = new PianoTransport(sampler)
    const notes = ['pedalled', 'dry'].map((partId, index) => ({
      eventId: partId, partId, staffId: partId, measureId: 'm', voiceId: 'v', startBeat: index / 4,
      durationBeats: 1, frequency: 261.6255653, velocityStart: 48 / 127 * .24, velocityEnd: 48 / 127 * .24
    }))
    const timeline: PlaybackTimeline = {
      events: notes, totalBeats: 4, tempoEvents: [],
      pedalEvents: [[0, 127], [2, 0], [2, 127], [3.5, 0]].map(([startBeat, value], index) => ({
        id: String(index), partId: 'pedalled', startBeat, value
      }))
    }
    vi.useFakeTimers()
    try {
      const origin = transport.start(timeline, 0, 120, {}, true)
      context.currentTime = origin + .5
      vi.advanceTimersByTime(20)
      context.currentTime = origin + 1.17
      sampler.setSustain(false)
      expect(nodes).toHaveLength(2)
      expect(nodes[0].stop.mock.calls.at(-1)?.[0]).toBeCloseTo(origin + 1.75 + .23, 8)
      expect(nodes[1].stop.mock.calls.at(-1)?.[0]).toBeCloseTo(origin + 1.17 + .23, 8)

      // Re-press before the replacement release and then lift after the mark.
      context.currentTime = origin + 1.3
      sampler.setSustain(true)
      expect(gains.at(-2)!.gain.cancelAndHoldAtTime).toHaveBeenLastCalledWith(origin + 1.75)
      expect(nodes[0].stop.mock.calls.at(-1)?.[0]).toBeCloseTo(origin + 12, 8)
      expect(nodes[1].stop.mock.calls.at(-1)?.[0]).toBeCloseTo(origin + 1.17 + .23, 8)
      context.currentTime = origin + 1.9
      sampler.setSustain(false)
      expect(nodes[0].stop.mock.calls.at(-1)?.[0]).toBeCloseTo(origin + 1.9 + .23, 8)
    } finally {
      transport.stop()
      vi.useRealTimers()
    }
  })

  it.each(['mixer change', 'pause', 'pedal lift while paused'])('holds a retaken note through a %s until the written lift', action => {
    const { sampler, nodes, context } = prepared()
    const transport = new PianoTransport(sampler)
    const timeline: PlaybackTimeline = {
      events: [{ eventId: 'a', partId: 'p', staffId: 's', measureId: 'm', voiceId: 'v',
        startBeat: 0, durationBeats: 1, frequency: 261.6255653, velocityStart: 48 / 127 * .24, velocityEnd: 48 / 127 * .24 }],
      totalBeats: 4, tempoEvents: [],
      pedalEvents: [[0, 127], [2, 0], [2, 127], [3.5, 0]].map(([startBeat, value], i) => ({
        id: String(i), partId: 'p', startBeat, value
      }))
    }
    vi.useFakeTimers()
    try {
      const origin = transport.start(timeline, 0, 120, {}, true)
      context.currentTime = origin + .5
      vi.advanceTimersByTime(20)
      context.currentTime = origin + 1.1
      if (action !== 'pedal lift while paused') sampler.setSustain(false)
      const mixer = { p: { muted: false, solo: false, volume: .5 } }
      context.currentTime = origin + 1.25
      const at = action === 'mixer change'
        ? transport.reschedule(timeline, 2.5, 120, mixer, false, undefined, context.currentTime)
        : transport.start(timeline, 2.5, 120, mixer, false, undefined, transport.capturePause())
      expect(nodes).toHaveLength(2)
      expect(nodes[1].start.mock.calls[0][1]).toBeCloseTo(1.25)
      expect(nodes[1].stop.mock.calls.at(-1)?.[0]).toBeCloseTo(at + .5 + .23, 8)
      context.currentTime = at + .1
      expect(transport.captureManualSustain().get('0:0:0')?.offsetSeconds).toBeCloseTo(1.35)
      context.currentTime = at + .51
      expect(transport.captureManualSustain().size).toBe(0)
    } finally {
      transport.stop()
      vi.useRealTimers()
    }
  })

  it('drops a stale manual snapshot on resume with the pedal off', () => {
    const { sampler, nodes, context } = prepared()
    const transport = new PianoTransport(sampler)
    const timeline: PlaybackTimeline = {
      events: ['wet', 'dry'].map(partId => ({
        eventId: partId, partId, staffId: partId, measureId: 'm', voiceId: 'v',
        startBeat: 0, durationBeats: 1, frequency: 261.6255653, velocityStart: 48 / 127 * .24, velocityEnd: 48 / 127 * .24
      })),
      totalBeats: 4, tempoEvents: [],
      pedalEvents: [{ id: 'take', partId: 'wet', startBeat: 2, value: 127 },
        { id: 'lift', partId: 'wet', startBeat: 3.5, value: 0 }]
    }
    vi.useFakeTimers()
    try {
      const origin = transport.start(timeline, 0, 120, {}, true)
      context.currentTime = origin + 1.25
      const held = transport.captureManualSustain()
      expect(held.size).toBe(2)
      const start = transport.start(timeline, 2.5, 120, {}, false, undefined, transport.capturePause())
      expect(nodes).toHaveLength(3)
      expect(nodes[2].stop.mock.calls.at(-1)?.[0]).toBeCloseTo(start + .5 + .23, 8)
    } finally {
      transport.stop()
      vi.useRealTimers()
    }
  })

  it('keeps the sounding layer and future attacks through a tempo change without reviving ended samples', () => {
    const { sampler, nodes, context } = prepared({ 48: .4 })
    const transport = new PianoTransport(sampler)
    const timeline: PlaybackTimeline = {
      events: [
        { startBeat: 0, durationBeats: 4, velocity: 48 },
        { startBeat: .25, durationBeats: 1, velocity: 88 },
        { startBeat: 2.5, durationBeats: 1, velocity: 88 }
      ].map(({ startBeat, durationBeats, velocity }, index) => ({
        eventId: String(index), partId: 'p', staffId: 's', measureId: 'm', voiceId: 'v',
        startBeat, durationBeats, frequency: 261.6255653, velocityStart: velocity / 127 * .24,
        velocityEnd: velocity / 127 * .24
      })),
      tempoEvents: [], totalBeats: 4
    }
    vi.useFakeTimers()
    try {
      const origin = transport.start(timeline, 0, 120, {}, true)
      context.currentTime = origin + .7
      vi.advanceTimersByTime(20)
      const at = context.currentTime
      expect(nodes).toHaveLength(3)
      expect([...sampler.captureSoundingVoices(at).keys()]).toEqual(['1:0:0'])

      transport.reschedule(timeline, 1.4, 240, {}, true, undefined, at)
      expect(nodes).toHaveLength(5)
      expect(nodes[2].stop).toHaveBeenLastCalledWith(at)
      expect(nodes[3].start.mock.calls[0][0]).toBe(at)
      expect(nodes[3].start.mock.calls[0][1]).toBeCloseTo(.575)
      expect(nodes[4].start.mock.calls[0][0]).toBeCloseTo(at + (2.5 - 1.4) / 4)
      expect(nodes[4].start.mock.calls[0][1]).toBe(0)
      sampler.setSustain(false)
      expect(nodes[3].stop.mock.calls.at(-1)?.[0]).toBeCloseTo(at + .23)
    } finally {
      transport.stop()
      vi.useRealTimers()
    }
  })

  it('captures only sounding deferred voices and skips an ended layer when restoring the offset', () => {
    const { sampler, nodes, context } = prepared({ 48: .4 })
    sampler.setSustain(true)
    sampler.noteOn('layered', 60, 68, .2, .1)
    sampler.noteOff('layered', .4)
    sampler.noteOn('ended', 60, 48, .1)
    sampler.noteOff('ended', .3)
    sampler.noteOn('future attack', 60, 88, .9)
    sampler.noteOff('future attack', 1)
    sampler.noteOn('held key', 60, 88, .2)
    sampler.noteOff('held key', 1.1)

    context.currentTime = .8
    // The shorter layer can already be over even if its onended event has not run.
    const paused = sampler.captureManualSustain(context.currentTime)
    expect([...paused.keys()]).toEqual(['layered'])
    expect(paused.get('layered')?.offsetSeconds).toBeCloseTo(.7, 8)
    sampler.stopAll()
    sampler.noteOn('restored', 60, 68, 1, paused.get('layered')?.offsetSeconds)
    const recreated = nodes.slice(5).filter(node => node.start.mock.calls.length)
    expect(recreated).toHaveLength(1)
    expect(recreated[0].start.mock.calls[0][1]).toBeCloseTo(.7, 8)
  })

  it('resumes a manual tail beside an authored pedal voice at the original offset and releases it on pedal-up', () => {
    const { sampler, context, nodes, gains } = prepared()
    const transport = new PianoTransport(sampler)
    const timeline: PlaybackTimeline = {
      events: ['written', 'manual'].map((partId, index) => ({
        eventId: partId, partId, staffId: partId, measureId: 'm', voiceId: 'v', startBeat: index / 4,
        durationBeats: 1, frequency: 261.6255653, velocityStart: 48 / 127 * .24, velocityEnd: 48 / 127 * .24
      })),
      totalBeats: 4, tempoEvents: [],
      pedalEvents: [{ id: 'down', partId: 'written', startBeat: 0, value: 127 },
        { id: 'up', partId: 'written', startBeat: 2, value: 0 }]
    }
    vi.useFakeTimers()
    try {
      const origin = transport.start(timeline, 0, 120, {}, true)
      context.currentTime = origin + .78
      vi.advanceTimersByTime(20)
      const held = transport.captureManualSustain()
      expect([...held.keys()]).toEqual(['1:0:0'])
      expect(held.get('1:0:0')?.offsetSeconds).toBeCloseTo(.655, 8)

      // Tempo can change while paused, but the captured sample's position is physical time.
      const mixer = { manual: { muted: false, solo: false, volume: .5 } }
      const resume = transport.start(timeline, 1.56, 60, mixer, true, undefined, { voices: held })
      const restored = nodes.slice(2)
      expect(restored).toHaveLength(2)
      expect(restored[0].start.mock.calls[0][1]).toBeCloseTo(1.56, 8)
      expect(restored[1].start.mock.calls[0][1]).toBeCloseTo(.655, 8)
      expect(gains.at(-1)!.gain.linearRampToValueAtTime.mock.calls[0][0]).toBeCloseTo(.35 + .65 * 24 / 127, 8)
      context.currentTime = resume + .05
      sampler.setSustain(false)
      expect(restored[0].stop.mock.calls.at(-1)?.[0]).toBeCloseTo(resume + .44 + .23, 8)
      expect(restored[1].stop.mock.calls.at(-1)?.[0]).toBeCloseTo(resume + .05 + .23, 8)
    } finally {
      transport.stop()
      vi.useRealTimers()
    }
  })

  it('cancels a future attack even when it falls within the playback stop fade', () => {
    const { sampler, nodes, context } = prepared()
    sampler.noteOn('future', 60, 48, .504)
    context.currentTime = .5
    sampler.stopAll()
    expect(nodes[0].stop).toHaveBeenLastCalledWith(.5)
  })

  it('keeps repeated same-pitch note instances independent', () => {
    const { sampler, nodes } = prepared()
    sampler.noteOn('a', 60, 48, .1)
    sampler.noteOn('b', 60, 48, .2)
    sampler.noteOff('a', .5)
    expect(nodes[0].stop).toHaveBeenCalledWith(.73)
    expect(nodes[1].stop).not.toHaveBeenCalled()
    expect(sampler.activeVoices).toBe(2)
    nodes[0].onended?.()
    expect(sampler.activeVoices).toBe(1)
  })

  it('automates only the scheduled sample voice and cancels its curve on stop', () => {
    const { sampler, nodes, gains, context } = prepared()
    sampler.noteOn('hairpin', 60, 48, .1, 0, [{ after: 0, velocity: 48 }, { after: .4, velocity: 80 }])
    sampler.noteOn('neighbor', 60, 48, .2)
    const [hairpin, neighbor] = gains.slice(-2).map(node => node.gain)
    expect(nodes.map(node => node.start.mock.calls)).toEqual([[[.1, 0]], [[.2, 0]]])
    expect(hairpin.linearRampToValueAtTime).toHaveBeenNthCalledWith(2, .35 + .65 * 80 / 127, .5)
    expect(hairpin.linearRampToValueAtTime).toHaveBeenLastCalledWith(.35 + .65 * 80 / 127, 12.1)
    expect(neighbor.linearRampToValueAtTime.mock.calls.map(([level]) => level))
      .toEqual([.35 + .65 * 48 / 127, .35 + .65 * 48 / 127])
    context.currentTime = .25
    sampler.stopAll()
    expect(hairpin.cancelAndHoldAtTime).toHaveBeenLastCalledWith(.25)
    expect(hairpin.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, .265)
    expect(nodes[0].stop).toHaveBeenLastCalledWith(.266)
  })

  it('keeps the reached gain under pedal until the original pedal release', () => {
    const { sampler, nodes, gains } = prepared()
    sampler.noteOn('held', 60, 48, .1, 0, [{ after: 0, velocity: 48 }, { after: .25, velocity: 80 }])
    sampler.noteOff('held', .5)
    sampler.setSustain(true, .4)
    const gain = gains.at(-1)!.gain
    expect(gain.linearRampToValueAtTime).toHaveBeenNthCalledWith(2, .35 + .65 * 80 / 127, .35)
    expect(gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(.35 + .65 * 80 / 127, 12.1)
    expect(nodes[0].stop).toHaveBeenLastCalledWith(12.1)
    sampler.setSustain(false, 1)
    expect(gain.cancelAndHoldAtTime).toHaveBeenLastCalledWith(1)
    expect(nodes[0].stop).toHaveBeenLastCalledWith(1.23)
  })

  it('holds key releases under pedal and releases at pedal-up', () => {
    const { sampler, nodes } = prepared()
    sampler.setSustain(true)
    sampler.noteOn('a', 60, 48, .1)
    sampler.noteOff('a', .5)
    expect(nodes[0].stop).not.toHaveBeenCalled()
    sampler.setSustain(false, 1)
    expect(nodes[0].stop).toHaveBeenLastCalledWith(1.23)
  })

  it('pedal-down cancels a future note-off scheduled by lookahead', () => {
    const { sampler, nodes } = prepared()
    sampler.noteOn('a', 60, 48, .1)
    sampler.noteOff('a', .5)
    sampler.setSustain(true, .4)
    expect(nodes[0].stop).toHaveBeenLastCalledWith(12.1)
    sampler.setSustain(false, .45)
    // The key is still held until .5; pedal-up must not release it early.
    expect(nodes[0].stop).toHaveBeenLastCalledWith(.73)
  })

  it('steals bounded voices and stopAll clears every pending instance', () => {
    const { sampler, nodes } = prepared()
    for (let i = 0; i < 130; i++) sampler.noteOn(String(i), 60, 48, .1)
    expect(sampler.activeVoices).toBe(128)
    expect(nodes[0].stop).toHaveBeenCalled()
    sampler.stopAll()
    expect(sampler.activeVoices).toBe(0)
    expect(nodes.every(n => n.stop.mock.calls.length > 0)).toBe(true)
  })

  it('keeps the sample clock through consecutive late mixer changes', () => {
    const { sampler, nodes, context } = prepared()
    sampler.noteOn('voice', 72, 48, .1)
    for (const [index, at] of [.6, .9].entries()) {
      const position = sampler.captureSoundingVoices(at).get('voice')!
      context.currentTime = at + .012
      sampler.noteOn('voice', 72, 48, at, position.offsetSeconds)
      // This note plays a C4 sample at double speed.
      expect(nodes[index + 1].start.mock.calls[0][1]).toBeCloseTo((context.currentTime - .1) * 2, 8)
    }
    expect(sampler.captureSoundingVoices(1).get('voice')?.offsetSeconds).toBeCloseTo(.9, 8)
  })

  it('skips a layer that ended between a mixer snapshot and a late start', () => {
    const { sampler, nodes, context } = prepared({48: .505})
    context.currentTime = .612
    sampler.noteOn('held', 60, 68, .6, .5)
    expect(nodes[0].start).not.toHaveBeenCalled()
    expect(nodes[1].start).toHaveBeenCalledWith(.612, .512)
  })

  it('keeps the attack of a late new note and the offset of a future resume', () => {
    const { sampler, nodes, context } = prepared()
    context.currentTime = .612
    sampler.noteOn('new', 60, 48, .6)
    sampler.noteOn('future', 60, 48, .75, .5)
    expect(nodes[0].start).toHaveBeenCalledWith(.612, 0)
    expect(nodes[1].start).toHaveBeenCalledWith(.75, .5)
  })

  it('resumes a held note from sample offset rather than restarting its attack', () => {
    const { sampler, nodes } = prepared()
    sampler.noteOn('a', 60, 48, .1, 2)
    expect(nodes[0].start).toHaveBeenCalledWith(.1, 2)
    expect(() => sampler.noteOn('bad', 200, 48, 0)).toThrow()
  })
})
