// 端到端验证：打开导入弹窗 → 解析歌单 → 导入第一首 → 回到主界面看歌词/音频
// 用法: node tools/test_import2.mjs [playlistId]
import WebSocket from 'ws'
import fs from 'node:fs'

const PL = process.argv[2] || '24381616'
const target = await (await fetch('http://127.0.0.1:9333/json/new?about:blank', { method: 'PUT' })).json()
const ws = new WebSocket(target.webSocketDebuggerUrl)

let id = 0
const pending = new Map()
const logs = []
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
  if (m.method === 'Runtime.exceptionThrown') {
    logs.push('[throw] ' + (m.params.exceptionDetails.exception?.description || '').slice(0, 220))
  }
})

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) return { error: r.exceptionDetails.text }
  return r.result?.value
}
const shot = async (file) => {
  const s = await send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(file, Buffer.from(s.data, 'base64'))
}

await new Promise((r) => ws.on('open', r))
await send('Runtime.enable')
await send('Page.enable')
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
await send('Page.navigate', { url: 'http://127.0.0.1:4173/?static=1' })
await wait(3500)

console.log('初始曲目:', await evalJs(`document.querySelector('[data-active="true"] .song-chip__title')?.textContent`))

await evalJs(`document.querySelector('.topbar__import').click()`)
await wait(400)
await evalJs(`(()=>{const el=document.querySelector('.modal__input');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(el,'${PL}');el.dispatchEvent(new Event('input',{bubbles:true}));return el.value})()`)
await evalJs(`document.querySelector('.modal__go').click()`)
await wait(6000)

console.log(
  '歌单:',
  await evalJs(`(()=>{const n=document.querySelector('.modal__plname');const m=document.querySelector('.modal__plmeta');const c=document.querySelectorAll('.track').length;return {name:n?.textContent, meta:m?.textContent, rows:c}})()`),
)
console.log('错误:', await evalJs(`document.querySelector('.modal__err')?.textContent||''`))
await shot('imp1.png')

// 导入第一首
const first = await evalJs(`(()=>{const b=document.querySelector('.track__add');const name=b.closest('.track').querySelector('.track__name').textContent;b.click();return name})()`)
console.log('点击导入:', first)
await wait(7000)

console.log('曲库:', await evalJs(`(()=>{const chips=[...document.querySelectorAll('.song-chip')].map(c=>c.querySelector('.song-chip__title').textContent);return {n:chips.length, top:chips.slice(0,4)}})()`))
console.log('导入后当前曲:', await evalJs(`document.querySelector('[data-active="true"] .song-chip__title')?.textContent`))
await shot('imp2.png')

// 关弹窗看主界面
await evalJs(`document.querySelector('.modal__x').click()`)
await wait(1200)
console.log(
  '主界面:',
  await evalJs(`(()=>{const w=document.querySelector('.wave__canvas');const inner=w&&w.firstElementChild;return {lines:document.querySelectorAll('.lyric-line').length, mask:document.querySelector('.wave__mask')?.textContent||'', canvas:inner?.shadowRoot?.querySelectorAll('canvas').length||0, err:document.querySelector('.wave__mask--err')?.textContent||''}})()`),
)
console.log('异常:', logs.length ? logs.join('\n') : '(无)')
await shot('imp3.png')
ws.close()
process.exit(0)
