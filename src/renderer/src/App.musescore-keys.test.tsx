// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import {fireEvent,render,screen,waitFor} from '@testing-library/react'
import {expect,it,vi} from 'vitest'
import {createStudioEditingFixture} from '../../testing/studio-editing-fixture'
import {decodeNativeProject,encodeNativeProject} from '../../project/schema'
import {parseMusicXml,serializeMusicXml} from '../../musicxml'
import {createPianoCommands} from './playback/piano-transport'
import {createPlaybackTimeline} from './playback/timeline'
import {createFullMeasureRest,createVoice,pitchToMidi,resolveNotePitch,type Score,type Note} from '../../score-core'
import {openStudioWorkspace,registerAppTestHooks,playbackMockState,selectedSpanReference} from './App.test-harness'
registerAppTestHooks()
const midi=(score:Score)=>{const m=score.parts[0].staves[0].measures[0],v=m.voices[0];return pitchToMidi(resolveNotePitch(m,v,v.events[0] as Note))}
async function open(source = createStudioEditingFixture()){window.history.replaceState({},'', '/?fixture=release-test');vi.mocked(window.inC.project.open).mockResolvedValueOnce({filePath:'/fixture/keys.chromatics',fileName:'keys.chromatics',contents:encodeNativeProject(source)});const{App}=await import('./App');render(<App />);openStudioWorkspace('파일');fireEvent.click(screen.getByRole('button',{name:'프로젝트 열기'}));await waitFor(()=>expect(playbackMockState.lastScore).toEqual(source.score));return source.score}
it.each(['up','down','ctrl-octave','cmd-octave','diatonic-down'] as const)('MuseScore pitch shortcut %s edits a selected note and undoes exactly',async kind=>{
 const before=await open(),down=kind==='down'||kind==='diatonic-down',octave=kind.includes('octave')
 fireEvent.keyDown(window,{key:down?'ArrowDown':'ArrowUp',code:down?'ArrowDown':'ArrowUp',ctrlKey:kind==='ctrl-octave',metaKey:kind==='cmd-octave',altKey:kind==='diatonic-down',shiftKey:kind==='diatonic-down'})
 expect(midi(playbackMockState.lastScore!)).toBe(midi(before)+(kind==='diatonic-down'?-2:down?-1:octave?12:1))
 fireEvent.keyDown(window,{key:'z',code:'KeyZ',ctrlKey:true});expect(playbackMockState.lastScore).toEqual(before)
})
it('does not reinterpret unsupported chord-note selection or range extension as pitch edits',async()=>{
 const before=await open()
 fireEvent.keyDown(window,{key:'ArrowUp',code:'ArrowUp',ctrlKey:true,altKey:true})
 expect(playbackMockState.lastScore).toEqual(before)
 expect(screen.getByText('화음 안의 개별 구성음 선택은 현재 지원하지 않습니다.',{exact:false})).toBeInTheDocument()
 fireEvent.keyDown(window,{key:'ArrowDown',code:'ArrowDown',shiftKey:true})
 expect(playbackMockState.lastScore).toEqual(before)
})
it('Alt+Down navigates staff without changing pitch; IME and text fields keep their own arrows',async()=>{
 const before=await open();fireEvent.keyDown(window,{key:'ArrowDown',code:'ArrowDown',altKey:true})
 expect(playbackMockState.lastScore).toEqual(before)
 expect(screen.getByTestId('notation-preview')).not.toHaveAttribute('data-selected-event-id','editing-source')
 fireEvent.keyDown(window,{key:'ArrowUp',code:'ArrowUp',isComposing:true});expect(playbackMockState.lastScore).toEqual(before)
 fireEvent.click(screen.getByRole('button',{name:'악보 정보'}));fireEvent.click(screen.getByRole('button',{name:'악보 제목 편집'}));fireEvent.keyDown(screen.getByRole('textbox',{name:'악보 제목'}),{key:'ArrowUp',code:'ArrowUp'});expect(playbackMockState.lastScore).toEqual(before)
})

