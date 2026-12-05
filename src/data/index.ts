import type { Song } from '../core/lyrics/types'
import { feixing } from './songs/01-feixing'
import { wuti } from './songs/02-wuti'
import { yebugaoshang } from './songs/03-yebugaoshang'
import { colt45 } from './songs/04-colt45'
import { qianmingbi } from './songs/05-qianmingbi'
import { song3977 } from './songs/06-3977'
import { dongjing } from './songs/07-dongjing'
import { trumaster } from './songs/08-trumaster'

export const SONGS: Song[] = [
  feixing,
  wuti,
  yebugaoshang,
  colt45,
  qianmingbi,
  song3977,
  dongjing,
  trumaster,
]

export function getSong(id: string): Song {
  return SONGS.find((s) => s.id === id) ?? SONGS[0]
}
