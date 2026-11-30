// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { registerAppTestHooks } from './App.test-harness'
import { NativeBackupsDialog } from './NativeBackupsDialog'

describe('invalid backup entry diagnostics',()=>{
 registerAppTestHooks()
 it('offers readable recovery guidance and keyboard-accessible raw details without restoring an invalid entry',async()=>{
  const id='1796019348000-90785c3b-6784-4565-9f31-ae51ee16cbf1-corrupt.chromatics'
  const raw=`Invalid JSON /owned/backups/${id}`,restore=vi.fn(),close=vi.fn(),globalKey=vi.fn()
  vi.mocked(window.inC.project.listBackups).mockResolvedValue([{id,fileName:id,updatedAt:'',error:raw},{id:'good',fileName:'healthy.chromatics',title:'정상 백업',updatedAt:''}])
  window.addEventListener('keydown',globalKey)
  try{
   render(<NativeBackupsDialog theme="dark" onClose={close} onRestore={restore}/>)
   const bad=await screen.findByRole('button',{name:'corrupt.chromatics 복구'})
   expect(bad).toBeDisabled();expect(screen.getByRole('button',{name:'정상 백업 복구'})).toBeEnabled()
   const group=screen.getByRole('group',{name:'corrupt.chromatics 백업 검사'})
   expect(within(group).getByText('이 백업을 읽을 수 없습니다. 다른 백업을 선택해 주세요.')).toBeVisible()
   const toggle=within(group).getByRole('button',{name:'기술 정보'})
   const storageName=within(group).getByText(`백업 검사 · ${id}`)
   expect(toggle).toHaveAttribute('aria-expanded','false');expect(within(group).getByText(raw)).not.toBeVisible();expect(storageName).not.toBeVisible()
   fireEvent.click(toggle);expect(toggle).toHaveAttribute('aria-expanded','true');expect(within(group).getByText(raw)).toBeVisible();expect(storageName).toBeVisible()
   fireEvent.keyDown(toggle,{key:'Enter'});fireEvent.keyDown(toggle,{key:' '})
   expect(globalKey).not.toHaveBeenCalled();expect(restore).not.toHaveBeenCalled()
   fireEvent.click(toggle);expect(within(group).getByText(raw)).not.toBeVisible()
   fireEvent.keyDown(toggle,{key:'Escape'});expect(close).toHaveBeenCalledOnce();expect(globalKey).not.toHaveBeenCalled()
  }finally{window.removeEventListener('keydown',globalKey)}
 })
 it('resets the same-id diagnostic disclosure across dialog instances and keeps the new raw error',async()=>{
  vi.mocked(window.inC.project.listBackups).mockResolvedValueOnce([{id:'same',fileName:'same.chromatics',updatedAt:'',error:'Old diagnostic'}]).mockResolvedValueOnce([{id:'same',fileName:'same.chromatics',updatedAt:'',error:'New diagnostic'}])
  const props={theme:'light' as const,onClose:vi.fn(),onRestore:vi.fn()}
  const first=render(<NativeBackupsDialog {...props}/>);fireEvent.click(await screen.findByRole('button',{name:'기술 정보'}));expect(screen.getByText('Old diagnostic')).toBeVisible();first.unmount()
  render(<NativeBackupsDialog {...props}/>);expect(await screen.findByRole('button',{name:'기술 정보'})).toHaveAttribute('aria-expanded','false')
  expect(screen.getByText('New diagnostic')).not.toBeVisible();expect(screen.queryByText('Old diagnostic')).not.toBeInTheDocument()
 })
 it('distinguishes same-second backups by display name and time and restores the original ID', async () => {
  const firstId = '1796019348000-df5ba680-7f59-447b-b063-a0083cf88f0a-연습곡.chromatics'
  const secondId = '1796019348100-a3cc692c-9aee-4e0a-a477-180cdc08ab4c-연습곡.chromatics'
  const timestamps = ['2026-11-30T06:15:48.183Z', '2026-11-30T06:15:48.027Z']
  const legacyTime = '2026-11-30T06:15:47.123Z'
  const restore = vi.fn(async () => {})
  vi.mocked(window.inC.project.listBackups).mockResolvedValue([
   { id: firstId, fileName: firstId, title: '같은 악보', updatedAt: timestamps[0] },
   { id: secondId, fileName: secondId, title: '같은 악보', updatedAt: timestamps[1] },
   { id: '이전 백업.chromatics', fileName: '이전 백업.chromatics', title: '이전 악보', updatedAt: legacyTime }
  ])

  render(<NativeBackupsDialog theme="light" onClose={vi.fn()} onRestore={restore} />)
  const dialog = screen.getByRole('dialog', { name: '프로젝트 백업' })
  await within(dialog).findByText('이전 백업.chromatics')
  expect(within(dialog).getAllByText('연습곡.chromatics')).toHaveLength(2)
  expect(within(dialog).queryByText(firstId)).not.toBeInTheDocument()
  const rows = within(dialog).getAllByRole('listitem')
  const times = rows.map(row => row.querySelector('time')!)
  expect(times.map(time => time.dateTime)).toEqual([...timestamps, legacyTime])
  const milliseconds = new Intl.NumberFormat(undefined, { minimumIntegerDigits: 3, useGrouping: false })
  expect(times[0]).toHaveTextContent(milliseconds.format(183))
  expect(times[1]).toHaveTextContent(milliseconds.format(27))
  expect(times[0].textContent).not.toEqual(times[1].textContent)
  expect(times[2]).toHaveTextContent(new Date(legacyTime).toLocaleString())

  const button = within(rows[1]).getByRole('button', { name: '같은 악보 복구' })
  expect(button).toHaveAccessibleDescription(`파일 연습곡.chromatics ${times[1].textContent}`)
  await act(async () => { fireEvent.click(button) })
  expect(restore).toHaveBeenCalledExactlyOnceWith(secondId)
 })

 it('distinguishes identical backup labels and describes other filenames with the same title and time', async () => {
  const firstId = '1796019348000-df5ba680-7f59-447b-b063-a0083cf88f0a-연습곡.chromatics'
  const secondId = '1796019348000-a3cc692c-9aee-4e0a-a477-180cdc08ab4c-연습곡.chromatics'
  const updatedAt = '2026-11-30T06:15:48.183Z'
  const restore = vi.fn(async () => {})
  vi.mocked(window.inC.project.listBackups).mockResolvedValue([
   { id: firstId, fileName: firstId, title: '같은 악보', updatedAt },
   { id: '다른 파일.chromatics', fileName: '다른 파일.chromatics', title: '같은 악보', updatedAt },
   { id: secondId, fileName: secondId, title: '같은 악보', updatedAt }
  ])

  render(<NativeBackupsDialog theme="light" onClose={vi.fn()} onRestore={restore} />)
  const dialog = screen.getByRole('dialog', { name: '프로젝트 백업' })
  const buttons = await within(dialog).findAllByRole('button', { name: '같은 악보 복구' })
  const [first, other, second] = buttons
  expect(within(dialog).getByText('같은 시각 1/2')).toBeVisible()
  expect(within(dialog).getByText('같은 시각 2/2')).toBeVisible()
  expect(first).toHaveAccessibleDescription(/파일 연습곡\.chromatics .* 같은 시각 1\/2/)
  expect(second).toHaveAccessibleDescription(/파일 연습곡\.chromatics .* 같은 시각 2\/2/)
  expect(other).toHaveAccessibleDescription(/^파일 다른 파일\.chromatics /)
  expect(other).not.toHaveAccessibleDescription(/같은 시각/)
  expect(within(dialog).queryByText(secondId)).not.toBeInTheDocument()

  second.focus()
  expect(second).toHaveFocus()
  await act(async () => { fireEvent.click(second, { detail: 0 }) })
  expect(restore).toHaveBeenCalledExactlyOnceWith(secondId)
 })
})
