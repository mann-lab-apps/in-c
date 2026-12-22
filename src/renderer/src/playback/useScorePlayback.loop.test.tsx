// @vitest-environment jsdom
import { useEffect } from "react"
import {act,cleanup,renderHook} from '@testing-library/react'
import {afterEach,beforeEach,expect,it,vi} from 'vitest'
import {createPracticeLoopFixture} from '../../../testing/practice-loop-fixture'
import {useScorePlayback,type PlaybackPartMixerMap} from './useScorePlayback'
import type {PracticeLoopRange} from './practice-loop'
const owned=vi.hoisted(()=>({contexts:[]as any[],samplers:[]as any[],loads:[]as (()=>Promise<void>)[],forceLoading:false}))
vi.mock('./piano-sampler',async importOriginal=>({
 ...await importOriginal<typeof import('./piano-sampler')>(),
 PianoSampler:class{
 captureSoundingVoices=vi.fn((_at: number) => new Map())
 ready=true;noteOn=vi.fn();noteOff=vi.fn();limitNoteAt=vi.fn();stopAll=vi.fn();setSustain=vi.fn();dispose=vi.fn();hasPitches=vi.fn(()=>!owned.forceLoading)
 preparePitches=vi.fn(async()=>{await owned.loads.shift()?.()})
 constructor(readonly context:any){owned.samplers.push(this)}
}}))
let frames:Map<number,FrameRequestCallback>
beforeEach(()=>{
 vi.useFakeTimers();owned.contexts.length=owned.samplers.length=owned.loads.length=0;owned.forceLoading=false;frames=new Map();let id=0
 vi.stubGlobal('requestAnimationFrame',(f:FrameRequestCallback)=>{frames.set(++id,f);return id});vi.stubGlobal('cancelAnimationFrame',(id:number)=>frames.delete(id))
 const param=()=>({setValueAtTime:vi.fn(),linearRampToValueAtTime:vi.fn()})
 vi.stubGlobal('AudioContext',class extends EventTarget{
  currentTime=0;state='running';destination={};nodes:any[]=[];resume=vi.fn(async()=>{});close=vi.fn(async()=>{})
  constructor(){super();owned.contexts.push(this)}
  createGain(){return{gain:param(),connect:vi.fn(),disconnect:vi.fn()}}
  createOscillator(){const n={frequency:param(),connect:vi.fn(),disconnect:vi.fn(),start:vi.fn(),stop:vi.fn(),onended:undefined};this.nodes.push(n);return n}
 })
})
afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals()})
const loop:PracticeLoopRange={startBeat:1,endBeat:3,label:'선택 구간'}
function setup(clicks=false){const score=createPracticeLoopFixture(),mix:PlaybackPartMixerMap={};return{score,...renderHook(({range})=>useScorePlayback(score,mix,undefined,undefined,clicks,range),{initialProps:{range:loop as PracticeLoopRange|undefined}})}}
async function play(result:ReturnType<typeof setup>['result']){await act(async()=>result.current.play())}
function advance(seconds:number){act(()=>{owned.contexts[0].currentTime=seconds;vi.advanceTimersByTime(20);const all=[...frames.values()];frames.clear();for(const f of all)f(seconds*1000)})}
it('starts outside the range at its beginning and keeps playing through many wraps on one context/cache',async()=>{
 const {result,score}=setup(),before=structuredClone(score);await play(result);expect(result.current.positionBeat).toBe(1)
 advance(1.23);expect(result.current.positionBeat).toBeCloseTo(1.4);expect(result.current.status).toBe('playing')
 advance(1000.23);expect(result.current.positionBeat).toBeCloseTo(1.4);expect(result.current.status).toBe('playing')
 expect(owned.contexts).toHaveLength(1);expect(owned.samplers).toHaveLength(1);expect(owned.samplers[0].preparePitches).toHaveBeenCalledTimes(1);expect(score).toEqual(before)
})
it('pauses inside the loop, resumes without reloading and rewinds to the loop start',async()=>{
 const {result}=setup();await play(result);advance(1.23);act(()=>result.current.pause());expect(result.current.positionBeat).toBeCloseTo(1.4)
 await play(result);expect(result.current.positionBeat).toBeCloseTo(1.4);advance(1.46);expect(result.current.positionBeat).toBeCloseTo(1.8)
 act(()=>result.current.pause());act(()=>result.current.jumpToStart());expect(result.current.positionBeat).toBe(1);expect(result.current.status).toBe('stopped')
 await play(result);expect(result.current.positionBeat).toBe(1);act(()=>result.current.stop());expect(result.current.positionBeat).toBe(0);expect(vi.getTimerCount()).toBe(0)
})
it('turns off at the current wrapped position and returns to ordinary playback',async()=>{
 const {result,rerender}=setup();await play(result);advance(1.23)
 await act(async()=>rerender({range:undefined}));expect(result.current.positionBeat).toBeCloseTo(1.4);expect(result.current.status).toBe('playing')
 advance(3);expect(result.current.positionBeat).toBeGreaterThan(3);expect(owned.contexts).toHaveLength(1)
})
it('shares the same loop origin with the metronome and cancels all future sources on stop',async()=>{
 const {result}=setup(true);await play(result);const c=owned.contexts[0]
 expect(c.nodes.map((n:any)=>n.start.mock.calls[0][0])).toEqual([.03,.53])
 advance(.4);expect(c.nodes[2].start.mock.calls[0][0]).toBeCloseTo(1.03)
 const starts=owned.samplers[0].noteOn.mock.calls.map((c:any)=>c[3]);expect(starts.some((at:number)=>Math.abs(at-1.03)<1e-9)).toBe(true)
 act(()=>result.current.stop());expect(vi.getTimerCount()).toBe(0);for(const n of c.nodes)expect(n.stop.mock.calls.at(-1)[0]).toBe(c.currentTime)
})
it.each(['off','stop','unmount']as const)('invalidates a pending loop prepare on %s',async action=>{
 owned.forceLoading=true
 let finish!:()=>void;owned.loads.push(()=>new Promise<void>(resolve=>{finish=resolve}))
 const {result,rerender,unmount}=setup();await play(result)
 act(()=>{if(action==='off')rerender({range:undefined});else if(action==='stop')result.current.stop();else unmount()})
 if(action!=='unmount')expect(result.current.audioState).not.toBe('loading')
 await act(async()=>finish());expect(owned.samplers[0].noteOn).not.toHaveBeenCalled();expect(vi.getTimerCount()).toBe(0)
})
it('clears preview ownership when changing the loop instead of leaving a canceled preview busy',async()=>{
 const {result,rerender}=setup();await act(async()=>result.current.previewNote());expect(result.current.previewing).toBe(true)
 act(()=>rerender({range:undefined}));expect(result.current.previewing).toBe(false);expect(vi.getTimerCount()).toBe(0)
})
it('resumes the sounding layer after the next lap fails to schedule', async () => {
  const { result } = setup()
  act(() => result.current.setSustain(true))
  await play(result)
  const piano = owned.samplers[0]
  const [id, pitch, mixerVelocity] = piano.noteOn.mock.calls[0]
  // The previous mixer left this note on a different sample layer.
  piano.captureSoundingVoices.mockReturnValue(new Map([[id, { offsetSeconds: .37, velocity: 108 }]]))
  piano.noteOn.mockImplementationOnce(() => { throw new Error('next lap') })
  advance(.4)
  expect(result.current.status).toBe('paused')
  expect(result.current.positionBeat).toBeCloseTo(1.74)
  piano.noteOn.mockClear()
  await play(result)
  expect(piano.noteOn).toHaveBeenCalledWith(id, pitch, 108, expect.any(Number), expect.closeTo(.37, 6),
    [{ after: 0, velocity: mixerVelocity }])
})

