import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Song } from '../core/lyrics/types'
import type { SchemeAnalysis } from '../core/rhyme/scheme'
import { FONT_PRESETS, COLOR_LABELS, colorEntries } from '../core/preset/types'
import { builtinPresets } from '../core/preset/defaults'
import {
  decodePreset,
  encodePreset,
  presetFromJson,
  presetToJson,
} from '../core/preset/codec'
import { composeMarks } from '../core/export/compose'
import { coverPalette, coverSource } from '../core/bg/palette'
import { useBgVideo } from '../state/bgvideo'
import {
  canExport,
  downloadBlob,
  drawFrame,
  exportVideo,
  renderStill,
  type ExportProgress,
} from '../core/export/video'
import { usePreset } from '../state/preset'
import { usePlayer } from '../state/player'
import { APP_VERSION, isDesktop, useUpdater, type UpdateMode } from '../state/updater'
import {
  fastCapabilities,
  fastExport,
  type FastCapability,
  type FastCodec,
  type FastQuality,
} from '../core/export/fast'

type Tab = 'look' | 'preset' | 'export' | 'update'

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="set-row">
      <span className="set-row__label">{label}</span>
      <span className="set-row__control">{children}</span>
    </label>
  )
}

function Slider({
  value, min, max, step = 1, onChange, suffix = '',
}: {
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
  suffix?: string
}) {
  return (
    <span className="set-slider">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="set-slider__val">
        {Number.isInteger(value) ? value : value.toFixed(2)}{suffix}
      </span>
    </span>
  )
}

function ColorInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <span className="set-color">
      <input
        type="color"
        value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff'}
        onChange={(e) => onChange(e.target.value)}
      />
      <input className="set-color__text" value={value} onChange={(e) => onChange(e.target.value)} />
    </span>
  )
}

function Group({ title, children, open = true }: { title: string; children: React.ReactNode; open?: boolean }) {
  return (
    <details className="set-group" open={open}>
      <summary className="set-group__head">
        {title}
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M2 4l3 3 3-3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      <div className="set-group__body">{children}</div>
    </details>
  )
}

/** 更新页：自动更新模式、检查、下载进度、安装 */
function UpdatePanel() {
  const mode = useUpdater((s) => s.mode)
  const setMode = useUpdater((s) => s.setMode)
  const checking = useUpdater((s) => s.checking)
  const available = useUpdater((s) => s.available)
  const progress = useUpdater((s) => s.progress)
  const error = useUpdater((s) => s.error)
  const lastCheck = useUpdater((s) => s.lastCheck)
  const checkNow = useUpdater((s) => s.checkNow)
  const install = useUpdater((s) => s.install)
  const skip = useUpdater((s) => s.skip)
  const desktop = isDesktop()

  const last = lastCheck ? new Date(lastCheck).toLocaleString('zh-CN', { hour12: false }) : '从未检查'

  return (
    <>
      <div className="upd-head">
        <div className="upd-ver">
          <span className="upd-ver__label">当前版本</span>
          <b>v{APP_VERSION}</b>
        </div>
        <span className="upd-env">{desktop ? '桌面版' : '浏览器版'}</span>
      </div>

      <Group title="自动更新" open={true}>
        <Row label="检查方式">
          <select
            className="set-select"
            value={mode}
            onChange={(e) => setMode(e.target.value as UpdateMode)}
          >
            <option value="startup">启动时检查</option>
            <option value="daily">每天检查一次</option>
            <option value="off">关闭自动检查</option>
          </select>
        </Row>
        <div className="set-hint">
          {desktop
            ? '发现新版本会在这里提示，由你决定何时安装；安装后自动重启。'
            : '自动更新仅桌面版可用；浏览器版刷新页面即为最新。'}
        </div>
      </Group>

      <div className="upd-actions">
        <button className="set-export" onClick={checkNow} disabled={checking}>
          {checking ? '正在检查…' : '立即检查更新'}
        </button>
        <div className="upd-last">上次检查：{last}</div>
      </div>

      {error && <div className="upd-error">{error}</div>}

      {available && (
        <div className="upd-found">
          <div className="upd-found__top">
            <span>发现新版本</span>
            <b>v{available.version}</b>
          </div>
          {available.date && (
            <div className="upd-found__date">
              发布于 {new Date(available.date).toLocaleDateString('zh-CN')}
            </div>
          )}
          {available.notes && <div className="upd-found__notes">{available.notes}</div>}
          {progress !== null && (
            <div className="set-progress"><span style={{ width: `${Math.round(progress * 100)}%` }} /></div>
          )}
          <div className="upd-found__actions">
            <button className="set-export" onClick={install} disabled={progress !== null}>
              {progress !== null ? `下载中 ${Math.round(progress * 100)}%` : '下载并安装'}
            </button>
            <button className="set-link" onClick={skip}>跳过此版本</button>
          </div>
        </div>
      )}
    </>
  )
}

