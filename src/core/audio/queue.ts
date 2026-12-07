/** 队列切换的统一入口：主窗口按钮、桌面歌词小窗、播完自动续播共用同一套规则。 */
import { useLibrary } from '../../state/library'
import { usePlayer } from '../../state/player'

export function stepSong(dir: 1 | -1): string | null {
  const st = usePlayer.getState()
  const songs = useLibrary.getState().songs
  if (!songs.length) return null
  const i = songs.findIndex((s) => s.id === st.songId)
  // 当前曲目不在曲库里（刚被删掉）时，向前 = 第一首，向后 = 最后一首
  const to = i < 0 ? (dir === 1 ? 0 : songs.length - 1) : (i + dir + songs.length) % songs.length
  st.setSong(songs[to].id)
  return songs[to].id
}
