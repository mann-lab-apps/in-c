export interface PianoSample {
  rootPitch: number
  velocity: number
  file: string
  sha256: string
}

export interface PianoManifest {
  version: number
  id: string
  attribution: string
  license: string
  licenseUrl: string
  changes: string
  samples: PianoSample[]
}

export interface PianoVelocityPoint {
  /** Seconds from the scheduled sample start, on the audio clock. */
  after: number
  velocity: number
}

export interface PianoVoicePosition {
  /** The key or written pedal keeps this voice sounding without the manual pedal. */
  writtenHold?: true
  offsetSeconds: number
  velocity: number
}

export const PIANO_ATTACK_SECONDS = .002
const RELEASE_STOP_SECONDS = .23

interface Voice {
  id: string
  sources: AudioBufferSourceNode[]
  gains: GainNode[]
  startedAt: number
  offsetSeconds: number
  velocity: number
  releaseAt?: number
  deferred: boolean
  retaken?: boolean
  offAt?: number
  scorePedalRelease?: (time: number) => number
  naturalEnds: number[]
  tailAt: number
  tailGains: Map<GainNode, number>
  endLimit?: number
  loopGain?: GainNode
}

// Stopping or releasing a sample cancels the rest of its velocity curve.
// The loop boundary has an independent fade across all layers of the voice.
function scheduleSampleGain(gain: AudioParam, weight: number, velocity: number, at: number, start: number,
  naturalEnd: number, curve: readonly PianoVelocityPoint[] = []): number {
  const amplitude = (value: number) => weight * (.35 + .65 * value / 127)
  const attackEnd = start + PIANO_ATTACK_SECONDS
  const elapsed = attackEnd - at
  let index = 1
  while (index < curve.length && curve[index].after <= elapsed) index++
  const previous = curve[index - 1]
  const next = curve[index]
  let attackVelocity = previous?.velocity ?? velocity
  if (previous && next) {
    const progress = (elapsed - previous.after) / (next.after - previous.after)
    attackVelocity += (next.velocity - previous.velocity) * progress
  }
  gain.setValueAtTime(0, start)
  gain.linearRampToValueAtTime(amplitude(attackVelocity), attackEnd)
  for (; index < curve.length; index++) {
    const point = curve[index]
    gain.linearRampToValueAtTime(amplitude(point.velocity), at + point.after)
  }
  const last = curve.at(-1)
  const tailGain = amplitude(last?.velocity ?? velocity)
  // A future ramp lets Chromium's cancelAndHoldAtTime anchor a later fade
  // at its requested time. Without it the fade starts at the last curve point.
  if (naturalEnd > Math.max(attackEnd, at + (last?.after ?? 0))) gain.linearRampToValueAtTime(tailGain, naturalEnd)
  return tailGain
}

const safetyCurve = Float32Array.from({ length: 65537 }, (_, i) => {
  const value = (i / 65536 * 2 - 1) * 4
  const magnitude = Math.abs(value)
  return magnitude <= .85 ? value : Math.sign(value) * (.85 + .14 * Math.tanh((magnitude - .85) / .14))
})

/** Four recorded velocity layers. No synthesized replacement on load failure. */
export class PianoSampler {
  readonly maxVoices = 128
  readonly engineVersion = 'sample-layers-v3-demand-cache'
  manifest?: PianoManifest
  decodedBytes = 0
  private buffers = new Map<string, AudioBuffer>()
  private voices = new Map<string, Voice>()
  // A stolen future voice is still cancelable until its actual source ends.
  private retiredVoices=new Set<Voice>()
  private master: GainNode
  private compressor: DynamicsCompressorNode
  private limiterInput: GainNode
  private limiter: WaveShaperNode
  private loading?: Promise<void>
  private disposed = false
  private pedalDown = false

