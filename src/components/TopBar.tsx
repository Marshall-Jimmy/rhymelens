import { useRef } from 'react'
import type { Song } from '../core/lyrics/types'
import type { SchemeAnalysis } from '../core/rhyme/scheme'
import EditorPanel from './EditorPanel'
import { usePreset } from '../state/preset'
import WindowControls from './WindowControls'
import { inTauri, showMiniWindow } from '../core/mini/bridge'
import { useAuth } from '../state/auth'

/** 顶栏只放品牌与操作；当前曲目入口在底部播放条 */
export default function TopBar({
  song,
  scheme,
  onImport,
  onAccount,
}: {
  song: Song
  scheme: SchemeAnalysis | null
  onImport: () => void
  onAccount: () => void
}) {
  const panelOpen = usePreset((s) => s.panelOpen)
  const account = useAuth((s) => s.account)
  const loggedIn = useAuth((s) => s.loggedIn)
  const setPanelOpen = usePreset((s) => s.setPanelOpen)
  const editMode = usePreset((s) => s.editMode)
  const setEditMode = usePreset((s) => s.setEditMode)
  const editRef = useRef<HTMLButtonElement>(null)

  return (
    <header className="topbar glass" data-tauri-drag-region>
      <div className="brand">
        <span className="brand__mark">韵镜</span>
        <span className="brand__sub">Rhyme Lens</span>
      </div>

      <div className="topbar__actions">
        <button
          className="topbar__mark"
          data-on={editMode}
          onClick={() => {
            setPanelOpen(false)
            setEditMode(!editMode)
          }}
          title="在歌词上直接点字改韵脚颜色"
        >
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M11.2 2.4l2.4 2.4M3 13l.5-3 7.4-7.4a1.4 1.4 0 0 1 2 0l.5.5a1.4 1.4 0 0 1 0 2L6 12.5l-3 .5Z" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          标注
        </button>
        <button
          ref={editRef}
          className="topbar__edit"
          data-open={panelOpen}
          onClick={() => setPanelOpen(!panelOpen)}
          title="外观、预设与导出"
        >
          编辑
        </button>
        {inTauri && (
          <button className="topbar__mini" onClick={() => void showMiniWindow()} title="桌面歌词（悬浮小窗）">
            <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.5">
              <rect x="2" y="3.2" width="12" height="9.6" rx="1.8" />
              <path d="M3.6 9h4M3.6 11h6.8" strokeLinecap="round" />
            </svg>
            迷你窗
          </button>
        )}
        <button
          className="topbar__account"
          data-on={loggedIn}
          onClick={onAccount}
          title={loggedIn ? `网易云账号：${account?.nickname || ''}` : '扫码登录网易云'}
        >
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
            <circle cx="8" cy="5.4" r="2.7" />
            <path d="M2.8 14c.4-2.7 2.5-4.2 5.2-4.2s4.8 1.5 5.2 4.2" strokeLinecap="round" />
          </svg>
          {loggedIn ? (account?.nickname || '已登录') : '登录'}
        </button>
        <button className="topbar__import" onClick={onImport}>
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7">
            <path d="M8 2.5v8M4.5 7 8 10.5 11.5 7" strokeLinecap="round" />
            <path d="M3 12.5h10" strokeLinecap="round" />
          </svg>
          导入
        </button>
        <WindowControls />
      </div>

      {panelOpen && (
        <EditorPanel song={song} scheme={scheme} anchor={editRef.current} onClose={() => setPanelOpen(false)} />
      )}
    </header>
  )
}