it('restores the current lap with the new tempo after a live scheduling failure', async () => {
  const { result } = setup(true)
  act(() => result.current.setSustain(true))
  await play(result)
  const piano = owned.samplers[0], context = owned.contexts[0]
  const [id, pitch, velocity] = piano.noteOn.mock.calls[0]
  context.currentTime = .4
  piano.captureSoundingVoices.mockReturnValue(new Map([[id, { offsetSeconds: .37, velocity }]]))
  piano.noteOn.mockImplementationOnce(() => { throw new Error('tempo schedule') })
  await act(async () => result.current.setTempo(150))
  expect(result.current.status).toBe('paused')
  expect(result.current.audioError).toBe('tempo schedule')
  expect(result.current.positionBeat).toBeCloseTo(1.74)
  expect(vi.getTimerCount()).toBe(0)
  piano.noteOn.mockClear()
  context.nodes.length = 0
  context.currentTime = 2
  await play(result)
  expect(result.current.status).toBe('playing')
  expect(result.current.audioError).toBe('')
  const origin = 2.03
  expect(piano.noteOn).toHaveBeenCalledWith(id, pitch, velocity, expect.closeTo(origin), .37)
  const clicks = context.nodes.map((n: any) => n.start.mock.calls[0][0])
  expect(clicks[0]).toBeCloseTo(origin + .26 * 60 / 150)
  expect(clicks[1]).toBeCloseTo(origin + 1.26 * 60 / 150)
  expect(piano.noteOn.mock.calls.some((v: any[]) => Math.abs(v[3] - clicks[1]) < 1e-9)).toBe(true)
})

it('owns a deferred piano pump error, pauses at the wrapped beat and allows explicit retry',async()=>{
 const {result}=setup();await play(result);const piano=owned.samplers[0];piano.noteOn.mockImplementationOnce(()=>{throw Error('Owned practice pump failure')})
 advance(.4);expect(result.current.status).toBe('paused');expect(result.current.audioState).toBe('error');expect(result.current.audioError).toContain('연습 구간');expect(vi.getTimerCount()).toBe(0)
 await play(result);expect(result.current.status).toBe('playing');expect(result.current.audioError).toBe('');expect(owned.contexts).toHaveLength(1)
})

