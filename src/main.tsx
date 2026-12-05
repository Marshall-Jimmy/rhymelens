import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource/noto-sans-sc/400.css'
import '@fontsource/noto-sans-sc/700.css'
import '@fontsource/noto-sans-sc/900.css'
import './styles/app.css'
import App from './App'
import { useLibrary } from './state/library'
import { usePlayer } from './state/player'

/**
 * 先定下当前曲目再渲染。
 * 否则会先用第 1 首挂载播放器、effect 再切到目标曲目，
 * 白白多下一次音频（1~4MB），首次进页面还会闪一下别人的封面。
 */
const wanted = new URLSearchParams(location.search).get('song')
const songs = useLibrary.getState().songs
const initial = (wanted && songs.find((s) => s.id === wanted)?.id) || songs[0]?.id
if (initial) usePlayer.setState({ songId: initial })

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