  constructor(readonly context: BaseAudioContext,
    private manifestUrl = new URL('piano/manifest.json', document.baseURI).href) {
    this.master = context.createGain()
    this.master.gain.value = 0.7
    this.compressor = context.createDynamicsCompressor()
    this.compressor.threshold.value = -10
    this.compressor.knee.value = 6
    this.compressor.ratio.value = 8
    this.compressor.attack.value = 0.003
    this.compressor.release.value = 0.15
    this.master.connect(this.compressor)
    this.limiterInput = context.createGain()
    this.limiterInput.gain.value = .25
    this.limiter = context.createWaveShaper()
    this.limiter.curve = safetyCurve
    this.limiter.oversample = '2x'
    this.compressor.connect(this.limiterInput)
    this.limiterInput.connect(this.limiter)
    this.limiter.connect(context.destination)
  }

  get activeVoices() { return this.voices.size }
  get ready() { return Boolean(this.manifest) && !this.disposed }

  initialize(onProgress?: (fraction: number) => void): Promise<void> {
    return this.prepare(undefined, onProgress)
  }

  /** All four layers of each required root, so mixer/dynamics changes need no I/O. */
  preparePitches(pitches: readonly number[], onProgress?: (fraction: number) => void): Promise<void> {
    if (pitches.some(pitch => !Number.isFinite(pitch) || pitch < 21 || pitch > 108)) {
      return Promise.reject(new Error('피아노 음높이가 범위를 벗어났습니다.'))
    }
    return this.prepare([...new Set(pitches)], onProgress)
  }

  hasPitches(pitches: readonly number[]): boolean {
    if (pitches.some(pitch => !Number.isFinite(pitch) || pitch < 21 || pitch > 108)) return false
    return this.ready && this.requiredSamples(this.manifest!, pitches)
      .every(sample => this.buffers.has(sample.file))
  }

  private requiredSamples(manifest: PianoManifest, pitches?: readonly number[]): PianoSample[] {
    if (!pitches) return manifest.samples
    const roots = new Set(pitches.map(pitch =>
      selectPianoSamples(manifest.samples, pitch, 16)[0].sample.rootPitch))
    return manifest.samples.filter(sample => roots.has(sample.rootPitch))
  }

  private prepare(pitches?: readonly number[], onProgress?: (fraction: number) => void): Promise<void> {
    if (this.disposed) return Promise.reject(new Error('이미 종료된 피아노입니다.'))
    // Different pitch requests may overlap. Serialize their commits; each caller
    // observes its own failure, and a later request can retry after that failure.
    const task = (this.loading ?? Promise.resolve()).catch(() => undefined)
      .then(() => this.load(pitches, onProgress))
    this.loading = task
    const settled = () => { if (this.loading === task) this.loading = undefined }
    void task.then(settled, settled)
    return task
  }

