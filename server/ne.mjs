/**
 * 网易云转发层（供本地服务与 Vite 共用）
 *
 * 为什么需要它：
 *  - music.163.com 的音频外链是 302 跳到 m*.music.126.net，浏览器直接请求会被跨域拦掉，
 *    结果就是「没有声音、没有波形」。
 *  - 放到同源的服务端来请求，就能跟随 302、透传 Range，把音频当普通静态文件喂给播放器。
 *  - 有些歌（VIP / 版权）官方外链直接 302 到 /404。这里按多条音源依次兜底：
 *      ① 官方 /api/song/enhance/player/url/v1（普通/已购歌曲，返回完整音频）
 *      ② ByFuns 解析（api.byfuns.top，免密钥，VIP 也能拿完整音源，支持多档音质）
 *      ③ Meting 公共解析（api.injahow.cn，VIP 一般给 30 秒试听）
 *      ④ 官方 outer/url 外链（最后兜底）
 *
 * 只做歌单、歌词、批量曲目详情、音源解析这几件事，不变成任意代理。
 */
import https from 'node:https'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { URL } from 'node:url'
import {
  createLoginSession,
  checkLoginSession,
  getAccount,
  getUserPlaylists,
  isLoggedInCookie,
} from './netease_auth.mjs'

const NE = 'https://music.163.com'
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const MAX_REDIRECT = 5
const METING = 'https://api.injahow.cn/meting/?server=netease&type=url&id='
/** ByFuns：免密钥，返回网易云 CDN 直链，VIP 曲目也能拿完整音源；level 可选 standard/higher/exhigh/lossless/hire */
const BYFUNS = 'https://api.byfuns.top/1/'
const BYFUNS_LEVEL = process.env.NE_AUDIO_LEVEL || 'exhigh'

/**
 * 自定义音源解析端点（可选，优先级仅次于官方 enhance）。
 * 公共解析站经常整体失效（2026-12 实测 ByFuns 504 / Meting 全空），
 * 若你自己部署了 NeteaseCloudMusicApiEnhanced / api-enhanced / NeteaseCloudMusicApi，
 * 填它的歌曲 URL 接口模板即可，用 {id} 作占位符。支持两种返回：
 *   - 纯文本直链（http(s)://...）
 *   - JSON：{ url } / { data: { url } } / { data: [{ url }] }
 * 例：NE_CUSTOM_API="http://127.0.0.1:3000/song/url/v1?id={id}&level=exhigh" node server/serve.mjs
 */
const CUSTOM_API = process.env.NE_CUSTOM_API || ''

/**
 * 可选：设置自己的网易云 Cookie（至少含 MUSIC_U）后，官方接口会优先返回该账号有权的高质量音源。
 * 不设也能用：官方 enhance + outer 双路通常够用；VIP/下架曲目则需要登录态或自定义解析端点。
 * 例：NETEASE_COOKIE="MUSIC_U=xxx; __csrf=yyy" node server/serve.mjs
 */
/**
 * 登录态来源优先级：环境变量 > 本地 .netease-cookie（扫码登录写入）。
 * .netease-cookie 已 gitignore，只存本地，不上传。
 */
const COOKIE_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.netease-cookie')
function loadCookie() {
  if (process.env.NETEASE_COOKIE) return process.env.NETEASE_COOKIE
  try {
    if (fs.existsSync(COOKIE_FILE)) return fs.readFileSync(COOKIE_FILE, 'utf8').trim()
  } catch {
    /* 读不到就当未登录 */
  }
  return ''
}
// 用 let：扫码登录成功后可运行时更新，不必重启服务
let NE_COOKIE = loadCookie()
function setCookie(cookie) {
  NE_COOKIE = cookie
  try {
    fs.writeFileSync(COOKIE_FILE, cookie, 'utf8')
  } catch {
    /* 写失败不影响本次会话 */
  }
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Range, Content-Type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, X-Audio-Source',
}

/**
 * 发一个请求，自动跟随重定向。
 * 返回 { res, finalUrl }，调用方负责消费 / 销毁 res。
 */