it('moves by measure in the same voice without adding a measure or an undo step', async () => {
 const source = createStudioEditingFixture()
 source.view = { mode: 'score' }
 const before = await open(source)
 const canvas = screen.getByLabelText('악보 캔버스')
 const measures = before.parts[0].staves[0].measures
 const startId = measures[0].voices[0].events[0].id
 const nextId = measures[1].voices[0].events[0].id
 const lastId = measures[2].voices[0].events[0].id
 const selected = (id: string) => expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-id', id)
 const jump = (key: 'ArrowLeft' | 'ArrowRight', modifier: 'ctrlKey' | 'metaKey') =>
   fireEvent.keyDown(document.activeElement!, { key, [modifier]: true })

 selected(startId)
 canvas.focus()
 jump('ArrowRight', 'ctrlKey')
 selected(nextId)
 jump('ArrowRight', 'metaKey')
 selected(lastId)
 jump('ArrowRight', 'metaKey')
 selected(lastId)
 expect(playbackMockState.lastScore).toEqual(before)

 jump('ArrowLeft', 'metaKey')
 selected(nextId)
 jump('ArrowLeft', 'ctrlKey')
 selected(startId)
 jump('ArrowLeft', 'ctrlKey')
 selected(startId)
 expect(canvas.closest('.app-shell')?.querySelector('.studio-document__state')).toHaveTextContent('변경 없음')
 fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
 selected(startId)
 expect(playbackMockState.lastScore).toEqual(before)
})

it('extends by measure while preserving the anchor and shrinks back to it', async () => {
 const source = createStudioEditingFixture()
 source.view = { mode: 'score' }
 const before = await open(source)
 const measures = before.parts[0].staves[0].measures
 const firstIds = measures[0].voices[0].events.map(event => event.id)
 const nextId = measures[1].voices[0].events[0].id
 const lastId = measures[2].voices[0].events[0].id
 const preview = () => screen.getByTestId('notation-preview')
 const canvas = screen.getByLabelText('악보 캔버스')
 canvas.focus()
 const selectByMeasure = (key: 'ArrowLeft' | 'ArrowRight', modifier: 'ctrlKey' | 'metaKey') =>
   fireEvent.keyDown(canvas, { key, [modifier]: true, shiftKey: true })

 selectByMeasure('ArrowRight', 'ctrlKey')
 expect(preview()).toHaveAttribute('data-selected-event-id', nextId)
 expect(preview()).toHaveAttribute('data-selected-event-ids', [...firstIds, nextId].join(','))
 selectByMeasure('ArrowRight', 'metaKey')
 selectByMeasure('ArrowRight', 'metaKey')
 expect(preview()).toHaveAttribute('data-selected-event-id', lastId)
 expect(preview()).toHaveAttribute('data-selected-event-ids', [...firstIds, nextId, lastId].join(','))
 selectByMeasure('ArrowLeft', 'metaKey')
 expect(preview()).toHaveAttribute('data-selected-event-ids', [...firstIds, nextId].join(','))
 selectByMeasure('ArrowLeft', 'ctrlKey')
 expect(preview()).toHaveAttribute('data-selected-event-ids', firstIds[0])
 expect(playbackMockState.lastScore).toEqual(before)
})

it('stays in the selected voice and stops when the adjacent measure has no event in it', async () => {
 const source = createStudioEditingFixture()
 source.view = { mode: 'score' }
 const measures = source.score.parts[0].staves[0].measures
 for (const [index, measure] of measures.slice(0, 2).entries()) {
   measure.voices.push(createVoice({
     id: 'voice-2',
     events: [createFullMeasureRest({ id: `navigation-voice-two-${index}` })]
   }))
 }
 const before = await open(source)
 const canvas = screen.getByLabelText('악보 캔버스')
 fireEvent.click(screen.getByRole('button', { name: 'navigation-voice-two-0 선택' }))
 canvas.focus()
 fireEvent.keyDown(canvas, { key: 'ArrowRight', ctrlKey: true })
 expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-id', 'navigation-voice-two-1')
 fireEvent.keyDown(canvas, { key: 'ArrowRight', ctrlKey: true, shiftKey: true })
 expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-ids', 'navigation-voice-two-1')
 expect(playbackMockState.lastScore).toEqual(before)
})

