#!/usr/bin/env node
/**
 * 网易云扫码登录：拿 MUSIC_U / cookie，让 VIP 曲目也能走官方音源。
 *
 *   node tools/netease_login.mjs            # 生成二维码 + 轮询，成功后写入 .netease-cookie
 *   node tools/netease_login.mjs --check    # 只检查已有 cookie 是否有效
 *
 * 走新版 eapi 接口（2026 仍有效）：
 *   /api/login/qrcode/unikey       type=3  拿 unikey
 *   /api/login/qrcode/client/login key+type=3  轮询扫码状态
 * eapi 加密：AES-ECB, key=e82ckenh8dichen8,
 *   data = url-36cd479b6b5-text-36cd479b6b5-md5(nobody+url+use+text+md5forencrypt)
 * cookie 只写本地 .netease-cookie（已 gitignore），不上传。
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import https from 'node:https'
import { fileURLToPath } from 'node:url'
import QRCode from 'qrcode'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const COOKIE_FILE = path.join(ROOT, '.netease-cookie')
const QR_PNG = path.join(ROOT, 'qrcode_login.png')

const EAPI_KEY = 'e82ckenh8dichen8'
const SEP = '36cd479b6b5'
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

function eapi(url, object) {
  const text = typeof object === 'object' ? JSON.stringify(object) : object
  const digest = crypto.createHash('md5').update(`nobody${url}use${text}md5forencrypt`).digest('hex')
  const data = `${url}-${SEP}-${text}-${SEP}-${digest}`
  const cipher = crypto.createCipheriv('aes-128-ecb', Buffer.from(EAPI_KEY, 'utf8'), null)
  const params = Buffer.concat([cipher.update(data, 'utf8'), cipher.final()]).toString('hex').toUpperCase()
  return new URLSearchParams({ params }).toString()
}

function requestEapi(url, object, cookie = '') {
  const body = eapi(url, object)
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: 'music.163.com',
        path: `/eapi${url}`,
        method: 'POST',
        headers: {
          'User-Agent': UA,
          Referer: 'https://music.163.com/',
          Origin: 'https://music.163.com',
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(body),
          ...(cookie ? { Cookie: cookie } : {}),
        },
        timeout: 15000,
      },
      (res) => {
        let chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          const buf = Buffer.concat(chunks)
          let json = null
          try {
            // eapi 响应也是 AES-ECB 加密的（部分接口），先尝试直接 JSON
            json = JSON.parse(buf.toString('utf8'))
          } catch {
            try {
              const d = crypto.createDecipheriv('aes-128-ecb', Buffer.from(EAPI_KEY, 'utf8'), null)
              const plain = Buffer.concat([d.update(buf), d.final()]).toString('utf8')
              json = JSON.parse(plain.replace(/^[\s\S]*?\{/, '{').replace(/\}[\s\S]*?$/, '}'))
            } catch {
              json = { raw: buf.toString('utf8').slice(0, 200) }
            }
          }
          resolve({ status: res.statusCode, headers: res.headers, json })
        })
      },
    )
    req.on('timeout', () => req.destroy(new Error('超时')))
    req.on('error', reject)
    req.write(body)
    req.end()
  })
}

function cookieString(setCookies) {
  if (!setCookies) return ''
  const jar = {}
  for (const raw of setCookies) {
    const pair = String(raw).split(';')[0]
    const i = pair.indexOf('=')
    if (i > 0) jar[pair.slice(0, i).trim()] = pair.slice(i + 1).trim()
  }
  return Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ')
}

async function checkCookie() {
  if (!fs.existsSync(COOKIE_FILE)) {
    console.log('没有本地 cookie，先扫码登录')
    return false
  }
  const cookie = fs.readFileSync(COOKIE_FILE, 'utf8').trim()
  const r = await requestEapi('/api/w/nuser/account/get', {}, cookie)
  const id = r.json?.account?.id || r.json?.profile?.userId
  const ok = !!id
  console.log(ok ? `cookie 有效：账号 ${id}` : `cookie 已失效：${JSON.stringify(r.json).slice(0, 200)}`)
  return ok
}

async function main() {
  if (process.argv.includes('--check')) {
    await checkCookie()
    return
  }

  console.log('[1/3] 获取二维码 key...')
  const uni = await requestEapi('/api/login/qrcode/unikey', { type: 3 })
  const unikey = uni.json?.data?.unikey || uni.json?.unikey
  if (!unikey) throw new Error('拿 unikey 失败：' + JSON.stringify(uni.json))
  console.log('  unikey =', unikey)

  const qrUrl = `https://music.163.com/login?codekey=${unikey}`
  await QRCode.toFile(QR_PNG, qrUrl, { width: 480, margin: 2, color: { dark: '#000000', light: '#ffffff' } })
  console.log(`[2/3] 二维码已生成：${QR_PNG}`)
  console.log('  请用手机网易云 App 扫码并在手机上点「确认登录」。')

  console.log('[3/3] 轮询扫码状态（最多 180 秒）...')
  const deadline = Date.now() + 180000
  let lastCode = null
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2000))
    let r
    try {
      r = await requestEapi('/api/login/qrcode/client/login', { key: unikey, type: 3 })
    } catch (e) {
      console.log('  轮询出错（重试）:', e.message)
      continue
    }
    const code = r.json?.code ?? r.json?.data?.code
    if (code !== lastCode) {
      const msg = { 801: '等待扫码', 802: '已扫码，请在手机确认', 803: '授权成功', 800: '二维码过期' }[code] || `code=${code} ${JSON.stringify(r.json).slice(0, 120)}`
      console.log('  状态:', msg)
      lastCode = code
    }
    if (code === 803) {
      const cookie = cookieString(r.headers['set-cookie']) || r.json?.cookie || ''
      if (!cookie.includes('MUSIC_U=')) {
        console.log('  警告：响应里没有 MUSIC_U，cookie =', cookie.slice(0, 200))
      }
      fs.writeFileSync(COOKIE_FILE, cookie, 'utf8')
      console.log(`\n✅ 登录成功，cookie 已写入 ${COOKIE_FILE}`)
      console.log('   启动服务时带登录态：')
      console.log('   node server/serve.mjs 4173  （服务端会自动读 .netease-cookie）')
      return
    }
    if (code === 800) {
      console.log('二维码过期，请重新运行本脚本')
      return
    }
  }
  console.log('超时未扫码')
}

main().catch((e) => {
  console.error('失败:', e.message)
  process.exit(1)
})