function request(target, options = {}, redirectLeft = MAX_REDIRECT) {
  const u = typeof target === 'string' ? new URL(target, NE) : target
  const mod = u.protocol === 'http:' ? http : https
  return new Promise((resolve, reject) => {
    const headers = {
      'User-Agent': UA,
      Accept: '*/*',
      ...(u.hostname === 'music.163.com' || u.hostname.endsWith('.music.126.net')
        ? { Referer: `${NE}/` }
        : {}),
      ...options.headers,
    }
    const req = mod.request(
      {
        host: u.hostname,
        port: u.port || undefined,
        path: u.pathname + u.search,
        method: options.method || 'GET',
        headers,
        timeout: options.timeout || 15000,
      },
      (res) => {
        const loc = res.headers.location
        const status = res.statusCode || 0
        if (status >= 300 && status < 400 && loc && redirectLeft > 0) {
          res.resume()
          // 301/302/303 转成 GET，307/308 保持原方法
          const method = status === 301 || status === 302 || status === 303 ? 'GET' : options.method || 'GET'
          const nextOpts = { ...options, method }
          if (method === 'GET') delete nextOpts.body
          request(new URL(loc, u), nextOpts, redirectLeft - 1).then(resolve, reject)
          return
        }
        resolve({ res, finalUrl: u.href })
      },
    )
    req.on('timeout', () => req.destroy(new Error('上游超时')))
    req.on('error', reject)
    if (options.body) req.write(options.body)
    req.end()
  })
}

function readBody(res, limit = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    res.on('data', (c) => {
      size += c.length
      if (size > limit) {
        res.destroy()
        reject(new Error('响应过大'))
        return
      }
      chunks.push(c)
    })
    res.on('end', () => resolve(Buffer.concat(chunks)))
    res.on('error', reject)
  })
}

async function sendJson(res, body, status = 200) {
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body))
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'public, max-age=600',
    ...CORS,
  })
  res.end(payload)
}

/** 把上游音频流直接接给播放器，保留 Range 语义 */
function sendAudio(res, req, upstreamRes, source) {
  const headers = {
    'Content-Type': upstreamRes.headers['content-type'] || 'audio/mpeg',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=3600',
    'X-Audio-Source': source,
    ...CORS,
  }
  const len = upstreamRes.headers['content-length']
  const range = upstreamRes.headers['content-range']
  if (len) headers['Content-Length'] = len
  if (range) headers['Content-Range'] = range

  res.writeHead(upstreamRes.statusCode === 206 ? 206 : 200, headers)
  upstreamRes.pipe(res)
  upstreamRes.on('error', () => res.destroy())
  req.on('close', () => upstreamRes.destroy())
}

/** 判断上游响应是不是真音频（而不是 404 页面 / JSON 错误） */
function looksLikeAudio(res) {
  const ct = String(res.headers['content-type'] || '').toLowerCase()
  if (ct.includes('audio/') || ct.includes('octet-stream')) return true
  const len = Number(res.headers['content-length'] || 0)
  return len > 100_000
}

/** POST 调官方增强接口，拿完整音源地址；带登录态时支持高音质档位 */
async function officialAudioUrl(id) {
  const levels = NE_COOKIE
    ? [process.env.NE_AUDIO_LEVEL || 'exhigh', 'standard'] // 登录态：先高音质，失败退标准
    : ['standard'] // 未登录只有标准档
  const lastErr = []
  for (const level of levels) {
    const body = `ids=${encodeURIComponent(JSON.stringify([Number(id)]))}&level=${level}&encodeType=mp3`
    const { res } = await request(`${NE}/api/song/enhance/player/url/v1`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(body),
        ...(NE_COOKIE ? { Cookie: NE_COOKIE } : {}),
      },
      body,
    })
    const raw = await readBody(res, 2 * 1024 * 1024)
    const j = JSON.parse(raw.toString('utf-8'))
    const item = j?.data?.[0]
    if (item?.code === 200 && item?.url) return item.url
    lastErr.push(`${level}:code ${item?.code ?? j?.code}`)
  }
  throw new Error(`官方无可用音源（${lastErr.join(', ')}）`)
}

/**
 * 按优先级找可用的音频流。
 * @returns {{res, source}}
 */
