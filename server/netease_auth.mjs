/**
 * 网易云扫码登录（eapi）。
 *
 * 从 tools/netease_login.mjs 抽出的可复用实现，供 server/ne.mjs 的 /ne/login/* 调用。
 * 关键点：
 *  - 旧 /weapi/login/qrcode/login 已被网易删除，必须用 /eapi/api/login/qrcode/client/login。
 *  - eapi 加密 = AES-128-ECB(key=e82ckenh8dichen8)，签名串见 eapiBody()。
 *  - 必须带完整设备指纹 cookie + 中国 IP 头，否则扫码确认后返回 8821 风控。
 *  - 二维码 session 的指纹 cookie 要在 unikey→check 全程保持一致，用 Map 按 unikey 记住。
 */
import crypto from 'node:crypto'
import https from 'node:https'
import QRCode from 'qrcode'

const EAPI_KEY = 'e82ckenh8dichen8'
const SEP = '36cd479b6b5'
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

/** eapi 加密：返回 POST body（params=hex） */
function eapiBody(url, object) {
  const text = typeof object === 'object' ? JSON.stringify(object) : object
  const digest = crypto
    .createHash('md5')
    .update(`nobody${url}use${text}md5forencrypt`)
    .digest('hex')
  const data = `${url}-${SEP}-${text}-${SEP}-${digest}`
  const cipher = crypto.createCipheriv('aes-128-ecb', Buffer.from(EAPI_KEY, 'utf8'), null)
  const params = Buffer.concat([cipher.update(data, 'utf8'), cipher.final()])
    .toString('hex')
    .toUpperCase()
  return new URLSearchParams({ params }).toString()
}

/** 解密 eapi 响应（部分接口返回加密串） */
function decryptMaybe(text) {
  try {
    JSON.parse(text)
    return text // 明文
  } catch {
    /* 试解密 */
  }
  try {
    const buf = Buffer.from(text, 'utf8')
    const d = crypto.createDecipheriv('aes-128-ecb', Buffer.from(EAPI_KEY, 'utf8'), null)
    const plain = Buffer.concat([d.update(buf), d.final()]).toString('utf8')
    JSON.parse(plain)
    return plain
  } catch {
    return text
  }
}

function postEapi(url, object, cookie = '') {
  const body = eapiBody(url, object)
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
          'X-Real-IP': '116.25.146.177',
          'X-Forwarded-For': '116.25.146.177',
          ...(cookie ? { Cookie: cookie } : {}),
        },
        timeout: 15000,
      },
      (res) => {
        let chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          let text = Buffer.concat(chunks).toString('utf8')
          let json = null
          try {
            json = JSON.parse(decryptMaybe(text))
          } catch {
            /* 保留原始 */
          }
          resolve({ status: res.statusCode, headers: res.headers, text, json })
        })
      },
    )
    req.on('timeout', () => req.destroy(new Error('超时')))
    req.on('error', reject)
    req.write(body)
    req.end()
  })
}

/** 生成一套"像真实客户端"的设备指纹 cookie，用于绕过 8821 风控 */
function makeDeviceCookie() {
  const nuid = crypto.randomBytes(16).toString('hex')
  return [
    `_ntes_nuid=${nuid}`,
    `_ntes_nnid=${nuid},${Date.now()}`,
    `WNMCID=${nuid.slice(0, 6)}.${Date.now()}.01.0`,
    'WEVNSM=1.0.0',
    'os=pc',
    'osver=Microsoft-Windows-10-Professional-build-19045-64bit',
    'appver=3.1.17.204416',
    'channel=netease',
    `deviceId=${crypto.randomBytes(26).toString('hex')}`,
  ].join('; ')
}

/** 从 set-cookie 头提取关键字段，合并成一条 Cookie（去重、MUSIC_U/__csrf 优先） */
function mergeCookies(setCookies, base = '') {
  const jar = {}
  for (const pair of base.split(';')) {
    const i = pair.indexOf('=')
    if (i > 0) jar[pair.slice(0, i).trim()] = pair.slice(i + 1).trim()
  }
  for (const raw of setCookies || []) {
    const pair = String(raw).split(';')[0]
    const i = pair.indexOf('=')
    if (i > 0) jar[pair.slice(0, i).trim()] = pair.slice(i + 1).trim()
  }
  return Object.entries(jar)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ')
}

/** 登录态必须包含的核心字段 */
export function isLoggedInCookie(cookie) {
  return !!cookie && /MUSIC_U=[^;]+/.test(cookie)
}

/** unikey → 设备指纹 cookie，扫码期间保持一致 */
const sessions = new Map()
const SESSION_TTL = 5 * 60 * 1000

