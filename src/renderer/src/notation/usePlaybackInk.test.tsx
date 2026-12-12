// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { memo, useEffect } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSingleVoiceMvpScore } from '../../../testing/single-voice-mvp-fixture'
import type { NotationPreviewProps } from './NotationPreview'
import { usePlaybackInk } from './usePlaybackInk'

const paints = vi.fn()
let invoke: NotationPreviewProps['onSelectEvent']
let invokeMark: NotationPreviewProps['onSelectEventMark']
let viewportPermission: NotationPreviewProps['shouldRestoreFocusViewport']
const Canvas = memo(function Canvas(props: NotationPreviewProps) {
  useEffect(() => { paints(); invoke = props.onSelectEvent; invokeMark = props.onSelectEventMark; viewportPermission = props.shouldRestoreFocusViewport }, [props])
  return <svg><g className="notation-event" data-event-id="a" data-playback-x="10" data-playback-y="10"><path d="M0 0" /></g>
    <g className="notation-event" data-event-id="b" data-playback-x="20" data-playback-y="10"><path d="M1 1" /></g></svg>
})
function Harness(props: NotationPreviewProps) {
  const { root, canvasProps } = usePlaybackInk(props)
  return <div ref={root}><Canvas {...canvasProps} /></div>
}
afterEach(() => { cleanup(); paints.mockClear() })
describe('notation playback surface', () => {
  it('reads the current viewport ownership without repainting or replacing focused notation',()=>{
    const props:NotationPreviewProps={score:createSingleVoiceMvpScore(),onSelectEvent:vi.fn(),onSelectEventRange:vi.fn(),
      onSelectLyric:vi.fn(),onSelectMeasure:vi.fn(),onOpenMeasureContextMenu:vi.fn(),shouldRestoreFocusViewport:()=>true}
    const {container,rerender}=render(<Harness {...props}/>),node=container.querySelector('[data-event-id="a"]')
    expect(viewportPermission?.()).toBe(true)
    rerender(<Harness {...props} shouldRestoreFocusViewport={()=>false}/> )
    expect(viewportPermission?.()).toBe(false);expect(paints).toHaveBeenCalledOnce()
    expect(container.querySelector('[data-event-id="a"]')).toBe(node)
  })
  it('updates a projected range address without repainting the VexFlow canvas', () => {
    const score = createSingleVoiceMvpScore()
    const anchor = { partId: 'p', staffId: 's', measureId: 'm1', voiceId: 'v' }
    const end = { ...anchor, measureId: 'm2' }
    const props: NotationPreviewProps = { score, onSelectEvent: vi.fn(), onSelectEventRange: vi.fn(),
      onSelectLyric: vi.fn(), onSelectMeasure: vi.fn(), onOpenMeasureContextMenu: vi.fn(),
      playbackRunning: true, selectedEventIds: ['a', 'b'], selectedEventId: 'b', selectedEventAddress: anchor,
      selectedEventAddresses: new Map([['a', anchor], ['b', end]]) }
    const { container, rerender } = render(<Harness {...props} />)
    const a = container.querySelector<SVGElement>('[data-event-id="a"]')!
    const b = container.querySelector<SVGElement>('[data-event-id="b"]')!
    Object.assign(a.dataset, anchor); Object.assign(b.dataset, end)
    rerender(<Harness {...props} selectedEventAddresses={new Map([['a', anchor], ['b', { ...end, measureId: 'm3' }]])} />)
    expect(a.classList.contains('is-selected')).toBe(true)
    expect(b.classList.contains('is-selected')).toBe(false)
    rerender(<Harness {...props} selectedEventAddresses={new Map([['a', anchor], ['b', end]])} />)
    expect(b.classList.contains('is-selected')).toBe(true)
    expect(container.querySelector('[data-event-id="b"]')).toBe(b)
    expect(paints).toHaveBeenCalledOnce()
  })

  it('changes playback selection without repainting when the event-mark handler changes', () => {
    const first = vi.fn()
    const next = vi.fn()
    const props: NotationPreviewProps = {
      score: createSingleVoiceMvpScore(), onSelectEvent: vi.fn(), onSelectEventRange: vi.fn(),
      onSelectEventMark: first, onSelectLyric: vi.fn(), onSelectMeasure: vi.fn(),
      onOpenMeasureContextMenu: vi.fn(), playbackRunning: true,
      selectedEventId: 'a', playbackEventId: 'a'
    }
    const { container, rerender } = render(<Harness {...props} />)
    const note = container.querySelector('[data-event-id="b"]')
    rerender(<Harness {...props} selectedEventId="b" playbackEventId="b" onSelectEventMark={next} />)
    expect(paints).toHaveBeenCalledOnce()
    expect(container.querySelector('[data-event-id="b"]')).toBe(note)
    const mark = { kind: 'articulation', articulation: 'staccato', index: 0, id: 'b',
      address: { partId: 'p', staffId: 's', measureId: 'm', voiceId: 'v' } } as const
    act(() => invokeMark?.(mark))
    expect(first).not.toHaveBeenCalled()
    expect(next).toHaveBeenCalledWith(mark)
    rerender(<Harness {...props} onSelectEventMark={undefined} />)
    expect(invokeMark).toBeUndefined()
  })

  it('does not repaint the canvas for new playhead/selection and calls the current editor handler', () => {
    const first = vi.fn(), next = vi.fn()
    const props: NotationPreviewProps = { score: createSingleVoiceMvpScore(), onSelectEvent: first,
      onSelectEventRange: vi.fn(), onSelectLyric: vi.fn(), onSelectMeasure: vi.fn(), onOpenMeasureContextMenu: vi.fn(),
      playbackRunning: true, playbackEventId: 'a', selectedEventId: 'a' }
    const { rerender, container } = render(<Harness {...props} />)
    const node = container.querySelector('[data-event-id="a"]')
    rerender(<Harness {...props} playbackEventId="b" selectedEventId="b" onSelectEvent={next} />)
    expect(paints).toHaveBeenCalledOnce()
    expect(container.querySelector('[data-event-id="a"]')).toBe(node)
    act(() => invoke('a'))
    expect(first).not.toHaveBeenCalled()
    expect(next).toHaveBeenCalledWith('a')
    rerender(<Harness {...props} score={{ ...props.score, title: 'Edited' }} />)
    expect(paints).toHaveBeenCalledTimes(2)
    rerender(<Harness {...props} playbackRunning={false} />)
    expect(paints).toHaveBeenCalledTimes(3)
  })
})
it('keeps the transaction returned at gesture start instead of retargeting a commit to a later live handler',()=>{
 let begin:NotationPreviewProps['onBeginSpanDrag']
 const firstCommit=vi.fn(()=>false),secondCommit=vi.fn(()=>true),first=vi.fn(()=>({commit:firstCommit,reject:vi.fn()})),next=vi.fn(()=>({commit:secondCommit,reject:vi.fn()}))
 function Surface(props:NotationPreviewProps){const{canvasProps}=usePlaybackInk(props);begin=canvasProps.onBeginSpanDrag;return null}
 const props:NotationPreviewProps={score:createSingleVoiceMvpScore(),onSelectEvent:vi.fn(),onSelectEventRange:vi.fn(),onSelectLyric:vi.fn(),onSelectMeasure:vi.fn(),onOpenMeasureContextMenu:vi.fn(),onBeginSpanDrag:first},reference={kind:'slur' as const,id:'old'},base={offsetX:0}
 const host=render(<Surface {...props}/>),old=begin!(reference,base);host.rerender(<Surface {...props} onBeginSpanDrag={next}/>);old!.commit({offsetX:.5});expect(firstCommit).toHaveBeenCalledOnce();expect(secondCommit).not.toHaveBeenCalled();begin!(reference,base)!.commit({offsetX:1});expect(secondCommit).toHaveBeenCalledOnce()
})
