// 帧循环探针：对比可见 / 隐藏 3 秒内各循环的绘制帧数。
// 用法: node tools/perf_loops.mjs [url] [seconds]
// 需要先有 CDP 浏览器在 127.0.0.1:9333（项目现有调试脚本同端口）。
import WebSocket from 'ws'

const url = process.argv[2] || 'http://127.0.0.1:4173/'
const seconds = Number(process.argv[3] || 3)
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
await new Promise((r) => ws.on('open', r))
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
await send('Page.enable')
await send('Page.navigate', { url })
await new Promise((r) => setTimeout(r, 3000))

const snap = async () => {
  const r = await send('Runtime.evaluate', {
    expression: 'JSON.stringify(window.__RL_PERF__ ? window.__RL_PERF__() : {})',
    returnByValue: true,
  })
  return JSON.parse(r.result?.value || '{}')
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const delta = (a, b) => {
  const out = {}
  for (const k of Object.keys(b)) out[k] = { frames: (b[k].frames || 0) - (a[k]?.frames || 0), skips: (b[k].skips || 0) - (a[k]?.skips || 0) }
  return out
}

await send('Runtime.evaluate', { expression: 'window.__RL_PERF__ && Object.values(window.__RL_PERF__()).forEach(s=>{s.frames=0;s.skips=0})' })
const beforeVisible = await snap()
await wait(seconds * 1000)
const afterVisible = await snap()

await send('Runtime.evaluate', {
  expression: "Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))",
})
await send('Runtime.evaluate', { expression: 'window.__RL_PERF__ && Object.values(window.__RL_PERF__()).forEach(s=>{s.frames=0;s.skips=0})' })
const beforeHidden = await snap()
await wait(seconds * 1000)
const afterHidden = await snap()

console.log(JSON.stringify({ visible: delta(beforeVisible, afterVisible), hidden: delta(beforeHidden, afterHidden) }, null, 2))
ws.close()
process.exit(0)
