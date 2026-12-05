// 播放中测 rAF 帧率 / 帧间隔 / DOM 变更量
import WebSocket from 'ws'

const target = await (await fetch('http://127.0.0.1:9333/json/new?about:blank', { method: 'PUT' })).json()
const ws = new WebSocket(target.webSocketDebuggerUrl)
let id = 0
const pending = new Map()
const send = (m, p = {}) => new Promise((r) => {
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
await wait(4200)

const rect = await ev(`(()=>{const r=document.querySelector('.transport__play').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`)
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 })
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 })
await wait(600)

const result = await ev(`(async()=>{
  const frames=[]; let last=0; let stop=false;
  const loop=(t)=>{ if(last) frames.push(t-last); last=t; if(!stop) requestAnimationFrame(loop) };
  requestAnimationFrame(loop);
  window.__m={add:0,attr:0,ch:0};
  window.__ob=new MutationObserver(ms=>{for(const m of ms){if(m.type==='attributes')window.__m.attr++;else if(m.type==='characterData')window.__m.ch++;else window.__m.add+=m.addedNodes.length}});
  window.__ob.observe(document.body,{subtree:true,childList:true,attributes:true,characterData:true});
  await new Promise(r=>setTimeout(r,4000));
  stop=true; window.__ob.disconnect();
  const s=frames.slice().sort((a,b)=>a-b);
  const sum=frames.reduce((a,b)=>a+b,0);
  return {
    fps:+(frames.length/sum*1000).toFixed(1),
    frames:frames.length,
    median:+s[Math.floor(s.length/2)].toFixed(2),
    p95:+s[Math.floor(s.length*0.95)].toFixed(2),
    max:+s[s.length-1].toFixed(2),
    mutations:window.__m,
    clock:document.querySelector('.transport__clock b')?.textContent
  }
})()`)
console.log(JSON.stringify(result))
ws.close()
process.exit(0)
