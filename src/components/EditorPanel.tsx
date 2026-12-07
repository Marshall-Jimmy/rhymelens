/**
 * 顶栏「编辑」小弹层：只负责定位、页签、关闭与跨页共享的预设动作。
 * 四个页签的实现分别在 ./editor/，导出任务状态集中在 useExportJob。
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Song } from '../core/lyrics/types'
import type { SchemeAnalysis } from '../core/rhyme/scheme'
import { COLOR_LABELS, colorEntries } from '../core/preset/types'
import {
  decodePreset,
  encodePreset,
  presetFromJson,
  presetToJson,
} from '../core/preset/codec'
import { coverPalette, coverSource } from '../core/bg/palette'
import { useBgVideo } from '../state/bgvideo'
import { downloadBlob } from '../core/export/video'
import { usePreset } from '../state/preset'
import { usePlayer } from '../state/player'
import AppearancePanel from './editor/AppearancePanel'
import PresetPanel from './editor/PresetPanel'
import ExportPanel from './editor/ExportPanel'
import UpdatePanel from './editor/UpdatePanel'

type Tab = 'look' | 'preset' | 'export' | 'update'
const TABS: { id: Tab; label: string }[] = [
  { id: 'look', label: '外观' },
  { id: 'preset', label: '预设' },
  { id: 'export', label: '导出' },
  { id: 'update', label: '更新' },
]

export default function EditorPanel({
  song, scheme, anchor, onClose,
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
  const boxRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const vidRef = useRef<HTMLInputElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)

  const duration = usePlayer((s) => s.duration) || song.duration
  const palette = useMemo(
    () => colorEntries(preset.rhyme.palette).map((c) => ({
      key: c.key,
      label: COLOR_LABELS?.[c.key as keyof typeof COLOR_LABELS] || c.label,
      value: c.value,
    })),
    [preset.rhyme.palette],
  )

  const [coverColors, setCoverColors] = useState<string[]>([])
  const [coverFallback, setCoverFallback] = useState(false)
  const bgVideoName = useBgVideo((s) => s.name)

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
    return () => { alive = false }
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
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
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
          <button key={t.id} className="set-tab" data-on={tab === t.id} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
        <button className="set-close" onClick={onClose} aria-label="关闭">×</button>
      </nav>

      <div className="set-body">
        {tab === 'look' && (
          <AppearancePanel
            preset={preset}
            setPath={setPath}
            song={song}
            coverColors={coverColors}
            coverFallback={coverFallback}
            vidRef={vidRef}
            bgVideoName={bgVideoName}
            palette={palette}
          />
        )}
        {tab === 'preset' && (
          <PresetPanel
            preset={preset}
            setPath={setPath}
            replace={replace}
            slots={slots}
            saveSlot={saveSlot}
            applySlot={applySlot}
            removeSlot={removeSlot}
            reset={reset}
            shareCode={shareCode}
            setShareCode={setShareCode}
            copyCode={copyCode}
            applyCode={applyCode}
            exportFile={exportFile}
            importFile={importFile}
            fileRef={fileRef}
          />
        )}
        {tab === 'export' && (
          <ExportPanel song={song} scheme={scheme} duration={duration} flash={flash} />
        )}
        {tab === 'update' && <UpdatePanel />}
      </div>

      {notice && <div className="set-notice">{notice}</div>}
    </div>,
    document.body,
  )
}
