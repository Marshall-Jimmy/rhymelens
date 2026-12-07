import { useEffect, useState } from 'react'
import { hideMiniWindow } from '../core/mini/bridge'

const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

export default function WindowControls() {
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  if (!inTauri || !mounted) return null

  const call = async (fn: 'minimize' | 'toggleMaximize' | 'close') => {
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    const w = getCurrentWindow()
    if (fn === 'minimize') await w.minimize()
    else if (fn === 'toggleMaximize') await w.toggleMaximize()
    else {
      // 主窗关掉后 mini 会变成没有数据源的孤儿窗口，先一起收掉。
      await hideMiniWindow()
      await w.close()
    }
  }

  return (
    <div className="winctl">
      <button onClick={() => call('minimize')} aria-label="最小化">
        <svg width="10" height="10" viewBox="0 0 10 10">
          <path d="M2 5h6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      </button>
      <button onClick={() => call('toggleMaximize')} aria-label="最大化">
        <svg width="10" height="10" viewBox="0 0 10 10">
          <rect x="2.2" y="2.2" width="5.6" height="5.6" rx="1" stroke="currentColor" strokeWidth="1.1" fill="none" />
        </svg>
      </button>
      <button onClick={() => call('close')} aria-label="关闭" className="winctl__close">
        <svg width="10" height="10" viewBox="0 0 10 10">
          <path d="M2.6 2.6l4.8 4.8M7.4 2.6L2.6 7.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  )
}