it('keeps text focus, composition and pending note input out of measure navigation', async () => {
 const project = createStudioEditingFixture()
 project.view = { mode: 'score' }
 const before = await open(project)
 const selected = () => screen.getByTestId('notation-preview').getAttribute('data-selected-event-id')
 const original = selected()
 const canvas = screen.getByLabelText('악보 캔버스')
 canvas.focus()
 fireEvent.keyDown(canvas, { key: 'ArrowRight', metaKey: true, isComposing: true })
 expect(selected()).toBe(original)
 fireEvent.keyDown(canvas, { key: 'n', code: 'KeyN' })
 const cursor = screen.getByTestId('notation-preview').getAttribute('data-input-measure-id')
 expect(cursor).toBe(before.parts[0].staves[0].measures[0].id)
 fireEvent.keyDown(canvas, { key: 'ArrowLeft', metaKey: true })
 expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-input-measure-id', cursor!)
 fireEvent.keyDown(canvas, { key: 'Escape' })
 fireEvent.click(screen.getByRole('button', { name: '악보 정보' }))
 fireEvent.click(screen.getByRole('button', { name: '악보 제목 편집' }))
 const input = screen.getByRole('textbox', { name: '악보 제목' })
 expect(fireEvent.keyDown(input, { key: 'ArrowRight', metaKey: true, shiftKey: true })).toBe(true)
 expect(selected()).toBe(original)
 expect(playbackMockState.lastScore).toEqual(before)
})

it('shrinks to the original mid-measure note without including earlier notes', async () => {
 const project = createStudioEditingFixture()
 project.view = { mode: 'score' }
 await open(project)
 const canvas = screen.getByLabelText('악보 캔버스')
 const preview = () => screen.getByTestId('notation-preview')
 canvas.focus()
 fireEvent.keyDown(canvas, { key: 'ArrowRight' })
 expect(preview()).toHaveAttribute('data-selected-event-ids', 'editing-host')
 fireEvent.keyDown(canvas, { key: 'ArrowRight', ctrlKey: true, shiftKey: true })
 expect(preview()).toHaveAttribute('data-selected-event-ids', 'editing-host,editing-third,editing-fourth,P1-staff-1-event-2')
 fireEvent.keyDown(canvas, { key: 'ArrowLeft', ctrlKey: true, shiftKey: true })
 expect(preview()).toHaveAttribute('data-selected-event-ids', 'editing-host')
})

it('navigates through dynamics and chord symbols using Alt and the arrow keys', async () => {
 const project = createStudioEditingFixture()
 project.view = { mode: 'score' }
 const measureId = project.score.parts[0].staves[0].measures[0].id
 project.score.dynamics = [{ id: 'keyboard-dynamic', measureId, value: 'mf' }]
 project.score.harmonies = [{ id: 'keyboard-chord', measureId, tick: 0, text: 'C7' }]
 const before = await open(project)
 const canvas = screen.getByLabelText('악보 캔버스')
 canvas.focus()
 const move = (key: 'ArrowLeft' | 'ArrowRight') => fireEvent.keyDown(canvas, { key, altKey: true })
 const dynamic = () => screen.getByRole('button', { name: '셈여림 mf 속성 열기' })
 const chord = () => screen.getByRole('button', { name: '코드 심벌 C7 속성 열기' })
 const selectedEvent = () => screen.getByTestId('notation-preview').getAttribute('data-selected-event-id')

 move('ArrowRight')
 expect(dynamic()).toHaveAttribute('aria-pressed', 'true')
 move('ArrowRight')
 expect(chord()).toHaveAttribute('aria-pressed', 'true')
 move('ArrowRight')
 expect(selectedEvent()).toBe('editing-host')
 move('ArrowLeft')
 expect(chord()).toHaveAttribute('aria-pressed', 'true')
 move('ArrowLeft')
 expect(dynamic()).toHaveAttribute('aria-pressed', 'true')
 move('ArrowLeft')
 expect(selectedEvent()).toBe('editing-source')
 expect(playbackMockState.lastScore).toEqual(before)
})

