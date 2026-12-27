import { vi } from 'vitest'

// Allocate the promise only when the app issues this request. Each queued call
// has its own handles so the test can deliver responses out of order.
export function holdNext<Args extends unknown[], T>(method: (...args: Args) => Promise<T>) {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  vi.mocked(method).mockImplementationOnce(() => new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  }))
  return {
    // Some tests wait for invocation by checking that the resolver exists.
    get resolve() { return resolve },
    get reject() { return reject },
  }
}
