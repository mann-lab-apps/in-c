// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react'
import {expect,it,vi} from 'vitest'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createPracticeLoopFixture} from '../../testing/practice-loop-fixture'
import {createNativeProject,decodeNativeProject,encodeNativeProject} from '../../project/schema'
import {applyScoreCommand,collectTiePairs,createFullMeasureRest,createRest,createVoice,TICKS_PER_QUARTER as T} from '../../score-core'
import {buildFilteredDeleteCommand,buildFilteredDeleteResult,type EditorSelection} from './editor/editor-state'
import {serializeMidi} from './midi/serialize-midi'
import {chooseSelectionFilter,chooseSpanReference,openStudioWorkspace,playbackMockState,registerAppTestHooks} from './App.test-harness'
registerAppTestHooks()
const label='선택 음표·쉼표 잘라내기'

const appMenu = () => within(screen.getByRole('navigation', { name: '앱 메뉴' }))
function selectNote(id: string, options?: { shiftKey: boolean }) {
  const preview = within(screen.getByTestId('notation-preview'))
  fireEvent.click(preview.getByRole('button', { name: id + ' 선택' }), options)
}

async function setup(range=false,variant:'base'|'tie'|'full-rest'|'octave'|'span'|'hairpin'|'partial-hairpin'|'hairpin-with-octave'|'release-hairpin'|'timed-hairpin'|'notes-filter'|'rests-filter'|'slur-endpoint'|'multi-span'|'multi-protected'='base'){
 window.history.replaceState({},'','/?fixture=release-test')
 const score=createPracticeLoopFixture(),first=score.parts[0].staves[0].measures[0].voices[0].events[0]
 if(first.type==='note'){first.articulations=['staccato'];first.lyrics=[{number:1,text:'검증',syllabic:'single'}]}
 const events=score.parts[0].staves[0].measures[0].voices[0].events
 if(variant==='tie'&&events[0].type==='note'&&events[1].type==='note'){events[0].ties={start:true};events[1].ties={stop:true}}
 if(variant==='full-rest')score.parts[0].staves[0].measures[0].voices[0].events=[createFullMeasureRest({id:'upper-note-0'})]
 if(variant==='octave')score.octaveShifts=[{id:'cut-octave',type:'8va',startEventId:'upper-note-0',endEventId:'upper-note-1'}]
 if(variant==='span')score.slurs=[{id:'cut-slur',startEventId:'upper-note-0',endEventId:'upper-note-1'}]
 if(variant==='hairpin'||variant==='partial-hairpin'||variant==='hairpin-with-octave')
  score.hairpins=[{id:'cut-hairpin',type:'crescendo',startEventId:'upper-note-0',endEventId:'upper-note-1'}]
 if(variant==='partial-hairpin')score.hairpins!.push({id:'outside-hairpin',type:'crescendo',startEventId:'upper-note-1',endEventId:'upper-note-2'})
 if(variant==='hairpin-with-octave')score.octaveShifts=[{id:'outside-octave',type:'8va',startEventId:'upper-note-1',endEventId:'upper-note-2'}]
 if(variant==='release-hairpin'||variant==='timed-hairpin'){
  score.hairpins=[{id:'cut-hairpin',type:'crescendo',startEventId:'upper-note-0',engraving:{offsetX:0,offsetY:-2},
   ...(variant==='release-hairpin'?{endEventId:'upper-note-1',endAnchor:'release'}:
    {endTime:{measureId:'upper-bar-0',voiceId:'upper-voice',tick:20160}})}]
  score.slurs=[{id:'cut-slur',number:3,startEventId:'upper-note-0',endEventId:'upper-note-1',engraving:{offsetY:-1}}]
 }
 if(variant==='notes-filter'||variant==='rests-filter')for(const index of variant==='notes-filter'?[2,3]:[0,1])events[index]=createRest({id:events[index].id,position:events[index].position,duration:events[index].duration})
 if(variant==='slur-endpoint')score.slurs=[{id:'cut-affected-slur',startEventId:'upper-note-0',endEventId:'upper-note-2',engraving:{offsetY:0,height:4}},{id:'cut-neighbor-slur',startEventId:'upper-note-2',endEventId:'upper-note-3',engraving:{offsetY:-2,height:2}}]
 if(variant==='multi-span'){
  const measures=score.parts[0].staves[0].measures
  for(const measure of measures)measure.voices.push(createVoice({id:'voice-2',events:measure.voices[0].events.map(event=>({...event,id:`peer-${event.id}`}))}))
  score.slurs=[{id:'source-slur',startEventId:'upper-note-2',endEventId:'upper-note-5',number:3,engraving:{offsetY:-2}},{id:'other-voice',startEventId:'peer-upper-note-2',endEventId:'peer-upper-note-5'}]
  score.hairpins=[{id:'source-hairpin',type:'crescendo',startEventId:'upper-note-3',endTime:{measureId:'upper-bar-1',voiceId:'upper-voice',tick:1.5*T},engraving:{height:3}}]
  score.dynamics=[{id:'bar-dynamic',measureId:'upper-bar-1',value:'p'}]
 }
 if(variant==='multi-protected')score.hairpins=[{id:'outside-multi',type:'diminuendo',startEventId:'upper-note-7',
  endTime:{measureId:'upper-bar-2',voiceId:'upper-voice',tick:T}}]
 const project=decodeNativeProject(encodeNativeProject(createNativeProject(score)))
 vi.mocked(window.inC.project.open).mockResolvedValueOnce({filePath:'/fixture/cut.chromatics',fileName:'cut.chromatics',contents:encodeNativeProject(project)})
 const {App}=await import('./App')
 render(<App/>)
 openStudioWorkspace('파일')
 const fileActions = within(screen.getByRole('group', { name: '파일 작업' }))
 fireEvent.click(fileActions.getByRole('button', { name: '프로젝트 열기' }))
 await waitFor(()=>expect(playbackMockState.lastScore).toEqual(project.score))
 selectNote('upper-note-0');if(range)selectNote('upper-note-1', { shiftKey: true })
 const selection:EditorSelection=range?{type:'range',eventIds:['upper-note-0','upper-note-1'],anchorEventId:'upper-note-0',focusEventId:'upper-note-1'}:{type:'event',eventId:'upper-note-0'}
 return{project,selection}
}

