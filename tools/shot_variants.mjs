// 在同一个页面里切参数、连续截图，用来比较不同「封面柔光」设置
import WebSocket from 'ws'
import fs from 'node:fs'

const base = process.argv[2] || 'http://127.0.0.1:5173/?static=1'
const prefix = process.argv[3] || 'var'
const list = await (await fetch('http://127.0.0.1:9333/json/list')).json()
const target = list.find((t) => t.type === 'page' && /5173|4173/.test(t.url)) || list.find((t) => t.type === 'page')
const ws = new WebSocket(target.webSocketDebuggerUrl)
let seq = 0
const pend = new Map()
const send = (m, p = {}) => new Promise((r) => { const id = ++seq; pend.set(id, r); ws.send(JSON.stringify({ id, method: m, params: p })) })
ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id) } })
await new Promise((r) => ws.on('open', r))
await send('Page.enable')
await send('Page.navigate', { url: base })
await new Promise((r) => setTimeout(r, 5500))

const variants = [
  { cover: '01', blur: 34, reveal: 0.42 },
  { cover: '01', blur: 46, reveal: 0.42 },
  { cover: '01', blur: 58, reveal: 0.42 },
  { cover: '01', blur: 34, reveal: 0 },
  { cover: '03', blur: 34, reveal: 0.42 },
  { cover: '03', blur: 46, reveal: 0.42 },
  { cover: '04', blur: 34, reveal: 0.42 },
  { cover: '02', blur: 40, reveal: 0.5 },
]

let i = 0
for (const v of variants) {
  const js = `(() => {
    const art = document.querySelector('.stage-bg__art')
    const ghost = document.querySelector('.stage-bg__ghost')
    const url = 'http://127.0.0.1:5173/covers/${v.cover}.jpg'
    if (art) {
      art.style.backgroundImage = 'url("' + url + '")'
      art.style.filter = 'blur(${v.blur}px) saturate(0.98) brightness(0.74) contrast(1.02)'
    }
    if (ghost) {
      ghost.style.backgroundImage = 'url("' + url + '")'
      ghost.style.opacity = String(${v.reveal})
    }
    return { art: !!art, ghost: !!ghost }
  })()`
  await send('Runtime.evaluate', { expression: js, returnByValue: true })
  await new Promise((r) => setTimeout(r, 900))
  const shot = await send('Page.captureScreenshot', { format: 'png' })
  const name = `${prefix}_${String(i).padStart(2, '0')}_c${v.cover}_b${v.blur}_r${v.reveal}.png`
  fs.writeFileSync(name, Buffer.from(shot.result.data, 'base64'))
  console.log('saved', name)
  i++
}
process.exit(0)