  private async load(pitches?: readonly number[], onProgress?: (fraction: number) => void) {
    if (this.disposed) throw new Error('피아노 로딩이 취소됐습니다.')
    const manifest: PianoManifest = this.manifest ?? JSON.parse(new TextDecoder()
      .decode(await readPianoAsset(this.manifestUrl)))
    if (manifest.version !== 1 || manifest.license !== 'CC-BY-3.0' || !Array.isArray(manifest.samples) ||
        manifest.samples.length !== 120 || manifest.samples.some(s =>
          !/^[A-G]#?\d+v\d+\.ogg$/.test(s.file) || !/^[a-f0-9]{64}$/.test(s.sha256) ||
          !Number.isInteger(s.rootPitch) || s.rootPitch < 21 || s.rootPitch > 108 ||
          ![16, 48, 88, 120].includes(s.velocity)) ||
        new Set(manifest.samples.map(s => s.file)).size !== manifest.samples.length ||
        Array.from({ length: 30 }, (_, i) => 21 + i * 3).some(root =>
          [16, 48, 88, 120].some(velocity => manifest.samples.filter(s => s.rootPitch === root && s.velocity === velocity).length !== 1))) {
      throw new Error('피아노 음원 정보가 올바르지 않습니다.')
    }
    const required = this.requiredSamples(manifest, pitches)
    const missing = required.filter(sample => !this.buffers.has(sample.file))
    const staged = new Map<string, AudioBuffer>()
    let cursor = 0, loaded = required.length - missing.length, stagedBytes = 0
    onProgress?.(required.length ? loaded / required.length : 1)
    const results = await Promise.allSettled(Array.from({ length: 4 }, async () => {
      while (cursor < missing.length) {
        const entry = missing[cursor++]
        const encoded = await readPianoAsset(pianoSampleUrl(entry.file, this.manifestUrl))
        const digest = await crypto.subtle.digest('SHA-256', encoded)
        const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
        if (hex !== entry.sha256) throw new Error(`피아노 음원이 손상됐습니다: ${entry.file}`)
        const buffer = await this.context.decodeAudioData(encoded)
        if (this.disposed) throw new Error('피아노 로딩이 취소됐습니다.')
        if (buffer.numberOfChannels !== 2 || !Number.isFinite(buffer.duration) ||
          buffer.duration <= 0 || buffer.duration > 12.1) throw new Error('피아노 sample 형식 또는 길이가 올바르지 않습니다.')
        const bytes = buffer.length * buffer.numberOfChannels * 4
        if (this.decodedBytes + stagedBytes + bytes > 512 * 1024 ** 2) throw new Error('피아노 음원 cache 메모리 한도를 초과했습니다.')
        staged.set(entry.file, buffer)
        stagedBytes += bytes
        onProgress?.(++loaded / required.length)
      }
    }))
    const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
    if (failed) throw failed.reason
    if (this.disposed) throw new Error('피아노 로딩이 취소됐습니다.')
    for (const [file, buffer] of staged) this.buffers.set(file, buffer)
    this.decodedBytes += stagedBytes
    this.manifest = manifest
  }

  fork(context: BaseAudioContext) {
    if (!this.ready) throw new Error('피아노를 먼저 준비해 주세요.')
    const clone = new PianoSampler(context, this.manifestUrl)
    clone.manifest = this.manifest
    clone.buffers = new Map(this.buffers)
    clone.decodedBytes = this.decodedBytes
    return clone
  }