it.each(['notes-and-rests', 'notes'] as const)('cuts a complete single-measure tie with the %s filter', async filter => {
  const { project } = await setup(true, 'tie')
  openStudioWorkspace('파일')
  chooseSelectionFilter('선택 필터', filter)
  const shortcut = (key: string, shiftKey = false) =>
    fireEvent.keyDown(window, { key, code: `Key${key.toUpperCase()}`, ctrlKey: true, shiftKey })
  shortcut('x')
  const cleared = structuredClone(playbackMockState.lastScore!)
  expect(cleared.parts[0].staves[0].measures[0].voices[0].events.slice(0, 2)).toMatchObject([
    { id: 'upper-note-0', type: 'rest', position: { tick: 0 } },
    { id: 'upper-note-1', type: 'rest', position: { tick: T } }
  ])
  expect(collectTiePairs(cleared)).toEqual([])
  expect(document.querySelector('.editor-status')).toHaveTextContent('1회 수정')
  selectNote('lower-note-0')
  selectNote('lower-note-1', { shiftKey: true })
  shortcut('v')
  const moved = structuredClone(playbackMockState.lastScore!)
  const [first, second] = moved.parts[1].staves[0].measures[0].voices[0].events
  expect(collectTiePairs(moved)).toEqual([{ fromEventId: first.id, toEventId: second.id }])
  expect(moved.parts[0]).toEqual(cleared.parts[0])
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(cleared)
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(project.score)
  shortcut('z', true)
  expect(playbackMockState.lastScore).toEqual(cleared)
  shortcut('z', true)
  expect(playbackMockState.lastScore).toEqual(moved)
})
for(const range of[false,true])it.each(['control','command','menu','toolbar'] as const)(`cuts ${range?'a simple range':'one note'} via %s and restores exactly with one undo`,async action=>{
 const {project,selection}=await setup(range),expected=applyScoreCommand(project.score,buildFilteredDeleteCommand(project.score,selection,{eventTypes:'notes-and-rests'})!).score
 if(action==='menu'){fireEvent.click(appMenu().getByRole('button',{name:'편집'}));fireEvent.click(appMenu().getByRole('menuitem',{name:label}))}
 else if(action==='toolbar'){openStudioWorkspace('파일');fireEvent.click(within(screen.getByRole('group', { name: '선택 편집' })).getByRole('button', { name: label }))}
 else fireEvent.keyDown(window,{key:'x',code:'KeyX',ctrlKey:action==='control',metaKey:action==='command'})
 expect(playbackMockState.lastScore).toEqual(expected);expect(document.querySelector('.editor-status')).toHaveTextContent('1회 수정')
 fireEvent.keyDown(window,{key:'z',code:'KeyZ',ctrlKey:true});expect(playbackMockState.lastScore).toEqual(project.score);expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
 fireEvent.keyDown(window,{key:'z',code:'KeyZ',ctrlKey:true,shiftKey:true});expect(playbackMockState.lastScore).toEqual(expected)
 // Clipboard is a snapshot of the source, not the now-cleared selection.
 selectNote('lower-note-4');if(range)selectNote('lower-note-5', { shiftKey: true })
 fireEvent.keyDown(window,{key:'v',code:'KeyV',ctrlKey:true})
 const pastedScore=structuredClone(playbackMockState.lastScore!)
 const pasted=playbackMockState.lastScore!.parts[1].staves[0].measures[1].voices[0].events
 const original=project.score.parts[0].staves[0].measures[0].voices[0].events
 for(let i=0;i<(range?2:1);i++){const {id,position,...contents}=pasted[i];const {id:sourceId,position:sourcePosition,...sourceContents}=original[i];expect(contents).toEqual(sourceContents);expect(id).not.toBe(sourceId);expect(position.tick).toBe(sourcePosition.tick)}
 expect(playbackMockState.lastScore!.parts[0]).toEqual(expected.parts[0]);expect(document.querySelector('.editor-status')).toHaveTextContent('2회 수정')
 fireEvent.keyDown(window,{key:'z',code:'KeyZ',ctrlKey:true});expect(playbackMockState.lastScore).toEqual(expected)
 fireEvent.keyDown(window,{key:'z',code:'KeyZ',ctrlKey:true});expect(playbackMockState.lastScore).toEqual(project.score)
 const dir=process.env.STUDIO_SELECTION_CUT_QA_DIR
 if(dir&&action==='control'){
  const folder=join(dir,range?'range':'single');mkdirSync(folder,{recursive:true})
  for(const[name,value]of Object.entries({'source.chromatics':encodeNativeProject(project),'cleared.chromatics':encodeNativeProject({...project,score:expected}),'pasted-oracle.chromatics':encodeNativeProject({...project,score:pastedScore}),'source.mid':Buffer.from(serializeMidi(project.score)),'cleared.mid':Buffer.from(serializeMidi(expected)),'pasted.mid':Buffer.from(serializeMidi(pastedScore)),'meta.json':JSON.stringify({range,sourceIds:range?['upper-note-0','upper-note-1']:['upper-note-0'],targetIds:range?['lower-note-4','lower-note-5']:['lower-note-4']})}))writeFileSync(join(folder,name),value,{flag:'wx'})
 }
})
it.each(['notes-filter','rests-filter','slur-endpoint'] as const)('composes existing %s copy/clear and preserves the exact one-undo contract',async kind=>{
 const {project}=await setup(true,kind),filter=kind==='notes-filter'?'notes':kind==='rests-filter'?'rests':'notes-and-rests',sourceIds=kind==='slur-endpoint'?['upper-note-0','upper-note-1']:['upper-note-0','upper-note-1','upper-note-2','upper-note-3']
 if(sourceIds.length===4)selectNote('upper-note-3', { shiftKey: true })
 const selection:EditorSelection={type:'range',eventIds:sourceIds,anchorEventId:sourceIds[0],focusEventId:sourceIds.at(-1)!}
 const cleared=applyScoreCommand(project.score,buildFilteredDeleteCommand(project.score,selection,{eventTypes:filter})!).score
 openStudioWorkspace('파일');chooseSelectionFilter('선택 필터',filter)
 fireEvent.click(appMenu().getByRole('button',{name:'편집'}));expect(appMenu().getByRole('menuitem',{name:label})).toBeEnabled();fireEvent.click(appMenu().getByRole('menuitem',{name:label}))
 expect(playbackMockState.lastScore).toEqual(cleared);expect(document.querySelector('.editor-status')).toHaveTextContent('1회 수정')
 if(kind==='slur-endpoint')expect(cleared.slurs).toEqual([project.score.slurs![1]])
 fireEvent.keyDown(window,{key:'z',code:'KeyZ',ctrlKey:true});expect(playbackMockState.lastScore).toEqual(project.score)
 fireEvent.keyDown(window,{key:'z',code:'KeyZ',ctrlKey:true,shiftKey:true});expect(playbackMockState.lastScore).toEqual(cleared)
 selectNote('lower-note-4');selectNote('lower-note-5', { shiftKey: true })
 if(kind==='rests-filter'){
  fireEvent.keyDown(window,{key:'v',code:'KeyV',ctrlKey:true});expect(playbackMockState.lastScore).toEqual(cleared);expect(document.querySelector('.editor-status')).toHaveTextContent('1회 수정')
  openStudioWorkspace('파일');chooseSelectionFilter('선택 필터','notes-and-rests')
 }
 fireEvent.keyDown(window,{key:'v',code:'KeyV',ctrlKey:true});const pasted=structuredClone(playbackMockState.lastScore!),target=pasted.parts[1].staves[0].measures[1].voices[0].events,original=project.score.parts[0].staves[0].measures[0].voices[0].events
 for(let i=0;i<2;i++){const{id,position,...body}=target[i],{id:sourceId,position:sourcePosition,...expected}=original[i];expect(body).toEqual(expected);expect(id).not.toBe(sourceId);expect(position).toEqual(sourcePosition)}
 expect(pasted.parts[0]).toEqual(cleared.parts[0]);expect(pasted.slurs).toEqual(cleared.slurs);expect(document.querySelector('.editor-status')).toHaveTextContent('2회 수정')
 fireEvent.keyDown(window,{key:'z',code:'KeyZ',ctrlKey:true});expect(playbackMockState.lastScore).toEqual(cleared)
 fireEvent.keyDown(window,{key:'z',code:'KeyZ',ctrlKey:true});expect(playbackMockState.lastScore).toEqual(project.score)
 const dir=process.env.STUDIO_SELECTION_CUT_FILTER_QA_DIR
 if(dir){const folder=join(dir,kind);mkdirSync(folder,{recursive:true});for(const[name,value]of Object.entries({'source.chromatics':encodeNativeProject(project),'cleared.chromatics':encodeNativeProject({...project,score:cleared}),'pasted-oracle.chromatics':encodeNativeProject({...project,score:pasted}),'pasted.mid':Buffer.from(serializeMidi(pasted)),'meta.json':JSON.stringify({kind,filter,sourceIds,targetIds:['lower-note-4','lower-note-5'],resetFilterForPaste:kind==='rests-filter'})}))writeFileSync(join(folder,name),value,{flag:'wx'})}
})
it('keeps modified, composition and textbox X out of score editing',async()=>{
 const {project}=await setup()
 for(const extra of[{ctrlKey:true,altKey:true},{metaKey:true,shiftKey:true},{ctrlKey:true,isComposing:true},{ctrlKey:true,keyCode:229},{ctrlKey:true,key:'Process'}])fireEvent.keyDown(window,{key:'x',code:'KeyX',...extra})
 fireEvent.click(screen.getByRole('button',{name:'악보 정보'}));fireEvent.click(screen.getByRole('button',{name:'악보 제목 편집'}));fireEvent.keyDown(screen.getByRole('textbox',{name:'악보 제목'}),{key:'x',code:'KeyX',ctrlKey:true})
 expect(playbackMockState.lastScore).toEqual(project.score);expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})
