import { useEffect, useMemo, useRef, useState } from 'react'
import gsap from 'gsap'
import { installUiMotion } from './anim/uiMotion'
import { usePlayer } from './state/player'
import { SONGS } from './data'
import { useLibrary } from './state/library'
import { wave, seekTo, playback } from './state/wave'
import type { SchemeAnalysis } from './core/rhyme/scheme'
import Background from './components/Background'
import TopBar from './components/TopBar'
import LyricStage from './components/LyricStage'
import Transport from './components/Transport'
import ImportDialog from './components/ImportDialog'
import LoginDialog from './components/LoginDialog'
import MiniBridge from './components/MiniBridge'
import SaveNotice from './components/SaveNotice'
import { showMiniWindow } from './core/mini/bridge'
import { stepSong } from './core/audio/queue'
import { usePreset } from './state/preset'
import { useUpdater } from './state/updater'
import { useAuth } from './state/auth'

const isStatic = () => typeof location !== 'undefined' && location.search.includes('static')

export default function App() {
  const songId = usePlayer((s) => s.songId)
  const setSong = usePlayer((s) => s.setSong)
  const rootRef = useRef<HTMLDivElement>(null)
  const preset = usePreset((s) => s.preset)
  const panelOpen = usePreset((s) => s.panelOpen)
  const setPanelOpen = usePreset((s) => s.setPanelOpen)
  const [importOpen, setImportOpen] = useState(false)
  const [loginOpen, setLoginOpen] = useState(false)
  const [presetPlaylistId, setPresetPlaylistId] = useState<string | undefined>(undefined)

  // 统一交互动效：只装一次，卸载时清理所有 tween 与 observer
  useEffect(() => installUiMotion(), [])

  // 启动时拉取网易云登录态（本地持久化 cookie，过期会自动显示未登录）
  useEffect(() => {
    void useAuth.getState().refresh()
  }, [])

  // 从「我的歌单」选中后，关登录弹窗、开导入弹窗并预填 ID
  const openPlaylist = (id: string) => {
    setLoginOpen(false)
    setPresetPlaylistId(id)
    setImportOpen(true)
  }

  // 按用户设置检查更新：关闭 / 启动 / 每天一次
  useEffect(() => {
    const timer = window.setTimeout(() => useUpdater.getState().autoCheck(), 1500)
    return () => window.clearTimeout(timer)
  }, [])

  const songs = useLibrary((s) => s.songs)
  const [scheme, setScheme] = useState<SchemeAnalysis | null>(null)
  const song = useMemo(
    () => songs.find((s) => s.id === songId) ?? songs[0] ?? SONGS[0],
    [songId, songs],
  )

  // 曲目在 main.tsx 里已经定好，这里只处理调试用的时间点
  useEffect(() => {
    const t = parseFloat(new URLSearchParams(location.search).get('t') || '')
    if (!Number.isFinite(t)) return
    usePlayer.setState({ time: t })
    // store 的时间只影响歌词高亮；要让波形/频谱也定位到这一刻，
    // 必须等音频就绪后真正 seek 播放器（调试与截图都依赖这个）。
    let tries = 0
    const timer = window.setInterval(() => {
      tries += 1
      const ws = wave.instance
      const dur = ws?.getDuration() ?? 0
      if (ws && dur > 0) {
        ws.seekTo(Math.min(1, Math.max(0, t / dur)))
        window.clearInterval(timer)
      } else if (tries > 40) {
        window.clearInterval(timer)
      }
    }, 120)
    return () => window.clearInterval(timer)
  }, [])

  // 押韵结构：按需异步加载引擎（pinyin 词库 / 英文发音词典都在这个 chunk 里）
  useEffect(() => {
    setScheme(null)
    let alive = true
    import('./core/rhyme/scheme').then(async ({ analyzeSchemeCached }) => {
      const res = await analyzeSchemeCached(song)
      if (alive) setScheme(res)
    })
    return () => {
      alive = false
    }
  }, [song])

  // 删掉当前曲目后，回落到列表第一首
  useEffect(() => {
    if (songs.length && !songs.some((s) => s.id === songId)) setSong(songs[0].id)
  }, [songs, songId, setSong])

  // 窗口标题跟随曲目，方便任务栏/多标签辨认
  useEffect(() => {
    document.title = `${song.title} — ${song.artist} · 韵镜`
  }, [song])

  // 预设 → CSS 变量，让整个界面（歌词、韵色、模糊度）实时跟随
  useEffect(() => {
    const root = document.documentElement
    const style = root.style
    const set = (k: string, v: string) => style.setProperty(k, v)
    set('--preset-font', preset.font.family)
    set('--preset-weight', String(preset.font.weight))
    set('--preset-size', `${preset.font.size}px`)
    set('--preset-line-h', `${preset.font.lineHeight}px`)
    set('--preset-tracking', `${preset.font.letterSpacing}em`)
    set('--preset-glow', `${preset.rhyme.glow}px`)
    set('--preset-active-glow', `${preset.lyric.activeGlow}px`)
    set('--preset-active-scale', String(preset.lyric.activeScale))
    set('--preset-blur', `${preset.bg.blur}px`)
    set('--preset-dim', String(preset.bg.dim))
    set('--preset-now', preset.lyric.nowColor)
    set('--preset-past', preset.lyric.pastColor)
    set('--preset-future', preset.lyric.futureColor)
    set('--preset-dim-opacity', String(preset.lyric.dimOpacity))
    for (const [name, color] of Object.entries(preset.rhyme.palette)) {
      set(`--c-${name}`, color)
    }
    return () => {
      for (const key of [
        '--preset-font', '--preset-weight', '--preset-size', '--preset-line-h',
        '--preset-tracking', '--preset-glow', '--preset-active-glow', '--preset-active-scale', '--preset-blur',
        '--preset-dim', '--preset-now', '--preset-past', '--preset-future', '--preset-dim-opacity',
      ]) style.removeProperty(key)
    }
  }, [preset])

  // Ctrl/Cmd + E 打开编辑面板
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') {
        e.preventDefault()
        setPanelOpen(true)
        return
      }
      // Ctrl/Cmd + Shift + M：呼出桌面歌词小窗
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault()
        void showMiniWindow()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setPanelOpen])

  // 空格播放/暂停，←/→ 跳转，Shift+←/→ 对齐，
  // J/K/L 播放控制，[ / ] 逐帧步进，M 静音
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
      if (target?.isContentEditable) return
      const st = usePlayer.getState()
      const dur = st.duration || song.duration || 0
      const seek = (t: number) => {
        if (dur <= 0) return
        // 波形未就绪（音频还在加载）时直接改 store，和点歌词的行为保持一致
        if (!seekTo(Math.min(1, Math.max(0, t / dur)))) {
          usePlayer.setState({ time: Math.max(0, Math.min(dur, t)) })
        }
      }

      if (e.code === 'Space') {
        e.preventDefault()
        if (playback.toggle) playback.toggle()
        else void wave.instance?.playPause().catch(() => {})
        return
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const dir = e.key === 'ArrowLeft' ? -1 : 1
        if (e.shiftKey) {
          st.setOffset(st.offset + dir * 0.5)
        } else {
          seek(st.time + dir * 5)
        }
        e.preventDefault()
        return
      }

      // J/K/L：后退 / 暂停 / 前进（视频编辑器通用习惯）
      const k = e.key.toLowerCase()
      if (k === 'j' || k === 'l') {
        const step = k === 'j' ? -5 : 5
        seek(st.time + step)
        e.preventDefault()
        return
      }
      if (k === 'k') {
        if (playback.toggle) playback.toggle()
        else void wave.instance?.playPause().catch(() => {})
        e.preventDefault()
        return
      }

      // [ / ]：逐帧步进（用导出帧率，默认 30）
      if (e.key === '[' || e.key === ']') {
        const fps = 30
        const dir = e.key === '[' ? -1 : 1
        seek(st.time + dir / fps)
        e.preventDefault()
        return
      }

      // M：静音切换
      if (k === 'm') {
        const w = wave.instance as unknown as { setVolume?: (v: number) => void; getVolume?: () => number } | null
        if (w?.setVolume) {
          const cur = typeof w.getVolume === 'function' ? w.getVolume() : 1
          w.setVolume(cur > 0 ? 0 : 1)
        }
        e.preventDefault()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [song.duration])

  // 入场：面板轻微上浮
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const panels = root.querySelectorAll('.glass')
    if (isStatic()) {
      gsap.set(panels, { opacity: 1, y: 0, clearProps: 'transform' })
      return
    }
    gsap.fromTo(
      panels,
      { y: 24, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.9, stagger: 0.07, ease: 'power3.out', clearProps: 'transform' },
    )
  }, [])

  return (
    <>
      <MiniBridge />
      <Background cover={song.cover} songId={song.id} />
      <div className="app" ref={rootRef}>
        <SaveNotice />
        <TopBar
          song={song}
          scheme={scheme}
          onImport={() => {
            setPresetPlaylistId(undefined)
            setImportOpen(true)
          }}
          onAccount={() => setLoginOpen(true)}
        />
        <main className="main">
          <LyricStage song={song} scheme={scheme} />
        </main>
        {/* 不要加 key={song.id}：切歌需要保留旧 deck 做等功率交叉淡化 */}
        <Transport
          song={song}
          scheme={scheme}
          onImport={() => setImportOpen(true)}
          onNext={() => {
            stepSong(1)
          }}
        />
      </div>
      {importOpen && (
        <ImportDialog
          initialId={presetPlaylistId}
          onClose={() => {
            setImportOpen(false)
            setPresetPlaylistId(undefined)
          }}
        />
      )}
      {loginOpen && <LoginDialog onClose={() => setLoginOpen(false)} onPickPlaylist={openPlaylist} />}
    </>
  )
}
