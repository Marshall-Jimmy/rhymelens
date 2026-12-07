/** 编辑器弹层共用的小控件，样式仍沿用 .set-* 令牌 */
import type { ReactNode } from 'react'

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="set-row">
      <span className="set-row__label">{label}</span>
      <span className="set-row__control">{children}</span>
    </label>
  )
}

export function Slider({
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
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="set-slider__val">{Number.isInteger(value) ? value : value.toFixed(2)}{suffix}</span>
    </span>
  )
}

export function ColorInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <span className="set-color">
      <input type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff'} onChange={(e) => onChange(e.target.value)} />
      <input className="set-color__text" value={value} onChange={(e) => onChange(e.target.value)} />
    </span>
  )
}

export function Group({ title, children, open = true }: { title: string; children: ReactNode; open?: boolean }) {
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
