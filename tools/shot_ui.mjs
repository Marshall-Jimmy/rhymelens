import WebSocket from 'ws'
import fs from 'fs'

const list = await (await fetch('http://127.0.0.1:9333/json/list')).json()
let page = list.find((t) => t.type === 'page' && t.url.includes('4173'))
if (!page) {
  await fetch('http://127.0.0.1:9333/json/new?http://127.0.0.1:4173/', { method: 'PUT' })
  await new Promise((r) => setTimeout(r, 3000))
  const l2 = await (await fetch('http://127.0.0.1:9333/json/list')).json()
  page = l2.find((t) => t.type === 'page' && t.url.includes('4173'))
}
const ws = new WebSocket(page.webSocketDebuggerUrl)
let seq = 0
const pending = new Map()
const send = (m, p = {}) => new Promise((r) => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method: m, params: p })) })
ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) } })
await new Promise((r) => ws.on('open', r))
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  return r.result?.result?.value
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  fs.writeFileSync(name, Buffer.from(r.result.data, 'base64'))
  console.log('saved', name)
}

await send('Page.navigate', { url: 'http://127.0.0.1:4173/?static=1&song=02' })
await new Promise((r) => setTimeout(r, 3200))
await evalJs(`localStorage.removeItem('rhymelens.marks.v1');localStorage.removeItem('rhymelens.preset.v1')`)
await send('Page.reload')
await new Promise((r) => setTimeout(r, 3200))
await shot('ui_new_main.png')

await evalJs(`document.querySelector('.topbar__edit').click()`)
await new Promise((r) => setTimeout(r, 500))
await shot('ui_new_look.png')
console.log('look tabs:', await evalJs(`[...document.querySelectorAll('.set-tab')].map(b=>b.textContent).join(',')`))

await evalJs(`document.querySelectorAll('.set-tab')[1].click()`)
await new Promise((r) => setTimeout(r, 350))
await shot('ui_new_preset.png')

await evalJs(`document.querySelector('.set-close').click();document.querySelector('.topbar__mark').click()`)
await new Promise((r) => setTimeout(r, 500))
await shot('ui_new_markbar.png')

await evalJs(`document.querySelectorAll('.markbar__dot')[1].click()`)
const before = await evalJs(`document.querySelectorAll('.lyric-line')[0].querySelectorAll('.rh').length`)
const pos = await evalJs(`(()=>{const ch=document.querySelectorAll('.lyric-line')[0].querySelectorAll('.ch')[1];const r=ch.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)
const p = JSON.parse(pos)
for (const type of ['mousePressed', 'mouseReleased']) {
  await send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 })
}
await new Promise((r) => setTimeout(r, 500))
const after = await evalJs(`document.querySelectorAll('.lyric-line')[0].querySelectorAll('.rh').length`)
const stored = await evalJs(`JSON.stringify(JSON.parse(localStorage.getItem('rhymelens.marks.v1')||'{}'))`)
console.log('marks before/after:', before, after, 'stored:', stored.slice(0, 160))
await shot('ui_new_marked.png')
process.exit(0)
