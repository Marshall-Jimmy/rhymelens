/**
 * 音乐能量图（Envelope / Punch）
 *
 * 「电影镜头」要跟着鼓点轻轻推一下，但不能每帧做 FFT。
 * 所以整首曲子算一次：40Hz 一帧，先做一个便宜的低通（滑动平均）拿低频包络，
 * 再用「比前几帧的平均高出多少」判断起音（onset），最后做衰减包络得到 punch。
 *
 * 一次 O(采样数) 的扫描（3 分钟 ≈ 800 万点，约 40~70ms），按 songId 缓存，
 * 之后取任意时刻只是数组索引，导出逐帧也一样便宜。
 */
import { wave } from '../../state/wave'

export type EnergyMap = {
  /** 每帧对应的秒数（1/40） */
  frameRate: number
  /** 低频响度 0~1，用于整体呼吸 */
  level: Float32Array
  /** 起音强度 0~1，带衰减，用于镜头推拉 */
  punch: Float32Array
  /** 整首估计出的 BPM（60~180 区间）；测不出来是 0 */
  bpm: number
  /** 拍点时间（秒），用于画网格、闪光、涟漪 */
  beats: Float32Array
}

const FRAME_RATE = 40
const CACHE = new Map<string, EnergyMap | null>()

/** 便宜的 1-pole 低通：把高频抖掉，留下鼓点那种慢包络 */
function lowPass(ch: Float32Array, sr: number, cutoffHz = 220) {
  const a = 1 / (1 + sr / (2 * Math.PI * cutoffHz))
  const out = new Float32Array(ch.length)
  let y = 0
  for (let i = 0; i < ch.length; i++) {
    y = a * y + (1 - a) * ch[i]
    out[i] = y
  }
  return out
}

export function buildEnergy(buf: AudioBuffer): EnergyMap {
  const sr = buf.sampleRate
  const ch = buf.getChannelData(0)
  const lp = lowPass(ch, sr)
  const step = Math.max(1, Math.round(sr / FRAME_RATE))
  const frames = Math.max(1, Math.floor(ch.length / step))

  const level = new Float32Array(frames)
  for (let f = 0; f < frames; f++) {
    const s = f * step
    let sum = 0
    const end = Math.min(ch.length, s + step)
    for (let i = s; i < end; i++) sum += lp[i] * lp[i]
    const rms = Math.sqrt(sum / Math.max(1, end - s))
    // 音乐 RMS 通常 0.05~0.35，乘系数压到 0~1 再钳位
    level[f] = Math.min(1, rms * 4.2)
  }

  // 起音检测：跟前 12 帧（约 0.3s）的均值比，超出部分算 punch
  const punch = new Float32Array(frames)
  const W = 12
  let acc = 0
  for (let f = 0; f < frames; f++) {
    const base = f > 0 ? acc / Math.min(W, f) : level[f]
    const prev = f > 0 ? punch[f - 1] * 0.82 : 0 // 衰减 0.82/帧 ≈ 60ms 掉一半
    const hit = Math.max(0, level[f] - base * 1.12)
    punch[f] = Math.max(prev, Math.min(1, hit * 2.4))
    acc += level[Math.max(0, f - W + 1)]
    if (f >= W) acc -= level[f - W]
  }

  // 归一化到 0~1（用 97 分位，避免个别爆音把整体压平）
  const sorted = Float32Array.from(punch).sort()
  const p97 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.97))] || 1
  if (p97 > 0.001) for (let i = 0; i < punch.length; i++) punch[i] = Math.min(1, punch[i] / p97)

  const { bpm, beats } = detectBeats(punch, FRAME_RATE, buf.duration)
  return { frameRate: FRAME_RATE, level, punch, bpm, beats }
}

/**
 * 测 BPM + 生成拍点。
 *
 * 没上 onset 神经网络那套：说唱/流行的底鼓在小节里周期性很强，
 * 直接对 punch 包络做自相关就够用——
 *   1. 在 60~180 BPM 对应的 lag 区间里找自相关峰值；
 *   2. 再用「让拍点上的 punch 之和最大」定相位；
 *   3. 按这个 BPM 铺满整首。
 * 结尾会把 BPM 归一到 70~160，避免把半拍/双拍当成本拍。
 */