it('visits a hairpin once at its start and continues in either direction', async () => {
 const project = createStudioEditingFixture()
 project.view = { mode: 'score' }
 const measureId = project.score.parts[0].staves[0].measures[0].id
 project.score.dynamics = undefined
 project.score.harmonies = [{ id: 'chord-before-hairpin', measureId, tick: 0, text: 'F7' }]
 project.score.hairpins = [{
   id: 'navigation-hairpin', startEventId: 'editing-source', endEventId: 'editing-fourth', type: 'crescendo'
 }]
 const before = await open(project)
 const canvas = screen.getByLabelText('악보 캔버스')
 canvas.focus()
 const move = (key: 'ArrowLeft' | 'ArrowRight') => fireEvent.keyDown(canvas, { key, altKey: true })
 const chord = () => screen.getByRole('button', { name: '코드 심벌 F7 속성 열기' })
 move('ArrowRight')
 expect(chord()).toHaveAttribute('aria-pressed', 'true')
 move('ArrowRight')
 expect(selectedSpanReference()).toEqual({ kind: 'hairpin', id: 'navigation-hairpin' })
 move('ArrowRight')
 expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-id', 'editing-host')
 move('ArrowLeft')
 expect(selectedSpanReference()).toEqual({ kind: 'hairpin', id: 'navigation-hairpin' })
 move('ArrowLeft')
 expect(chord()).toHaveAttribute('aria-pressed', 'true')
 expect(playbackMockState.lastScore).toEqual(before)
})

it('keeps notation navigation in the visible part and leaves text editing and IME in control', async () => {
 const project = createStudioEditingFixture()
 const part = project.score.parts[1]
 project.view = { mode: 'part', partId: part.id }
 const measures = part.staves[0].measures
 const initial = measures[0].voices[0].events[0].id
 const final = measures.at(-1)!.voices[0].events.at(-1)!.id
 const before = await open(project)
 const canvas = screen.getByLabelText('악보 캔버스')
 const selected = () => screen.getByTestId('notation-preview').getAttribute('data-selected-event-id')
 const key = { altKey: true, key: 'ArrowRight' }
 canvas.focus()
 expect(selected()).toBe(initial)
 fireEvent.keyDown(canvas, { ...key, isComposing: true })
 expect(selected()).toBe(initial)
 fireEvent.click(screen.getByRole('button', { name: `${final} 선택` }))
 canvas.focus()
 fireEvent.keyDown(canvas, key)
 expect(selected()).toBe(final)
 fireEvent.click(screen.getByRole('button', { name: '악보 정보' }))
 fireEvent.click(screen.getByRole('button', { name: '악보 제목 편집' }))
 const input = screen.getByRole('textbox', { name: '악보 제목' })
 expect(fireEvent.keyDown(input, { altKey: true, key: 'ArrowLeft' })).toBe(true)
 expect(selected()).toBe(final)
 expect(playbackMockState.lastScore).toEqual(before)
})

