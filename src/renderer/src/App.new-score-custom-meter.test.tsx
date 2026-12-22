// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { createNativeProject, decodeNativeProject, encodeNativeProject } from '../../project/schema'
import { parseMusicXml, serializeMusicXml } from '../../musicxml'
import { TICKS_PER_QUARTER } from '../../score-core'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'

registerAppTestHooks()
async function wizard() {
  const { App } = await import('./App')
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: '새 악보 만들기' }))
  return within(screen.getByRole('dialog', { name: '새 악보 만들기' }))
}
async function custom(d: Awaited<ReturnType<typeof wizard>>) {
  fireEvent.click(d.getByRole('combobox', { name: '박자표' }))
  fireEvent.click(screen.getByRole('option', { name: '사용자 지정' }))
  return d.getByRole('spinbutton', { name: '새 악보 박자표 분자' })
}

it.each([{ beats: 5, beatType: 4 }, { beats: 7, beatType: 8 }])(
  'creates $beats/$beatType on every new staff/bar and preserves input undo and native/XML', async meter => {
    const d = await wizard()
    fireEvent.click(d.getByRole('button', { name: '피아노 grand staff 템플릿' }))
    const numerator = await custom(d)
    fireEvent.change(numerator, { target: { value: String(meter.beats) } })
    fireEvent.click(d.getByRole('combobox', { name: '새 악보 박자표 분모' }))
    fireEvent.click(screen.getByRole('option', { name: String(meter.beatType) }))
    fireEvent.submit(d.getByRole('form', { name: '새 악보 만들기' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '새 악보 만들기' })).not.toBeInTheDocument())
    const empty = structuredClone(playbackMockState.lastScore!)
    expect(empty.parts[0].staves).toHaveLength(2)
    for (const staff of empty.parts.flatMap(p => p.staves)) {
      expect(staff.measures).toHaveLength(8)
      for (const bar of staff.measures) expect(bar.timeSignature).toEqual(meter)
    }
    fireEvent.keyDown(window, { key: 'n', code: 'KeyN' })
    fireEvent.keyDown(window, { key: '5', code: 'Digit5' })
    fireEvent.keyDown(window, { key: 'c', code: 'KeyC' })
    const entered = structuredClone(playbackMockState.lastScore!)
    expect(entered.parts[0].staves[0].measures[0].voices[0].events[0].type).toBe('note')
    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true })
    expect(playbackMockState.lastScore).toEqual(empty)
    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: true })
    expect(playbackMockState.lastScore).toEqual(entered)
    expect(decodeNativeProject(encodeNativeProject(createNativeProject(entered))).score).toEqual(entered)
    for (const staff of parseMusicXml(serializeMusicXml(entered)).parts.flatMap(p => p.staves)) {
      for (const bar of staff.measures) expect(bar.timeSignature).toEqual(meter)
    }
  }
)

it('keeps invalid meter drafts and IME local; cancel preserves the previous score', async () => {
  const d = await wizard(), before = structuredClone(playbackMockState.lastScore)
  const field = await custom(d), form = d.getByRole('form', { name: '새 악보 만들기' })
  for (const value of ['', '0', '-1', '129', '3.5']) {
    fireEvent.change(field, { target: { value } }); fireEvent.submit(form)
    expect(field).toHaveValue(value === '' ? null : Number(value))
    expect(field).toHaveAttribute('aria-invalid', 'true'); expect(field).toHaveFocus()
    expect(playbackMockState.lastScore).toEqual(before)
  }
  fireEvent.change(field, { target: { value: '7' } })
  fireEvent.compositionStart(field); fireEvent.submit(form)
  fireEvent.keyDown(field, { key: 'Escape', isComposing: true })
  expect(playbackMockState.lastScore).toEqual(before)
  expect(screen.getByRole('dialog', { name: '새 악보 만들기' })).toBeInTheDocument()
  fireEvent.compositionEnd(field)
  fireEvent.click(d.getByRole('button', { name: '취소' }))
  expect(playbackMockState.lastScore).toEqual(before)
})