  noteOn(id: string, pitch: number, velocity: number, at: number, offsetSeconds = 0,
    velocityCurve?: readonly PianoVelocityPoint[]) {
    if (!this.ready) throw new Error('피아노 음원을 먼저 준비해 주세요.')
    if (!Number.isFinite(pitch) || pitch < 21 || pitch > 108 ||
        !Number.isFinite(velocity) || velocity <= 0 || velocity > 127) {
      throw new Error('피아노 음높이 또는 세기가 범위를 벗어났습니다.')
    }
    const layers = selectPianoSamples(this.manifest!.samples, pitch, velocity)
    if (layers.some(({ sample }) => !this.buffers.has(sample.file))) {
      throw new Error('이 음역의 피아노 음원을 먼저 준비해 주세요.')
    }
    this.stopVoice(this.voices.get(id), this.context.currentTime, 0.01)
    if (this.voices.size >= this.maxVoices) {
      const ordered = [...this.voices.values()].sort((a, b) =>
        Number(b.releaseAt !== undefined || b.deferred) - Number(a.releaseAt !== undefined || a.deferred) || a.startedAt - b.startedAt)
      this.stopVoice(ordered[0], Math.max(at, this.context.currentTime), 0.015)
    }
    const start = Math.max(at, this.context.currentTime)
    // Held notes keep advancing between a mixer snapshot and scheduling. New notes need their full attack.
    const offsetAtStart = offsetSeconds > 0 ? offsetSeconds + (start - at) : 0
    const voice: Voice = { id, sources: [], gains: [], startedAt: start, offsetSeconds: offsetAtStart, velocity,
      tailAt: Math.max(start + PIANO_ATTACK_SECONDS, at + (velocityCurve?.at(-1)?.after ?? 0)),
      deferred: false, naturalEnds: [], tailGains: new Map() }
    this.voices.set(id, voice)
    for (const { sample, weight } of layers) {
      const source = this.context.createBufferSource(), gain = this.context.createGain()
      source.buffer = this.buffers.get(sample.file)!
      source.playbackRate.value = 2 ** ((pitch - sample.rootPitch) / 12)
      // Resume inside a held note without replaying the recorded hammer attack.
      const offset = voice.offsetSeconds * source.playbackRate.value
      if (offset >= source.buffer.duration) continue
      const naturalEnd = start + (source.buffer.duration - offset) / source.playbackRate.value
      const tailGain = scheduleSampleGain(gain.gain, weight, velocity, at, start, naturalEnd, velocityCurve)
      voice.tailGains.set(gain, tailGain)
      voice.sources.push(source)
      voice.gains.push(gain)
      const detach = () => {
        source.disconnect()
        gain.disconnect()
        voice.tailGains.delete(gain)
        const index = voice.sources.indexOf(source)
        if (index >= 0) {
          voice.sources.splice(index, 1)
          voice.gains.splice(index, 1)
          voice.naturalEnds.splice(index, 1)
        }
        if (!voice.sources.length){
          voice.loopGain?.disconnect()
          if(this.voices.get(id)===voice)this.voices.delete(id)
          this.retiredVoices.delete(voice)
        }
      }
      voice.naturalEnds.push(naturalEnd)
      source.onended = detach
      try {
        source.connect(gain)
        gain.connect(this.master)
        source.start(start, offset)
      } catch (error) {
        // An unstarted layer never fires ended. Cancel any siblings already scheduled.
        source.onended = null
        detach()
        if (voice.sources.length) this.stopVoice(voice, this.context.currentTime, 0)
        throw error
      }
    }
    if (!voice.sources.length) this.voices.delete(id)
  }

  captureManualSustain(at: number): Map<string, PianoVoicePosition> {
    // A manual hold can survive pedal-up under a second written pedal.
    return this.captureSoundingVoices(at, 'manual')
  }

  captureSoundingVoices(at: number, scope: 'live' | 'manual' | 'pause' = 'live'): Map<string, PianoVoicePosition> {
    const snapshots = new Map<string, PianoVoicePosition>()
    for (const voice of this.voices.values()) {
      // A scheduled continuation already owns its offset at the start
      // instant. Leave attacks at that instant to normal score scheduling.
      if (voice.startedAt > at || (voice.startedAt === at && !voice.offsetSeconds) ||
          (voice.releaseAt ?? Infinity) <= at ||
          !voice.naturalEnds.some(end => end > at)) continue
      const scoreActive = (voice.offAt ?? Infinity) > at
      if (scope === 'manual' && scoreActive) continue
      const writtenHold = scope !== 'live' && (scoreActive || (voice.scorePedalRelease?.(at) ?? at) > at)
      if (scope === 'manual' && !voice.deferred && !writtenHold) continue
      snapshots.set(voice.id, {
        ...(writtenHold ? { writtenHold: true } : {}),
        offsetSeconds: voice.offsetSeconds + (at - voice.startedAt),
        velocity: voice.velocity
      })
    }
    return snapshots
  }

  noteOff(id: string, at: number, scorePedalRelease?: (time: number) => number, keyAlreadyReleased = false) {
    const voice = this.voices.get(id)
    if (!voice || voice.releaseAt !== undefined) return
    voice.offAt = at
    voice.scorePedalRelease = scorePedalRelease
    // A restored tail may have crossed a written pedal change under a manual hold.
    if (this.pedalDown) voice.deferred = true
    else this.releaseVoice(voice, keyAlreadyReleased && scorePedalRelease ? scorePedalRelease(at) : at)
  }

