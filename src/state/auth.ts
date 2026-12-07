import { create } from 'zustand'
import { apiFetch } from '../core/import/apiBase'
import { isAbortError } from '../core/import/cancel'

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

export type AuthPhase = 'idle' | 'creating' | 'waiting' | 'exchanging' | 'authenticated'

type AuthState = {
  account: NeAccount | null
  checking: boolean
  /** 明确的状态机：取消 / 过期都要立刻结束，旧请求不得再写回 */
  phase: AuthPhase
  qr: QrState | null
  qrStatus: string
  loggedIn: boolean
  refresh: () => Promise<void>
  startLogin: () => Promise<void>
  poll: () => Promise<'done' | 'expired' | 'pending' | 'error'>
  logout: () => Promise<void>
  cancel: () => void
}

let generation = 0
let controller: AbortController | null = null

export const useAuth = create<AuthState>((set, get) => ({
  account: null,
  checking: false,
  phase: 'idle',
  qr: null,
  qrStatus: '',
  loggedIn: false,

  refresh: async () => {
    const gen = ++generation
    try {
      const r = await apiFetch('/ne/login/status')
      if (gen !== generation) return
      if (!r.ok) return
      const j = await r.json()
      if (gen !== generation) return
      set({
        loggedIn: !!j.loggedIn,
        account: j.account ?? null,
        phase: j.loggedIn ? 'authenticated' : get().phase === 'authenticated' ? 'idle' : get().phase,
      })
    } catch {
      // 网络/代理未就绪：当作未登录，不抛错
    }
  },

  startLogin: async () => {
    const gen = ++generation
    controller?.abort()
    const ctrl = new AbortController()
    controller = ctrl
    set({ qr: null, qrStatus: '正在生成二维码…', checking: true, phase: 'creating' })
    try {
      const r = await apiFetch('/ne/login/qr', { signal: ctrl.signal })
      if (gen !== generation) return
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
      if (gen !== generation) return
      if (!qrDataUrl) throw new Error('后端没有返回二维码')
      set({ qr: { unikey: j.unikey, qrDataUrl }, qrStatus: '请用手机网易云 App 扫码', phase: 'waiting' })
    } catch (e: any) {
      if (isAbortError(e) || gen !== generation) return
      set({ qrStatus: `生成失败：${e?.message ?? '未知错误'}`, checking: false, phase: 'idle' })
    }
  },

  poll: async () => {
    const qr = get().qr
    if (!qr || get().phase !== 'waiting') return 'error'
    const gen = generation
    try {
      const r = await apiFetch(`/ne/login/check?key=${encodeURIComponent(qr.unikey)}`, {
        signal: controller?.signal,
      })
      if (gen !== generation) return 'error'
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const j = await r.json()
      if (gen !== generation) return 'error'
      if (j.code === 803) {
        set({ phase: 'exchanging' })
        // 拿到登录态后拉账号信息；这一步失败也不能把二维码复活
        await get().refresh()
        if (gen !== generation) return 'error'
        set({ qr: null, qrStatus: '', checking: false, loggedIn: true, phase: 'authenticated' })
        return 'done'
      }
      if (j.code === 800) {
        set({ qr: null, qrStatus: '二维码已过期，请重新获取', checking: false, phase: 'idle' })
        return 'expired'
      }
      set({ qrStatus: j.message || '等待扫码…' })
      return 'pending'
    } catch (e: any) {
      if (isAbortError(e) || gen !== generation) return 'error'
      set({ qrStatus: `轮询失败：${e?.message ?? '未知错误'}` })
      return 'error'
    }
  },

  logout: async () => {
    generation += 1
    controller?.abort()
    try {
      await apiFetch('/ne/login/logout')
    } catch {
      /* ignore */
    }
    set({ account: null, loggedIn: false, qr: null, qrStatus: '', checking: false, phase: 'idle' })
  },

  cancel: () => {
    generation += 1
    controller?.abort()
    controller = null
    set({ qr: null, qrStatus: '', checking: false, phase: 'idle' })
  },
}))