/**
 * 创建扫码会话：拿 unikey + 生成二维码 PNG data URL。
 * @returns {{unikey, qrDataUrl}}  qrDataUrl 可直接给 <img src>
 */
export async function createLoginSession() {
  let device = makeDeviceCookie()

  // 注册匿名 token，拿 NMTID（风控要求）
  try {
    const anon = await postEapi('/api/register/anonimous', {}, device)
    device = mergeCookies(anon.headers['set-cookie'], device)
  } catch {
    /* 注册失败也继续，NMTID 不是硬性要求 */
  }

  const uni = await postEapi('/api/login/qrcode/unikey', { type: 3 }, device)
  const unikey = uni.json?.unikey || uni.json?.data?.unikey
  if (!unikey) throw new Error(`拿 unikey 失败：${JSON.stringify(uni.json).slice(0, 160)}`)

  const qrUrl = `https://music.163.com/login?codekey=${unikey}`
  const png = await QRCode.toBuffer(qrUrl, {
    width: 420,
    margin: 2,
    color: { dark: '#0b0b10', light: '#ffffff' },
  })

  // 清理过期 session
  const now = Date.now()
  for (const [k, v] of sessions) if (now - v.at > SESSION_TTL) sessions.delete(k)
  sessions.set(unikey, { cookie: device, at: now })

  return { unikey, qrDataUrl: `data:image/png;base64,${png.toString('base64')}` }
}

/**
 * 轮询扫码状态。
 * @returns {{code:number, cookie?:string, needPoll:boolean}}
 *   code 801=等待 802=已扫待确认 803=成功(带 cookie) 800=过期
 */
export async function checkLoginSession(unikey) {
  const session = sessions.get(unikey)
  if (!session) return { code: 800, needPoll: false, message: '二维码已过期，请重新获取' }
  if (Date.now() - session.at > SESSION_TTL) {
    sessions.delete(unikey)
    return { code: 800, needPoll: false, message: '二维码已过期，请重新获取' }
  }

  const r = await postEapi('/api/login/qrcode/client/login', { key: unikey, type: 3 }, session.cookie)
  let code = r.json?.code ?? r.json?.data?.code ?? 0
  // 8821 风控：提示用户但继续轮询（有时下一轮会过）
  if (code === 803) {
    const cookie = mergeCookies(r.headers['set-cookie'], session.cookie)
    sessions.delete(unikey)
    return { code, cookie, needPoll: false, message: '登录成功' }
  }
  if (code === 800) {
    sessions.delete(unikey)
    return { code, needPoll: false, message: '二维码已过期' }
  }
  const messages = {
    801: '等待扫码',
    802: '已扫码，请在手机上确认',
    8821: '触发风控，请重试或稍后再扫',
  }
  return { code, needPoll: true, message: messages[code] || `状态 ${code}` }
}

/** 校验 cookie 是否有效，返回账号信息 */
export async function getAccount(cookie) {
  if (!isLoggedInCookie(cookie)) return null
  const r = await postEapi('/api/w/nuser/account/get', {}, cookie)
  const id = r.json?.account?.id || r.json?.profile?.userId
  if (!id) return null
  return {
    userId: String(id),
    nickname: r.json.profile.nickname || '',
    avatar: r.json.profile.avatarUrl || '',
    vipType: r.json.account.vipType || 0,
  }
}

/** 获取"我的歌单"列表（带登录态可见私有歌单） */
export async function getUserPlaylists(cookie, uid, limit = 100) {
  if (!isLoggedInCookie(cookie)) throw new Error('请先登录')
  const target = uid || '0'
  const qs = new URLSearchParams({ uid: target, limit: String(limit), offset: '0' })
  // 这个接口是明文 GET，只需带 Cookie + Referer
  const text = await new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: 'music.163.com',
        path: `/api/user/playlist?${qs}`,
        method: 'GET',
        headers: {
          'User-Agent': UA,
          Referer: 'https://music.163.com/',
          Cookie: cookie,
        },
        timeout: 15000,
      },
      (res) => {
        let chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
      },
    )
    req.on('timeout', () => req.destroy(new Error('超时')))
    req.on('error', reject)
    req.end()
  })
  let json
  try {
    json = JSON.parse(text)
  } catch {
    throw new Error(`歌单列表解析失败：${text.slice(0, 80)}`)
  }
  if (json.code && json.code !== 200) throw new Error(json.message || `接口返回 ${json.code}`)
  return (json.playlist || []).map((p) => ({
    id: String(p.id),
    name: p.name || '未命名歌单',
    cover: p.coverImgUrl ? `${p.coverImgUrl}?param=200y200` : undefined,
    count: p.trackCount || 0,
    privacy: p.privacy || 0,
  }))
}
