import { describe, expect, it, vi } from 'vitest'
import { cancelWrite, flushWrites, onWriteResult, retryWrite, scheduleWrite } from '../persistence'

describe('persistence retry', () => {
  it('retries an exhausted write after space is available and clears it after success', () => {
    const write = vi.fn()
      .mockReturnValueOnce({ ok: false, message: 'quota' })
      .mockReturnValueOnce({ ok: true })
    const sink = vi.fn()
    onWriteResult('quota-test', sink)
    scheduleWrite('quota-test', write)
    flushWrites()
    retryWrite('quota-test')
    retryWrite('quota-test')
    expect(write).toHaveBeenCalledTimes(2)
    expect(sink.mock.calls.map(([result]) => result.ok)).toEqual([false, true])
  })
  it('retries the newest snapshot instead of overwriting it with an older failed one', () => {
    const old = vi.fn(() => ({ ok: false as const, message: 'quota' }))
    const latest = vi.fn(() => ({ ok: true as const }))
    scheduleWrite('latest-test', old)
    flushWrites()
    scheduleWrite('latest-test', latest)
    retryWrite('latest-test')
    flushWrites()
    expect(old).toHaveBeenCalledTimes(1)
    expect(latest).toHaveBeenCalledTimes(1)
    cancelWrite('latest-test')
  })
})
