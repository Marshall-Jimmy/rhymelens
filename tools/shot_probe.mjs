// 同一连接里：导航 → 等 → 可选改样式 → 截图 + 诊断信息
import WebSocket from 'ws'
import fs from 'node:fs'

const url = process.argv[2]
const out = process.argv[3]
const wait = Number(process.argv[4] || 5000)
const expr = process.argv[5] || '1'

const list = await (await fetch('http://127.0.0.1:9333/json/list')).json()
const target = list.find((t) => t.type === 'page' && /5173|4173/.test(t.url)) || list.find((t) => t.type === 'page')
const ws = new WebSocket(target.webSocketDebuggerUrl)
let seq = 0
const pend = new Map()
const send = (m, p = {}) => new Promise((r) => { const id = ++seq; pend.set(id, r); ws.send(JSON.stringify({ id, method: m, params: p })) })
ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id) } })
await new Promise((r) => ws.on('open', r))
await send('Page.enable')
await send('Page.navigate', { url })
await new Promise((r) => setTimeout(r, wait))
const ev = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })
console.log('eval:', JSON.stringify(ev.result?.result?.value ?? ev.result, null, 2).slice(0, 1200))
const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'))
console.log('saved', out, target.url)
process.exit(0)
