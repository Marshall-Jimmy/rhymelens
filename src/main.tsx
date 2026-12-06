import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource/noto-sans-sc/400.css'
import '@fontsource/noto-sans-sc/700.css'
import '@fontsource/noto-sans-sc/900.css'
import './styles/app.css'
import { getCurrentWindow } from '@tauri-apps/api/window'
import App from './App'
import MiniLyrics from './components/MiniLyrics'
import { useLibrary } from './state/library'
import { usePlayer } from './state/player'

const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
let isMiniWindow = new URLSearchParams(location.search).has('mini')
if (inTauri && !isMiniWindow) {
  try {
    // 两个窗口加载同一份前端，只有 label 能区分；mini 里不挂主界面那一堆特效
    isMiniWindow = getCurrentWindow().label === 'mini'
  } catch {
    /* 极端情况下拿不到 label，走 ?mini=1 兜底 */
  }
}

if (!isMiniWindow) {
  /**
   * 先定下当前曲目再渲染。
   * 否则会先用第 1 首挂载播放器、effect 再切到目标曲目，
   * 白白多下一次音频（1~4MB），首次进页面还会闪一下别人的封面。
   */
  const wanted = new URLSearchParams(location.search).get('song')
  const songs = useLibrary.getState().songs
  const initial = (wanted && songs.find((s) => s.id === wanted)?.id) || songs[0]?.id
  if (initial) usePlayer.setState({ songId: initial })
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isMiniWindow ? <MiniLyrics /> : <App />}
  </React.StrictMode>,
)