it("sets the loop clock after preparing the notation surface", async () => {
  const score = createPracticeLoopFixture()
  const { result } = renderHook(() => {
    const playback = useScorePlayback(score, undefined, undefined, undefined, true, loop)
    const showingPlayback = playback.status === "playing" || Boolean(playback.preparingLoopNotation)
    useEffect(() => {
      if (showingPlayback) owned.contexts[0].currentTime = 1.3
    }, [showingPlayback])
    return playback
  })

  expect(result.current.status).toBe("stopped")
  await play(result)
  expect(result.current.status).toBe("playing")
  expect(Boolean(result.current.preparingLoopNotation)).toBe(false)
  expect(owned.samplers[0].noteOn.mock.calls[0][3]).toBeCloseTo(1.33)
  expect(owned.contexts[0].nodes[0].start.mock.calls[0][0]).toBeCloseTo(1.33)
})

it('reserves notes and clicks before notation work and cancels the reservation on pause', async () => {
  const {result}=setup(true)
  await play(result)
  const context=owned.contexts[0]
  const piano=owned.samplers[0]
  const pianoTimes=()=>piano.noteOn.mock.calls.map((call:any[])=>call[3])
  const clickTimes=()=>context.nodes.map((node:any)=>node.start.mock.calls[0][0])
  expect(clickTimes()).toEqual([.03,.53])

  context.currentTime=.22
  act(()=>result.current.reservePracticeAudioForLayout?.())
  expect(clickTimes()).toEqual([.03,.53,1.03,1.53])
  expect(pianoTimes()).toContain(1.53)
  const reservedNotes=pianoTimes()
  act(()=>result.current.reservePracticeAudioForLayout?.())
  expect(pianoTimes()).toEqual(reservedNotes)
  expect(clickTimes()).toEqual([.03,.53,1.03,1.53])

  advance(1.12)
  expect(result.current.positionBeat).toBeCloseTo(1.18)
  act(()=>result.current.pause())
  const pausedCount=pianoTimes().length
  expect(piano.stopAll).toHaveBeenCalled()
  for (const node of context.nodes) expect(node.stop.mock.calls.at(-1)[0]).toBe(context.currentTime)
  act(()=>result.current.reservePracticeAudioForLayout?.())
  expect(pianoTimes()).toHaveLength(pausedCount)
  expect(vi.getTimerCount()).toBe(0)

  await play(result)
  expect(result.current.status).toBe('playing')
  expect(result.current.positionBeat).toBeCloseTo(1.18)
})

it('uses the preceding paint duration to reserve a bounded practice window', async () => {
  const {result}=setup(true)
  await play(result)
  const context=owned.contexts[0]
  const piano=owned.samplers[0]
  const noteTimes=()=>piano.noteOn.mock.calls.map((call:any[])=>call[3])
  const clickTimes=()=>context.nodes.map((node:any)=>node.start.mock.calls[0][0])

  context.currentTime=.22
  act(()=>result.current.reservePracticeAudioForLayout(1.6))
  expect(clickTimes()).toContain(3.53)
  expect(noteTimes()).toContain(3.53)

  act(()=>result.current.reservePracticeAudioForLayout(15))
  expect(clickTimes()).toContain(4.03)
  expect(noteTimes()).toContain(4.03)
  expect(Math.max(...clickTimes(),...noteTimes())).toBeLessThanOrEqual(4.22)
  const stopCalls=piano.stopAll.mock.calls.length
  act(()=>result.current.stop())
  expect(piano.stopAll.mock.calls.length).toBeGreaterThan(stopCalls)
  for (const node of context.nodes) expect(node.stop.mock.calls.at(-1)[0]).toBe(context.currentTime)
})

it.each(['pause', 'interruption'])('keeps the current loop tail when the audio clock crosses the seam during %s', async action => {
  const {result} = setup()
  act(() => result.current.setSustain(true))
  await play(result)
  const context = owned.contexts[0], sampler = owned.samplers[0]
  const [id, pitch, velocity, onset] = sampler.noteOn.mock.calls[0]
  const end = onset + 1 // Two beats at 120 BPM.
  sampler.captureSoundingVoices.mockImplementation((at: number) =>
    new Map([[id, {offsetSeconds: at - onset, velocity}]]))
  advance(end - .01)
  // One audio quantum separates the position read from the next clock read.
  let reads = 0
  Object.defineProperty(context, 'currentTime', {
    get: () => reads++ === 0 ? end - .001 : end + .001
  })
  act(() => {
    if (action === 'pause') result.current.pause()
    else {
      context.state = 'suspended'
      context.dispatchEvent(new Event('statechange'))
      context.state = 'running'
    }
  })
  expect(result.current.status).toBe('paused')
  expect(result.current.positionBeat).toBeCloseTo(2.998)
  sampler.noteOn.mockClear()
  await play(result)
  expect(sampler.noteOn).toHaveBeenCalledWith(id, pitch, velocity, expect.any(Number), expect.closeTo(.999, 6))
})