it('visits a slur that shares its starting note with a hairpin', async () => {
 const project = createStudioEditingFixture()
 project.view = { mode: 'score' }
 project.score.dynamics = undefined
 project.score.harmonies = undefined
 project.score.hairpins = [{
   id: 'shared-hairpin', startEventId: 'editing-source', endEventId: 'editing-fourth', type: 'crescendo'
 }]
 project.score.slurs = [{ id: 'shared-slur', startEventId: 'editing-source', endEventId: 'editing-third' }]
 const before = await open(project)
 const canvas = screen.getByLabelText('악보 캔버스')
 canvas.focus()
 const move = (key: 'ArrowLeft' | 'ArrowRight') => fireEvent.keyDown(canvas, { key, altKey: true })
 move('ArrowRight')
 expect(selectedSpanReference()).toEqual({ kind: 'hairpin', id: 'shared-hairpin' })
 move('ArrowRight')
 expect(selectedSpanReference()).toEqual({ kind: 'slur', id: 'shared-slur' })
 move('ArrowRight')
 expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-id', 'editing-host')
 move('ArrowLeft')
 expect(selectedSpanReference()).toEqual({ kind: 'slur', id: 'shared-slur' })
 expect(playbackMockState.lastScore).toEqual(before)
})

it('visits individual articulations on the same note and deletes only the selected mark', async () => {
 const source = createStudioEditingFixture()
 source.view = { mode: 'score' }
 const events = source.score.parts[0].staves[0].measures[0].voices[0].events
 const note = events[0] as Note
 note.articulations = ['staccato', 'accent']
 source.score.dynamics = undefined
 const before = await open(source)
 const canvas = screen.getByLabelText('악보 캔버스')
 const preview = screen.getByTestId('notation-preview')
 const move = (key: 'ArrowLeft' | 'ArrowRight') => fireEvent.keyDown(canvas, { key, altKey: true })
 const staccato = () => screen.getByRole('button', { name: '스타카토 선택' })
 const accent = () => screen.getByRole('button', { name: '악센트 선택' })

 move('ArrowRight')
 expect(staccato()).toHaveAttribute('aria-pressed', 'true')
 move('ArrowRight')
 expect(accent()).toHaveAttribute('aria-pressed', 'true')
 move('ArrowRight')
 expect(preview).toHaveAttribute('data-selected-event-id', 'editing-host')
 move('ArrowLeft')
 expect(accent()).toHaveAttribute('aria-pressed', 'true')
 const outsideButton = document.createElement('button')
 document.body.append(outsideButton)
 try {
   expect(fireEvent.keyDown(outsideButton, { key: ' ', code: 'Space' })).toBe(true)
 } finally {
   outsideButton.remove()
 }
 fireEvent.keyDown(canvas, { key: 'ArrowUp' })
 expect(playbackMockState.lastScore).toEqual(before)

 fireEvent.keyDown(canvas, { key: 'Backspace' })
 expect(screen.queryByRole('button', { name: '악센트 선택' })).not.toBeInTheDocument()
 expect(preview).toHaveAttribute('data-selected-event-id', 'editing-source')
 const after = playbackMockState.lastScore!.parts[0].staves[0].measures[0].voices[0].events
 expect(after).toEqual([{ ...note, articulations: ['staccato'] }, ...events.slice(1)])
 fireEvent.keyDown(canvas, { key: 'z', code: 'KeyZ', ctrlKey: true })
 expect(playbackMockState.lastScore).toEqual(before)
})

it('keeps separately stored instances of the same articulation individually selectable', async () => {
 const source = createStudioEditingFixture()
 source.view = { mode: 'score' }
 const measure = source.score.parts[0].staves[0].measures[0]
 const note = measure.voices[0].events[0] as Note
 note.articulations = ['staccato', 'accent', 'staccato']
 const before = await open(source)
 const canvas = screen.getByLabelText('악보 캔버스')
 const move = () => fireEvent.keyDown(canvas, { key: 'ArrowRight', altKey: true })
 const staccatos = () => screen.getAllByRole('button', { name: '스타카토 선택' })
 move()
 expect(staccatos()[0]).toHaveAttribute('aria-pressed', 'true')
 expect(staccatos()[1]).toHaveAttribute('aria-pressed', 'false')
 move()
 move()
 expect(staccatos()[0]).toHaveAttribute('aria-pressed', 'false')
 expect(staccatos()[1]).toHaveAttribute('aria-pressed', 'true')
 fireEvent.keyDown(canvas, { key: 'Delete' })
 const retained = playbackMockState.lastScore!.parts[0].staves[0].measures[0].voices[0].events[0]
 expect(retained).toEqual({ ...note, articulations: ['staccato', 'accent'] })
 fireEvent.keyDown(canvas, { key: 'z', code: 'KeyZ', ctrlKey: true })
 expect(playbackMockState.lastScore).toEqual(before)
})