it.each(['partial-hairpin', 'hairpin-with-octave'] as const)('protects %s alongside a contained hairpin and keeps the previous clipboard', async kind => {
  const { project } = await setup(false, kind)
  const shortcut = (key: string) => fireEvent.keyDown(window, { key, code: `Key${key.toUpperCase()}`, ctrlKey: true })
  selectNote('lower-note-0')
  shortcut('c')
  selectNote('upper-note-0')
  selectNote('upper-note-1', { shiftKey: true })
  openStudioWorkspace('파일')
  const reason = kind === 'partial-hairpin'
    ? '헤어핀의 연결 위치를 보호하기 위해 잘라낼 수 없습니다. 복사하거나 헤어핀의 끝점을 먼저 조정해 주세요.'
    : '옥타브선의 연결 위치를 보호하기 위해 잘라낼 수 없습니다. 옥타브선의 끝점을 범위에서 제외해 주세요.'
  const cut = within(screen.getByRole('group', { name: '선택 편집' })).getByRole('button', { name: label })
  expect(cut).toHaveAttribute('aria-disabled', 'true')
  expect(cut).toHaveAccessibleDescription(reason)
  shortcut('x')
  expect(document.querySelector('.studio-status__result')).toHaveTextContent(reason)
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
  expect(playbackMockState.lastScore).toEqual(project.score)
  selectNote('upper-note-4')
  shortcut('v')
  expect(playbackMockState.lastScore?.parts[0].staves[0].measures[1].voices[0].events[0])
    .toMatchObject({ pitch: { step: 'E', octave: 4 } })
  expect(playbackMockState.lastScore?.hairpins).toEqual(project.score.hairpins)
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(project.score)
})

