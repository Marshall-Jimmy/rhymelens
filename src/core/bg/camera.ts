/**
 * 电影镜头
 *
 * 参考 Mineradio 的 beat-camera 思路（punch / kick 模型，跟着鼓点推一下），
 * 但落在 2D：底色层做一次极慢的推近 + 平移（Ken Burns），
 * 起音时补一点缩放和一点点旋转。幅度都很小，目标是「镜头在呼吸」，不是抖。
 */
import type { EnergyMap } from '../audio/energy'
import { sampleEnergy } from '../audio/energy'

export type CameraState = { scale: number; x: number; y: number; rot: number }

/** 基准分辨率：位移按这个宽度换算，保证 1280 与 4K 导出观感一致 */
const REF_W = 1280

/**
 * @param t 播放秒
 * @param energy 能量图（可为 null）
 * @param amt 强度 0~1（用户在面板里调）
 */
export function cameraAt(t: number, energy: EnergyMap | null, amt = 1, refW = REF_W): CameraState {
  if (amt <= 0.001) return { scale: 1, x: 0, y: 0, rot: 0 }
  const k = refW / REF_W
  const e = sampleEnergy(energy, t)

  // 极慢漂移：40s / 90s 两个不同周期，看起来不会「循环回来了」
  const slow = 0.5 + 0.5 * Math.sin((t * 2 * Math.PI) / 88)
  const scale = 1.018 + 0.03 * slow * amt + 0.016 * e.punch * amt
  const x = (Math.sin((t * 2 * Math.PI) / 61) * 7 + Math.sin(t * 3.1) * 2.2 * e.punch) * amt * k
  const y = (Math.cos((t * 2 * Math.PI) / 97) * 5 + Math.cos(t * 2.7) * 1.8 * e.punch) * amt * k
  // 旋转到 0.1° 以下，肉眼只当是「推镜时的轻微倾斜」
  const rot = (Math.sin((t * 2 * Math.PI) / 53) * 0.1 + (e.punch > 0.5 ? 0.11 : 0) * e.punch) * amt
  return { scale, x, y, rot }
}

/** 写成 CSS 变量用的字符串（角度用 deg） */
export function cameraVars(c: CameraState): Record<string, string> {
  return {
    '--cam-scale': c.scale.toFixed(4),
    '--cam-x': `${c.x.toFixed(2)}px`,
    '--cam-y': `${c.y.toFixed(2)}px`,
    '--cam-rot': `${c.rot.toFixed(3)}deg`,
  }
}
