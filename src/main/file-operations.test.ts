import { expect, it } from 'vitest'
import { createFileQueue } from './file-operations'

it('serializes file operations per session and keeps the queue usable after rejection', async () => {
  const enqueue = createFileQueue()
  const independent = createFileQueue()
  const events: string[] = []
  let release!: () => void
  const blocked = new Promise<void>(resolve => { release = resolve })
  const failure = new Error('save failed')
  const first = enqueue(async () => {
    events.push('saving')
    await blocked
    throw failure
  })
  const retry = enqueue(async () => {
    events.push('retry')
    return 42
  })
  await independent(async () => { events.push('other document') })
  expect(events).toEqual(['saving', 'other document'])
  release()
  await expect(first).rejects.toBe(failure)
  await expect(retry).resolves.toBe(42)
  expect(events).toEqual(['saving', 'other document', 'retry'])
})
