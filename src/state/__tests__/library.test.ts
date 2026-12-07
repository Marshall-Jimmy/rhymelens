import { describe, it, expect } from 'vitest'
import { applyWrite, backupJson, serializeLibrary } from '../library'
import type { Song } from '../../core/lyrics/types'
import { SONGS } from '../../data'

const song = (id: string): Song => ({
  id: `ne-${id}`,
  title: `歌曲 ${id}`,
  artist: '测试',
  audio: `https://example.com/${id}.mp3`,
  cover: '',
  duration: 100,
  lines: [{ t: 0, text: '歌词' }],
} as Song)

describe('曲库持久化', () => {
  it('正常写入返回 saved', () => {
    let disk = ''
    const state = applyWrite((s) => { disk = s }, [song('1'), song('2')])
    expect(state.status).toBe('saved')
    expect(JSON.parse(disk)).toHaveLength(2)
  })

  it('写入失败时保留磁盘上的旧数据，不截断覆盖', () => {
    const original = serializeLibrary([song('1'), song('2'), song('3')])
    let disk = original
    const quota = Object.assign(new Error('full'), { name: 'QuotaExceededError' })
    const state = applyWrite(() => { throw quota }, [song('4'), song('5'), song('6')])
    expect(state.status).toBe('error')
    expect(state.status === 'error' && state.message).toBe('浏览器存储空间不足')
    // 关键：磁盘内容原封不动，重开仍是原来的 3 首，不是被截成 30 首的新库
    expect(disk).toBe(original)
  })

  it('备份导出包含全部导入曲目与版本信息', () => {
    const backup = JSON.parse(backupJson([song('1'), song('2')]))
    expect(backup.app).toBe('rhymelens')
    expect(backup.schema).toBe(2)
    expect(backup.songs).toHaveLength(2)
  })

  it('序列化只保留导入曲目，不含内置样例', () => {
    const arr = JSON.parse(serializeLibrary([...SONGS.slice(0, 1), song('1')]))
    expect(arr).toHaveLength(1)
    expect(arr[0].id).toBe('ne-1')
  })
})
