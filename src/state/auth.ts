import { create } from 'zustand'
import { apiFetch } from '../core/import/apiBase'

export type NeAccount = {
  userId: string
  nickname: string
  avatar: string
  vipType: number
}

type QrState = {
  unikey: string
  qrDataUrl: string
}

type AuthState = {
  account: NeAccount | null
  checking: boolean
  qr: QrState | null
  qrStatus: string
  loggedIn: boolean
  /** 拉取登录状态（应用启动时调用） */
  refresh: () => Promise<void>
  /** 生成二维码 */
  startLogin: () => Promise<void>
  /** 轮询一次；返回 'done' 表示登录成功，'expired' 过期，'pending' 继续 */
  poll: () => Promise<'done' | 'expired' | 'pending' | 'error'>
  logout: () => Promise<void>
  cancel: () => void
}

export const useAuth = create<AuthState>((set, get) => ({
  account: null,
  checking: false,
  qr: null,
  qrStatus: '',
  loggedIn: false,

  refresh: async () => {
    try {
      const r = await apiFetch('/ne/login/status')
      if (!r.ok) return
      const j = await r.json()
      set({ loggedIn: !!j.loggedIn, account: j.account ?? null })
    } catch {
      // 网络/代理未就绪：当作未登录，不抛错
    }
  },

  startLogin: async () => {
    set({ qr: null, qrStatus: '正在生成二维码…', checking: true })
    try {
      const r = await apiFetch('/ne/login/qr')
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const j = await r.json()
      // 网页版后端返回 data URL；桌面版 Rust 返回 qrUrl，前端本地生成二维码
      let qrDataUrl = j.qrDataUrl as string | undefined
      if (!qrDataUrl && j.qrUrl) {
        const QRCode = (await import('qrcode')).default
        qrDataUrl = await QRCode.toDataURL(j.qrUrl, {
          width: 420,
          margin: 2,
          color: { dark: '#0b0b10', light: '#ffffff' },
        })
      }
      if (!qrDataUrl) throw new Error('后端没有返回二维码')
      set({ qr: { unikey: j.unikey, qrDataUrl }, qrStatus: '请用手机网易云 App 扫码' })
    } catch (e: any) {
      set({ qrStatus: `生成失败：${e?.message ?? '未知错误'}`, checking: false })
    }
  },

  poll: async () => {
    const qr = get().qr
    if (!qr) return 'error'
    try {
      const r = await apiFetch(`/ne/login/check?key=${encodeURIComponent(qr.unikey)}`)
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const j = await r.json()
      if (j.code === 803) {
        set({ qr: null, qrStatus: '', checking: false, loggedIn: true })
        await get().refresh()
        return 'done'
      }
      if (j.code === 800) {
        set({ qr: null, qrStatus: '二维码已过期，请重新获取', checking: false })
        return 'expired'
      }
      set({ qrStatus: j.message || '等待扫码…' })
      return 'pending'
    } catch (e: any) {
      set({ qrStatus: `轮询失败：${e?.message ?? '未知错误'}` })
      return 'error'
    }
  },

  logout: async () => {
    try {
      await apiFetch('/ne/login/logout')
    } catch {
      /* ignore */
    }
    set({ account: null, loggedIn: false, qr: null, qrStatus: '', checking: false })
  },

  cancel: () => set({ qr: null, qrStatus: '', checking: false }),
}))
