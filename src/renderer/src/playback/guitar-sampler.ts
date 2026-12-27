import roots from './guitar-roots.json'
import { readSampleAsset, type VoiceInstrument } from './instrument'

/** FreePats 2019-06-18 SFZ keyboard extent, including its two edge regions. */
export function guitarRoot(pitch: number) {
  if (!Number.isInteger(pitch) || pitch < 29 || pitch > 88) {
    throw new Error('클래식 기타 음역(F1–E6)을 벗어난 음표가 있습니다.')
  }
  return roots.reduce((best, n) => Math.abs(n - pitch) < Math.abs(best - pitch) ? n : best)
}

interface Pluck {
  source: AudioBufferSourceNode
  gain: GainNode
  start: number
  offset: number
  velocity: number
  end: number
  release: number
  level: number
  releaseLevel: number
}

export class GuitarSampler implements VoiceInstrument {
  private samples = new Map<number, AudioBuffer>()
  private loads = new Map<number, Promise<void>>()
  private voices = new Map<string, Pluck>()
  private tails = new Set<Pluck>()

  constructor(private readonly context: BaseAudioContext, private readonly output: AudioNode) {}

  private async load(root: number) {
    const url = new URL('guitar/' + root + '.ogg', document.baseURI)
    const bytes = await readSampleAsset(url.href, '클래식 기타')
    const buffer = await this.context.decodeAudioData(bytes)
    if (buffer.numberOfChannels !== 1 || buffer.duration < .5) throw Error('기타 음원을 확인해 주세요.')
    this.samples.set(root, buffer)
  }

  async prepare(pitches: readonly number[]) {
    const required = new Set(pitches.map(guitarRoot))
    await Promise.all([...required].map(root => {
      if (this.samples.has(root)) return
      let job = this.loads.get(root)
      if (!job) {
        job = this.load(root).finally(() => this.loads.delete(root))
        this.loads.set(root, job)
      }
      return job
    }))
  }

  noteOn(id: string, pitch: number, velocity: number, at: number, offset = 0, mix = 1) {
    const root = guitarRoot(pitch)
    const buffer = this.samples.get(root)
    if (!buffer) throw Error('클래식 기타 음원을 먼저 준비해 주세요.')
    const rate = 2 ** ((pitch - root) / 12)
    if (offset * rate >= buffer.duration) return
    const source = this.context.createBufferSource()
    const gain = this.context.createGain()
    source.buffer = buffer
    source.playbackRate.value = rate
    const level = .24 * velocity / 127 * mix
    gain.gain.setValueAtTime(offset > 0 ? 0 : level, at)
    if (offset > 0) gain.gain.linearRampToValueAtTime(level, at + .004)
    source.connect(gain)
    gain.connect(this.output)
    const voice = { source, gain, start: at, offset, velocity, end: at + buffer.duration / rate - offset,
      release: Infinity, level, releaseLevel: 0 }
    this.voices.set(id, voice)
    source.onended = () => {
      if (this.voices.get(id) === voice) this.voices.delete(id)
      this.tails.delete(voice)
      source.disconnect()
      gain.disconnect()
    }
    // Chromium rounds buffer offsets to whole frames. Move the source clock
    // by the same fraction of a frame so the resumed waveform stays in phase.
    const frame = offset * rate * buffer.sampleRate
    const next = Math.ceil(frame)
    source.start(at + (next - frame) / (rate * buffer.sampleRate), next / buffer.sampleRate)
  }

  private release(voice: Pluck, at: number, fade: number) {
    const start = Math.max(at, this.context.currentTime)
    const end = Math.min(start + fade, voice.end)
    if (start >= voice.end || (start >= voice.release && end >= voice.end)) return
    // Hold the actual envelope level at key-off. Without a new event here a
    // future release ramp can begin at the end of the attack in Web Audio.
    const attack = voice.offset > 0 ? Math.min(1, Math.max(0, (start - voice.start) / .004)) : 1
    const level = start < voice.release ? voice.level * attack
      : voice.releaseLevel * (voice.end - start) / (voice.end - voice.release)
    voice.release = start
    voice.releaseLevel = level
    voice.end = end
    voice.gain.gain.cancelAndHoldAtTime(start)
    voice.gain.gain.setValueAtTime(level, start)
    voice.gain.gain.linearRampToValueAtTime(0, end)
    voice.source.stop(end)
  }

  noteOff(id: string, at: number) {
    const voice = this.voices.get(id)
    if (voice) this.release(voice, at, .18)
  }

  capture(at = this.context.currentTime) {
    const sounding = new Map<string, { offsetSeconds: number; velocity: number; writtenHold: true }>()
    for (const [id, voice] of this.voices) {
      if (voice.start <= at && at < voice.release && at < voice.end) {
        sounding.set(id, { offsetSeconds: voice.offset + at - voice.start, velocity: voice.velocity, writtenHold: true })
      }
    }
    return sounding
  }

  limitNoteAt(id: string, at: number) {
    const voice = this.voices.get(id)
    if (voice && voice.end > at) this.release(voice, Math.max(voice.start, at - .004), Math.min(.004, at - voice.start))
  }

  stopAll(fade = .015) {
    const at = this.context.currentTime
    for (const voice of this.voices.values()) this.tails.add(voice)
    this.voices.clear()
    for (const voice of this.tails) {
      this.release(voice, at, voice.start >= at ? 0 : fade)
    }
  }
}
