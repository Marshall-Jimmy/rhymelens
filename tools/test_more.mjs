// 验证：中文导入曲目的引擎标注、点击定位、对齐弹层、删除曲目
import WebSocket from 'ws'
import fs from 'node:fs'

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
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  return r.exceptionDetails ? { error: r.exceptionDetails.text } : r.result?.value
}
const shot = async (f) => {
  const s = await send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(f, Buffer.from(s.data, 'base64'))
}

await new Promise((r) => ws.on('open', r))
await send('Runtime.enable')
await send('Page.enable')
await send('Page.navigate', { url: 'http://127.0.0.1:4173/?static=1' })
await wait(2000)
await ev('localStorage.clear()')
await send('Page.reload')
await wait(2500)

await ev(`document.querySelector('.topbar__import').click()`)
await wait(300)
await ev(`(()=>{const el=document.querySelector('.modal__input');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(el,'24381616');el.dispatchEvent(new Event('input',{bubbles:true}))})()`)
await ev(`document.querySelector('.modal__go').click()`)
for (let i = 0; i < 20; i++) {
  const n = await ev(`document.querySelectorAll('.track').length`)
  if (n > 0) break
  await wait(500)
}
console.log('列表行数:', await ev(`document.querySelectorAll('.track').length`))
console.log('曲名:', await ev(`[...document.querySelectorAll('.track__name')].map(x=>x.textContent)`))

// 导入中文歌《离别》
console.log(
  '中文曲目:',
  await ev(`(()=>{const rows=[...document.querySelectorAll('.track')];const r=rows[rows.length-1];r.querySelector('.track__add').click();return r.querySelector('.track__name').textContent})()`),
)
await wait(5000)
await ev(`document.querySelector('.modal__x').click()`)
await wait(1500)

console.log('当前曲:', await ev(`document.querySelector('[data-active="true"] .song-chip__title')?.textContent`))
console.log(
  '歌词行数 / 有色行:',
  await ev(`(()=>{const l=[...document.querySelectorAll('.lyric-line')];return {lines:l.length, colored:l.filter(x=>x.querySelector('.rh')).length}})()`),
)
await shot('more1.png')

// 点击第 8 行定位
console.log(
  '点击第 8 行:',
  await ev(`(()=>{const rows=[...document.querySelectorAll('.lyric-line')];rows[7].click();return rows[7].textContent.slice(0,30)})()`),
)
await wait(1500)
console.log(
  '当前高亮:',
  await ev(`(()=>{const n=document.querySelector('.lyric-line[data-state="now"]');return {text:n?.textContent.slice(0,30), t:document.querySelector('.transport__clock b')?.textContent}})()`),
)
await shot('more2.png')

// 对齐弹层
await ev(`document.querySelector('.offset__btn').click()`)
await wait(500)
await shot('more3.png')
console.log(
  '对齐弹层:',
  await ev(`(()=>{const b=[...document.querySelectorAll('.offset__row button')].map(x=>x.textContent);return b})()`),
)
await ev(`document.querySelectorAll('.offset__row button')[2].click()`)
await wait(300)
console.log('偏移标签:', await ev(`document.querySelector('.offset__btn').textContent`))

// 删除当前导入曲目
const before = await ev(`document.querySelectorAll('.song-chip').length`)
await ev(`(()=>{const a=document.querySelector('[data-active="true"]');a.querySelector('.song-chip__x').click()})()`)
await wait(1200)
console.log('删除曲目:', { before, after: await ev(`document.querySelectorAll('.song-chip').length`), now: await ev(`document.querySelector('[data-active="true"] .song-chip__title')?.textContent`) })
await shot('more4.png')

ws.close()
process.exit(0)