async function resolveAudio(id, reqHeaders) {
  const forward = {}
  if (reqHeaders.range) forward.Range = reqHeaders.range
  const failures = []

  // ① 官方增强接口：普通/已购歌曲能拿到完整音频
  try {
    const url = await officialAudioUrl(id)
    const hit = await request(url, { headers: forward })
    if (looksLikeAudio(hit.res)) return { res: hit.res, source: 'netease' }
    hit.res.resume()
    failures.push('official:no-audio')
  } catch (e) {
    failures.push('official:' + e.message)
  }

  // ② 官方外链：稳定、无第三方依赖，302 直接落到网易云 CDN。
  //    第三方解析站经常整体失效（2026-12 实测 ByFuns 504 / Meting 全空），
  //    把它提到兜底链第二位，官方增强接口失败时能立刻接上，不必先等第三方超时。
  //    VIP 曲目这里可能只给试听片段，但至少「能响」，比卡死强。
  try {
    const hit = await request(`${NE}/song/media/outer/url?id=${id}.mp3`, { headers: forward })
    if (looksLikeAudio(hit.res)) return { res: hit.res, source: 'outer' }
    hit.res.resume()
    failures.push('outer:no-audio')
  } catch (e) {
    failures.push('outer:' + e.message)
  }

  // ③ 自定义解析端点（用户自建 api-enhanced 等）：VIP/下架曲目的真正解法。
  if (CUSTOM_API) {
    try {
      const target = CUSTOM_API.replace('{id}', encodeURIComponent(id))
      const info = await request(target, { timeout: 10000 })
      const raw = (await readBody(info.res, 2 * 1024 * 1024)).toString('utf-8').trim()
      let direct = ''
      if (/^https?:\/\//.test(raw)) {
        direct = raw
      } else {
        try {
          const j = JSON.parse(raw)
          direct =
            j?.url || j?.data?.url || j?.data?.[0]?.url ||
            (typeof j?.data === 'string' && /^https?:\/\//.test(j.data) ? j.data : '')
        } catch {
          /* 非 JSON 也非直链，忽略 */
        }
      }
      if (/^https?:\/\//.test(direct)) {
        const hit = await request(direct, { headers: forward, timeout: 12000 })
        if (looksLikeAudio(hit.res)) return { res: hit.res, source: 'custom' }
        hit.res.resume()
        failures.push('custom:no-audio')
      } else {
        failures.push('custom:bad-response')
      }
    } catch (e) {
      failures.push('custom:' + e.message)
    }
  }

  // ④ ByFuns：免密钥解析，VIP 曲目常能拿到完整音源。短超时，挂了就快速跳过。
  try {
    const info = await request(`${BYFUNS}?id=${encodeURIComponent(id)}&level=${BYFUNS_LEVEL}`, { timeout: 6000 })
    const raw = await readBody(info.res, 64 * 1024)
    const direct = raw.toString('utf-8').trim()
    if (/^https?:\/\//.test(direct)) {
      const hit = await request(direct, { headers: forward, timeout: 8000 })
      if (looksLikeAudio(hit.res)) return { res: hit.res, source: 'byfuns' }
      hit.res.resume()
      failures.push('byfuns:no-audio')
    } else {
      failures.push('byfuns:' + direct.slice(0, 60))
    }
  } catch (e) {
    failures.push('byfuns:' + e.message)
  }

  // ⑤ Meting：公共解析，VIP 曲目给 30 秒试听，最后兜底。同样短超时。
  try {
    const hit = await request(METING + encodeURIComponent(id), { headers: forward, timeout: 6000 })
    if (looksLikeAudio(hit.res)) return { res: hit.res, source: 'meting' }
    hit.res.resume()
    failures.push('meting:no-audio')
  } catch (e) {
    failures.push('meting:' + e.message)
  }

  throw new Error(failures.join(' | '))
}

/** 与 Rust 代理同一份歌词结果契约：只有明确 200 才算无歌词 */
export function classifyLyric(status, text) {
  const retry = (reason) => ({ kind: 'retryable', reason })
  const unavailable = (reason) => ({ kind: 'unavailable', reason })
  if (!text || !text.trim()) return retry('上游返回空内容')
  if (status === 429 || status >= 500) return retry(`上游 HTTP ${status}`)
  if (status >= 400) return unavailable(`上游 HTTP ${status}`)
  let j
  try {
    j = JSON.parse(text)
  } catch {
    return retry('上游不是 JSON')
  }
  const code = Number.isFinite(j?.code) ? j.code : 200
  if (code === 200) {
    const lrc = typeof j?.lrc?.lyric === 'string' ? j.lrc.lyric : ''
    if (!lrc.trim()) return { kind: 'no_lyrics' }
    return {
      kind: 'ok',
      lrc,
      translated: typeof j?.tlyric?.lyric === 'string' ? j.tlyric.lyric : '',
    }
  }
  return code === 429 || code >= 500
    ? retry(`上游业务码 ${code}`)
    : unavailable(`上游业务码 ${code}`)
}

/**
 * connect 风格中间件：处理 /ne/*，其余交给下一个。
 */
export function createNeHandler() {
  return async function neHandler(req, res, next) {
    let parsed
    try {
      parsed = new URL(req.url || '/', 'http://127.0.0.1')
    } catch {
      return next ? next() : res.writeHead(400).end()
    }
    if (!parsed.pathname.startsWith('/ne/')) return next ? next() : res.writeHead(404).end()

    const p = parsed.pathname.slice(3)
    const ids = parsed.searchParams.get('id') || ''
    const cors = corsFor(req)
    // 账号/歌词批量属于高权限接口：拒绝任意网页来源读取
    if ((p.startsWith('/login/') || p === '/batch/lyrics') && !trustedOrigin(req)) {
      res.writeHead(403, cors).end('forbidden origin')
      return
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors).end()
      return
    }

    // ---------- 扫码登录 ----------
    // 生成二维码（返回 data URL，前端直接 <img src>）
    if (p === '/login/qr') {
      try {
        const r = await createLoginSession()
        // 二维码 session 的 cookie 不该被长缓存
        res.writeHead(200, { ...cors, 'Cache-Control': 'no-store' })
        res.end(JSON.stringify(r))
      } catch (e) {
        if (!res.headersSent) res.writeHead(502, cors)
        res.end('login qr failed: ' + (e?.message || 'unknown'))
      }
      return
    }
    // 轮询扫码状态；成功时写入 cookie 并即时生效
    if (p === '/login/check') {
      const key = parsed.searchParams.get('key') || ''
      if (!key) {
        res.writeHead(400, cors).end('missing key')
        return
      }
      try {
        const r = await checkLoginSession(key)
        if (r.code === 803 && r.cookie) setCookie(r.cookie)
        res.writeHead(200, { ...cors, 'Cache-Control': 'no-store' })
        res.end(JSON.stringify(r))
      } catch (e) {
        if (!res.headersSent) res.writeHead(502, cors)
        res.end('login check failed: ' + (e?.message || 'unknown'))
      }
      return
    }
    // 当前登录状态
    if (p === '/login/status') {
      try {
        const account = isLoggedInCookie(NE_COOKIE) ? await getAccount(NE_COOKIE) : null
        res.writeHead(200, { ...cors, 'Cache-Control': 'no-store' })
        res.end(JSON.stringify({ loggedIn: !!account, account }))
      } catch (e) {
        res.writeHead(200, { ...cors, 'Cache-Control': 'no-store' })
        res.end(JSON.stringify({ loggedIn: false, account: null }))
      }
      return
    }
    // 退出登录：清内存 + 删文件
    if (p === '/login/logout') {
      NE_COOKIE = ''
      try {
        if (fs.existsSync(COOKIE_FILE)) fs.unlinkSync(COOKIE_FILE)
      } catch {
        /* ignore */
      }
      res.writeHead(200, { ...cors, 'Cache-Control': 'no-store' })
      res.end(JSON.stringify({ ok: true }))
      return
    }
    // 我的歌单（带登录态可见私有歌单）
    if (p === '/login/playlists') {
      try {
        const uid = parsed.searchParams.get('uid') || ''
        const list = await getUserPlaylists(NE_COOKIE, uid)
        res.writeHead(200, { ...cors, 'Cache-Control': 'no-store' })
        res.end(JSON.stringify({ code: 200, playlists: list }))
      } catch (e) {
        if (!res.headersSent) res.writeHead(502, cors)
        res.end('playlists failed: ' + (e?.message || 'unknown'))
      }
      return
    }

    // 音源解析（前端统一走这里）
    if (p === '/parse/audio') {
      if (!/^\d+$/.test(ids)) {
        res.writeHead(400, cors).end('missing id')
        return
      }
      try {
        const hit = await resolveAudio(ids, req.headers)
        sendAudio(res, req, hit.res, hit.source)
      } catch (e) {
        if (!res.headersSent) res.writeHead(502, cors)
        res.end('audio unavailable: ' + (e?.message || 'unknown'))
      }
      return
    }

    // 封面代理：跨域封面无法在 canvas 取色，同源转发后才能 getImageData。
    // 白名单只放网易云图床，不做任意代理。
    if (p === '/cover') {
      const raw = parsed.searchParams.get('url') || ''
      let target
      try {
        target = new URL(raw)
      } catch {
        res.writeHead(400, cors).end('bad url')
        return
      }
      const host = target.hostname.toLowerCase()
      const allowed =
        host === 'music.126.net' ||
        host.endsWith('.music.126.net') ||
        host === '126.net' ||
        host.endsWith('.126.net')
      if (!allowed) {
        res.writeHead(403, cors).end('host not allowed')
        return
      }
      try {
        const hit = await request(target.toString(), { headers: { Referer: 'https://music.163.com/' } })
        const up = hit.res
        if (up.statusCode && up.statusCode >= 400) {
          up.resume()
          res.writeHead(up.statusCode, cors).end('upstream ' + up.statusCode)
          return
        }
        res.writeHead(200, {
          ...cors,
          'Content-Type': up.headers['content-type'] || 'image/jpeg',
          'Cache-Control': 'public, max-age=86400',
        })
        up.pipe(res)
      } catch (e) {
        if (!res.headersSent) res.writeHead(502, cors)
        res.end('cover unavailable')
      }
      return
    }

    // 短链解析：163cn.tv/bmDw4qsc 这类链接本身没有歌单 ID，
    // 要跟 302 才能拿到 music.163.com/.../playlist?id=...
    // 严格白名单，绝不当任意 URL 跳转代理。
    if (p === '/resolve') {
      const raw = parsed.searchParams.get('url') || ''
      let target
      try {
        target = new URL(raw)
      } catch {
        res.writeHead(400, cors).end('bad url')
        return
      }
      const host = target.hostname.toLowerCase()
      const allowed =
        host === '163cn.tv' ||
        host.endsWith('.163cn.tv') ||
        host === 'music.163.com' ||
        host.endsWith('.music.163.com')
      if (!allowed) {
        res.writeHead(403, cors).end('host not allowed')
        return
      }
      try {
        const { res: up, finalUrl } = await request(target.toString(), { method: 'HEAD' })
        up.resume()
        const m = finalUrl.match(/[?&]id=(\d+)/)
        // sendJson 自己会 stringify；传对象，别传已经 stringify 过的字符串（会被双重编码）
        await sendJson(res, { finalUrl, id: m ? m[1] : null })
      } catch (e) {
        if (!res.headersSent) res.writeHead(502, cors)
        res.end('resolve failed: ' + (e?.message || 'unknown'))
      }
      return
    }

    // 批量歌词：导入歌单时一次请求拿回整批，避免前端逐首串行往返。
    // 与桌面 Rust 代理同构：{ results: { id: { kind, lrc?, translated?, reason? } } }
    if (p === '/batch/lyrics') {
      const ids = (parsed.searchParams.get('ids') || '')
        .split(',')
        .filter((s) => /^\d+$/.test(s))
        .slice(0, 300)
      const results = {}
      let cursor = 0
      const worker = async () => {
        for (;;) {
          const i = cursor++
          if (i >= ids.length) return
          const id = ids[i]
          try {
            const { res: up } = await request(`${NE}/api/song/lyric?id=${id}&lv=-1&kv=-1&tv=-1`, {
              headers: NE_COOKIE ? { Cookie: NE_COOKIE } : {},
            })
            const text = (await readBody(up)).toString('utf8')
            results[id] = classifyLyric(up.statusCode || 200, text)
          } catch (e) {
            results[id] = { kind: 'retryable', reason: e?.message || '网络请求失败' }
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(8, Math.max(1, ids.length)) }, worker))
      await sendJson(res, { results })
      return
    }

    const isPlaylist = p === '/api/v6/playlist/detail'
    const isLyric = p === '/api/song/lyric'
    const isSongDetail = p === '/api/v3/song/detail'
    const isAudio = p === '/song/media/outer/url'

    if (!isPlaylist && !isLyric && !isSongDetail && !isAudio) {
      res.writeHead(404, cors).end('unsupported')
      return
    }

    try {
      const forward = {}
      if (isAudio && req.headers.range) forward.Range = req.headers.range

      let opts = { headers: forward }
      if (isSongDetail) {
        // 批量曲目详情：歌单只返回 trackIds，需要按 id 列表换详情
        let body = ''
        for await (const chunk of req) body += chunk
        if (!body) body = 'c=' + encodeURIComponent(parsed.searchParams.get('c') || '[]')
        opts = {
          method: 'POST',
          headers: {
            ...forward,
            'Content-Type': 'application/x-www-form-urlencoded',
            'Content-Length': Buffer.byteLength(body),
          },
          body,
        }
      }

      const { res: up } = await request(NE + p + parsed.search, opts)
      if (up.statusCode && up.statusCode >= 400) {
        up.resume()
        res.writeHead(up.statusCode, cors).end('upstream ' + up.statusCode)
        return
      }
      if (isAudio) {
        // 兼容旧调用：外链若 404，则转给解析链
        if (!looksLikeAudio(up)) {
          up.resume()
          const hit = await resolveAudio(parsed.searchParams.get('id')?.replace(/\.mp3$/, '') || '', req.headers)
          sendAudio(res, req, hit.res, hit.source)
          return
        }
        sendAudio(res, req, up, 'outer')
      } else {
        const body = await readBody(up)
        await sendJson(res, body)
      }
    } catch (e) {
      if (!res.headersSent) res.writeHead(502, cors)
      res.end('proxy error: ' + (e?.message || 'unknown'))
    }
  }
}