it.each(['release-hairpin','timed-hairpin'] as const)('moves included hairpin and slur through cut with %s', async kind => {
  const { project, selection } = await setup(true, kind)
  const source = project.score
  const [hairpin] = source.hairpins!
  const [slur] = source.slurs!
  const filter = { eventTypes: 'notes-and-rests' } as const
  const ordinaryDelete = buildFilteredDeleteResult(source, selection, filter)
  if (kind === 'release-hairpin') expect(ordinaryDelete).toMatchObject({ blockedBySpanAnchor: true })
  else expect(applyScoreCommand(source, ordinaryDelete.command!).score.hairpins).toEqual(source.hairpins)
  const expectedClear = applyScoreCommand({ ...source, hairpins: [] },
    buildFilteredDeleteCommand({ ...source, hairpins: [] }, selection, filter)!).score
  const shortcut = (key: string, shiftKey = false) =>
    fireEvent.keyDown(window, { key, code: `Key${key.toUpperCase()}`, ctrlKey: true, shiftKey })
  openStudioWorkspace('파일')
  const cut = within(screen.getByRole('group', { name: '선택 편집' })).getByRole('button', { name: label })
  expect(cut).toBeEnabled()
  expect(cut).not.toHaveAttribute('aria-disabled', 'true')
  shortcut('x')
  expect(playbackMockState.lastScore).toEqual(expectedClear)
  expect(document.querySelector('.editor-status')).toHaveTextContent('1회 수정')
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('슬러 1개를 클립보드에 담았습니다. 헤어핀 1개를 클립보드에 담았습니다.')
  selectNote('lower-note-4')
  selectNote('lower-note-5', { shiftKey: true })
  shortcut('v')
  const pasted = structuredClone(playbackMockState.lastScore!)
  const measure = pasted.parts[1].staves[0].measures[1]
  const [start, end] = measure.voices[0].events
  expect(pasted.hairpins).toHaveLength(1)
  expect(pasted.slurs).toHaveLength(1)
  expect(pasted.hairpins![0]).toMatchObject({
    startEventId: start.id, type: hairpin.type, engraving: hairpin.engraving,
    ...(hairpin.endTime ? { endTime: { measureId: measure.id, voiceId: measure.voices[0].id, tick: hairpin.endTime.tick } }
      : { endEventId: end.id, endAnchor: 'release' })
  })
  expect(pasted.slurs![0]).toMatchObject({ startEventId: start.id, endEventId: end.id, number: slur.number, engraving: slur.engraving })
  expect(decodeNativeProject(encodeNativeProject(createNativeProject(pasted))).score).toEqual(pasted)
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(expectedClear)
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(source)
  shortcut('z', true)
  expect(playbackMockState.lastScore).toEqual(expectedClear)
  shortcut('z', true)
  expect(playbackMockState.lastScore).toEqual(pasted)
})

