import { useEffect, useRef, useState } from 'react'
import type { SchemeAnalysis, SchemeStats } from '../core/rhyme/scheme'

type Item = { k: keyof SchemeStats; label: string }

/**
 * 统计分组严格按「说唱口径」：
 *   句尾 / 结构 / 全曲  → 韵脚，计入押韵数
 *   音韵               → 双声、叠韵这类诗词术语，不计入押韵，只作参考
 * 顶真、复沓属修辞格，已不作为押韵指标出现。
 */
const GROUPS: { title: string; hint?: string; items: Item[] }[] = [
  {
    title: '句尾',
    items: [
      { k: 'single', label: '单押' },
      { k: 'double', label: '双押' },
      { k: 'triple', label: '三押' },
      { k: 'quad', label: '四押' },
      { k: 'penta', label: '五押' },
      { k: 'hexa', label: '六押' },
    ],
  },
  {
    title: '结构',
    items: [
      { k: 'gap', label: '隔句' },
      { k: 'jump', label: '跳押' },
      { k: 'inner', label: '句中' },
      { k: 'maxChain', label: '连押' },
      { k: 'repeat', label: '重复句' },
    ],
  },
  {
    title: '全曲',
    items: [
      { k: 'rhymed', label: '押韵行' },
      { k: 'modulation', label: '换韵' },
      { k: 'slant', label: '斜韵' },
      { k: 'toneOff', label: '变调' },
    ],
  },
]

const POETIC: Item[] = [
  { k: 'head', label: '句首同声' },
  { k: 'redup', label: '叠韵' },
]

const EN_ITEMS: Item[] = [
  { k: 'assonance', label: '元音韵' },
  { k: 'consonance', label: '辅音韵' },
  { k: 'vowelChain', label: '链长' },
  { k: 'compound', label: '复合' },
]

export default function RhymeStats({ scheme }: { scheme: SchemeAnalysis | null }) {
  const [open, setOpen] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const hasEn = !!scheme && (scheme.stats.assonance > 0 || scheme.stats.consonance > 0)

  return (
    <div className="rhyme" ref={boxRef}>
      <button
        className="rhyme__btn"
        data-active={open}
        onClick={() => setOpen((v) => !v)}
        title="押韵结构"
      >
        韵
      </button>

      {open && (
        <div className="rhyme__pop glass">
          <div className="rhyme__head">
            <span>押韵结构</span>
            <em>{scheme ? scheme.patterns.join(' / ') || '自由韵式' : '分析中'}</em>
          </div>

          {scheme ? (
            <>
              <div className="rhyme__scheme" title="每行句尾的韵脚编号，相同字母即同韵">
                {scheme.scheme.slice(0, 28) || '—'}
              </div>

              {GROUPS.map((g) => (
                <div className="rhyme__row" key={g.title}>
                  <span className="rhyme__row-k">{g.title}</span>
                  <div className="rhyme__vals">
                    {g.items.map((it) => (
                      <span className="rv" data-zero={scheme.stats[it.k] === 0} key={it.k}>
                        <b>
                          {scheme.stats[it.k]}
                          {it.k === 'rhymed' && <i>/{scheme.stats.lines}</i>}
                        </b>
                        {it.label}
                      </span>
                    ))}
                  </div>
                </div>
              ))}

              <div className="rhyme__row" data-dim="true">
                <span className="rhyme__row-k">音韵</span>
                <div className="rhyme__vals">
                  {POETIC.map((it) => (
                    <span className="rv" data-zero={scheme.stats[it.k] === 0} key={it.k}>
                      <b>{scheme.stats[it.k]}</b>
                      {it.label}
                    </span>
                  ))}
                </div>
              </div>

              {hasEn && (
                <div className="rhyme__row">
                  <span className="rhyme__row-k">英文</span>
                  <div className="rhyme__vals">
                    {EN_ITEMS.map((it) => (
                      <span className="rv" data-zero={scheme.stats[it.k] === 0} key={it.k}>
                        <b>{scheme.stats[it.k]}</b>
                        {it.label}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="rhyme__tip">
                数字是押韵音节数（双押＝句尾两字同韵）。隔句＝隔行回押；跳押＝跨行或错位；
                句中＝句内自押；斜韵＝只有韵族相同（虚线标记）；变调＝韵脚声调故意不同。
                「音韵」组是诗词格律里的说法，不是韵脚，单独看。
              </div>
            </>
          ) : (
            <div className="rhyme__empty">正在分析音节…</div>
          )}
        </div>
      )}
    </div>
  )
}