function detectBeats(punch: Float32Array, frameRate: number, duration: number) {
  const lagMin = Math.max(2, Math.round((60 / 180) * frameRate))
  const lagMax = Math.min(Math.floor(punch.length / 2), Math.round((60 / 60) * frameRate))
  if (lagMax <= lagMin) return { bpm: 0, beats: new Float32Array(0) }

  let bestLag = 0
  let bestScore = 0
  for (let lag = lagMin; lag <= lagMax; lag++) {
    let sum = 0
    for (let i = 0; i + lag < punch.length; i++) sum += punch[i] * punch[i + lag]
    // 除以重叠长度，避免短 lag 天然占便宜
    const score = sum / (punch.length - lag)
    if (score > bestScore) {
      bestScore = score
      bestLag = lag
    }
  }
  if (!bestLag) return { bpm: 0, beats: new Float32Array(0) }

  let bpm = (60 * frameRate) / bestLag
  while (bpm < 70) bpm *= 2
  while (bpm > 160) bpm /= 2

  // 相位：在半个周期内穷举起点，取落点 punch 之和最大的那个
  const period = (60 / bpm) * frameRate
  let bestPhase = 0
  let phaseScore = -1
  const span = Math.max(1, Math.round(period))
  for (let p = 0; p < span; p++) {
    let s = 0
    for (let x = p; x < punch.length; x += period) s += punch[Math.round(x)] ?? 0
    if (s > phaseScore) {
      phaseScore = s
      bestPhase = p
    }
  }

  const beats: number[] = []
  for (let x = bestPhase; x < punch.length; x += period) {
    const t = x / frameRate
    if (t > duration - 0.05) break
    beats.push(t)
  }
  return { bpm: Math.round(bpm * 10) / 10, beats: Float32Array.from(beats) }
}

/** 采样任意时刻（线性插值），没有数据时返回 0 */export function sampleEnergy(map: EnergyMap | null, t: number) {
  if (!map) return { level: 0, punch: 0 }
  const x = Math.max(0, t * map.frameRate)
  const i = Math.floor(x)
  const a = x - i
  const n = map.level.length
  const i0 = Math.min(n - 1, i)
  const i1 = Math.min(n - 1, i + 1)
  return {
    level: map.level[i0] * (1 - a) + map.level[i1] * a,
    punch: map.punch[i0] * (1 - a) + map.punch[i1] * a,
  }
}

/** 已经算过就直接用 */
export function cachedEnergy(key: string): EnergyMap | null {
  return CACHE.get(key) ?? null
}

/** 拿当前曲目的能量图；没有解码数据（没载入音频）就返回 null */
export function energyFor(key: string, buf: AudioBuffer | null | undefined): EnergyMap | null {
  if (!buf) return null
  const hit = CACHE.get(key)
  if (hit !== undefined) return hit
  const map = buildEnergy(buf)
  CACHE.set(key, map)
  return map
}

export function forgetEnergy(key: string) {
  CACHE.delete(key)
}

/** 某一时刻距上一拍多久 → 0~1 的冲击包络（320ms 内平方衰减） */
export function beatAt(map: EnergyMap | null, t: number) {
  if (!map || !map.beats.length) return { impulse: 0, index: -1 }
  const beats = map.beats
  // 二分找最后一个 <= t 的拍点
  let lo = 0
  let hi = beats.length - 1
  let hit = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (beats[mid] <= t) {
      hit = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  if (hit < 0) return { impulse: 0, index: -1 }
  const since = t - beats[hit]
  const k = Math.max(0, 1 - since / 0.32)
  return { impulse: k * k, index: hit }
}

/** 当前播放器解码出来的能量图（没载入音频就是 null） */
export function currentEnergy(songId: string): EnergyMap | null {
  const buf = wave.instance?.getDecodedData?.()
  if (!buf) return null
  return energyFor(songId, buf)
}