it('keeps the source rest anchors when a notes-only cut carries a legacy hairpin', async () => {
  const { project } = await setup(true, 'hairpin')
  openStudioWorkspace('파일')
  chooseSelectionFilter('선택 필터', 'notes')
  fireEvent.keyDown(window, { key: 'x', code: 'KeyX', ctrlKey: true })
  const cut = structuredClone(playbackMockState.lastScore!)
  expect(cut.parts[0].staves[0].measures[0].voices[0].events.slice(0, 2)).toMatchObject([
    { id: 'upper-note-0', type: 'rest' }, { id: 'upper-note-1', type: 'rest' }
  ])
  expect(cut.hairpins).toEqual(project.score.hairpins)
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('헤어핀 1개를 클립보드에 담았습니다.')

  selectNote('lower-note-4')
  selectNote('lower-note-5', { shiftKey: true })
  fireEvent.keyDown(window, { key: 'v', code: 'KeyV', ctrlKey: true })
  const pasted = playbackMockState.lastScore!
  const [start, end] = pasted.parts[1].staves[0].measures[1].voices[0].events
  const [source, copied] = pasted.hairpins!
  expect([source]).toEqual(project.score.hairpins)
  expect(copied).toEqual({ ...source, id: copied.id, startEventId: start.id, endEventId: end.id })
  expect(copied.id).not.toBe(source.id)
  expect(decodeNativeProject(encodeNativeProject(createNativeProject(pasted))).score).toEqual(pasted)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(cut)
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
  expect(playbackMockState.lastScore).toEqual(project.score)
})

