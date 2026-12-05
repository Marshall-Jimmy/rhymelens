// 交互回归：波形点击、空格播放、方向键跳转、Shift+方向键对齐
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
const key = async (k, code, modifiers = 0) => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: code === 'Space' ? 32 : k === 'ArrowRight' ? 39 : 37, modifiers })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: code === 'Space' ? 32 : k === 'ArrowRight' ? 39 : 37, modifiers })
}

await new Promise((r) => ws.on('open', r))
await send('Runtime.enable')
await send('Page.enable')
await send('Page.navigate', { url: 'http://127.0.0.1:4173/?song=02' })
await wait(4000)

const rect = await ev(`(()=>{const r=document.querySelector('.wave').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`)
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x + rect.w * 0.5, y: rect.y + rect.h / 2, button: 'left', clickCount: 1 })
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x + rect.w * 0.5, y: rect.y + rect.h / 2, button: 'left', clickCount: 1 })
await wait(900)
console.log('波形点击后:', await ev(`({clock:document.querySelector('.transport__clock b').textContent, now:document.querySelector('.lyric-line[data-state="now"]').textContent.slice(0,24)})`))

await key(' ', 'Space')
await wait(1200)
console.log('空格:', await ev(`({playing:document.querySelector('.transport__play').getAttribute('aria-label'), clock:document.querySelector('.transport__clock b').textContent})`))
await ev(`document.querySelector('.transport__play').click()`)

const before = await ev(`document.querySelector('.transport__clock b').textContent`)
await key('ArrowRight', 'ArrowRight')
await wait(600)
console.log('→ 跳转:', { before, after: await ev(`document.querySelector('.transport__clock b').textContent`) })

await key('ArrowRight', 'ArrowRight', 8)
await wait(400)
console.log('Shift+→ 对齐:', await ev(`document.querySelector('.offset__btn').textContent`))

// 歌词点击（带偏移）是否落在同一句
await ev(`document.querySelector('.offset__btn').click()`)
await wait(300)
await ev(`document.querySelectorAll('.offset__row button')[2].click()`)
await wait(300)
const line = await ev(`(()=>{const r=[...document.querySelectorAll('.lyric-line')][6];r.click();return r.textContent.slice(0,24)})()`)
await wait(900)
console.log('偏移下点句:', { clicked: line, now: await ev(`document.querySelector('.lyric-line[data-state="now"]').textContent.slice(0,24)`) })

ws.close()
process.exit(0)