it('seeds custom values from the explicit preset and revalidates pickup without shrinking it', async () => {
  const d = await wizard(), before = structuredClone(playbackMockState.lastScore)
  fireEvent.click(d.getByRole('combobox', { name: '박자표' })); fireEvent.click(screen.getByRole('option', { name: '6/8' }))
  expect(await custom(d)).toHaveValue(6)
  expect(d.getByRole('combobox', { name: '새 악보 박자표 분모' })).toHaveTextContent('8')
  fireEvent.click(d.getByRole('combobox', { name: '박자표' })); fireEvent.click(screen.getByRole('option', { name: '2/4' }))
  expect(await custom(d)).toHaveValue(2)
  expect(d.getByRole('combobox', { name: '새 악보 박자표 분모' })).toHaveTextContent('4')
  fireEvent.click(d.getByRole('checkbox', { name: '첫 마디를 못갖춘마디로 만들기' }))
  const pickup = d.getByRole('spinbutton', { name: '못갖춘마디 개수' })
  fireEvent.change(pickup, { target: { value: '4' } })
  fireEvent.submit(d.getByRole('form', { name: '새 악보 만들기' }))
  expect(pickup).toHaveAttribute('aria-invalid', 'true'); expect(pickup).toHaveValue(4)
  expect(playbackMockState.lastScore).toEqual(before)
  fireEvent.change(d.getByRole('spinbutton', { name: '새 악보 박자표 분자' }), { target: { value: '3' } })
  fireEvent.submit(d.getByRole('form', { name: '새 악보 만들기' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '새 악보 만들기' })).not.toBeInTheDocument())
  const bar = playbackMockState.lastScore!.parts[0].staves[0].measures[0]
  expect(bar.timeSignature).toEqual({ beats: 3, beatType: 4 })
  expect(bar.timing).toEqual({ type: 'pickup', durationTicks: 2 * TICKS_PER_QUARTER })
})

it('keeps an invalid numerator marked when changing only the denominator after a save shortcut', async () => {
  const d = await wizard()
  const field = await custom(d)
  fireEvent.change(field, { target: { value: '129' } })
  fireEvent.submit(d.getByRole('form'))
  expect(field).toHaveAttribute('aria-invalid', 'true')
  const denominator = d.getByRole('combobox', { name: '새 악보 박자표 분모' })
  fireEvent.click(denominator)
  fireEvent.keyDown(denominator, { key: 's', code: 'KeyS', ctrlKey: true })
  expect(d.getByText(/새 악보는 만든 뒤/)).toBeInTheDocument()
  fireEvent.click(d.getByRole('option', { name: '8' }))
  expect(d.queryByText(/새 악보는 만든 뒤/)).not.toBeInTheDocument()
  expect(field).toHaveValue(129)
  expect(field).toHaveAttribute('aria-invalid', 'true')
  fireEvent.change(field, { target: { value: '5' } })
  expect(field).toHaveAttribute('aria-invalid', 'false')
})

it('keeps a rejected numerator marked through invalid edits until it is corrected', async () => {
  const d = await wizard()
  const field = await custom(d)
  fireEvent.change(field, { target: { value: '129' } })
  expect(field).toHaveAttribute('aria-invalid', 'false')
  fireEvent.submit(d.getByRole('form'))
  fireEvent.keyDown(field, { key: 's', code: 'KeyS', metaKey: true })
  expect(d.getByText(/새 악보는 만든 뒤/)).toBeInTheDocument()
  for (const value of ['130', '', '1.5']) {
    fireEvent.change(field, { target: { value } })
    expect(field).toHaveFocus()
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(d.queryByText(/새 악보는 만든 뒤/)).not.toBeInTheDocument()
  }
  fireEvent.change(field, { target: { value: '7' } })
  expect(field).toHaveAttribute('aria-invalid', 'false')
})

it.each(['개수', '음가', '분자', '분모', '박자표'])(
  'rechecks a rejected pickup against the edited %s without changing the draft', async edit => {
    const d = await wizard()
    const before = playbackMockState.lastScore
    const beats = await custom(d)
    fireEvent.click(d.getByRole('checkbox', { name: '첫 마디를 못갖춘마디로 만들기' }))
    const count = d.getByRole('spinbutton', { name: '못갖춘마디 개수' })
    const choose = (name: string, option: string) => {
      fireEvent.click(d.getByRole('combobox', { name }))
      fireEvent.click(d.getByRole('option', { name: option }))
    }
    const change = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } })
    change(count, '8')
    expect(count).toHaveAttribute('aria-invalid', 'false')
    fireEvent.submit(d.getByRole('form'))
    expect(count).toHaveFocus()
    expect(count).toHaveAttribute('aria-invalid', 'true')
    fireEvent.keyDown(count, { key: 's', code: 'KeyS', ctrlKey: true })
    expect(d.getByText(/새 악보는 만든 뒤/)).toBeInTheDocument()
    if (edit === '개수') change(count, '9')
    if (edit === '음가') choose('못갖춘마디 음가', '4분음표')
    if (edit === '분자') change(beats, '3')
    if (edit === '분모') choose('새 악보 박자표 분모', '8')
    if (edit === '박자표') choose('박자표', '3/4')
    expect(count).toHaveValue(edit === '개수' ? 9 : 8)
    expect(d.queryByText(/새 악보는 만든 뒤/)).not.toBeInTheDocument()
    expect(count).toHaveAttribute('aria-invalid', 'true')
    expect(playbackMockState.lastScore).toBe(before)
    if (edit === '개수' || edit === '박자표') change(count, '5')
    if (edit === '음가') choose('못갖춘마디 음가', '16분음표')
    if (edit === '분자') change(beats, '5')
    if (edit === '분모') choose('새 악보 박자표 분모', '2')
    expect(count).toHaveAttribute('aria-invalid', 'false')
    fireEvent.submit(d.getByRole('form'))
    await waitFor(() => expect(screen.queryByRole('form')).not.toBeInTheDocument())
    const quarters = edit === '음가' ? 2 : edit === '개수' || edit === '박자표' ? 2.5 : 4
    expect(playbackMockState.lastScore!.parts[0].staves[0].measures[0].timing)
      .toEqual({ type: 'pickup', durationTicks: quarters * TICKS_PER_QUARTER })
  }
)