it('targets the chosen articulation from the Edit menu without offering note clipboard actions', async () => {
 const source = createStudioEditingFixture()
 source.view = { mode: 'score' }
 const note = source.score.parts[0].staves[0].measures[0].voices[0].events[0] as Note
 note.articulations = ['staccato', 'accent']
 const before = await open(source)
 fireEvent.click(screen.getByRole('button', { name: '악센트 선택' }))
 fireEvent.click(screen.getByRole('button', { name: '편집' }))
 expect(screen.getByRole('menuitem', { name: '선택 음표·쉼표 잘라내기' })).toBeDisabled()
 expect(screen.getByRole('menuitem', { name: '선택 범위 복사' })).toBeDisabled()
 fireEvent.click(screen.getByRole('menuitem', { name: '선택 악센트 지우기' }))
 expect(playbackMockState.lastScore!.parts[0].staves[0].measures[0].voices[0].events[0])
   .toEqual({ ...note, articulations: ['staccato'] })
 fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
 expect(playbackMockState.lastScore).toEqual(before)
})


it('visits and edits pause marks individually on notes and rests', async () => {
 const source = createStudioEditingFixture()
 source.view = { mode: 'score' }
 source.score.dynamics = undefined
 const voice = source.score.parts[0].staves[0].measures[0].voices[0]
 const note = voice.events[0] as Note
 note.articulations = ['staccato']
 note.fermata = true
 note.breathMark = 'breath'
 const { id, position, duration } = voice.events[1]
 const rest = { type: 'rest', id, position, duration, fermata: true, breathMark: 'caesura' } as const
 voice.events[1] = rest
 const before = await open(source)
 const originalTimeline = createPlaybackTimeline(before)
 const canvas = screen.getByLabelText('악보 캔버스')
 const preview = screen.getByTestId('notation-preview')
 const move = (key = 'ArrowRight') => fireEvent.keyDown(canvas, { key, altKey: true })
 const currentScore = () => playbackMockState.lastScore!
 const events = () => currentScore().parts[0].staves[0].measures[0].voices[0].events
 const mark = (label: string, index = 0) => screen.getAllByRole('button', { name: label + ' 선택' })[index]
 const undo = () => fireEvent.keyDown(canvas, { key: 'z', code: 'KeyZ', ctrlKey: true })

 move()
 expect(mark('스타카토')).toHaveAttribute('aria-pressed', 'true')
 move()
 expect(mark('페르마타')).toHaveAttribute('aria-pressed', 'true')
 move()
 expect(mark('숨표')).toHaveAttribute('aria-pressed', 'true')
 move()
 expect(preview).toHaveAttribute('data-selected-event-id', rest.id)
 move()
 expect(mark('페르마타', 1)).toHaveAttribute('aria-pressed', 'true')
 move()
 expect(mark('중지표')).toHaveAttribute('aria-pressed', 'true')
 expect(currentScore()).toEqual(before)
 expect(createPlaybackTimeline(currentScore())).toEqual(originalTimeline)
 undo()
 expect(mark('중지표')).toHaveAttribute('aria-pressed', 'true')

 fireEvent.keyDown(canvas, { key: 'Delete' })
 expect(events()[1]).toEqual({ ...rest, breathMark: undefined })
 expect(events()[0]).toEqual(note)
 undo()
 expect(currentScore()).toEqual(before)

 move()
 expect(mark('페르마타', 1)).toHaveAttribute('aria-pressed', 'true')
 fireEvent.keyDown(canvas, { key: 'Backspace' })
 expect(events()[1]).toEqual({ ...rest, fermata: undefined })
 expect(createPlaybackTimeline(currentScore()).totalBeats).toBeLessThan(originalTimeline.totalBeats)
 undo()
 expect(createPlaybackTimeline(currentScore())).toEqual(originalTimeline)

 move('ArrowLeft')
 expect(mark('숨표')).toHaveAttribute('aria-pressed', 'true')
 fireEvent.click(screen.getByRole('button', { name: '편집' }))
 fireEvent.click(screen.getByRole('menuitem', { name: '선택 숨표 지우기' }))
 expect(events()[0]).toEqual({ ...note, breathMark: undefined })
 expect(events()[1]).toEqual(rest)
 undo()
 expect(currentScore()).toEqual(before)
})


