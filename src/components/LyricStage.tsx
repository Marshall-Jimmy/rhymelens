import { memo, useCallback, useEffect, useMemo, useRef } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import gsap from 'gsap'
import type { Mark, RhymeColor, Song } from '../core/lyrics/types'
import type { LineTag, SchemeAnalysis } from '../core/rhyme/scheme'
import { composeMarks } from '../core/export/compose'
import { usePlayer } from '../state/player'
import { seekTo } from '../state/wave'
import { estimateCharTimes, litCountAt } from '../core/lyrics/timing'
import { usePreset } from '../state/preset'
import { eraseChar, paintChar, useAnnotations } from '../state/annotations'
import MarkToolbar from './MarkToolbar'
import StageFx from './StageFx'

const staticMode = () =>
  typeof location !== 'undefined' && location.search.includes('static')

/** 二分找当前行。zustand selector 用它把 20Hz 的 time 更新压成「只在换句时变」的 idx */
function lineIndexAt(times: number[], t: number): number {
  if (!times.length) return 0
  let lo = 0
  let hi = times.length - 1
  let hit = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (times[mid] <= t) {
      hit = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return t < times[0] ? 0 : hit
}

function LineText({
  text,
  marks,
  editMode,
  split,
}: {
  text: string
  marks: Mark[]
  editMode: boolean
  /** 当前行才拆成逐字：整行一起淡入太"平"，但全曲都拆 span 又太贵 */
  split: boolean
}) {
  const colorAt = useMemo(() => {
    const m = new Map<number, { c: RhymeColor; near?: boolean }>()
    for (const mk of marks) {
      const n = mk.len || 1
      for (let i = 0; i < n; i++) m.set(mk.at + i, { c: mk.color, near: mk.near })
    }
    return m
  }, [marks])

  if (marks.length === 0 && !editMode && !split) return <>{text}</>

  return (
    <>
      {[...text].map((ch, i) => {
        const hit = colorAt.get(i)
        return (
          <span key={i} className="ch" data-char={i}>
            <span
              className={hit ? 'rh' : undefined}
              data-c={hit?.c}
              data-near={hit?.near ? 'true' : undefined}
            >
              {ch}
            </span>
          </span>
        )
      })}
    </>
  )
}

type RowProps = {
  index: number
  text: string
  marks: Mark[]
  tag: LineTag | null
  state: 'past' | 'now' | 'future'
  onSeek: (t: number) => void
  t: number
  editMode: boolean
  lineHeight: number
  /** 与当前行的距离（0=当前行），用于焦点景深 */
  distance: number
}

/** 单行歌词。memo 是关键：时间轴每 50ms 推一次，不 memo 会一秒重排上千个 span。 */
const Row = memo(
  function Row({ index, text, marks, tag, state, onSeek, t, editMode, lineHeight, distance }: RowProps) {
    // 焦点景深：离当前行越远，越小越淡，超过 6 行不再继续（省得整屏都在缩）
  // 不做模糊：文字糊了反而难读，缩放+透明度已经够表达距离
    const d = Math.min(6, Math.abs(distance))
    const focus = {
      ['--line-scale' as string]: (1 - d * 0.009).toFixed(4),
      ['--line-dim' as string]: (1 - d * 0.055).toFixed(3),
      // 3D 分层：离当前行越远越往后退，配合 .lyric-stage__inner 的 perspective
      // 才有「歌词排在一个空间里」的感觉。超过 6 行早就被遮罩盖掉了，不再加 z。
      ['--line-z' as string]: `${-(d * 34)}px`,
    }
    return (
      <div
        className="lyric-line"
        data-line={index}
        data-state={state}
        style={{ ['--line-h' as string]: `${lineHeight}px`, ...focus }}
        onClick={() => !editMode && onSeek(t)}
        role="button"
        tabIndex={-1}
      >
        <span className="lyric-line__text">
          <LineText text={text} marks={marks} editMode={editMode} split={state === 'now'} />
        </span>
        {tag && (
          <span
            className="lyric-line__tag"
            data-near={tag.near ? 'true' : undefined}
            style={{ color: `var(--c-${tag.color})` }}
          >
            {tag.mod && <em>{tag.mod}</em>}
            {tag.label}
          </span>
        )}
      </div>
    )
  },
  (a, b) =>
    a.text === b.text &&
    a.marks === b.marks &&
    a.tag === b.tag &&
    a.state === b.state &&
    a.t === b.t &&
    a.editMode === b.editMode &&
    a.lineHeight === b.lineHeight &&
    a.distance === b.distance,
)

export default function LyricStage({ song, scheme }: { song: Song; scheme: SchemeAnalysis | null }) {
  // 内置样例自带人工标注时不需要引擎，导入曲目才要等分析结果
  const needsEngine = useMemo(() => !song.lines.some((l) => l.marks?.length), [song])
  // 只订阅派生出的行号：time 每 50ms 变一次，但 idx 平均几秒才变一次
  const times = useMemo(() => song.lines.map((l) => l.t), [song])
  const idx = usePlayer((s) => lineIndexAt(times, s.time - s.offset + 0.04))
  const trackRef = useRef<HTMLDivElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const lastIdx = useRef(-1)
  const preset = usePreset((s) => s.preset)
  const editMode = usePreset((s) => s.editMode)
  const setEditMode = usePreset((s) => s.setEditMode)
  const overrides = useAnnotations((s) => s.overrides)
  const brush = useAnnotations((s) => s.brush)
  const brushNear = useAnnotations((s) => s.brushNear)
  const eraser = useAnnotations((s) => s.eraser)
  const setLineMarks = useAnnotations((s) => s.setLineMarks)
  const selectLine = useAnnotations((s) => s.selectLine)
  const selectedLine = useAnnotations((s) => s.selectedLine)

  const lineMarks = useMemo(
    () => composeMarks(song, scheme, overrides),
    [song, scheme, overrides],
  )

  const lineHeight = preset.font.lineHeight

  const onSeek = useCallback((t: number) => {
    const at = t + usePlayer.getState().offset + 0.02
    if (!seekTo(at)) usePlayer.setState({ time: at })
  }, [])

  // 标注：在歌词上直接点字 / 拖过连续的字。同色再点一次即取消。
  const painting = useRef(false)
  const touched = useRef(new Set<string>())

  const applyPaint = useCallback(
    (line: number, char: number) => {
      if (line < 0 || char < 0) return
      const key = `${line}:${char}`
      if (painting.current) {
        if (touched.current.has(key)) return
        touched.current.add(key)
      }
      selectLine(line)
      const cur = lineMarks[line] || []
      const hit = cur.find((m) => char >= m.at && char < m.at + m.len)
      const same = hit && hit.color === brush && !!hit.near === brushNear
      const next = eraser || same ? eraseChar(cur, char) : paintChar(cur, char, brush, brushNear)
      setLineMarks(song.id, line, next)
    },
    [lineMarks, eraser, brush, brushNear, song.id, setLineMarks, selectLine],
  )

  const hitChar = (e: ReactPointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement
    const ch = target.closest<HTMLElement>('[data-char]')
    const row = target.closest<HTMLElement>('[data-line]')
    if (!ch || !row) return null
    return { line: Number(row.dataset.line), char: Number(ch.dataset.char) }
  }

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!editMode || e.button !== 0) return
    const hit = hitChar(e)
    if (!hit) return
    e.preventDefault()
    painting.current = true
    touched.current.clear()
    applyPaint(hit.line, hit.char)
  }

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!editMode || !painting.current || e.buttons !== 1) return
    const hit = hitChar(e)
    if (hit) applyPaint(hit.line, hit.char)
  }

  useEffect(() => {
    const stop = () => {
      painting.current = false
      touched.current.clear()
    }
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => {
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
  }, [])

  // 滚动跟随：quickTo 复用同一个 tween，避免每次换句都新建实例
  const yToRef = useRef<{ fn: ReturnType<typeof gsap.quickTo>; dur: number } | null>(null)
  // 上一次的行号，用来判断是「正常换句」还是「拖动/点击大跨度跳转」
  const lastIdxRef = useRef(0)
  // 曲目变了要重新绑定目标元素
  useEffect(() => {
    yToRef.current?.fn.tween.kill()
    yToRef.current = null
    lastIdxRef.current = 0
  }, [song.id])
  useEffect(() => {
    const el = trackRef.current
    const wrap = wrapRef.current
    if (!el || !wrap) return
    const y = wrap.clientHeight * 0.38 - idx * lineHeight - lineHeight / 2
    if (staticMode()) {
      gsap.set(el, { y })
      return
    }
    // 跳跃超过 3 行（点歌词/拖波形）时用短时长，跟随更跟手；
    // 正常换句用长一点，滚动更从容。
    const jump = Math.abs(idx - lastIdxRef.current) > 3
    lastIdxRef.current = idx
    const dur = jump ? 0.26 : 0.7
    if (!yToRef.current || yToRef.current.dur !== dur) {
      yToRef.current?.fn.tween.kill()
      yToRef.current = {
        fn: gsap.quickTo(el, 'y', { duration: dur, ease: jump ? 'power2.out' : 'power3.out' }),
        dur,
      }
    }
    yToRef.current.fn(y)
  }, [idx, song.id, lineHeight])
  useEffect(() => () => { yToRef.current?.fn.tween.kill() }, [])

  // 窗口尺寸变化后重新对齐。
  // ⚠️ 这里必须用当前 idx，不能用 lastIdx：lastIdx 在换曲时被置成 -1 当哨兵，
  // ResizeObserver 在挂载时立刻会跑一次，拿 -1 算出来的 y 会整体偏下约 1.5 行，
  // 结果就是「当前行不在 38% 的位置、上面一大片空白」。
  const idxRef = useRef(idx)
  idxRef.current = idx
  useEffect(() => {
    const wrap = wrapRef.current
    const el = trackRef.current
    if (!wrap || !el) return
    const ro = new ResizeObserver(() => {
      const y = wrap.clientHeight * 0.38 - idxRef.current * lineHeight - lineHeight / 2
      gsap.set(el, { y })
    })
    ro.observe(wrap)
    return () => ro.disconnect()
  }, [lineHeight])

  // 新句进场：逐字浮现，押韵字延迟点亮
  useEffect(() => {
    const track = trackRef.current
    if (!track || staticMode()) return
    const line = track.children[idx] as HTMLElement | undefined
    if (!line) return

    const prev = lastIdx.current
    lastIdx.current = idx
    if (prev === -1) return

    const jumped = Math.abs(idx - prev) > 1
    const chars = line.querySelectorAll<HTMLElement>('.ch')
    const rhs = line.querySelectorAll<HTMLElement>('.rh')

    if (chars.length && !jumped && preset.rhyme.pop) {
      gsap.fromTo(
        chars,
        { opacity: 0, y: 10 },
        { opacity: 1, y: 0, duration: 0.4, stagger: 0.014, ease: 'power2.out', overwrite: true },
      )
    }

    if (rhs.length && !jumped && preset.rhyme.pop) {
      const colors = Array.from(rhs).map((el) => getComputedStyle(el).color)
      gsap.fromTo(
        rhs,
        { color: 'rgba(240,244,252,0.85)' },
        {
          color: (i: number) => colors[i] ?? '#fff',
          duration: 0.45,
          delay: 0.16,
          stagger: 0.05,
          ease: 'power2.out',
          clearProps: 'color',
        },
      )
    }
  }, [idx, song.id, preset.rhyme.pop])

  // 逐字点亮：行级 LRC 没有逐字时间，按「发音单元」估算（见 core/lyrics/timing.ts）。
  // 只改 color / text-shadow，不和进场动画抢 opacity（那个是 GSAP 内联的）。
  useEffect(() => {
    if (staticMode() || !(preset.lyric.lit ?? true)) return
    const lineEl = trackRef.current?.children[idx] as HTMLElement | undefined
    if (!lineEl) return
    const chars = Array.from(lineEl.querySelectorAll<HTMLElement>('.ch'))
    if (chars.length < 2) return

    const line = song.lines[idx]
    const off = usePlayer.getState().offset
    const start = (line?.t ?? 0) + off
    const next = song.lines[idx + 1]?.t
    const end = (line?.end ?? next ?? start + 3) + off
    const times = estimateCharTimes(line?.text ?? '', start, end, line?.wordT)

    let raf = 0
    let lit = -1
    let head = -1
    const paint = (count: number) => {
      for (let i = 0; i < chars.length; i++) {
        chars[i].style.color = i < count ? '' : 'rgba(245,247,251,0.3)'
      }
      // 读头：刚唱过的那一个字带一点光，扫过去才像「正在唱」
      if (head >= 0 && head < chars.length) {
        chars[head].style.textShadow = ''
      }
      head = count - 1
      if (head >= 0) {
        chars[head].style.textShadow = '0 0 16px rgba(255,255,255,0.4)'
      }
    }
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const count = litCountAt(times, usePlayer.getState().time)
      if (count !== lit) {
        lit = count
        paint(count)
      }
    }
    tick()
    return () => {
      cancelAnimationFrame(raf)
      for (const c of chars) {
        c.style.color = ''
        c.style.textShadow = ''
      }
    }
  }, [idx, song.id, preset.lyric.lit])

  useEffect(() => {
    lastIdx.current = -1
  }, [song.id])

  useEffect(() => {
    const el = trackRef.current
    if (!el || staticMode()) return
    gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.5, ease: 'power2.out' })
  }, [song.id])

  const rows = song.lines.map((l, i) => (
    <Row
      key={l.id}
      index={i}
      text={l.text}
      marks={lineMarks[i]}
      tag={scheme?.tags[i] ?? null}
      state={i === idx ? 'now' : i < idx ? 'past' : 'future'}
      onSeek={onSeek}
      t={l.t}
      editMode={editMode}
      lineHeight={lineHeight}
      distance={i - idx}
    />
  ))

  return (
    <section
      className="lyric-stage glass"
      data-style={preset.lyric.style}
      data-align={preset.lyric.align}
      data-edit={editMode ? 'true' : undefined}
    >
      {preset.lyric.showWatermark && (
        <div className="stage-wm" aria-hidden>
          <span className="stage-wm__title">{song.title}</span>
          <span className="stage-wm__artist">{song.artist}</span>
        </div>
      )}
      {/* 方形封面：背景是这张图的柔化版，封面本人在场，
          两者摆在一起才一眼看得出「背景是从这张封面来的」 */}
      {preset.bg.mode === 'cover' && preset.bg.showCover && song.cover && (
        <div className="stage-art" aria-hidden>
          <img src={song.cover} alt="" draggable={false} />
        </div>
      )}
      <StageFx
        cover={song.cover}
        plate={preset.bg.backplate}
        ripple={preset.bg.ripple}
        colors={[preset.bg.colors[0], preset.bg.colors[1], preset.bg.colors[2]]}
        songId={song.id}
        anchor={{ x: 0.5, y: 0.42 }}
      />
      <div className="lyric-stage__inner" ref={wrapRef}>
        {song.lines.length === 0 ? (
          <div className="lyric-empty">
            <span>这首歌没有歌词</span>
            <span className="lyric-empty__sub">换个曲目，或导入带 LRC 的歌</span>
          </div>
        ) : !scheme && needsEngine ? (
          // 引擎分析中：先摆三行骨架，保持歌词区的体量感，避免布局跳动
          <div className="lyric-skeleton" aria-hidden>
            {[92, 74, 84].map((w, i) => (
              <span key={i} className="lyric-skeleton__bar" style={{ width: `${w}%` }} />
            ))}
            <span className="lyric-skeleton__hint">正在分析韵脚…</span>
          </div>
        ) : (
          <div
            className="lyric-track"
            ref={trackRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
          >
            {rows}
          </div>
        )}
      </div>
      {editMode && (
        <MarkToolbar
          song={song}
          line={selectedLine}
          onDone={() => setEditMode(false)}
        />
      )}
    </section>
  )
}
