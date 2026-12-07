/**
 * 切歌转场：借鉴 Mineradio 的 equal-power-in / equal-power-out。
 *
 * 线性淡入淡出在交叉中点两轨增益都是 0.5，合成功率 0.5²+0.5²=0.5，
 * 也就是 −3dB 的音量塌陷。等功率曲线用 sin/cos，中点各 0.707，
 * 功率恒为 1，听感上接缝消失（Apple Music 的交叉淡化也是这个原理）。
 *
 * 这里用 rAF 驱动音量而不是 WebAudio 的 setValueCurveAtTime：
 * 播放器是 <audio> / MediaElement，音量只能走 element.volume，
 * 但曲线函数本身与 WebAudio 版完全一致，将来换 AudioBuffer 源也能直接复用。
 */

export const DEFAULT_CROSSFADE = 3.2

/** 方向：in = 0→1（新曲），out = 1→0（旧曲） */
export function equalPowerCurve(steps = 64, direction: 'in' | 'out' = 'in'): Float32Array {
  const out = new Float32Array(Math.max(2, steps))
  for (let i = 0; i < out.length; i++) {
    const p = i / (out.length - 1)
    out[i] = direction === 'in' ? Math.sin((p * Math.PI) / 2) : Math.cos((p * Math.PI) / 2)
  }
  return out
}

export type SetVolume = (v: number) => void

export type FadeHandle = {
  /** 立刻结束且不播完（例如用户手动暂停/又切了一首） */
  cancel: () => void
  /** 立刻走到终值并执行 onDone */
  finish: () => void
}

/**
 * 同时把 from 从 1 降到 0、to 从 0 升到 1。
 * onDone 只在自然结束 / finish 时调用，cancel 不调用，
 * 避免已经被销毁的 deck 在回调里被再次访问。
 */
export function crossfade(
  from: SetVolume,
  to: SetVolume,
  setPlaying: () => boolean,
  seconds = DEFAULT_CROSSFADE,
  onDone?: () => void,
): FadeHandle {
  const span = Math.max(0.15, seconds) * 1000
  let raf = 0
  // 不能用 0 当「还没开始」的哨兵：第一帧的 now 就是 0，会把起点反复重置。
  let start = -1
  let stopped = false

  from(1)
  to(0)

  const stop = (completed: boolean) => {
    if (stopped) return
    stopped = true
    cancelAnimationFrame(raf)
    if (completed) {
      from(0)
      to(1)
      onDone?.()
    }
  }

  const tick = (now: number) => {
    if (stopped) return
    if (start < 0) start = now
    const p = Math.min(1, (now - start) / span)
    // 用户中途暂停：把两条轨都停在当前的等功率点，不强行把新曲拉到 1。
    // 恢复播放时由调用方重新起一条转场。
    if (!setPlaying()) {
      stopped = true
      return
    }
    from(Math.cos((p * Math.PI) / 2))
    to(Math.sin((p * Math.PI) / 2))
    if (p >= 1) stop(true)
    else raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)

  return { cancel: () => stop(false), finish: () => stop(true) }
}

/** 单轨淡入（旧曲无法交叉时的降级路径，避免硬切爆音） */
export function fadeIn(to: SetVolume, seconds = 0.35, onDone?: () => void): FadeHandle {
  const noop: SetVolume = () => {}
  return crossfade(noop, to, () => true, seconds, onDone)
}