it('visits each ornament and deletes only that instance while keeping the note and fermata', async () => {
 const source = createStudioEditingFixture()
 source.view = { mode: 'score' }
 source.score.dynamics = undefined
 const otherEvents = source.score.parts[0].staves[0].measures[0].voices[0].events.slice(1)
 const note = source.score.parts[0].staves[0].measures[0].voices[0].events[0] as Note
 note.fermata = true
 note.breathMark = 'breath'
 note.articulations = ['staccato']
 note.ornaments = ['turn', 'trill']
 const before = await open(source)
 const canvas = screen.getByLabelText('악보 캔버스')
 const move = (key = 'ArrowRight') => fireEvent.keyDown(canvas, { key, altKey: true })
 const mark = (label: string) => screen.getByRole('button', { name: label + ' 선택' })
 const score = () => playbackMockState.lastScore!
 const noteEvents = (s: Score) => s.parts[0].staves[0].measures[0].voices[0].events
 const onNotes = (s: Score) => {
   const timeline = createPlaybackTimeline(s)
   const leading = timeline.events.filter(event => event.eventId === note.id)
   return createPianoCommands({ ...timeline, events: leading }, 0, 120, {}).filter(command => command.type === 'on')
 }
 const originalNotes = onNotes(before)
 move()
 expect(mark('스타카토')).toHaveAttribute('aria-pressed', 'true')
 move()
 expect(mark('페르마타')).toHaveAttribute('aria-pressed', 'true')
 move()
 expect(mark('턴')).toHaveAttribute('aria-pressed', 'true')
 move()
 expect(mark('트릴')).toHaveAttribute('aria-pressed', 'true')
 move()
 expect(mark('숨표')).toHaveAttribute('aria-pressed', 'true')
 move('ArrowLeft')
 expect(mark('트릴')).toHaveAttribute('aria-pressed', 'true')
 expect(score()).toEqual(before)
 expect(onNotes(score())).toEqual(originalNotes)

 fireEvent.keyDown(canvas, { key: 'Backspace' })
 expect(noteEvents(score())).toEqual([{ ...note, ornaments: ['turn'] }, ...otherEvents])
 const withoutTrill = onNotes(score())
 const plain = structuredClone(before)
 delete (noteEvents(plain)[0] as Note).ornaments
 const principal = onNotes(plain)
 expect(withoutTrill).toHaveLength(principal.length * 4)
 expect(withoutTrill.filter((_, index) => index % 4 === 3).map(command => command.pitch))
   .toEqual(principal.map(command => command.pitch))
 expect(withoutTrill.length).toBeLessThan(originalNotes.length)
 fireEvent.keyDown(canvas, { key: 'z', code: 'KeyZ', ctrlKey: true })
 expect(onNotes(score())).toEqual(originalNotes)
 expect(originalNotes.length).toBeGreaterThan(1)
 expect(score()).toEqual(before)
 expect(noteEvents(decodeNativeProject(encodeNativeProject({ ...source, score: score() })).score)[0]).toEqual(note)
 expect(noteEvents(parseMusicXml(serializeMusicXml(score())))[0]).toMatchObject({
   ornaments: ['turn', 'trill'], articulations: ['staccato'], fermata: true, breathMark: 'breath'
 })
})
