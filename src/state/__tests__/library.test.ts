import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  applyWrite,
  backupJson,
  loadImported,
  MAX_IMPORTED,
  mergeImported,
  serializeLibrary,
} from '../library'
import type { Song } from '../../core/lyrics/types'
import { SONGS } from '../../data'
import { buildBackup, parseBackup } from '../../core/library/backup'

const song = (id: string): Song => ({
  id: `ne-${id}`,
  title: `歌曲 ${id}`,
  artist: '测试',
  audio: `https://example.com/${id}.mp3`,
  cover: '',
  duration: 100,
  lines: [{ t: 0, text: '歌词' }],
} as Song)

function mockStorage(data: Record<string, string>) {
  const store = { ...data }
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => { store[k] = v },
    removeItem: (k: string) => { delete store[k] },
  })
  return store
}

afterEach(() => {
  vi.unstubAllGlobals()
})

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
    expect(disk).toBe(original)
  })

  it('v2 合法空数组不会复活 v1 的旧曲目', () => {
    mockStorage({
      'rhymelens.imported.v2': '[]',
      'rhymelens.imported.v1': JSON.stringify([song('old')]),
    })
    expect(loadImported()).toEqual({ songs: [] })
  })

  it('v2 缺失时迁移 v1，回读成功后删除 v1', () => {
    const store = mockStorage({
      'rhymelens.imported.v1': JSON.stringify([song('a'), song('b')]),
    })
    const result = loadImported()
    // v1 旧→新，v2 新在前
    expect(result.songs.map((s) => s.id)).toEqual(['ne-b', 'ne-a'])
    expect(store['rhymelens.imported.v1']).toBeUndefined()
    expect(JSON.parse(store['rhymelens.imported.v2'])).toHaveLength(2)
  })

  it('v2 损坏时保留原始内容并报错，不偷用 v1', () => {
    mockStorage({
      'rhymelens.imported.v2': '{broken',
      'rhymelens.imported.v1': JSON.stringify([song('a')]),
    })
    const result = loadImported()
    expect(result.songs).toEqual([])
    expect(result.error).toMatch(/读取失败/)
  })

  it('合并按 id 去重、保持歌单顺序，超限拒绝且不牺牲旧曲目', () => {
    const existing = [song('0'), ...SONGS.slice(0, 1)] as Song[]
    const incoming = [song('1'), song('1'), song('2')]
    const result = mergeImported(existing, incoming)
    expect(result.accepted.map((s) => s.id)).toEqual(['ne-1', 'ne-2'])
    expect(result.duplicate).toHaveLength(1)
    expect(result.songs[0].id).toBe('ne-1')

    const full = Array.from({ length: MAX_IMPORTED }, (_, i) => song(String(i)))
    const overflow = mergeImported(full, [song('new')])
    expect(overflow.accepted).toHaveLength(0)
    expect(overflow.overflow.map((s) => s.id)).toEqual(['ne-new'])
    expect(overflow.songs).toHaveLength(MAX_IMPORTED)
  })

  it('序列化与备份不再静默截断超限曲库', () => {
    const many = Array.from({ length: MAX_IMPORTED + 2 }, (_, i) => song(String(i)))
    expect(JSON.parse(serializeLibrary(many))).toHaveLength(MAX_IMPORTED + 2)
    const backup = JSON.parse(backupJson(many))
    expect(backup.schema).toBe(3)
    expect(backup.songs).toHaveLength(MAX_IMPORTED + 2)
  })

  it('备份带标注且能校验坏数据', () => {
    const text = buildBackup(
      [song('1')],
      { 'ne-1': { revision: 'lrc-abc', lines: { 0: [{ at: 0, len: 2, color: 'red' }] } } },
    )
    const parsed = parseBackup(text)
    expect(parsed.songs).toHaveLength(1)
    expect(parsed.overrides['ne-1'].lines[0][0].color).toBe('red')
    expect(() => parseBackup('{"app":"other"}')).toThrow(/不是韵镜/)
    expect(() => parseBackup('{"app":"rhymelens","schema":9}')).toThrow(/版本/)
  })
})
