/**
 * 网易云代理服务的地址。
 * - 网页版：同源 /ne（由 server/serve.mjs 提供）
 * - 桌面版：Tauri 内建的本地 HTTP 服务 http://127.0.0.1:17823
 *
 * 桌面版启动时异步探测本地服务，就绪后 setApiBase()；在此之前请求会抛出明确错误。
 */
import { isDesktop } from '../../state/updater'

/** 桌面版本地代理端口（与 src-tauri/src/lib.rs 保持一致） */
export const DESKTOP_PROXY_PORT = 17823

let baseOverride: string | null = null
let probePromise: Promise<boolean> | null = null

export function setApiBase(base: string) {
  baseOverride = base.replace(/\/$/, '')
}

export function apiUrl(path: string): string {
  if (baseOverride) return baseOverride + path
  return path // 同源（网页版）
}

/** 桌面版：探测本地代理是否就绪。幂等，失败可重试。 */
export async function ensureDesktopProxy(): Promise<boolean> {
  if (!isDesktop()) return true
  if (baseOverride) return true
  if (!probePromise) {
    const base = `http://127.0.0.1:${DESKTOP_PROXY_PORT}`
    probePromise = fetch(`${base}/ne/login/status`, { signal: AbortSignal.timeout(2000) })
      .then((r) => {
        if (r.ok || r.status === 404) {
          setApiBase(base)
          return true
        }
        return false
      })
      .catch(() => false)
      .finally(() => {
        // 允许稍后重试
        window.setTimeout(() => {
          probePromise = null
        }, 3000)
      })
  }
  return probePromise
}

export type ApiInit = RequestInit & { /** 阶段超时，默认 15 秒 */ timeoutMs?: number }

/** 统一 fetch：桌面版确保代理就绪后走绝对地址；外部 signal 与超时都生效 */
export async function apiFetch(path: string, init?: ApiInit): Promise<Response> {
  const { timeoutMs = 15000, signal: outer, ...rest } = init || {}
  const ctrl = new AbortController()
  const onAbort = () => ctrl.abort(outer?.reason)
  outer?.addEventListener('abort', onAbort, { once: true })
  if (outer?.aborted) onAbort()
  const timer = setTimeout(() => ctrl.abort(new Error('请求超时')), timeoutMs)
  try {
    if (isDesktop()) {
      const ready = await ensureDesktopProxy()
      if (!ready) throw new Error('桌面版本地服务未就绪，请稍后重试')
    }
    return await fetch(apiUrl(path), { ...rest, signal: ctrl.signal, headers: { ...(rest.headers || {}) } })
  } finally {
    clearTimeout(timer)
    outer?.removeEventListener('abort', onAbort)
  }
}

export const hasApiBase = () => !!baseOverride || !isDesktop()