/** 顶栏「编辑」的小弹层：外观 / 预设 / 导出 / 更新 */
export default function EditorPanel({
  song,
  scheme,
  anchor,
  onClose,
}: {
  song: Song
  scheme: SchemeAnalysis | null
  anchor: HTMLElement | null
  onClose: () => void
}) {
  const [tab, setTab] = useState<Tab>('look')
  const preset = usePreset((s) => s.preset)
  const setPath = usePreset((s) => s.setPath)
  const replace = usePreset((s) => s.replace)
  const reset = usePreset((s) => s.reset)
  const slots = usePreset((s) => s.slots)
  const saveSlot = usePreset((s) => s.saveSlot)
  const removeSlot = usePreset((s) => s.removeSlot)
  const applySlot = usePreset((s) => s.applySlot)

  const [shareCode, setShareCode] = useState('')
  const [notice, setNotice] = useState('')
  const [progress, setProgress] = useState<ExportProgress | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)

  const marks = useMemo(() => composeMarks(song, scheme), [song, scheme])
  // 会用封面做底的模式：这三种才显示柔化 / 显影 / 采样色块
  const wantsEffectBg = preset.bg.mode === 'flow' || preset.bg.mode === 'aurora'
  const usesCover = preset.bg.mode === 'cover' || wantsEffectBg
  const duration = usePlayer((s) => s.duration) || song.duration
  const [clipStart, setClipStart] = useState(0)
  const [clipEnd, setClipEnd] = useState(0)
  const [codec, setCodec] = useState<'balanced' | 'fast' | 'quality'>('balanced')
  const [withAudio, setWithAudio] = useState(true)
  const [stillScale, setStillScale] = useState(2)
  const [stillBusy, setStillBusy] = useState(false)

  // 高速导出（Rust + ffmpeg）
  const [fastCap, setFastCap] = useState<FastCapability | null>(null)
  const [fastCodec, setFastCodec] = useState<FastCodec>('software')
  const [fastQuality, setFastQuality] = useState<FastQuality>('balanced')
  const [fastFps, setFastFps] = useState(30)
  const [fastSubtitle, setFastSubtitle] = useState(false)
  const [fastBusy, setFastBusy] = useState(false)
  // 当前实际使用的封面采样色（用于让用户核对，不是写死的）
  const [coverColors, setCoverColors] = useState<string[]>([])
  const [coverFallback, setCoverFallback] = useState(false)
  const vidRef = useRef<HTMLInputElement>(null)
  const bgVideoName = useBgVideo((s) => s.name)
  const [fastProgress, setFastProgress] = useState<{ ratio: number; message: string } | null>(null)

  useEffect(() => {
    setClipStart(0)
    setClipEnd(duration)
  }, [song.id, duration])

  useEffect(() => {
    fastCapabilities().then(setFastCap)
  }, [])

  // 采样色直接问取色模块（和背景用的是同一份缓存），
  // 面板里连封面缩略图一起显示，用户能当场核对「这几个色是不是从这张图来的」
  useEffect(() => {
    let alive = true
    const src = coverSource(song.cover)
    if (!src) {
      setCoverColors([])
      setCoverFallback(false)
      return
    }
    coverPalette(src).then((p) => {
      if (!alive || !p) return
      setCoverColors(p.colors.slice(0, 3))
      setCoverFallback(p.source === 'fallback')
    })
    return () => {
      alive = false
    }
  }, [song.id, song.cover, preset.bg.mode])

  useLayoutEffect(() => {
    const place = () => {
      if (!anchor) return
      const r = anchor.getBoundingClientRect()
      const width = Math.min(392, window.innerWidth - 32)
      setPos({
        top: Math.round(r.bottom + 10),
        left: Math.round(Math.max(16, Math.min(r.right - width, window.innerWidth - width - 16))),
      })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [anchor])

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (boxRef.current?.contains(t) || anchor?.contains(t)) return
      onClose()
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [anchor, onClose])

  const flash = (msg: string) => {
    setNotice(msg)
    window.setTimeout(() => setNotice((n) => (n === msg ? '' : n)), 2400)
  }

  const doExport = async () => {
    if (progress?.phase === 'recording') return
    const check = canExport()
    if (!check.ok) { flash(check.reason); return }
    const ctl = new AbortController()
    abortRef.current = ctl
    try {
      const blob = await exportVideo(
        {
          song,
          preset,
          marks,
          tags: song.lines.map((_, i) => {
            const tag = scheme?.tags[i]
            return tag ? `${tag.mod ? tag.mod + ' ' : ''}${tag.label}` : null
          }),
          offset: usePlayer.getState().offset,
          startAt: clipStart,
          endAt: clipEnd > clipStart ? clipEnd : duration,
          codec,
          withAudio,
        },
        setProgress,
        ctl.signal,
      )
      downloadBlob(blob, `${song.title.replace(/[\\/:*?"<>|]/g, '_')}-韵脚检查.webm`)
      flash('视频已导出到下载目录')
    } catch (e: any) {
      flash(e?.message || '导出失败')
      setProgress(null)
    } finally {
      abortRef.current = null
    }
  }

  // U4：导出预览。用导出真实走的 drawFrame 画一帧，
  // 用户调背景 / 换画布尺寸 / 改裁剪点时能当场看到成片。
  const previewRef = useRef<HTMLCanvasElement>(null)
  const [previewCover, setPreviewCover] = useState<HTMLImageElement | null>(null)
  // 取裁剪段开头往后 0.8 秒：稳定（不受播放位置抖动影响），又能看到第一句歌词
  const previewAt = Math.min(Math.max(0, clipStart + 0.8), Math.max(0, duration - 0.1))

  useEffect(() => {
    let alive = true
    if (!song.cover) {
      setPreviewCover(null)
      return
    }
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => alive && setPreviewCover(img)
    img.onerror = () => alive && setPreviewCover(null)
    img.src = song.cover
    return () => {
      alive = false
    }
  }, [song.cover])

  useEffect(() => {
    if (tab !== 'export') return
    const cv = previewRef.current
    if (!cv) return
    const ctx = cv.getContext('2d', { alpha: false })
    if (!ctx) return
    // 合并同一帧内的多次改动，避免滑杆拖动时连续重绘
    const raf = requestAnimationFrame(() => {
      try {
        drawFrame(
          ctx,
          {
            song,
            preset,
            marks,
            tags: song.lines.map((_, i) => {
              const tag = scheme?.tags[i]
              return tag ? `${tag.mod ? tag.mod + ' ' : ''}${tag.label}` : null
            }),
            offset: usePlayer.getState().offset,
          },
          previewAt,
          previewCover,
        )
      } catch {
        /* 预览失败不影响导出本身 */
      }
    })
    return () => cancelAnimationFrame(raf)
  }, [tab, preset, song, marks, scheme, previewAt, previewCover])

  const doStill = async () => {
    if (stillBusy) return
    setStillBusy(true)
    try {
      const blob = await renderStill(
        {
          song,
          preset,
          marks,
          tags: song.lines.map((_, i) => {
            const tag = scheme?.tags[i]
            return tag ? `${tag.mod ? tag.mod + ' ' : ''}${tag.label}` : null
          }),
          offset: usePlayer.getState().offset,
        },
        usePlayer.getState().time,
        stillScale,
      )
      const safe = song.title.replace(/[\\/:*?"<>|]/g, '_')
      downloadBlob(blob, `${safe}-韵脚检查@${stillScale}x.png`)
      flash('高清图片已导出到下载目录')
    } catch (e: any) {
      flash(e?.message || '图片导出失败')
    } finally {
      setStillBusy(false)
    }
  }

  const doFast = async () => {
    if (fastBusy) return
    setFastBusy(true)
    setFastProgress({ ratio: 0, message: '准备中…' })
    try {
      const out = await fastExport({
        opts: {
          song,
          preset,
          marks,
          tags: song.lines.map((_, i) => {
            const tag = scheme?.tags[i]
            return tag ? `${tag.mod ? tag.mod + ' ' : ''}${tag.label}` : null
          }),
          offset: usePlayer.getState().offset,
          startAt: clipStart,
          endAt: clipEnd > clipStart ? clipEnd : duration,
          withAudio,
        },
        fps: fastFps,
        codec: fastCodec,
        quality: fastQuality,
        subtitle: fastSubtitle,
        onProgress: (ratio, message) => setFastProgress({ ratio, message }),
      })
      flash(`已导出：${out.split(/[\\/]/).pop()}`)
    } catch (e: any) {
      flash(e?.message || '高速导出失败')
    } finally {
      setFastBusy(false)
      setFastProgress(null)
    }
  }

  const copyCode = async () => {
    const code = encodePreset(preset)
    setShareCode(code)
    try {
      await navigator.clipboard.writeText(code)
      flash('分享码已复制')
    } catch {
      flash('分享码已生成，请手动复制')
    }
  }

  const applyCode = () => {
    try {
      replace(decodePreset(shareCode))
      flash('预设已应用')
    } catch (e: any) {
      flash(e?.message || '分享码无效')
    }
  }

  const importFile = async (file?: File) => {
    if (!file) return
    try {
      const text = await file.text()
      replace(presetFromJson(text.trim().startsWith('{') ? JSON.parse(text) : text))
      flash('预设文件已导入')
    } catch (e: any) {
      flash(e?.message || '文件无法识别')
    }
  }

  const exportFile = () => {
    const blob = new Blob([JSON.stringify(presetToJson(preset), null, 2)], { type: 'application/json' })
    downloadBlob(blob, `${preset.name || '预设'}.json`)
  }

  const palette = colorEntries(preset.rhyme.palette)
  const TABS: { id: Tab; label: string }[] = [
    { id: 'look', label: '外观' },
    { id: 'preset', label: '预设' },
    { id: 'export', label: '导出' },
    { id: 'update', label: '更新' },
  ]

  return createPortal(
    <div
      ref={boxRef}
      className="set-pop glass"
      data-origin="right top"
      role="dialog"
      aria-label="编辑设置"
      style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden' }}
    >
      <nav className="set-tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            className="set-tab"
            data-on={tab === t.id}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
        <button className="set-close" onClick={onClose} aria-label="关闭">×</button>
      </nav>

      <div className="set-body">
        {tab === 'look' && (
          <>
            <Group title="背景">
              <Row label="类型">
                <select className="set-select" value={preset.bg.mode} onChange={(e) => setPath('bg.mode', e.target.value)}>
                  <option value="cover">封面柔光（用这张封面）</option>
                  <option value="video">视频 / 壁纸</option>
                  <option value="flow">流体（封面取色）</option>
                  <option value="aurora">极光（封面取色）</option>
                  <option value="black">纯黑</option>
                  <option value="solid">纯色</option>
                  <option value="gradient">渐变</option>
                  <option value="random">随机取色</option>
                </select>
              </Row>
              {preset.bg.mode === 'video' && (
                <>
                  <Row label="视频">
                    <button className="set-mini" onClick={() => vidRef.current?.click()}>
                      {bgVideoName ? '换一个' : '选择文件'}
                    </button>
                  </Row>
                  <input
                    ref={vidRef}
                    type="file"
                    accept="video/*"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (f) useBgVideo.getState().set(URL.createObjectURL(f), f.name)
                    }}
                  />
                  <div className="set-hint">
                    {bgVideoName
                      ? `当前：${bgVideoName}。视频不进预设（预设要能分享），换电脑需要重选；高速导出会逐帧使用它。`
                      : '选一段循环视频当背景（mp4/webm）。视频不入预设，只是在当前会话里用；高速导出会逐帧使用它。'}
                  </div>
                </>
              )}
              {usesCover && (
                <div className="cover-swatch">
                  {song.cover && <img className="cover-swatch__art" src={song.cover} alt="" />}
                  <span className="cover-swatch__label">
                    {coverFallback ? '无彩色 · 用灰调' : '这张封面采到'}
                  </span>
                  {coverColors.length ? (
                    coverColors.map((c, i) => (
                      <i key={i} className="cover-swatch__dot" style={{ background: c }} title={c} />
                    ))
                  ) : (
                    <span className="cover-swatch__label">采样中…</span>
                  )}
                </div>
              )}
              {usesCover && (
                <>
                  <Row label="柔化">
                    <Slider value={preset.bg.blur} min={0} max={120} onChange={(v) => setPath('bg.blur', v)} suffix="px" />
                  </Row>
                  <Row label="封面显影">
                    <Slider value={preset.bg.reveal} min={0} max={1} step={0.02} onChange={(v) => setPath('bg.reveal', v)} />
                  </Row>
                  <div className="set-hint">
                    色相和构图都来自这张封面：柔化越小越像原图；显影再叠一层更清晰的原图，只负责把轮廓点出来。
                  </div>
                </>
              )}
              {wantsEffectBg && (
                <>
                  <Row label="流动速度">
                    <Slider value={preset.bg.effectSpeed} min={0.2} max={2} step={0.05} onChange={(v) => setPath('bg.effectSpeed', v)} />
                  </Row>
                  <Row label="色彩强度">
                    <Slider value={preset.bg.effectIntensity} min={0.4} max={1.4} step={0.05} onChange={(v) => setPath('bg.effectIntensity', v)} />
                  </Row>
                </>
              )}
              {preset.bg.mode === 'solid' && (
                <Row label="颜色">
                  <ColorInput value={preset.bg.color} onChange={(v) => setPath('bg.color', v)} />
                </Row>
              )}
              {(preset.bg.mode === 'gradient' || preset.bg.mode === 'random') &&
                preset.bg.colors.map((c, i) => (
                  <Row key={i} label={`配色 ${i + 1}`}>
                    <ColorInput
                      value={c}
                      onChange={(v) => {
                        const next = preset.bg.colors.slice()
                        next[i] = v
                        setPath('bg.colors', next)
                      }}
                    />
                  </Row>
                ))}
              <Row label="压暗">
                <Slider value={preset.bg.dim} min={0} max={1} step={0.02} onChange={(v) => setPath('bg.dim', v)} />
              </Row>
              <Row label="光晕">
                <input type="checkbox" checked={preset.bg.glow} onChange={(e) => setPath('bg.glow', e.target.checked)} />
              </Row>
              <Row label="电影镜头">
                <Slider value={preset.bg.camera} min={0} max={1} step={0.05} onChange={(v) => setPath('bg.camera', v)} />
              </Row>
              <Row label="星河流">
                <Slider value={preset.bg.particles} min={0} max={1} step={0.05} onChange={(v) => setPath('bg.particles', v)} />
              </Row>
              <Row label="节拍冲击">
                <Slider value={preset.bg.beat} min={0} max={1} step={0.05} onChange={(v) => setPath('bg.beat', v)} />
              </Row>
              <Row label="封面涟漪">
                <Slider value={preset.bg.ripple} min={0} max={1} step={0.05} onChange={(v) => setPath('bg.ripple', v)} />
              </Row>
              <Row label="封面背板">
                <Slider value={preset.bg.backplate} min={0} max={1} step={0.05} onChange={(v) => setPath('bg.backplate', v)} />
              </Row>
              <Row label="颗粒">
                <input type="checkbox" checked={preset.bg.grain} onChange={(e) => setPath('bg.grain', e.target.checked)} />
              </Row>
              <Row label="逐字点亮">
                <input type="checkbox" checked={preset.lyric.lit} onChange={(e) => setPath('lyric.lit', e.target.checked)} />
              </Row>
              <Row label="封面方图">
                <input type="checkbox" checked={preset.bg.showCover} onChange={(e) => setPath('bg.showCover', e.target.checked)} />
              </Row>
            </Group>

            <Group title="字体" open={false}>
              <Row label="字体">
                <select className="set-select" value={preset.font.family} onChange={(e) => setPath('font.family', e.target.value)}>
                  {FONT_PRESETS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                </select>
              </Row>
              <Row label="字重">
                <select className="set-select" value={preset.font.weight} onChange={(e) => setPath('font.weight', Number(e.target.value))}>
                  <option value={400}>常规</option>
                  <option value={500}>中等</option>
                  <option value={700}>粗体</option>
                  <option value={900}>特粗</option>
                </select>
              </Row>
              <Row label="字号">
                <Slider value={preset.font.size} min={20} max={72} onChange={(v) => setPath('font.size', v)} suffix="px" />
              </Row>
              <Row label="行距">
                <Slider value={preset.font.lineHeight} min={48} max={140} onChange={(v) => setPath('font.lineHeight', v)} suffix="px" />
              </Row>
              <Row label="字间距">
                <Slider value={preset.font.letterSpacing} min={-0.05} max={0.2} step={0.005} onChange={(v) => setPath('font.letterSpacing', v)} />
              </Row>
            </Group>

            <Group title="歌词">
              <Row label="样式">
                <select className="set-select" value={preset.lyric.style} onChange={(e) => setPath('lyric.style', e.target.value)}>
                  <option value="solid">实心</option>
                  <option value="outline">描边</option>
                  <option value="neon">霓虹</option>
                  <option value="shadow">投影</option>
                </select>
              </Row>
              <Row label="对齐">
                <select className="set-select" value={preset.lyric.align} onChange={(e) => setPath('lyric.align', e.target.value)}>
                  <option value="left">左</option>
                  <option value="center">中</option>
                  <option value="right">右</option>
                </select>
              </Row>
              <Row label="当前行">
                <ColorInput value={preset.lyric.nowColor} onChange={(v) => setPath('lyric.nowColor', v)} />
              </Row>
              <Row label="过去行">
                <ColorInput value={preset.lyric.pastColor} onChange={(v) => setPath('lyric.pastColor', v)} />
              </Row>
              <Row label="未来行">
                <ColorInput value={preset.lyric.futureColor} onChange={(v) => setPath('lyric.futureColor', v)} />
              </Row>
              <Row label="放大">
                <Slider value={preset.lyric.activeScale} min={1} max={1.3} step={0.005} onChange={(v) => setPath('lyric.activeScale', v)} />
              </Row>
              <Row label="光晕">
                <Slider value={preset.lyric.activeGlow} min={0} max={90} onChange={(v) => setPath('lyric.activeGlow', v)} suffix="px" />
              </Row>
              <Row label="其他行">
                <Slider value={preset.lyric.dimOpacity} min={0.1} max={1} step={0.02} onChange={(v) => setPath('lyric.dimOpacity', v)} />
              </Row>
              <Row label="上下淡出">
                <input type="checkbox" checked={preset.lyric.mask} onChange={(e) => setPath('lyric.mask', e.target.checked)} />
              </Row>
              <Row label="韵脚标签">
                <input type="checkbox" checked={preset.lyric.showTag} onChange={(e) => setPath('lyric.showTag', e.target.checked)} />
              </Row>
              <Row label="曲名水印">
                <input type="checkbox" checked={preset.lyric.showWatermark} onChange={(e) => setPath('lyric.showWatermark', e.target.checked)} />
              </Row>
            </Group>

            <Group title="韵色" open={false}>
              <div className="set-palette">
                {palette.map((c) => (
                  <Row key={c.key} label={c.label}>
                    <ColorInput value={c.value} onChange={(v) => setPath(`rhyme.palette.${c.key}`, v)} />
                  </Row>
                ))}
              </div>
              <Row label="押韵字光晕">
                <Slider value={preset.rhyme.glow} min={0} max={40} onChange={(v) => setPath('rhyme.glow', v)} suffix="px" />
              </Row>
              <Row label="斜韵虚线">
                <input type="checkbox" checked={preset.rhyme.nearUnderline} onChange={(e) => setPath('rhyme.nearUnderline', e.target.checked)} />
              </Row>
              <Row label="点亮动画">
                <input type="checkbox" checked={preset.rhyme.pop} onChange={(e) => setPath('rhyme.pop', e.target.checked)} />
              </Row>
            </Group>
          </>
        )}

        {tab === 'preset' && (
          <>
            <Row label="名称">
              <input className="set-text" value={preset.name} onChange={(e) => setPath('name', e.target.value)} />
            </Row>
            <div className="set-sub">内置样式</div>
            <div className="set-presets">
              {builtinPresets().map((p, i) => (
                <button key={i} className="set-preset" onClick={() => replace(p)}>
                  <span
                    className="set-preset__dot"
                    style={{
                      background: p.bg.mode === 'black'
                        ? '#000'
                        : `linear-gradient(135deg, ${p.bg.colors[0] || '#333'}, ${p.bg.colors[1] || p.bg.colors[0] || '#666'})`,
                    }}
                  />
                  {p.name}
                </button>
              ))}
            </div>

            <div className="set-sub">
              我的预设
              <button className="set-link" onClick={() => saveSlot()}>＋ 保存当前</button>
            </div>
            {slots.length === 0 && <div className="set-empty">还没有保存的预设</div>}
            {slots.map((p, i) => (
              <div key={i} className="set-slot">
                <button onClick={() => applySlot(i)}>{p.name || `预设 ${i + 1}`}</button>
                <button className="set-slot__x" onClick={() => removeSlot(i)} aria-label="删除">×</button>
              </div>
            ))}

            <div className="set-sub">分享码</div>
            <input
              className="set-text set-text--wide"
              placeholder="粘贴 RL1. 开头的分享码"
              value={shareCode}
              onChange={(e) => setShareCode(e.target.value)}
            />
            <div className="set-actions">
              <button onClick={copyCode}>复制当前</button>
              <button onClick={applyCode}>应用</button>
              <button onClick={exportFile}>导出 JSON</button>
              <button onClick={() => fileRef.current?.click()}>导入 JSON</button>
              <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => importFile(e.target.files?.[0])} />
            </div>
            <button className="set-reset" onClick={reset}>恢复默认样式</button>
          </>
        )}

        {tab === 'export' && (
          <>
            <div className="set-meta">
              {preset.stage.width}×{preset.stage.height} · MP4 / WebM
            </div>

            {/* U4：导出预览 —— 用的是导出真正走的 drawFrame，
                调节背景/字体/裁剪点时能当场看到成片长什么样 */}
            <div className="set-preview">
              <canvas
                ref={previewRef}
                width={preset.stage.width}
                height={preset.stage.height}
                aria-label="导出画面预览"
              />
              <span className="set-preview__tag">{previewAt.toFixed(1)}s</span>
            </div>

            <Row label="起点秒">
              <input className="set-num" type="number" min={0} max={duration} step={0.5} value={clipStart} onChange={(e) => setClipStart(Number(e.target.value))} />
            </Row>
            <Row label="终点秒">
              <input className="set-num" type="number" min={0} max={duration} step={0.5} value={clipEnd} onChange={(e) => setClipEnd(Number(e.target.value))} />
            </Row>
            <Row label="画布">
              <select
                className="set-select"
                value={`${preset.stage.width}x${preset.stage.height}`}
                onChange={(e) => {
                  const [w, h] = e.target.value.split('x').map(Number)
                  setPath('stage.width', w)
                  setPath('stage.height', h)
                }}
              >
                <option value="1280x720">1280 × 720</option>
                <option value="1920x1080">1920 × 1080</option>
                <option value="1080x1080">1080 × 1080</option>
                <option value="1080x1920">1080 × 1920（竖屏）</option>
              </select>
            </Row>
            <Row label="录入音频">
              <input type="checkbox" checked={withAudio} onChange={(e) => setWithAudio(e.target.checked)} />
            </Row>

            <div className="fx">
              <div className="fx__head">
                <span className="fx__badge">快速</span>
                <span>离屏渲染 + 本地编码，导出不再等实时时长</span>
              </div>
              <Row label="编码">
                <select className="set-select" value={fastCodec} onChange={(e) => setFastCodec(e.target.value as FastCodec)}>
                  <option value="software">x264 通用</option>
                  <option value="hardware" disabled={!fastCap?.nvenc}>
                    NVIDIA 硬件加速{fastCap?.nvenc ? '' : '（不可用）'}
                  </option>
                </select>
              </Row>
              <Row label="质量">
                <select className="set-select" value={fastQuality} onChange={(e) => setFastQuality(e.target.value as FastQuality)}>
                  <option value="fast">快速</option>
                  <option value="balanced">均衡</option>
                  <option value="quality">高清</option>
                </select>
              </Row>
              <Row label="帧率">
                <select className="set-select" value={fastFps} onChange={(e) => setFastFps(Number(e.target.value))}>
                  <option value={24}>24 fps</option>
                  <option value={30}>30 fps</option>
                  <option value={60}>60 fps</option>
                </select>
              </Row>
              <Row label="字幕轨">
                <input type="checkbox" checked={fastSubtitle} onChange={(e) => setFastSubtitle(e.target.checked)} />
              </Row>
              <button className="set-export" onClick={doFast} disabled={fastBusy || fastCap === null}>
                {fastBusy ? fastProgress?.message || '导出中…' : fastCap === null ? '仅桌面版可用' : '快速导出 MP4'}
              </button>
              {fastProgress && (
                <div
                  className="set-progress"
                  data-phase={fastProgress.ratio < 0.6 ? 'render' : 'encode'}
                  title={fastProgress.ratio < 0.6 ? '离屏渲染' : 'ffmpeg 编码'}
                >
                  <span style={{ width: `${Math.round(fastProgress.ratio * 100)}%` }} />
                </div>
              )}
              <div className="fx__note">
                {fastCap?.available
                  ? `ffmpeg 已就绪 · ${fastCap.nvenc ? '支持硬件加速' : '软件编码'}`
                  : '未检测到 ffmpeg，请检查安装包'}
              </div>
            </div>

            <Group title="兼容模式（浏览器实时录制）" open={false}>
              <Row label="编码">
                <select className="set-select" value={codec} onChange={(e) => setCodec(e.target.value as typeof codec)}>
                  <option value="fast">快速（VP8）</option>
                  <option value="balanced">均衡（VP9）</option>
                  <option value="quality">高清（VP9 高码率）</option>
                </select>
              </Row>
              <button className="set-export set-export--still" onClick={doExport} disabled={progress?.phase === 'recording'}>
                {progress?.phase === 'recording' ? progress.message : '录制 WebM'}
              </button>
              {progress && (
                <div className="set-progress"><span style={{ width: `${Math.round(progress.ratio * 100)}%` }} /></div>
              )}
              {progress?.phase === 'recording' && (
                <button className="set-link set-link--center" onClick={() => abortRef.current?.abort()}>取消录制</button>
              )}
            </Group>

            <div className="set-sub">高清图片</div>
            <Row label="倍率">
              <select className="set-select" value={stillScale} onChange={(e) => setStillScale(Number(e.target.value))}>
                <option value={2}>2× · {preset.stage.width * 2}×{preset.stage.height * 2}</option>
                <option value={3}>3× · {preset.stage.width * 3}×{preset.stage.height * 3}</option>
                <option value={4}>4× · {preset.stage.width * 4}×{preset.stage.height * 4}</option>
              </select>
            </Row>
            <button className="set-export set-export--still" onClick={doStill} disabled={stillBusy}>
              {stillBusy ? '正在生成…' : '导出当前帧 PNG'}
            </button>
            <div className="set-hint">染色、字体、背景与当前画面一致。快速导出为离屏渲染，耗时取决于渲染与编码速度。</div>
          </>
        )}

        {tab === 'update' && <UpdatePanel />}
      </div>

      {notice && <div className="set-notice">{notice}</div>}
    </div>,
    document.body,
  )
}