  /** Session loop boundary only. Retain ownership until ended so Stop cancels future audio. */
  limitNoteAt(id: string, at: number) {
    const voice = this.voices.get(id)
    if (!voice || !Number.isFinite(at) || at >= (voice.endLimit ?? Infinity)) return
    const end = Math.max(voice.startedAt, at)
    voice.endLimit = end
    voice.naturalEnds = voice.naturalEnds.map(time => Math.min(time, end))

    // Scheduling a second cancelAndHold on the sample envelope can move its
    // release into the held note. Fade the mixed layers independently instead.
    if (!voice.loopGain) {
      const output = this.context.createGain()
      output.connect(this.master)
      for (const layer of voice.gains) {
        layer.disconnect(this.master)
        layer.connect(output)
      }
      voice.loopGain = output
    }
    const now = this.context.currentTime
    const fade = Math.max(voice.startedAt, now, end - .005)
    const level = voice.loopGain.gain
    level.cancelScheduledValues(now)
    level.setValueAtTime(1, fade)
    level.linearRampToValueAtTime(0, Math.max(now, end))
    // A later stop() replaces an earlier one, even if its gain is already zero.
    if (voice.releaseAt !== undefined && voice.releaseAt + RELEASE_STOP_SECONDS <= end) return
    voice.sources.forEach((source, i) => source.stop(voice.naturalEnds[i]))
  }

  setSustain(down: boolean, at = this.context.currentTime) {
    this.pedalDown = down
    if (down) for (const voice of this.voices.values()) {
      // A note-off may already be scheduled within the transport lookahead.
      // Pedal pressed before that timestamp must cancel the future damper release.
      const release = voice.releaseAt
      if (release !== undefined && release >= at) {
        for (const [index, gain] of voice.gains.entries()) {
          gain.gain.cancelAndHoldAtTime(release)
          const tailGain = voice.tailGains.get(gain)
          const end = voice.naturalEnds[index]
          if (tailGain !== undefined && end > release) {
            // Chromium can restart a cancelled fade at zero between sample frames.
            // Pin the post-curve level at both the cancelled and the new release.
            if (release >= voice.startedAt + PIANO_ATTACK_SECONDS) gain.gain.setValueAtTime(tailGain, release)
            gain.gain.linearRampToValueAtTime(tailGain, end)
          }
        }
        voice.sources.forEach((source, i) => source.stop(voice.naturalEnds[i]))
        voice.releaseAt = undefined
        voice.retaken = true
        voice.deferred = true
      }
    }
    if (!down) for (const voice of this.voices.values()) {
      if (!voice.deferred) continue
      const earliest = Math.max(at, voice.offAt ?? at)
      // A manual hold can bridge a score pedal lift and retake. When the
      // manual pedal lifts, the part's current written pedal can still hold.
      this.releaseVoice(voice, voice.scorePedalRelease?.(earliest) ?? earliest)
    }
  }

  private releaseVoice(voice: Voice, at: number) {
    const time = Math.max(at, this.context.currentTime)
    voice.releaseAt = time
    voice.deferred = false
    // A release on the final velocity point can cancel that point too.
    // Beat conversion and scheduling may reach it via different sums.
    const atCurveEnd = Math.abs(time - voice.tailAt) < 1e-9
    for (const gain of voice.gains) {
      gain.gain.cancelAndHoldAtTime(time)
      if (atCurveEnd || (voice.retaken && time >= voice.startedAt + PIANO_ATTACK_SECONDS)) {
        const level = voice.tailGains.get(gain)
        if (level !== undefined) gain.gain.setValueAtTime(level, time)
      }
      gain.gain.linearRampToValueAtTime(0, time + 0.22)
    }
    for (const source of voice.sources) source.stop(Math.min(time + RELEASE_STOP_SECONDS,voice.endLimit??Infinity))
  }

