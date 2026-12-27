import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

import type { Score } from '../../../score-core'
import { applyExpressionProfile, createScoreRequest } from './expression-profile'
import { applyVoicingProfile, createVoicingRequest, type AnyExpressionProfile } from './voicing-profile'
import { PianoSampler } from './piano-sampler'
import { PianoTransport, writtenPedalHolds, type PianoPause } from './piano-transport'
import { resolveTremoloBeatInterval } from './tremolo-interval'
import { createMetronomePlan } from './metronome'
import { MetronomeTransport } from './metronome-transport'
import { collectPianoPitches, collectPitches } from './piano-cache-plan'
import type {PracticeLoopRange} from './practice-loop'
import {createPracticeLoopClock,type PracticeLoopClock} from './practice-loop-clock'
import {
  beatDeltaToSeconds,
  createPlaybackTimeline,
  elapsedSecondsToBeat,
  findPlaybackEvent,
  findPlaybackStartBeat,
  resolveEventVelocityAtBeat,
  tempoMarkingToQuarterBpm,
  type PlaybackTimeline,
  type PlaybackEvent
} from './timeline'

export type PlaybackStatus = 'stopped' | 'playing' | 'paused'
export interface PlaybackPartMixer {
  muted: boolean
  solo: boolean
  volume: number
}

export type PlaybackPartMixerMap = Record<string, PlaybackPartMixer>

export interface PlaybackScheduledEvent {
  endVelocity: number
  event: PlaybackEvent
  frequencies: number[]
  partGain: number
  startVelocity: number
}

const MIN_TEMPO = 40
const MAX_TEMPO = 240
const DEFAULT_TEMPO = 120
const EMPTY_PART_MIXER: PlaybackPartMixerMap = {}
const TRILL_BEAT_INTERVAL = 0.125
const MIN_NOTATION_LOOKAHEAD_SECONDS = 1.5
const MAX_NOTATION_LOOKAHEAD_SECONDS = 4

