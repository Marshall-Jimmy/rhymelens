import WebSocket from 'ws'
import fs from 'fs'

const url = process.argv[2] || 'http://127.0.0.1:4173/?static=1&song=02&t=3.2'
const out = process.argv[3] || 'rhymelens_hd.png'
const scale = Number(process.argv[4] || 2)

const t = await (await fetch('http://127.0.0.1:9333/json/new?about:blank', { method: 'PUT' })).json()
const ws = new WebSocket(t.webSocketDebuggerUrl)
let id = 0
const pending = new Map()
const send = (m, p = {}) => new Promise((r) => {
  const i = ++id
  pending.set(i, r)
  ws.send(JSON.stringify({ id: i, method: m, params: p }))
})
ws.on('message', (raw) => {
  const m = JSON.parse(raw.toString())
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id) }
})
const ev = async (e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })).result?.value
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

await new Promise((r) => ws.on('open', r))
await send('Runtime.enable')
await send('Page.enable')
await send('Page.navigate', { url })
await wait(4000)

await ev(`window.__rb = null; const old = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { window.__rb = b; return old(b) }`)

await ev(`document.querySelector('.topbar__edit').click()`)
await wait(400)
await ev(`document.querySelectorAll('.set-tab')[2].click()`)
await wait(300)
await ev(`(()=>{const sec=[...document.querySelectorAll('.set-sub')].find(e=>e.textContent.includes('高清图片'));const row=sec.nextElementSibling;const s=row.querySelector('select');const set=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;set.call(s,'${scale}');s.dispatchEvent(new Event('change',{bubbles:true}));document.querySelectorAll('.set-export--still')[1].click();return true})()`)

let data = null
for (let i = 0; i < 40; i++) {
  await wait(250)
  data = await ev(`(async()=>{if(!window.__rb)return null;const b=window.__rb;return await new Promise(res=>{const f=new FileReader();f.onload=()=>res(f.result);f.readAsDataURL(b)})})()`)
  if (data && typeof data === 'string' && data.startsWith('data:')) break
}
if (!data) throw new Error('没有捕获到导出的图片 blob')

const b64 = data.slice(data.indexOf(',') + 1)
const buf = Buffer.from(b64, 'base64')
fs.writeFileSync(out, buf)
console.log(JSON.stringify({ out, bytes: buf.length, scale }))
ws.close()
process.exit(0)