  private stopVoice(voice: Voice | undefined, at: number, fade: number) {
    if (!voice) return
    const sounding = at > voice.startedAt
    const limit = voice.endLimit ?? Infinity
    const fadeEnd = Math.min(at + fade, limit)
    // When cancelling a queued release Chromium can start the stop fade
    // at the previous curve point. Never use the final level mid-hairpin.
    const release = voice.releaseAt
    const pending = release !== undefined && at < release
    const held = pending && at >= voice.tailAt
    const interrupted = pending && release < voice.tailAt && at <= this.context.currentTime
    for (const gain of voice.gains) {
      gain.gain.cancelAndHoldAtTime(at)
      if (sounding && fadeEnd > at) {
        const level = held ? voice.tailGains.get(gain) : interrupted ? gain.gain.value : undefined
        if (level !== undefined) gain.gain.setValueAtTime(level, at)
        gain.gain.linearRampToValueAtTime(0, fadeEnd)
      }
    }
    // A second stop can shorten a retired voice's fade, but must not revive it.
    voice.releaseAt = Math.min(voice.releaseAt ?? Infinity, at)
    const stopAt = sounding ? Math.min(fadeEnd + .001, limit) : at
    for (const source of voice.sources) { try { source.stop(stopAt) } catch { /* ended */ } }
    if(voice.sources.length)this.retiredVoices.add(voice)
    if (this.voices.get(voice.id) === voice) this.voices.delete(voice.id)
  }

  stopAll(fade = .015) {
    const at = this.context.currentTime
    for (const voice of new Set([...this.voices.values(),...this.retiredVoices])) this.stopVoice(voice, at, fade)
    this.pedalDown = false
  }

  dispose() {
    this.disposed = true
    this.stopAll()
    this.buffers.clear()
    this.decodedBytes = 0
    this.master.disconnect()
    this.compressor.disconnect()
    this.limiterInput.disconnect()
    this.limiter.disconnect()
  }
}

export async function readPianoAsset(url: string): Promise<ArrayBuffer> {
  if (new URL(url).protocol === 'file:') {
    // Chromium fetch does not support file URLs; XHR also works inside app.asar.
    return new Promise((resolve, reject) => {
      const request = new XMLHttpRequest()
      request.open('GET', url)
      request.responseType = 'arraybuffer'
      request.timeout = 15000
      request.onload = () => {
        if ((request.status === 0 || request.status === 200) && request.response?.byteLength) {
          resolve(request.response)
        } else reject(new Error('피아노 음원 파일을 읽지 못했습니다.'))
      }
      request.onerror = () => reject(new Error('피아노 음원을 찾을 수 없습니다. 앱 설치를 확인해 주세요.'))
      request.ontimeout = () => reject(new Error('피아노 음원 읽기 시간이 초과됐습니다.'))
      request.send()
    })
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) })
  if (!response.ok) throw new Error('피아노 음원을 찾을 수 없습니다. 앱 설치를 확인해 주세요.')
  return response.arrayBuffer()
}

export function pianoSampleUrl(file: string, manifest: string) {
  return new URL(encodeURIComponent(file), manifest).href
}

export function selectPianoSamples(samples: PianoSample[], pitch: number, velocity: number) {
  const root = samples.reduce((best, s) => Math.abs(s.rootPitch - pitch) < Math.abs(best - pitch)
    ? s.rootPitch : best, samples[0].rootPitch)
  const layers = samples.filter(s => s.rootPitch === root).sort((a, b) => a.velocity - b.velocity)
  const upper = layers.findIndex(s => s.velocity >= velocity)
  if (upper <= 0) return [{ sample: upper === 0 ? layers[0] : layers.at(-1)!, weight: 1 }]
  const a = layers[upper - 1], b = layers[upper]
  const mix = (velocity - a.velocity) / (b.velocity - a.velocity)
  return [{ sample: a, weight: 1 - mix }, { sample: b, weight: mix }].filter(l => l.weight > 0)
}
