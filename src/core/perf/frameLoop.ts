/**
 * 帧循环公共门控 + 探针。
 *
 * 所有背景/频谱循环共用：
 *  - 页面隐藏、导出等重任务期间不画；
 *  - prefers-reduced-motion 下只画静态帧；
 *  - DPR 上限，避免高分屏把低分辨率画布放大 3 倍；
 *  - 暴露 window.__RL_PERF__() 供 tools/perf_loops.mjs 测量，不做生产日志。
 */
export type LoopStat = { frames: number; skips: number; lastDraw: number; costMs: number }

const stats = new Map<string, LoopStat>()
let heavy = false

export function setHeavyTask(active: boolean) {
  heavy = active
}

export function isHeavyTask() {
  return heavy
}

export function reducedMotion(): boolean {
  return (
    typeof matchMedia !== 'undefined' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/** 背景类画布用 1.5 上限；低分辨率 + CSS 模糊足够，再高只烧 GPU */
export function dprCap(cap = 1.5): number {
  return Math.min(cap, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1)
}

export function perfSnapshot(): Record<string, LoopStat> {
  const out: Record<string, LoopStat> = {}
  for (const [k, v] of stats) out[k] = { ...v }
  return out
}

if (typeof window !== 'undefined') {
  ;(window as any).__RL_PERF__ = perfSnapshot
}

/** 返回 true 表示这一帧应该画；跳帧时把时间差累加到下次，速度不会变慢 */
export function frameDue(
  name: string,
  now: number,
  last: number,
  intervalMs: number,
): boolean {
  let s = stats.get(name)
  if (!s) {
    s = { frames: 0, skips: 0, lastDraw: 0, costMs: 0 }
    stats.set(name, s)
  }
  if (document.hidden || heavy || now - last < intervalMs) {
    s.skips++
    return false
  }
  s.frames++
  s.lastDraw = now
  return true
}

export function recordCost(name: string, ms: number) {
  let s = stats.get(name)
  if (!s) {
    s = { frames: 0, skips: 0, lastDraw: 0, costMs: 0 }
    stats.set(name, s)
  }
  s.costMs = s.costMs * 0.9 + ms * 0.1
}

export function resetPerf() {
  for (const s of stats.values()) {
    s.frames = 0
    s.skips = 0
    s.costMs = 0
  }
}
