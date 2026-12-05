// 真实等待后截图（虚拟时间会抢跑音频解码，看不出波形）
// 用法: node tools/cdp_shot.mjs <url> <waitMs> <out.png> [width] [height]
import WebSocket from 'ws'
import fs from 'node:fs'

const url = process.argv[2]
const wait = Number(process.argv[3] || 6000)
const out = process.argv[4] || 'shot.png'
const width = Number(process.argv[5] || 1440)
const height = Number(process.argv[6] || 900)

const target = await (await fetch('http://127.0.0.1:9333/json/new?about:blank', { method: 'PUT' })).json()
const ws = new WebSocket(target.webSocketDebuggerUrl)
let id = 0
const pending = new Map()
const send = (method, params = {}) =>
  new Promise((res) => {
    const mid = ++id
    pending.set(mid, res)
    ws.send(JSON.stringify({ id: mid, method, params }))
  })

ws.on('message', (raw) => {
  const m = JSON.parse(raw.toString())
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m.result)
    pending.delete(m.id)
  }
})

await new Promise((r) => ws.on('open', r))
await send('Emulation.setDeviceMetricsOverride', {
  width,
  height,
  deviceScaleFactor: 1,
  mobile: false,
})
await send('Page.enable')
await send('Page.navigate', { url })
await new Promise((r) => setTimeout(r, wait))

const info = await send('Runtime.evaluate', {
  expression: `(()=>{const c=document.querySelector('.wave__canvas');const inner=c&&c.firstElementChild;const sh=inner&&inner.shadowRoot;return {shadow:!!sh, canvas: sh? sh.querySelectorAll('canvas').length:0, mask:document.querySelector('.wave__mask')?.textContent||'', h:c?c.getBoundingClientRect().height:0}})()`,
  returnByValue: true,
})
console.log('wave:', JSON.stringify(info.result?.value))

const shot = await send('Page.captureScreenshot', { format: 'png' })
fs.writeFileSync(out, Buffer.from(shot.data, 'base64'))
console.log('saved', out)
ws.close()
process.exit(0)
