import { useEffect, useMemo, useState } from 'react'
import { useRef } from 'react'
import { useModalFocus } from './ui/useModalFocus'
import { createPortal } from 'react-dom'
import { apiFetch } from '../core/import/apiBase'
import { useAuth, type NeAccount } from '../state/auth'

type MyList = { id: string; name: string; cover?: string; count: number; privacy: number }

export default function LoginDialog({
  onClose,
  onPickPlaylist,
}: {
  onClose: () => void
  /** 选中一个歌单后，把 id 交给导入弹窗去解析 */
  onPickPlaylist: (id: string) => void
}) {
  const account = useAuth((s) => s.account)
  const loggedIn = useAuth((s) => s.loggedIn)
  const checking = useAuth((s) => s.checking)
  const qr = useAuth((s) => s.qr)
  const qrStatus = useAuth((s) => s.qrStatus)
  const refresh = useAuth((s) => s.refresh)
  const startLogin = useAuth((s) => s.startLogin)
  const poll = useAuth((s) => s.poll)
  const logout = useAuth((s) => s.logout)
  const cancel = useAuth((s) => s.cancel)

  const [tab, setTab] = useState<'login' | 'playlists'>(loggedIn ? 'playlists' : 'login')
  const [lists, setLists] = useState<MyList[]>([])
  const [listErr, setListErr] = useState('')
  const [listLoading, setListLoading] = useState(false)

  // 进入时刷新登录态
  useEffect(() => {
    void refresh()
  }, [refresh])

  // 有二维码时轮询
  useEffect(() => {
    if (!qr) return
    const timer = window.setInterval(async () => {
      const r = await poll()
      if (r === 'done') setTab('playlists')
    }, 2000)
    return () => window.clearInterval(timer)
  }, [qr, poll])

  // 登录后自动切到歌单页并拉取
  useEffect(() => {
    if (!loggedIn || tab !== 'playlists') return
    let alive = true
    setListLoading(true)
    setListErr('')
    apiFetch(`/ne/login/playlists?uid=${encodeURIComponent(account?.userId || '')}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j) => {
        if (alive) setLists(j?.playlists || [])
      })
      .catch((e: any) => {
        if (alive) setListErr(e?.message || '拉取失败')
      })
      .finally(() => alive && setListLoading(false))
    return () => {
      alive = false
    }
  }, [loggedIn, tab, account?.userId])

  const boxRef = useRef<HTMLDivElement>(null)
  useModalFocus(boxRef, onClose)

  const vipLabel = useMemo(() => (account?.vipType ? '黑胶会员' : ''), [account])

  return createPortal(
    <div className="modal-mask" onClick={onClose}>
      <div ref={boxRef} className="modal glass login-modal" data-origin="center center" role="dialog" aria-modal="true" aria-label="网易云账号" onClick={(e) => e.stopPropagation()} tabIndex={-1}>
        <div className="modal__head">
          <div>
            <div className="modal__title">网易云账号</div>
            <div className="modal__desc">扫码登录后可直接导入自己的歌单与 VIP 音源</div>
          </div>
          <button className="modal__x" onClick={onClose} aria-label="关闭">×</button>
        </div>

        <div className="login-tabs">
          <button className="login-tab" data-on={tab === 'login'} onClick={() => setTab('login')}>
            扫码登录
          </button>
          <button
            className="login-tab"
            data-on={tab === 'playlists'}
            disabled={!loggedIn}
            onClick={() => setTab('playlists')}
          >
            我的歌单
          </button>
          {loggedIn && <span className="login-account">{account?.nickname}{vipLabel && <em>{vipLabel}</em>}</span>}
        </div>

        {tab === 'login' && (
          <div className="login-body">
            {loggedIn && !checking && (
              <div className="login-done">
                <div className="login-done__avatar">
                  {account?.avatar ? <img src={account.avatar} alt="" /> : <span>♪</span>}
                </div>
                <div className="login-done__name">{account?.nickname}</div>
                <div className="login-done__sub">{vipLabel || '普通账号'} · ID {account?.userId}</div>
                <div className="login-done__actions">
                  <button className="modal__go" onClick={() => setTab('playlists')}>查看我的歌单</button>
                  <button className="login-logout" onClick={() => void logout()}>退出登录</button>
                </div>
              </div>
            )}
            {(!loggedIn || checking) && (
              <>
                <div className="login-qr">
                  {qr?.qrDataUrl ? (
                    <img src={qr.qrDataUrl} alt="登录二维码" />
                  ) : (
                    <div className="login-qr__ph">二维码加载中…</div>
                  )}
                </div>
                <div className="login-status">{qrStatus || '点击下方按钮生成二维码'}</div>
                <div className="login-actions">
                  {!qr ? (
                    <button className="modal__go" onClick={() => void startLogin()}>生成二维码</button>
                  ) : (
                    <button className="login-logout" onClick={cancel}>取消</button>
                  )}
                </div>
                <div className="modal__tip">
                  扫码登录使用网易云官方接口，登录态只保存在本机。账号安全由你自行负责。
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'playlists' && (
          <div className="login-body">
            {listLoading && <div className="login-status">加载中…</div>}
            {listErr && <div className="modal__err">{listErr}</div>}
            <div className="login-lists">
              {lists.map((p) => (
                <button key={p.id} className="login-list" onClick={() => onPickPlaylist(p.id)}>
                  {p.cover ? <img src={p.cover} alt="" /> : <span className="login-list__ph">♪</span>}
                  <span className="login-list__info">
                    <span className="login-list__name">
                      {p.name}
                      {p.privacy > 0 && <em>私密</em>}
                    </span>
                    <span className="login-list__meta">{p.count} 首</span>
                  </span>
                  <span className="login-list__arrow">→</span>
                </button>
              ))}
              {!listLoading && lists.length === 0 && !listErr && (
                <div className="login-status">没有找到歌单</div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
