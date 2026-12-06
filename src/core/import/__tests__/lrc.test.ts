import { describe, expect, it } from 'vitest'
import { extractSharedUrl, isCreditLine, parseLrc, parsePlaylistId } from '../lrc'

describe('歌单分享文本解析', () => {
  it('纯数字直接认作歌单 ID', () => {
    expect(parsePlaylistId('2862340874')).toBe('2862340874')
  })

  it('整段分享文本里的完整链接能抠出 ID，且不会误取 userid', () => {
    const shared =
      '分享歌单: jimmma_喜欢的音乐 https://music.163.com/m/playlist?app_version=9.6.32&id=2862340874&userid=1895225418&dlt=0846&creatorId=1895225418 (@网易云音乐)'
    expect(parsePlaylistId(shared)).toBe('2862340874')
  })

  it('163cn.tv 短链没有 ID，交给服务端解析', () => {
    const shared = '分享歌单: jimmma_喜欢的音乐 https://163cn.tv/bmDw4qsc (@网易云音乐)'
    expect(parsePlaylistId(shared)).toBeNull()
    expect(extractSharedUrl(shared)).toBe('https://163cn.tv/bmDw4qsc')
  })

  it('只有 userid 的链接不会被当成歌单', () => {
    expect(parsePlaylistId('https://music.163.com/m/user?userid=1895225418')).toBeNull()
  })
})

describe('制作名单识别', () => {
  it('中文 / 繁体 / 中英混排 / 英文标签都算信息行', () => {
    for (const s of [
      '作词：林夕',
      '作詞: 林夕',
      '编曲 Arranger: 张三',
      '配唱制作人 : 河南说唱之神',
      '和声编写 : 河南说唱之神',
      '音频编辑 : 河南说唱之神',
      'Producer: 李四',
      'Composed by: 王五',
      '[作曲:赵六]',
      'OP：某某音乐',
    ]) {
      expect(isCreditLine(s), s).toBe(true)
    }
  })

  it('正常歌词不会被误判', () => {
    for (const s of ['作词的人是我', ' producer 说这首歌不错', '曲终人散'] ) {
      expect(isCreditLine(s), s).toBe(false)
    }
  })

  it('LRC 里的信息行不会进歌词', () => {
    const lrc =
      '[00:00.00]作词：林夕\n[00:01.00]作曲：张三\n[00:02.00]Producer: 李四\n[00:03.00]这是一句正文'
    expect(parseLrc(lrc).map((l) => l.text)).toEqual(['这是一句正文'])
  })
})

describe('真实曲目回归：总比好过没有感情', () => {
  it('前三行制作信息被丢掉，只留正文', () => {
    const lrc = [
      '[00:00.00]配唱制作人 : 河南说唱之神',
      '[00:01.00]和声编写 : 河南说唱之神',
      '[00:02.00]音频编辑 : 河南说唱之神',
      '[00:03.00]你说你受伤 总比好过没有感情',
    ].join('\n')
    expect(parseLrc(lrc).map((l) => l.text)).toEqual(['你说你受伤 总比好过没有感情'])
  })
})
