// 用 CDP 打开页面、收集控制台与异常、执行表达式
// 用法: node tools/cdp_eval.mjs <url> <waitMs> <expr>
import WebSocket from 'ws'

const url = process.argv[2] || 'http://127.0.0.1:4173/'
const wait = Number(process.argv[3] || 6000)
const expr = process.argv[4] || '1'

const list = await (await fetch('http://127.0.0.1:9333/json/new?about:blank', { method: 'PUT' })).json()
const ws = new WebSocket(list.webSocketDebuggerUrl)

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
  } else if (m.method === 'Runtime.consoleAPICalled') {
    const t = m.params.type
    if (t === 'error' || t === 'warning') {
      logs.push(
        `[${t}] ` +
          m.params.args
            .map((a) => a.value ?? a.description ?? '')
            .join(' ')
            .slice(0, 300),
      )
    }
  } else if (m.method === 'Runtime.exceptionThrown') {
    logs.push('[throw] ' + (m.params.exceptionDetails.exception?.description || '').slice(0, 300))
  } else if (m.method === 'Log.entryAdded') {
    if (m.params.entry.level === 'error') logs.push('[log] ' + m.params.entry.text.slice(0, 200))
  }
})

await new Promise((r) => ws.on('open', r))
await send('Runtime.enable')
await send('Log.enable')
await send('Page.enable')
await send('Page.navigate', { url })

await new Promise((r) => setTimeout(r, wait))

const out = await send('Runtime.evaluate', {
  expression: expr,
  returnByValue: true,
  awaitPromise: true,
})

console.log('=== 控制台 ===')
console.log(logs.length ? logs.join('\n') : '(无错误)')
console.log('=== 求值 ===')
console.log(JSON.stringify(out.result?.value ?? out.result, null, 2))
ws.close()
process.exit(0)
