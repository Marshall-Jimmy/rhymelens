// 触发「导出高清图片」，把 console 异常与面板提示都打出来
import WebSocket from 'ws'

const url = process.argv[2] || 'http://127.0.0.1:5173/?static=1'
const t = await (await fetch('http://127.0.0.1:9333/json/new?about:blank', { method: 'PUT' })).json()
const ws = new WebSocket(t.webSocketDebuggerUrl)
let id = 0
const pending = new Map()
const logs = []
const send = (m, p = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })) })
ws.on('message', (raw) => {
  const m = JSON.parse(raw.toString())
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id) }
  else if (m.method === 'Runtime.exceptionThrown') logs.push('[throw] ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || '').slice(0, 400))
  else if (m.method === 'Runtime.consoleAPICalled' && /error|warning/.test(m.params.type)) logs.push('[' + m.params.type + '] ' + m.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300))
})
const ev = async (e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })).result?.value
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

await new Promise((r) => ws.on('open', r))
await send('Runtime.enable')
await send('Page.enable')
await send('Page.navigate', { url })
await wait(4500)

console.log('edit btn:', await ev(`!!document.querySelector('.topbar__edit')`))
await ev(`document.querySelector('.topbar__edit').click()`)
await wait(500)
console.log('tabs:', await ev(`[...document.querySelectorAll('.set-tab')].map(t=>t.textContent)`))
await ev(`document.querySelectorAll('.set-tab')[2].click()`)
await wait(500)
console.log('still btn:', await ev(`!!document.querySelector('.set-export--still')`))
await ev(`document.querySelector('.set-export--still').click()`)
await wait(3500)
console.log('notice:', await ev(`document.querySelector('.set-notice')?.textContent || document.querySelector('.set-body')?.innerText.slice(-300)`))
console.log('store:', await ev(`JSON.parse(localStorage.getItem('rhymelens.preset.v1')||'{}').stage`))
console.log('dbg:', await ev('JSON.stringify(window.__spriteDbg||null)'))
console.log('logs:', logs.join('\n') || '(none)')
process.exit(0)
