const http = require('http')
const fs = require('fs')
const WebSocket = require('ws')

function getTargets() {
  return new Promise((resolve, reject) => {
    http
      .get('http://127.0.0.1:9222/json/list', (res) => {
        let b = ''
        res.on('data', (c) => (b += c))
        res.on('end', () => resolve(JSON.parse(b)))
      })
      .on('error', reject)
  })
}

async function main() {
  const targets = await getTargets()
  const page = targets.find((t) => t.type === 'page')
  if (!page) throw new Error('no page target')

  const ws = new WebSocket(page.webSocketDebuggerUrl)
  let id = 0
  const pending = new Map()

  const send = (method, params) =>
    new Promise((resolve) => {
      const mid = ++id
      pending.set(mid, resolve)
      ws.send(JSON.stringify({ id: mid, method, params }))
    })

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString())
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg)
      pending.delete(msg.id)
    }
  })

  await new Promise((r) => ws.on('open', r))
  console.log('target url =', JSON.stringify(page.url))

  await send('Page.enable')
  const nav = await send('Page.navigate', { url: 'http://127.0.0.1:1420/' })
  console.log('nav:', nav.error ? JSON.stringify(nav.error) : 'ok')

  await new Promise((r) => setTimeout(r, 6000))

  const res = await send('Runtime.evaluate', {
    expression:
      'JSON.stringify({t: document.title, h: location.href, n: document.body ? document.body.childElementCount : -1, txt: document.body ? document.body.innerText.slice(0,60) : ""})',
    returnByValue: true,
  })
  console.log('page:', res.result?.result?.value)

  const shot = await send('Page.captureScreenshot', { format: 'png' })
  if (shot.result?.data) {
    fs.writeFileSync('cdp_shot.png', Buffer.from(shot.result.data, 'base64'))
    console.log('shot saved', shot.result.data.length)
  } else {
    console.log('shot failed', JSON.stringify(shot).slice(0, 200))
  }

  ws.close()
  process.exit(0)
}

main().catch((e) => {
  console.error('ERR', e.message)
  process.exit(1)
})
