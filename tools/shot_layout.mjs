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
const evalJs = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  fs.writeFileSync(name, Buffer.from(r.result.data, 'base64'))
  console.log('saved', name)
}

await send('Page.navigate', { url: 'http://127.0.0.1:4173/?static=1&song=02' })
await new Promise((r) => setTimeout(r, 3500))
await shot('layout_main.png')

console.log('topbar now:', await evalJs(`!!document.querySelector('.topbar .now__btn'), bottom now:', !!document.querySelector('.transport__now .now__btn')`))
await evalJs(`document.querySelector('.transport__now .now__btn').click()`)
await new Promise((r) => setTimeout(r, 600))
await shot('layout_menu.png')
const info = await evalJs(`(()=>{const m=document.querySelector('.menu');const b=document.querySelector('.transport__now .now__btn');const mr=m?.getBoundingClientRect(),br=b?.getBoundingClientRect();return JSON.stringify({placement:m?.dataset.placement,menuTop:Math.round(mr?.top||0),menuBottom:Math.round(mr?.bottom||0),btnTop:Math.round(br?.top||0),rows:document.querySelectorAll('.mrow').length})})()`)
console.log('menu:', info)
process.exit(0)
