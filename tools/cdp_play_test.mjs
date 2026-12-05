// 用可信鼠标事件测试播放，避开头无头浏览器的自动播放限制
// 用法: node tools/cdp_play_test.mjs <songName> <playlistId>
import WebSocket from 'ws'

const songName = process.argv[2] || 'OK (feat. Don Toliver)'
const plId = process.argv[3] || '2862340874'
const port = process.argv[4] || '4173'

const target = await (await fetch('http://127.0.0.1:9333/json/new?about:blank', { method: 'PUT' })).json()
const ws = new WebSocket(target.webSocketDebuggerUrl)
let seq = 0
const pending = new Map()
const send = (method, params = {}) =>
  new Promise((res) => {
    const mid = ++seq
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
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
await send('Page.enable')
await send('Runtime.enable')
await send('Page.navigate', { url: `http://127.0.0.1:${port}/` })
await new Promise((r) => setTimeout(r, 4000))

// 用 JS 找到目标曲目并点击导入（这步不需要用户手势）
await send('Runtime.evaluate', {
  expression: `(async()=>{
    document.querySelector('.topbar__import')?.click();
    await new Promise(r=>setTimeout(r,600));
    const inp=document.querySelector('.modal__input');
    const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
    set.call(inp, ${JSON.stringify(plId)});
    inp.dispatchEvent(new Event('input',{bubbles:true}));
    await new Promise(r=>setTimeout(r,300));
    document.querySelector('.modal__go')?.click();
    await new Promise(r=>setTimeout(r,13000));
    const rows=[...document.querySelectorAll('.track')];
    const idx=rows.findIndex(el=>el.querySelector('.track__name')?.textContent.includes(${JSON.stringify(songName)}));
    if(idx<0) return 'not found';
    rows[idx].querySelector('.track__add')?.click();
    await new Promise(r=>setTimeout(r,8000));
    return document.querySelector('.transport__song')?.textContent;
  })()`,
  returnByValue: true,
  awaitPromise: true,
})

// 触发播放：先查按钮位置，再用可信事件点击
const pos = await send('Runtime.evaluate', {
  expression: `(async()=>{document.querySelector('.modal__x')?.click();await new Promise(r=>setTimeout(r,400));const b=document.querySelector('.transport__play');const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,song:document.querySelector('.transport__song')?.textContent}})()`,
  returnByValue: true,
  awaitPromise: true,
})
const p = pos.result?.value || {}
console.log('play button:', JSON.stringify(p))
for (const type of ['mousePressed', 'mouseReleased']) {
  await send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 })
}
await new Promise((r) => setTimeout(r, 5000))

const state = await send('Runtime.evaluate', {
  expression: `JSON.stringify({label:document.querySelector('.transport__play')?.getAttribute('aria-label'),mask:document.querySelector('.wave__mask')?.textContent||'',wave:document.querySelectorAll('.wave canvas').length})`,
  returnByValue: true,
})
console.log('after click:', state.result?.value)
ws.close()
process.exit(0)