it('moves a contained slur through cut and restores both steps separately', async () => {
  const { project } = await setup(true, 'span')
  const [slur] = project.score.slurs!
  const shortcut = (key: string) => fireEvent.keyDown(window, { key, code: `Key${key.toUpperCase()}`, ctrlKey: true })
  shortcut('x')
  const cleared = structuredClone(playbackMockState.lastScore!)
  expect(cleared.slurs).toEqual([])
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('슬러 1개를 클립보드에 담았습니다.')
  selectNote('lower-note-4')
  selectNote('lower-note-5', { shiftKey: true })
  openStudioWorkspace('파일')
  expect(screen.getByRole('button', { name: '선택 범위에 붙여넣기 · 슬러 1개 추가' })).toBeEnabled()
  shortcut('v')
  const pasted = playbackMockState.lastScore!
  const [start, end] = pasted.parts[1].staves[0].measures[1].voices[0].events
  const [newSlur] = pasted.slurs!
  expect(newSlur.id).not.toBe(slur.id)
  expect(pasted.slurs).toEqual([{ ...slur, id: newSlur.id, startEventId: start.id, endEventId: end.id }])
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(cleared)
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(project.score)
})

it('cuts complete neighboring measures with one history entry and preserves other voices and bar markings', async () => {
  const { project } = await setup(false, 'multi-span')
  const before = project.score
  const shortcut = (key: string, shiftKey = false) =>
    fireEvent.keyDown(window, { key, code: `Key${key.toUpperCase()}`, ctrlKey: true, shiftKey })
  selectNote('upper-note-0')
  selectNote('upper-note-7', { shiftKey: true })
  openStudioWorkspace('파일')
  const cut = within(screen.getByRole('group', { name: '선택 편집' })).getByRole('button', { name: label })
  expect(cut).not.toHaveAttribute('aria-disabled', 'true')
  shortcut('x')
  const cleared = structuredClone(playbackMockState.lastScore!)
  const originalMeasures = before.parts[0].staves[0].measures
  const measures = cleared.parts[0].staves[0].measures
  expect(measures.slice(0, 2)).toEqual(originalMeasures.slice(0, 2).map(measure => ({
    ...measure, voices: [{ ...measure.voices[0], events: [createFullMeasureRest({id: measure.voices[0].events[0].id})] }, measure.voices[1]]
  })))
  expect(measures[2]).toEqual(originalMeasures[2])
  expect(cleared.dynamics).toEqual(before.dynamics)
  expect(cleared.parts[1]).toEqual(before.parts[1])
  expect(cleared.slurs).toEqual([before.slurs![1]])
  expect(cleared.hairpins).toEqual([])
  expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-id', 'upper-note-0')
  expect(document.querySelector('.editor-status')).toHaveTextContent('1회 수정')
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('슬러 1개를 클립보드에 담았습니다. 헤어핀 1개를 클립보드에 담았습니다.')
  selectNote('lower-note-0')
  shortcut('v')
  const pasted = structuredClone(playbackMockState.lastScore!)
  const lower = pasted.parts[1].staves[0].measures
  expect(pasted.hairpins).toHaveLength(1)
  expect(pasted.hairpins![0]).toMatchObject({
    startEventId: lower[0].voices[0].events[3].id,
    endTime: {measureId: lower[1].id, voiceId: lower[1].voices[0].id, tick: 1.5 * T}
  })
  expect(pasted.slurs![1]).toMatchObject({ startEventId: lower[0].voices[0].events[2].id,
    endEventId: lower[1].voices[0].events[1].id, number: 3, engraving: { offsetY: -2 } })
  expect(pasted.dynamics).toEqual(before.dynamics)
  expect(decodeNativeProject(encodeNativeProject(createNativeProject(pasted))).score).toEqual(pasted)
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(cleared)
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(before)
  shortcut('z', true)
  expect(playbackMockState.lastScore).toEqual(cleared)
  shortcut('z', true)
  expect(playbackMockState.lastScore).toEqual(pasted)
})

