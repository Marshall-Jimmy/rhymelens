import WebSocket from 'ws'

const t = await (await fetch('http://127.0.0.1:9333/json/new?http://127.0.0.1:4173/?static=1&song=02', { method: 'PUT' })).json()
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
await wait(3500)

const btn = JSON.parse(await ev(`(()=>{const r=document.querySelector('.topbar__edit').getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`))
const read = () => ev(`(()=>{const el=document.querySelector('.topbar__edit');return JSON.stringify({inline:el.style.transform||'',computed:getComputedStyle(el).transform})})()`)

const before = await read()
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: btn.x, y: btn.y })
await wait(260)
const hover = await read()
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 400 })
await wait(360)
const left = await read()

await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: btn.x, y: btn.y })
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: btn.x, y: btn.y, button: 'left', clickCount: 1 })
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: btn.x, y: btn.y, button: 'left', clickCount: 1 })
await wait(40)
const opening = await ev(`(()=>{const p=document.querySelector('.set-pop');return p?JSON.stringify({inline:p.style.transform,opacity:p.style.opacity}):'none'})()`)
await wait(420)
const opened = await ev(`(()=>{const p=document.querySelector('.set-pop');return p?JSON.stringify({inline:p.style.transform,opacity:p.style.opacity}):'none'})()`)

console.log(JSON.stringify({ before, hover, left, opening, opened }, null, 2))
ws.close()
process.exit(0)
