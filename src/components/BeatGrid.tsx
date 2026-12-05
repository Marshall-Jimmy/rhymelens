/**
 * 节拍网格
 *
 * 把检测到的拍点画在波形上：每拍一道细线，每 4 拍（一小节）加亮。
 * 说唱最关心的就是「韵脚落在不在拍上」，有了这层网格，扫一眼就能看出来。
 * 拍点来自 `core/audio/energy.ts`，整首只算一次，按曲目缓存。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { currentEnergy, type EnergyMap } from '../core/audio/energy'

export default function BeatGrid({ songId, duration }: { songId: string; duration: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [map, setMap] = useState<EnergyMap | null>(null)

  // 解码是渐进的：音频 ready 之前拿不到 PCM，这里轮询等它
  useEffect(() => {
    setMap(null)
    let tries = 0
    const tick = () => {
      const m = currentEnergy(songId)
      if (m) {
        setMap(m)
        return true
      }
      return ++tries > 15
    }
    if (tick()) return
    const id = window.setInterval(() => {
      if (tick()) window.clearInterval(id)
    }, 800)
    return () => window.clearInterval(id)
  }, [songId])

  const bpm = map?.bpm || 0

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const draw = () => {
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      if (!w || !h) return
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      if (!map || !duration) return
      for (let i = 0; i < map.beats.length; i++) {
        const x = Math.round((map.beats[i] / duration) * w) + 0.5
        if (x < 0 || x > w) continue
        // 只画偶数拍：4 分钟的歌每拍一条会密到发糊（约 2px 一条）
        const bar = i % 4 === 0
        if (!bar && i % 2 === 1) continue
        ctx.fillStyle = bar ? 'rgba(245,247,251,0.3)' : 'rgba(245,247,251,0.1)'
        ctx.fillRect(x, bar ? 0 : h * 0.2, 1, bar ? h : h * 0.6)
      }
    }
    draw()
    const ro = new ResizeObserver(draw)
    ro.observe(canvas)
    return () => ro.disconnect()
  }, [map, duration])

  return (
    <>
      <canvas ref={ref} className="wave__grid" aria-hidden />
      {bpm > 0 && (
        <span className="wave__bpm" title={`估算 BPM ${bpm}，每 4 拍一小节`}>
          {Math.round(bpm)} BPM
        </span>
      )}
    </>
  )
}