it.each(['cut', 'delete', 'paste', 'newer copy'] as const)(
  'clears only the reverted edit notice on undo after %s', async action => {
    const { project } = await setup()
    const shortcut = (key: string) => fireEvent.keyDown(window, { key, code: `Key${key.toUpperCase()}`, ctrlKey: true })
    const status = () => document.querySelector('.editor-status')!.textContent
    if (action === 'delete') {
      fireEvent.keyDown(window, { key: 'Delete', code: 'Delete' })
    } else if (action === 'paste') {
      shortcut('c')
      selectNote('lower-note-4')
      shortcut('v')
    } else {
      shortcut('x')
    }
    const result = action === 'delete' ? '음표를 지웠습니다.' : action === 'paste' ? '붙여넣었습니다.' : '잘라냈습니다.'
    expect(status()).toContain(result)
    expect(playbackMockState.lastScore).not.toEqual(project.score)
    if (action === 'newer copy') {
      selectNote('upper-note-1')
      shortcut('c')
      expect(status()).toContain('복사했습니다.')
    }
    shortcut('z')
    expect(playbackMockState.lastScore).toEqual(project.score)
    expect(status()).not.toContain(result)
    if (action === 'newer copy') expect(status()).toContain('복사했습니다.')
  }
)

it('cuts a partial cross-bar range without changing the following notes', async () => {
  const { project } = await setup()
  selectNote('upper-note-1')
  selectNote('upper-note-4', { shiftKey: true })
  const shortcut = (key: string) => fireEvent.keyDown(window, { key, code: `Key${key.toUpperCase()}`, ctrlKey: true })
  shortcut('x')
  expect(document.querySelector('.studio-status__result')).toHaveTextContent('4개 이벤트를 잘라냈습니다.')
  const measures = playbackMockState.lastScore!.parts[0].staves[0].measures
  expect(measures.slice(0, 2).map(measure => measure.voices[0].events.map(event => event.type)))
    .toEqual([['note', 'rest', 'rest', 'rest'], ['rest', 'note', 'note', 'note']])
  shortcut('z')
  expect(playbackMockState.lastScore).toEqual(project.score)
})

