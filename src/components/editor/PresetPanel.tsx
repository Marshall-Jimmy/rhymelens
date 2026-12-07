import type { RefObject } from 'react'
import type { Preset } from '../../core/preset/types'
import { builtinPresets } from '../../core/preset/defaults'
import { Row } from './controls'

export default function PresetPanel({
  preset, setPath, replace, slots, saveSlot, applySlot, removeSlot, reset,
  shareCode, setShareCode, copyCode, applyCode, exportFile, importFile, fileRef,
}: {
  preset: Preset
  setPath: (path: string, value: unknown) => void
  replace: (p: Preset) => void
  slots: Preset[]
  saveSlot: () => void
  applySlot: (i: number) => void
  removeSlot: (i: number) => void
  reset: () => void
  shareCode: string
  setShareCode: (v: string) => void
  copyCode: () => void
  applyCode: () => void
  exportFile: () => void
  importFile: (file?: File) => void
  fileRef: RefObject<HTMLInputElement>
}) {
  return (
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
  )
}
