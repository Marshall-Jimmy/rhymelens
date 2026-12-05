// 用真实输入事件点播放，测播放中的 DOM 变更量（ reactors 是否被大量重排）
import WebSocket from 'ws'

const target = await (await fetch('http://127.0.0.1:9333/json/new?about:blank', { method: 'PUT' })).json()
const ws = new WebSocket(target.webSocketDebuggerUrl)
let id = 0
const pending = new Map()
const send = (m, p = {}) =>
  new Promise((r) => {
    const i = ++id
    pending.set(i, r)
    ws.send(JSON.stringify({ id: i, method: m, params: p }))
  })
ws.on('message', (raw) => {
  const m = JSON.parse(raw.toString())
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m.result)
    pending.delete(m.id)
  }
})
const ev = async (e) => {
  const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })
  return r.result?.value
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

await new Promise((r) => ws.on('open', r))
await send('Runtime.enable')
await send('Page.enable')
await send('Page.navigate', { url: 'http://127.0.0.1:4173/?song=02' })
await wait(4000)

const rect = await ev(`(()=>{const r=document.querySelector('.transport__play').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`)
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 })
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 })

await ev(`window.__m={add:0,attr:0,ch:0};window.__ob=new MutationObserver(ms=>{for(const m of ms){if(m.type==='attributes')window.__m.attr++;else if(m.type==='characterData')window.__m.ch++;else window.__m.add+=m.addedNodes.length}});window.__ob.observe(document.body,{subtree:true,childList:true,attributes:true,characterData:true})`)
await wait(4000)

console.log(
  await ev(`(()=>{window.__ob.disconnect();const now=document.querySelector('.lyric-line[data-state="now"]');return {clock:document.querySelector('.transport__clock b')?.textContent, mutations:window.__m, nowLine:now?.textContent.slice(0,20)}})()`),
)
ws.close()
process.exit(0)
