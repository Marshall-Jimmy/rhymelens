import { describe, it, expect } from 'vitest'
import { runBatch } from '../batch'

describe('批量导入工作单元', () => {
  it('乱序返回时结果仍按初始顺序，进度不超过总数', async () => {
    const delays = [80, 10, 60, 20, 40] // 故意乱序
    const seen: number[] = []
    const result = await runBatch(
      [0, 1, 2, 3, 4],
      3,
      async (i) => {
        await new Promise((r) => setTimeout(r, delays[i]))
        return `song-${i}`
      },
      (done, total) => {
        seen.push(done)
        expect(done).toBeLessThanOrEqual(total)
        expect(total).toBe(5) // 分母固定，不随取走缩小
      },
    )
    expect(result.ok).toEqual(['song-0', 'song-1', 'song-2', 'song-3', 'song-4'])
    expect(result.done).toBe(5)
    expect(result.total).toBe(5)
    expect(seen[seen.length - 1]).toBe(5)
  })

  it('失败项保留原始索引，成功项仍按歌单顺序', async () => {
    const result = await runBatch(
      ['a', 'b', 'c', 'd', 'e'],
      2,
      async (x) => {
        if (x === 'b' || x === 'd') throw new Error('fail')
        await new Promise((r) => setTimeout(r, x === 'e' ? 5 : 30))
        return x
      },
    )
    expect(result.ok).toEqual(['a', 'c', 'e'])
    expect(result.failed.map((f) => f.item)).toEqual(['b', 'd'])
    expect(result.failed.map((f) => f.index)).toEqual([1, 3])
    expect(result.done).toBe(5)
  })

  it('空批次直接完成', async () => {
    const result = await runBatch([], 3, async (x) => x)
    expect(result).toEqual({ ok: [], failed: [], done: 0, total: 0 })
  })
})