it.each(['notes filter', 'protected endpoint'] as const)(
  'rejects a multi-measure cut for %s and retains the previous clipboard', async condition => {
    const { project } = await setup(false, condition === 'protected endpoint' ? 'multi-protected' : 'base')
    const shortcut = (key: string) => fireEvent.keyDown(window, { key, code: `Key${key.toUpperCase()}`, ctrlKey: true })
    selectNote('lower-note-8')
    shortcut('c')
    selectNote('upper-note-0')
    selectNote('upper-note-7', { shiftKey: true })
    openStudioWorkspace('파일')
    if (condition === 'notes filter') chooseSelectionFilter('선택 필터', 'notes')
    const reason = condition === 'notes filter' ? '여러 마디를 잘라내려면 선택 필터를 ‘전체’로 바꿔 주세요.'
      : '슬러와 헤어핀은 같은 보표·성부에서 양쪽 끝을 모두 선택해 주세요. 다른 구간 기호의 끝점은 범위에서 제외해 주세요.'
    const cut = within(screen.getByRole('group', { name: '선택 편집' })).getByRole('button', { name: label })
    expect(cut).toHaveAccessibleDescription(reason)
    shortcut('x')
    expect(document.querySelector('.studio-status__result')).toHaveTextContent(reason)
    expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
    expect(playbackMockState.lastScore).toEqual(project.score)
    selectNote('upper-note-10')
    shortcut('v')
    const pasted = playbackMockState.lastScore!
    expect(pasted.parts[0].staves[0].measures[2].voices[0].events[2]).toMatchObject({ pitch: { step: 'E', octave: 4 } })
    expect(pasted.hairpins).toEqual(project.score.hairpins)
    shortcut('z')
    expect(playbackMockState.lastScore).toEqual(project.score)
  }
)
it.each(['tie','full-rest','octave','span','input','object-filter','event-filter'] as const)('keeps the prior clipboard and exact score/undo when %s cannot be cut',async kind=>{
 const {project}=await setup(false,['tie','full-rest','octave','span'].includes(kind)?kind as 'tie'|'full-rest'|'octave'|'span':'base')
 selectNote('lower-note-0');fireEvent.keyDown(window,{key:'c',code:'KeyC',ctrlKey:true})
 selectNote('upper-note-0')
 if(kind==='span')chooseSpanReference('slur:cut-slur')
 if(kind==='input')fireEvent.keyDown(window,{key:'n',code:'KeyN'})
 if(kind==='object-filter'){openStudioWorkspace('파일');chooseSelectionFilter('표기 필터','dynamics')}
 if(kind==='event-filter'){openStudioWorkspace('파일');chooseSelectionFilter('선택 필터','rests')}
 fireEvent.click(appMenu().getByRole('button',{name:'편집'}))
 const cut = appMenu().getByRole('menuitem',{name:label})
 if(kind==='tie'){
  expect(cut).toHaveAttribute('aria-disabled','true')
  expect(cut).toHaveAccessibleDescription('타이로 이어진 음을 모두 선택해 주세요. 재생 음높이가 같은 단음이나 같은 화음의 타이를 잘라낼 수 있습니다.')
 }
 else expect(cut).toBeDisabled()
 fireEvent.keyDown(cut,{key:'Escape',code:'Escape'})
 fireEvent.keyDown(window,{key:'x',code:'KeyX',ctrlKey:true});expect(playbackMockState.lastScore).toEqual(project.score);expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
 if(kind==='input')fireEvent.keyDown(window,{key:'Escape',code:'Escape'})
 if(kind==='object-filter'){openStudioWorkspace('파일');chooseSelectionFilter('표기 필터','none')}
 if(kind==='event-filter'){openStudioWorkspace('파일');chooseSelectionFilter('선택 필터','notes-and-rests')}
 selectNote('upper-note-4');fireEvent.keyDown(window,{key:'v',code:'KeyV',ctrlKey:true})
 const pasted=playbackMockState.lastScore!.parts[0].staves[0].measures[1].voices[0].events[0]
 expect(pasted).toMatchObject({type:'note',pitch:{step:'E',octave:4}});expect(document.querySelector('.editor-status')).toHaveTextContent('1회 수정')
 const guardPasted=structuredClone(playbackMockState.lastScore!)
 fireEvent.keyDown(window,{key:'z',code:'KeyZ',ctrlKey:true});expect(playbackMockState.lastScore).toEqual(project.score);expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
 const dir=process.env.STUDIO_SELECTION_CUT_QA_DIR
 if(dir&&(kind==='octave'||kind==='input')){
  const folder=join(dir,'guard-'+kind);mkdirSync(folder,{recursive:true});writeFileSync(join(folder,'source.chromatics'),encodeNativeProject(project),{flag:'wx'});writeFileSync(join(folder,'pasted.mid'),Buffer.from(serializeMidi(guardPasted)),{flag:'wx'})
 }
})
