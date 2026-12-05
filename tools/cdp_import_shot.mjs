// 打开导入弹窗并解析指定歌单，截图验证
// 用法: node tools/cdp_import_shot.mjs <playlistId> <out.png>
import WebSocket from 'ws'
import fs from 'node:fs'

const id = process.argv[2] || '2862340874'
const out = process.argv[3] || 'import_check.png'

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
await send('Page.navigate', { url: 'http://127.0.0.1:4173/' })
await new Promise((r) => setTimeout(r, 4000))

const result = await send('Runtime.evaluate', {
  expression: `(async()=>{
    document.querySelector('.topbar__import')?.click();
    await new Promise(r=>setTimeout(r,600));
    const inp=document.querySelector('.modal__input');
    if(!inp) return 'no dialog';
    const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
    set.call(inp, ${JSON.stringify(id)});
    inp.dispatchEvent(new Event('input',{bubbles:true}));
    await new Promise(r=>setTimeout(r,300));
    document.querySelector('.modal__go')?.click();
    await new Promise(r=>setTimeout(r,14000));
    return JSON.stringify({
      name:document.querySelector('.modal__plname')?.textContent,
      meta:document.querySelector('.modal__plmeta')?.textContent,
      rows:document.querySelectorAll('.track').length,
      more:document.querySelector('.track__more')?.textContent,
      err:document.querySelector('.modal__err')?.textContent
    });
  })()`,
  returnByValue: true,
  awaitPromise: true,
})
console.log('result:', result.result?.value)

const shot = await send('Page.captureScreenshot', { format: 'png' })
fs.writeFileSync(out, Buffer.from(shot.data, 'base64'))
console.log('saved', out)
ws.close()
process.exit(0)
