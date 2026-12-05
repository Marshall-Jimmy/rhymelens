import WebSocket from 'ws'
import fs from 'node:fs'
const url = process.argv[2] || 'http://127.0.0.1:4173/?static=1&song=ne-july'
const out = process.argv[3] || 'bg_flow.png'
const wait = Number(process.argv[4] || 5000)
const list = await (await fetch('http://127.0.0.1:9333/json/list')).json()
const target = list.find(t => t.type === 'page') || list[0]
const ws = new WebSocket(target.webSocketDebuggerUrl)
let seq = 0, pend = new Map()
const send = (m, p = {}) => new Promise(r => { const id = ++seq; pend.set(id, r); ws.send(JSON.stringify({ id, method: m, params: p })) })
ws.on('message', raw => { const m = JSON.parse(raw.toString()); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id) } })
await new Promise(r => ws.on('open', r))
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 746, deviceScaleFactor: 1, mobile: false })
await send('Page.navigate', { url })
await new Promise(r => setTimeout(r, wait))
const shot = await send('Page.captureScreenshot', { format: 'png' })
fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'))
console.log('saved', out)
process.exit(0)
