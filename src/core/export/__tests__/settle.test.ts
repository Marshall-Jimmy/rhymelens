import { describe, expect, it, vi } from 'vitest'
import { createSettler } from '../settle'

describe('异步终态', () => {
  it('只走第一个终态且只清理一次', () => {
    const cleanup = vi.fn()
    const results: any[] = []
    const s = createSettler<string>(cleanup, (ok, v) => results.push([ok, v]))
    s.settle(true, 'a')
    s.settle(false, 'b')
    expect(results).toEqual([[true, 'a']])
    expect(cleanup).toHaveBeenCalledTimes(1)
    expect(s.settled()).toBe(true)
  })
})