export function useScorePlayback(
  score: Score,
  storedPartMixer: PlaybackPartMixerMap = EMPTY_PART_MIXER,
  expressionProfile?: AnyExpressionProfile,
  pianoTimeline?: PlaybackTimeline,
  metronomeEnabled = false,
  practiceLoop?:PracticeLoopRange
) {
  // Preferences can outlive the document that supplied their part IDs. Keep
  // them stored, but apply solo/mute/gain only to parts in the current score.
  // Use the full score rather than the cursor/part-view or sounding events:
  // a current rest-only solo part must still mute the other parts.
  const partMixer = useMemo(() => {
    const partIds = new Set(score.parts.map(part => part.id))
    const entries = Object.entries(storedPartMixer)
    return entries.every(([id]) => partIds.has(id))
      ? storedPartMixer
      : Object.fromEntries(entries.filter(([id]) => partIds.has(id)))
  }, [score.parts, storedPartMixer])
  const timeline = useMemo(() => {
    const basic = pianoTimeline ?? createPlaybackTimeline(score)
    if (!expressionProfile) return basic
    try {
      return expressionProfile.version === 2
        ? applyVoicingProfile(basic, createVoicingRequest(score), expressionProfile)
        : applyExpressionProfile(basic, createScoreRequest(score), expressionProfile)
    }
    catch { return basic }
  }, [score, expressionProfile, pianoTimeline])
  const [status, setStatus] = useState<PlaybackStatus>('stopped')
  const [preparingLoopNotation, setPreparingLoopNotation] = useState(false)
  // The authoring range applies to the marked beat, not its quarter-note rate.
  const scoreTempo = score.tempo
    ? tempoMarkingToQuarterBpm(score.tempo)
    : DEFAULT_TEMPO
  const [tempo, setTempoState] = useState(scoreTempo)
  const metronomePlan = useMemo(() => createMetronomePlan(score, timeline, tempo), [score, timeline, tempo])
  const metronomePlanRef = useRef(metronomePlan)
  const metronomeEnabledRef = useRef(metronomeEnabled)
  metronomePlanRef.current = metronomePlan
  metronomeEnabledRef.current = metronomeEnabled
  const metronomeRef = useRef<MetronomeTransport | undefined>(undefined)
  const [positionBeat, setPositionBeat] = useState(0)
  const [activeEvent, setActiveEvent] = useState<PlaybackEvent | undefined>()
  const audioContextRef = useRef<AudioContext | undefined>(undefined)
  const detachAudioObserverRef = useRef<(() => void) | undefined>(undefined)
  const pianoRef = useRef<PianoSampler | undefined>(undefined)
  const transportRef = useRef<PianoTransport | undefined>(undefined)
  const generationRef = useRef(0)
  const [audioState, setAudioState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [audioProgress, setAudioProgress] = useState(0)
  const [audioError, setAudioError] = useState('')
  const [audioErrorDetails, setAudioErrorDetails] = useState<{ message: string;source?:'metronome'|'playback' }>()
  const [sustain, setSustainState] = useState(false)
  const sustainRef = useRef(false)
  const pauseRef = useRef<PianoPause | undefined>(undefined)
  const previewTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [previewing, setPreviewing] = useState(false)
  const sourcesRef = useRef<OscillatorNode[]>([])
  const frameRef = useRef<number | undefined>(undefined)
  const startContextTimeRef = useRef(0)
  const startBeatRef = useRef(0)
  const tempoRef = useRef(tempo)
  const runningTempoRef = useRef<number | undefined>(undefined)
  const timelineRef = useRef(timeline)
  const statusRef = useRef<PlaybackStatus>(status)
  const partMixerRef = useRef(partMixer)
  const practiceLoopRef=useRef(practiceLoop)
  const previousPracticeLoopRef=useRef(practiceLoop)
  const runningLoopClockRef=useRef<PracticeLoopClock|undefined>(undefined)
  practiceLoopRef.current=practiceLoop

  useEffect(() => {
    tempoRef.current = tempo
  }, [tempo])

  useEffect(() => {
    tempoRef.current = scoreTempo
    setTempoState(scoreTempo)
  }, [scoreTempo])

  useLayoutEffect(() => {
    timelineRef.current = timeline
  }, [timeline])

  useEffect(() => {
    partMixerRef.current = partMixer
  }, [partMixer])

  useEffect(() => {
    statusRef.current = status
  }, [status])

  const stopSources = useCallback((keepPause = false) => {
    generationRef.current += 1
    if (!keepPause) pauseRef.current = undefined
    if (previewTimer.current) clearTimeout(previewTimer.current)
    previewTimer.current = undefined
    transportRef.current?.stop()
    metronomeRef.current?.stop()
    pianoRef.current?.stopAll()
    sourcesRef.current.forEach((source) => {
      try {
        source.stop()
      } catch {
        // The source may already have completed.
      }
    })
    sourcesRef.current = []
    runningLoopClockRef.current=undefined
    runningTempoRef.current = undefined
  }, [])

  const cancelFrame = useCallback(() => {
    if (frameRef.current !== undefined) {
      window.cancelAnimationFrame(frameRef.current)
      frameRef.current = undefined
    }
  }, [])

  const readCurrentBeat = useCallback((at?: number) => {
    const context = audioContextRef.current
    const bpm = runningTempoRef.current

    if (!context || bpm === undefined || statusRef.current !== 'playing') {
      return startBeatRef.current
    }

    const elapsedSeconds = (at ?? context.currentTime) - startContextTimeRef.current
    if(runningLoopClockRef.current)return runningLoopClockRef.current.beatAtElapsed(elapsedSeconds)
    return Math.max(
      startBeatRef.current,
      elapsedSecondsToBeat(
        timelineRef.current,
        startBeatRef.current,
        elapsedSeconds,
        bpm
      )
    )
  }, [])

  const acquireAudioContext = useCallback((AudioContextClass: typeof AudioContext) => {
    if (audioContextRef.current?.state === 'closed') {
      detachAudioObserverRef.current?.()
      pianoRef.current?.dispose()
      audioContextRef.current = undefined
      pianoRef.current = undefined
      transportRef.current = undefined
      metronomeRef.current = undefined
    }
    if (audioContextRef.current) return audioContextRef.current
    const context = new AudioContextClass({ latencyHint: 'interactive', sampleRate: 48000 })
    audioContextRef.current = context
    const onStateChange = () => {
      if (audioContextRef.current !== context) return
      const state = String(context.state)
      if (state === 'running') return
      const wasPlaying = statusRef.current === 'playing'
      const wasPaused = statusRef.current === 'paused'
      if (state !== 'closed' && (!wasPlaying && previewTimer.current === undefined)) return
      const at = context.currentTime
      const beat = Math.min(readCurrentBeat(at), timelineRef.current.totalBeats)
      const snapshot = wasPlaying
        ? transportRef.current?.capturePause(at)
        : wasPaused ? pauseRef.current : undefined
      stopSources()
      pauseRef.current = snapshot
      cancelFrame()
      startBeatRef.current = beat
      statusRef.current = wasPlaying || wasPaused ? 'paused' : 'stopped'
      setStatus(statusRef.current)
      setPositionBeat(beat)
      setActiveEvent(statusRef.current === 'paused'
        ? findPlaybackEvent(timelineRef.current, beat) : undefined)
      setPreviewing(false)
      setAudioState('error')
      setAudioProgress(0)
      setAudioErrorDetails(undefined)
      setAudioError(state === 'closed'
        ? '오디오 장치 연결이 종료되었습니다.' : '오디오 장치가 중단되어 일시정지했습니다.')
      if (state === 'closed') {
        detachAudioObserverRef.current?.()
        detachAudioObserverRef.current = undefined
        pianoRef.current?.dispose()
        pianoRef.current = undefined
        transportRef.current = undefined
        audioContextRef.current = undefined
        metronomeRef.current = undefined
      }
    }
    context.addEventListener?.('statechange', onStateChange)
    detachAudioObserverRef.current = () => context.removeEventListener?.('statechange', onStateChange)
    return context
  }, [cancelFrame, readCurrentBeat, stopSources])

  const scheduleAudio = useCallback(
    (
      context: AudioContext,
      timeline: PlaybackTimeline,
      fromBeat: number,
      bpm: number
    ) => {
      const now = context.currentTime + 0.03

      sourcesRef.current = resolvePlaybackScheduledEvents(
        timeline,
        fromBeat,
        partMixerRef.current
      ).flatMap(({ endVelocity, event, frequencies, partGain, startVelocity }) => {
        const scheduleWindow = resolvePlaybackEventScheduleWindow(
          timeline,
          event,
          fromBeat,
          bpm,
          now
        )

        if (event.tremolo?.type === 'single') {
          return scheduleTremoloEvent(
            context,
            timeline,
            event,
            frequencies,
            fromBeat,
            bpm,
            now,
            partGain
          )
        }

        if (event.ornaments?.includes('trill') && event.trillFrequency) {
          return scheduleTrillEvent(
            context,
            timeline,
            event,
            event.frequency!,
            event.trillFrequency,
            fromBeat,
            bpm,
            now,
            partGain
          )
        }

        const velocityTime = (beat: number | undefined) => beat === undefined ? undefined
          : now + beatDeltaToSeconds(timeline, fromBeat, Math.max(fromBeat, beat), bpm)
        return frequencies.map((frequency) =>
          scheduleTone(
            context,
            frequency,
            scheduleWindow.startTime,
            scheduleWindow.sustainStart,
            scheduleWindow.releaseStart,
            scheduleWindow.endTime,
            startVelocity * partGain,
            endVelocity * partGain,
            velocityTime(event.velocityEndBeat),
            velocityTime(event.velocityStartBeat)
          )
        )
      })
    },
    []
  )

  const failMetronome = useCallback((error: unknown, initial?: 'start' | 'resume') => {
    const at = audioContextRef.current?.currentTime
    const beat = initial ? startBeatRef.current : Math.min(readCurrentBeat(at), timelineRef.current.totalBeats)
    if (!initial) pauseRef.current = transportRef.current?.capturePause(at)
    stopSources(initial !== 'start')
    cancelFrame()
    startBeatRef.current = beat
    statusRef.current = initial === 'start' ? 'stopped' : 'paused'
    setStatus(statusRef.current); setPositionBeat(beat)
    setActiveEvent(initial === 'start' ? undefined : findPlaybackEvent(timelineRef.current, beat))
    setAudioState('error'); setAudioProgress(0)
    setAudioError('메트로놈 소리를 준비하지 못해 재생을 멈췄습니다.')
    setAudioErrorDetails({ message: error instanceof Error ? error.message : String(error) })
  }, [cancelFrame, readCurrentBeat, stopSources])

  const syncMetronome = useCallback((initial?: 'start' | 'resume') => {
    const bpm = runningTempoRef.current
    if (!initial && bpm !== undefined && bpm !== tempoRef.current && metronomeEnabledRef.current) return
    metronomeRef.current?.stop()
    const context = audioContextRef.current, plan = metronomePlanRef.current
    if (!context || bpm === undefined || !metronomeEnabledRef.current || plan.unavailableReason || statusRef.current !== 'playing') return
    const transport = metronomeRef.current ?? new MetronomeTransport(context, error => failMetronome(error))
    metronomeRef.current = transport
    try {
      if(runningLoopClockRef.current)transport.start(plan.clicks,timelineRef.current,startBeatRef.current,bpm,startContextTimeRef.current,practiceLoopRef.current)
      else transport.start(plan.clicks, timelineRef.current, startBeatRef.current, bpm, startContextTimeRef.current)
    } catch(error) { failMetronome(error, initial) }
  }, [failMetronome])

  const reservePracticeAudioForLayout = useCallback((previousLayoutSeconds = 0) => {
    if (statusRef.current !== 'playing' || !runningLoopClockRef.current || audioContextRef.current?.state !== 'running') return
    // A resize can take more than twice the preceding paint. Leave room for
    // that variation without extending the ordinary pump or queuing indefinitely.
    const lookahead = Math.min(MAX_NOTATION_LOOKAHEAD_SECONDS,
      Math.max(MIN_NOTATION_LOOKAHEAD_SECONDS, previousLayoutSeconds * 2 + 0.5))
    transportRef.current?.reservePracticeLoop(lookahead)
    metronomeRef.current?.reservePracticeLoop(lookahead)
  }, [])

  const startTicker = useCallback(() => {
    const tick = () => {
      const beat = readCurrentBeat()
      const currentTimeline = timelineRef.current

      if (!runningLoopClockRef.current && beat >= currentTimeline.totalBeats) {
        generationRef.current += 1
        transportRef.current?.finish()
        metronomeRef.current?.stop()
        runningTempoRef.current = undefined
        statusRef.current = 'stopped'
        setPositionBeat(0)
        setActiveEvent(undefined)
        setStatus('stopped')
        startBeatRef.current = 0
        frameRef.current = undefined
        return
      }

      setPositionBeat(beat)
      setActiveEvent(findPlaybackEvent(currentTimeline, beat))
      frameRef.current = window.requestAnimationFrame(tick)
    }

    cancelFrame()
    frameRef.current = window.requestAnimationFrame(tick)
  }, [cancelFrame, readCurrentBeat, stopSources])

  const failLoopAudio = useCallback((error: unknown, at: number, snapshot: PianoPause) => {
    const beat = readCurrentBeat(at), wasLoop = Boolean(runningLoopClockRef.current)
    stopSources()
    pauseRef.current = snapshot
    cancelFrame()
    startBeatRef.current = beat
    statusRef.current='paused';setStatus('paused');setPositionBeat(beat);setActiveEvent(findPlaybackEvent(timelineRef.current,beat))
    setAudioState('error');setAudioProgress(0);setAudioError(wasLoop?'연습 구간의 소리를 예약하지 못해 재생을 멈췄습니다.':'피아노 소리를 예약하지 못해 재생을 멈췄습니다.')
    setAudioErrorDetails({message:error instanceof Error?error.message:String(error),source:'playback'})
  },[readCurrentBeat,stopSources,cancelFrame])

  const startFromBeat = useCallback(
    async (beat: number, bpm: number, continuation?: 'paused' | 'playing') => {
      const AudioContextClass =
        window.AudioContext ??
        (
          window as typeof window & {
            webkitAudioContext?: typeof AudioContext
          }
        ).webkitAudioContext

      if (!AudioContextClass || timelineRef.current.events.length === 0) {
        return
      }

      // Keep the playing clock and samples during a live settings request.
      const live = continuation === 'playing'
      // A suspended device can fail before the first attack. With no
      // progress or held voice, this is still an initial start.
      const resuming = continuation === 'paused' && (beat > 0 || !!pauseRef.current?.voices?.size)
      if (live) generationRef.current += 1
      else stopSources(resuming)
      const generation = generationRef.current
      // A failed settings change can be retried while the previous notes are still held.
      const canResume = () => resuming || (live && !!pauseRef.current?.voices?.size)
      const failStart = (error: unknown, fallback: string, retainedBeat = startBeatRef.current) => {
        if (generation !== generationRef.current) return
        const keep = canResume()
        stopSources(keep)
        cancelFrame()
        startBeatRef.current = retainedBeat
        statusRef.current = keep ? 'paused' : 'stopped'
        setStatus(statusRef.current)
        setPositionBeat(retainedBeat)
        setActiveEvent(keep ? findPlaybackEvent(timelineRef.current, retainedBeat) : undefined)
        setAudioState('error')
        setAudioProgress(0)
        setAudioError(error instanceof Error ? error.message : fallback)
      }
      let context: AudioContext, piano: PianoSampler
      setPreviewing(false)
      setAudioError(''); setAudioErrorDetails(undefined)
      try {
        context = acquireAudioContext(AudioContextClass)
        piano = pianoRef.current ?? new PianoSampler(context)
        pianoRef.current = piano
        const pitches = collectPianoPitches(timelineRef.current)
        const guitar = timelineRef.current.events.some(e => e.instrument)
          ? collectPitches(timelineRef.current, 'classical-guitar') : []
        if (guitar.length || !piano.hasPitches(pitches)) setAudioState('loading')
        await context.resume()
        if (guitar.length) {
          if (generation !== generationRef.current) return
          const transport = transportRef.current ??= new PianoTransport(piano, failLoopAudio)
          await transport.prepareGuitar(guitar)
          if (generation !== generationRef.current) return
        }
        if (pitches.length || !guitar.length) await piano.preparePitches(pitches, fraction => {
          if (generation === generationRef.current) setAudioProgress(fraction)
        })
        if (context.state && context.state !== 'running') {
          throw new Error('오디오 장치를 다시 시작하지 못했습니다.')
        }
      } catch (error) {
        if (generation !== generationRef.current) return
        const at = audioContextRef.current?.currentTime
        if (live) pauseRef.current = transportRef.current?.capturePause(at)
        failStart(error, '피아노 음원을 준비하지 못했습니다.', live ? readCurrentBeat(at) : startBeatRef.current)
        return
      }
      if (generation !== generationRef.current) return
      setAudioState('ready')

      const at = live ? Math.max(context.currentTime, startContextTimeRef.current) : undefined
      const targetBeat = live ? readCurrentBeat(at) : beat
      if (live && targetBeat >= timelineRef.current.totalBeats) return
      const requested = targetBeat >= timelineRef.current.totalBeats ? 0 : Math.max(0, targetBeat)
      const transport = transportRef.current ?? new PianoTransport(piano,failLoopAudio)
      transportRef.current = transport
      try {
        const loop=practiceLoopRef.current
        if (loop && !live) {
          // Switch the notation layer before a full SVG paint can delay loop scheduling.
          flushSync(() => setPreparingLoopNotation(true))
          if (generation !== generationRef.current) return
        }
        const clock=loop?createPracticeLoopClock(timelineRef.current,loop,requested,bpm):undefined
        runningLoopClockRef.current=clock;startBeatRef.current=clock?.fromBeat??requested
        // Rescheduling stops the previous graph. Keep its exact position through the first click.
        if (live) pauseRef.current = transport.capturePause(at)
        const snapshot = pauseRef.current
        startContextTimeRef.current = at === undefined
          ? transport.start(timelineRef.current, startBeatRef.current, bpm, partMixerRef.current, sustainRef.current, loop, snapshot)
          : transport.reschedule(timelineRef.current, startBeatRef.current, bpm, partMixerRef.current, sustainRef.current, loop, at, snapshot)
        runningTempoRef.current = bpm
      } catch (error) {
        failStart(error, '피아노 재생을 준비하지 못했습니다.')
        return
      } finally {
        if (!live) setPreparingLoopNotation(false)
      }
      setStatus('playing')
      statusRef.current = 'playing'
      setPositionBeat(startBeatRef.current)
      setActiveEvent(findPlaybackEvent(timelineRef.current, startBeatRef.current))
      syncMetronome(canResume() ? 'resume' : 'start')
      if (statusRef.current === 'playing') {
        pauseRef.current = undefined
        startTicker()
      }
    },
    [acquireAudioContext, cancelFrame, readCurrentBeat, startTicker, stopSources, syncMetronome,failLoopAudio]
  )

  const play = useCallback(() => {
    void startFromBeat(startBeatRef.current, tempoRef.current, statusRef.current === 'paused' ? 'paused' : undefined)
  }, [startFromBeat])

  const previewNote = useCallback(async (pitch = 60, velocity = 84) => {
    const AudioContextClass = window.AudioContext
    if (!AudioContextClass) {
      setAudioErrorDetails(undefined)
      setAudioState('error')
      setAudioError('이 환경에서는 피아노 소리를 재생할 수 없습니다.')
      return
    }
    stopSources(statusRef.current === 'paused')
    const generation = generationRef.current
    setAudioError(''); setAudioErrorDetails(undefined)
    try {
      const context = acquireAudioContext(AudioContextClass)
      const piano = pianoRef.current ?? new PianoSampler(context)
      pianoRef.current = piano
      if (!piano.hasPitches([pitch])) setAudioState('loading')
      await context.resume()
      await piano.preparePitches([pitch], fraction => {
        if (generation === generationRef.current) setAudioProgress(fraction)
      })
      if (generation !== generationRef.current) return
      if (context.state && context.state !== 'running') {
        throw new Error('오디오 장치를 다시 시작하지 못했습니다.')
      }
      setAudioState('ready')
      setPreviewing(true)
      const at = context.currentTime + .03, id = `preview-${generation}`
      piano.noteOn(id, pitch, velocity, at)
      piano.noteOff(id, at + .45)
      previewTimer.current = setTimeout(() => {
        if (generation === generationRef.current) {
          previewTimer.current = undefined
          setPreviewing(false)
        }
      }, 750)
    } catch (error) {
      if (generation !== generationRef.current) return
      stopSources(statusRef.current === 'paused')
      setPreviewing(false)
      setAudioProgress(0)
      setAudioState('error')
      setAudioError(error instanceof Error ? error.message : '피아노 소리를 준비하지 못했습니다.')
    }
  }, [acquireAudioContext, stopSources])

  const playFromEvent = useCallback((eventId:string,address?:Partial<Pick<PlaybackEvent,'partId'|'staffId'|'measureId'|'voiceId'>>) => {
    const beat=findPlaybackStartBeat(timelineRef.current,eventId,address)
    void startFromBeat(beat??startBeatRef.current,tempoRef.current)
  },[startFromBeat])

  const pause = useCallback(() => {
    if (statusRef.current !== 'playing') {
      return
    }

    // The loop may wrap between clock reads. Capture the cursor and voices at the same instant.
    const at = audioContextRef.current?.currentTime
    const beat = Math.min(readCurrentBeat(at), timelineRef.current.totalBeats)
    const snapshot = transportRef.current?.capturePause(at)
    startBeatRef.current = beat
    stopSources()
    pauseRef.current = snapshot
    cancelFrame()
    setPositionBeat(beat)
    setActiveEvent(findPlaybackEvent(timelineRef.current, beat))
    setStatus('paused')
    statusRef.current = 'paused'
  }, [cancelFrame, readCurrentBeat, stopSources])

  const stop = useCallback(() => {
    stopSources()
    setPreviewing(false)
    cancelFrame()
    startBeatRef.current = 0
    setPositionBeat(0)
    setActiveEvent(undefined)
    setStatus('stopped')
    statusRef.current = 'stopped'
    setAudioState(pianoRef.current?.ready ? 'ready' : 'idle')
    setAudioError(''); setAudioErrorDetails(undefined)
    setAudioProgress(0)
  }, [cancelFrame, stopSources])

  const jumpToStart = useCallback(() => {
    const wasPlaying = statusRef.current === 'playing'
    const start=practiceLoopRef.current?.startBeat??0

    if (!wasPlaying) {
      stop()
      startBeatRef.current=start;setPositionBeat(start)
      return
    }

    stopSources()
    cancelFrame()
    startBeatRef.current = start
    setPositionBeat(start)
    setActiveEvent(undefined)

    void startFromBeat(start, tempoRef.current)
  }, [cancelFrame, startFromBeat, stop, stopSources])

  const setTempo = useCallback(
    (nextTempo: number) => {
      const normalizedTempo = Math.min(
        MAX_TEMPO,
        Math.max(MIN_TEMPO, Math.round(nextTempo))
      )
      tempoRef.current = normalizedTempo
      setTempoState(normalizedTempo)

      if (statusRef.current === 'playing') {
        void startFromBeat(startBeatRef.current, normalizedTempo,
          runningTempoRef.current !== undefined ? 'playing' : undefined)
      }
    },
    [startFromBeat]
  )

  useEffect(() => {
    if (statusRef.current === 'playing' && runningTempoRef.current !== undefined) {
      void startFromBeat(startBeatRef.current, tempoRef.current, 'playing')
    }
  }, [storedPartMixer, startFromBeat])

  useLayoutEffect(() => {
    stop()
  }, [score, expressionProfile, pianoTimeline, stop])

  useEffect(()=>{
    if(previousPracticeLoopRef.current===practiceLoop)return
    previousPracticeLoopRef.current=practiceLoop
    const beat=readCurrentBeat(),wasPlaying=statusRef.current==='playing'
    stopSources();cancelFrame();startBeatRef.current=beat;setPositionBeat(beat);setPreviewing(false)
    if(wasPlaying)void startFromBeat(beat,tempoRef.current)
    else{
      setAudioState(current=>current==='loading'?(pianoRef.current?.ready?'ready':'idle'):current)
      setAudioProgress(0)
    }
  },[practiceLoop,readCurrentBeat,stopSources,cancelFrame,startFromBeat])

  useEffect(() => { syncMetronome() }, [metronomeEnabled, metronomePlan, syncMetronome])

  useEffect(
    () => () => {
      stopSources()
      cancelFrame()
      detachAudioObserverRef.current?.()
      detachAudioObserverRef.current = undefined
      pianoRef.current?.dispose()
      void audioContextRef.current?.close()
    },
    [cancelFrame, stopSources]
  )

  // Cursor projection only: audio continues to use the complete ensemble timeline.
  const getActiveEventForPart = useCallback((partId: string) => activeEvent
    ? findPlaybackEvent(timeline, positionBeat, partId) : undefined,
  [activeEvent, timeline, positionBeat])

  // Mixer activity follows each part's note interval, not the single score cursor.
  const isPartPlaying = useCallback((partId: string) => status === 'playing'
    && isPlaybackPartActive(timeline, positionBeat, partId, partMixer),
  [status, timeline, positionBeat, partMixer])

  return {
    status,
    preparingLoopNotation,
    reservePracticeAudioForLayout,
    tempo,
    setTempo,
    positionBeat,
    totalBeats: timeline.totalBeats,
    activeEvent,
    activeEventId: activeEvent?.eventId,
    getActiveEventForPart,
    isPartPlaying,
    play,
    playFromEvent,
    pause,
    stop,
    jumpToStart,
    audioState, audioProgress, audioError, audioErrorDetails, sustain, previewing, previewNote,
    setSustain: (down: boolean) => {
      sustainRef.current = down
      if (!down && pauseRef.current) {
        pauseRef.current = { ...pauseRef.current, voices: writtenPedalHolds(pauseRef.current.voices) }
      }
      setSustainState(down)
      pianoRef.current?.setSustain(down)
    }
  }
}

export function resolvePlaybackEventScheduleWindow(
  timeline: PlaybackTimeline,
  event: PlaybackEvent,
  fromBeat: number,
  bpm: number,
  now: number
): {
  startTime: number
  sustainStart: number
  releaseStart: number
  endTime: number
} {
  const eventStartBeat = Math.max(event.startBeat, fromBeat)
  const startTime =
    now + beatDeltaToSeconds(timeline, fromBeat, eventStartBeat, bpm)
  const endTime =
    now +
    beatDeltaToSeconds(
      timeline,
      fromBeat,
      event.startBeat + event.durationBeats,
      bpm
    )
  const sustainStart = Math.min(startTime + 0.015, endTime)
  const releaseStart = Math.max(sustainStart, endTime - 0.04)

  return {
    startTime,
    sustainStart,
    releaseStart,
    endTime
  }
}

function scheduleTremoloEvent(
  context: AudioContext,
  timeline: PlaybackTimeline,
  event: PlaybackEvent,
  frequencies: number[],
  fromBeat: number,
  bpm: number,
  now: number,
  partGain: number
): OscillatorNode[] {
  const eventEndBeat = event.startBeat + event.durationBeats
  const intervalBeats = event.tremoloIntervalBeats ?? resolveTremoloBeatInterval(event.tremolo?.marks ?? 1)
  const pulseBeats = createTremoloPulseBeats(
    event.startBeat,
    eventEndBeat,
    fromBeat,
    event.tremolo?.marks ?? 1,
    intervalBeats
  )

  return pulseBeats.flatMap((pulseStartBeat) => {
    const pulseEndBeat = Math.min(
      pulseStartBeat + intervalBeats * 0.82,
      eventEndBeat
    )

    if (pulseStartBeat >= eventEndBeat || pulseEndBeat <= pulseStartBeat) {
      return []
    }

    const pulseStartTime =
      now + beatDeltaToSeconds(timeline, fromBeat, pulseStartBeat, bpm)
    const pulseEndTime =
      now + beatDeltaToSeconds(timeline, fromBeat, pulseEndBeat, bpm)
    const pulseSustainStart = Math.min(
      pulseStartTime + 0.008,
      pulseEndTime
    )
    const pulseReleaseStart = Math.max(
      pulseSustainStart,
      pulseEndTime - 0.012
    )
    const velocity =
      (resolveEventVelocityAtBeat(event, pulseStartBeat) * partGain) /
      Math.sqrt(frequencies.length)

    return frequencies.map((frequency) =>
      scheduleTone(
        context,
        frequency,
        pulseStartTime,
        pulseSustainStart,
        pulseReleaseStart,
        pulseEndTime,
        velocity,
        velocity
      )
    )
  })
}

export function createTremoloPulseBeats(
  startBeat: number,
  endBeat: number,
  fromBeat: number,
  marks: 1 | 2 | 3,
  sourceIntervalBeats?: number
): number[] {
  const firstBeat = Math.max(startBeat, fromBeat)
  const intervalBeats = sourceIntervalBeats ?? resolveTremoloBeatInterval(marks)
  const pulseCount = Math.max(
    1,
    Math.ceil((endBeat - firstBeat) / intervalBeats)
  )

  return Array.from({ length: pulseCount }, (_, index) => firstBeat + index * intervalBeats)
    .filter((beat) => beat < endBeat)
}

function scheduleTrillEvent(
  context: AudioContext,
  timeline: PlaybackTimeline,
  event: PlaybackEvent,
  baseFrequency: number,
  trillFrequency: number,
  fromBeat: number,
  bpm: number,
  now: number,
  partGain: number
): OscillatorNode[] {
  const eventEndBeat = event.startBeat + event.durationBeats
  const pulseBeats = createTrillPulseBeats(event.startBeat, eventEndBeat, fromBeat)

  return pulseBeats.flatMap((pulseStartBeat) => {
    const pulseEndBeat = Math.min(
      pulseStartBeat + TRILL_BEAT_INTERVAL * 0.88,
      eventEndBeat
    )

    if (pulseStartBeat >= eventEndBeat || pulseEndBeat <= pulseStartBeat) {
      return []
    }

    const pulseStartTime =
      now + beatDeltaToSeconds(timeline, fromBeat, pulseStartBeat, bpm)
    const pulseEndTime =
      now + beatDeltaToSeconds(timeline, fromBeat, pulseEndBeat, bpm)
    const pulseSustainStart = Math.min(pulseStartTime + 0.006, pulseEndTime)
    const pulseReleaseStart = Math.max(
      pulseSustainStart,
      pulseEndTime - 0.01
    )
    const velocity = resolveEventVelocityAtBeat(event, pulseStartBeat) * partGain
    const pulseIndex = Math.floor(
      (pulseStartBeat - event.startBeat) / TRILL_BEAT_INTERVAL
    )
    const frequency = pulseIndex % 2 === 0 ? baseFrequency : trillFrequency

    return [
      scheduleTone(
        context,
        frequency,
        pulseStartTime,
        pulseSustainStart,
        pulseReleaseStart,
        pulseEndTime,
        velocity,
        velocity
      )
    ]
  })
}

export function createTrillPulseBeats(
  startBeat: number,
  endBeat: number,
  fromBeat: number
): number[] {
  const firstBeat = Math.max(startBeat, fromBeat)
  const pulseCount = Math.max(
    1,
    Math.ceil((endBeat - firstBeat) / TRILL_BEAT_INTERVAL)
  )

  return Array.from(
    { length: pulseCount },
    (_, index) => firstBeat + index * TRILL_BEAT_INTERVAL
  ).filter((beat) => beat < endBeat)
}

export function resolvePartMixerGain(
  partId: string,
  partMixer: PlaybackPartMixerMap
): number {
  const partSettings = partMixer[partId]

  if (partSettings?.muted) {
    return 0
  }

  if (
    Object.entries(partMixer).some(
      ([mixerPartId, settings]) => mixerPartId !== partId && settings.solo
    ) &&
    !partSettings?.solo
  ) {
    return 0
  }

  return clampVolume(partSettings?.volume ?? 1)
}

export function isPlaybackPartActive(
  timeline: PlaybackTimeline,
  beat: number,
  partId: string,
  partMixer: PlaybackPartMixerMap
): boolean {
  if (resolvePartMixerGain(partId, partMixer) <= 0) return false
  return timeline.events.some(event => event.partId === partId
    && beat >= event.startBeat && beat < event.startBeat + event.durationBeats
    && (event.frequencies?.length ?? (event.frequency ? 1 : 0)) > 0)
}

export function resolvePlaybackScheduledEvents(
  timeline: PlaybackTimeline,
  fromBeat: number,
  partMixer: PlaybackPartMixerMap
): PlaybackScheduledEvent[] {
  return timeline.events.flatMap((event) => {
    const partGain = resolvePartMixerGain(event.partId, partMixer)

    if (
      partGain <= 0 ||
      event.frequency === undefined ||
      event.startBeat + event.durationBeats <= fromBeat
    ) {
      return []
    }

    const eventStartBeat = Math.max(event.startBeat, fromBeat)
    const frequencies = event.frequencies ?? [event.frequency]
    const frequencyCountScale = Math.sqrt(frequencies.length)

    return [
      {
        endVelocity: event.velocityEnd / frequencyCountScale,
        event,
        frequencies,
        partGain,
        startVelocity:
          resolveEventVelocityAtBeat(event, eventStartBeat) / frequencyCountScale
      }
    ]
  })
}

function clampVolume(volume: number): number {
  return Math.min(1.5, Math.max(0, volume))
}

function scheduleTone(
  context: AudioContext,
  frequency: number,
  startTime: number,
  sustainStart: number,
  releaseStart: number,
  endTime: number,
  startVelocity: number,
  endVelocity: number,
  velocityEndTime = releaseStart,
  velocityStartTime = sustainStart
): OscillatorNode {
  const oscillator = context.createOscillator()
  const gain = context.createGain()

  oscillator.type = 'triangle'
  oscillator.frequency.setValueAtTime(frequency, startTime)
  gain.gain.setValueAtTime(0.0001, startTime)
  gain.gain.exponentialRampToValueAtTime(startVelocity, sustainStart)
  const rampEnd = Math.min(releaseStart, Math.max(sustainStart, velocityEndTime))
  const rampStart = Math.min(rampEnd, Math.max(sustainStart, velocityStartTime))
  if (rampStart > sustainStart) gain.gain.setValueAtTime(startVelocity, rampStart)
  gain.gain.linearRampToValueAtTime(endVelocity, rampEnd)
  if (rampEnd < releaseStart) gain.gain.setValueAtTime(endVelocity, releaseStart)
  gain.gain.exponentialRampToValueAtTime(0.0001, endTime)
  oscillator.connect(gain)
  gain.connect(context.destination)
  oscillator.start(startTime)
  oscillator.stop(endTime + 0.01)
  return oscillator
}