it.each(['분자', '개수'])('checks each digit of a rejected %s, including a valid prefix', async name => {
  const d = await wizard()
  const beats = await custom(d)
  fireEvent.click(d.getByRole('checkbox', { name: '첫 마디를 못갖춘마디로 만들기' }))
  const count = d.getByRole('spinbutton', { name: '못갖춘마디 개수' })
  const field = name === '분자' ? beats : count
  const change = (value: string) => fireEvent.change(field, { target: { value } })
  change(name === '분자' ? '129' : '8')
  fireEvent.submit(d.getByRole('form'))
  expect(field).toHaveFocus()
  expect(field).toHaveAttribute('aria-invalid', 'true')
  change('1')
  expect(field).toHaveAttribute('aria-invalid', 'false')
  if (name === '분자') change('13')
  change(name === '분자' ? '130' : '10')
  expect(field).toHaveAttribute('aria-invalid', 'true')
  expect(field).toHaveFocus()
  change('3')
  expect(field).toHaveAttribute('aria-invalid', 'false')
})

it.each(['0', '129'])('keeps the rejected count %s marked even while the meter is incomplete', async value => {
  const d = await wizard()
  const beats = await custom(d)
  fireEvent.click(d.getByRole('checkbox', { name: '첫 마디를 못갖춘마디로 만들기' }))
  const count = d.getByRole('spinbutton', { name: '못갖춘마디 개수' })
  fireEvent.change(count, { target: { value } })
  fireEvent.submit(d.getByRole('form'))
  expect(count).toHaveFocus()
  fireEvent.change(beats, { target: { value: '' } })
  expect(count).toHaveAttribute('aria-invalid', 'true')
  fireEvent.submit(d.getByRole('form'))
  expect(beats).toHaveFocus()
  expect(count).toHaveValue(Number(value))
  fireEvent.change(count, { target: { value: '2' } })
  expect(count).toHaveAttribute('aria-invalid', 'false')
  expect(beats).toHaveAttribute('aria-invalid', 'true')
  fireEvent.change(beats, { target: { value: '1' } })
  expect(count).toHaveAttribute('aria-invalid', 'true')
  fireEvent.change(beats, { target: { value: '2' } })
  expect(count).toHaveAttribute('aria-invalid', 'false')
})

it('reveals the focused field and its error on rejection, refocus and a blocked save', async () => {
  const d = await wizard()
  const beats = await custom(d)
  fireEvent.click(d.getByRole('checkbox', { name: '첫 마디를 못갖춘마디로 만들기' }))
  const count = d.getByRole('spinbutton', { name: '못갖춘마디 개수' })
  const form = d.getByRole('form')
  const revealed: Element[] = []
  for (const input of [beats, count]) {
    const field = input.closest('.dd-field')!
    field.scrollIntoView = () => { revealed.push(field) }
  }
  const expectRevealed = (input: HTMLElement) => {
    expect(input).toHaveFocus()
    expect(input).toHaveAttribute('aria-invalid', 'true')
    const target = revealed.at(-1)
    expect(target?.contains(input)).toBe(true)
    expect(target?.contains(document.getElementById(input.getAttribute('aria-describedby')!))).toBe(true)
    revealed.length = 0
  }
  fireEvent.change(count, { target: { value: '129' } })
  fireEvent.submit(form)
  expectRevealed(count)
  fireEvent.change(beats, { target: { value: '129' } })
  fireEvent.submit(form)
  expectRevealed(beats)
  fireEvent.change(beats, { target: { value: '7' } })
  fireEvent.submit(form)
  expectRevealed(count)
  fireEvent.keyDown(count, { key: 's', code: 'KeyS', ctrlKey: true })
  expectRevealed(count)
})
