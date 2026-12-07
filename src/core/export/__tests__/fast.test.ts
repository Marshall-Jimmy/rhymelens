import { describe, it, expect } from 'vitest'
import { runWithCleanup } from '../cleanup'

describe('快速导出清理', () => {
  it('正常完成：位图、监听、临时目录都清理', async () => {
    const log: string[] = []
    const r = await runWithCleanup(
      {
        closeBitmap: () => log.push('bitmap'),
        unlisten: () => log.push('unlisten'),
        cleanupDir: async () => { log.push('dir') },
      },
      async () => { log.push('work'); return 'ok' },
    )
    expect(r).toBe('ok')
    expect(log).toEqual(['work', 'unlisten', 'bitmap', 'dir'])
  })

  it('帧写入失败：仍完整清理，错误原样抛出', async () => {
    const log: string[] = []
    await expect(
      runWithCleanup(
        {
          closeBitmap: () => log.push('bitmap'),
          unlisten: () => log.push('unlisten'),
          cleanupDir: async () => { log.push('dir') },
        },
        async () => { throw new Error('frame write failed') },
      ),
    ).rejects.toThrow('frame write failed')
    expect(log).toEqual(['unlisten', 'bitmap', 'dir'])
  })

  it('清理本身失败不掩盖原始错误', async () => {
    await expect(
      runWithCleanup(
        {
          closeBitmap: () => {},
          unlisten: () => {},
          cleanupDir: async () => { throw new Error('cleanup failed') },
        },
        async () => { throw new Error('encode failed') },
      ),
    ).rejects.toThrow('encode failed')
  })
})
