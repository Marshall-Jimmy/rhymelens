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
import { URL } from 'node:url'

const NE = 'https://music.163.com'
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const MAX_REDIRECT = 5
const METING = 'https://api.injahow.cn/meting/?server=netease&type=url&id='
/** ByFuns：免密钥，返回网易云 CDN 直链，VIP 曲目也能拿完整音源；level 可选 standard/higher/exhigh/lossless/hire */
const BYFUNS = 'https://api.byfuns.top/1/'
const BYFUNS_LEVEL = process.env.NE_AUDIO_LEVEL || 'exhigh'

/**
 * 可选：设置自己的网易云 Cookie（至少含 MUSIC_U）后，官方接口会优先返回该账号有权的高质量音源。
 * 不设也能用：ByFuns 兜底通常能拿到 VIP 完整音源，再退一步才是 Meting 的 30 秒试听。
 * 例：NETEASE_COOKIE="MUSIC_U=xxx; __csrf=yyy" node server/serve.mjs
 */
const NE_COOKIE = process.env.NETEASE_COOKIE || ''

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
      ...(u.hostname === 'music.163.com' ? { Referer: `${NE}/` } : {}),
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

/** POST 调官方增强接口，拿完整音源地址 */
async function officialAudioUrl(id) {
  const body = `ids=${encodeURIComponent(JSON.stringify([Number(id)]))}&level=standard&encodeType=mp3`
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
  throw new Error(`官方无可用音源（code ${item?.code ?? j?.code}）`)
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

  // ② ByFuns：免密钥解析，VIP 曲目常能拿到完整音源（优于 Meting 的试听）
  try {
    const info = await request(`${BYFUNS}?id=${encodeURIComponent(id)}&level=${BYFUNS_LEVEL}`)
    const raw = await readBody(info.res, 64 * 1024)
    const direct = raw.toString('utf-8').trim()
    if (/^https?:\/\//.test(direct)) {
      const hit = await request(direct, { headers: forward })
      if (looksLikeAudio(hit.res)) return { res: hit.res, source: 'byfuns' }
      hit.res.resume()
      failures.push('byfuns:no-audio')
    } else {
      failures.push('byfuns:' + direct.slice(0, 60))
    }
  } catch (e) {
    failures.push('byfuns:' + e.message)
  }

  // ③ Meting：公共解析，VIP 曲目给 30 秒试听，至少能播
  try {
    const hit = await request(METING + encodeURIComponent(id), { headers: forward })
    if (looksLikeAudio(hit.res)) return { res: hit.res, source: 'meting' }
    hit.res.resume()
    failures.push('meting:no-audio')
  } catch (e) {
    failures.push('meting:' + e.message)
  }

  // ④ 官方外链：部分老歌仍能直出
  try {
    const hit = await request(`${NE}/song/media/outer/url?id=${id}.mp3`, { headers: forward })
    if (looksLikeAudio(hit.res)) return { res: hit.res, source: 'outer' }
    hit.res.resume()
    failures.push('outer:no-audio')
  } catch (e) {
    failures.push('outer:' + e.message)
  }

  throw new Error(failures.join(' | '))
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

    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS).end()
      return
    }

    // 音源解析（前端统一走这里）
    if (p === '/parse/audio') {
      if (!/^\d+$/.test(ids)) {
        res.writeHead(400, CORS).end('missing id')
        return
      }
      try {
        const hit = await resolveAudio(ids, req.headers)
        sendAudio(res, req, hit.res, hit.source)
      } catch (e) {
        if (!res.headersSent) res.writeHead(502, CORS)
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
        res.writeHead(400, CORS).end('bad url')
        return
      }
      const host = target.hostname.toLowerCase()
      const allowed =
        host === 'music.126.net' ||
        host.endsWith('.music.126.net') ||
        host === '126.net' ||
        host.endsWith('.126.net')
      if (!allowed) {
        res.writeHead(403, CORS).end('host not allowed')
        return
      }
      try {
        const hit = await request(target.toString(), { headers: { Referer: 'https://music.163.com/' } })
        const up = hit.res
        if (up.statusCode && up.statusCode >= 400) {
          up.resume()
          res.writeHead(up.statusCode, CORS).end('upstream ' + up.statusCode)
          return
        }
        res.writeHead(200, {
          ...CORS,
          'Content-Type': up.headers['content-type'] || 'image/jpeg',
          'Cache-Control': 'public, max-age=86400',
        })
        up.pipe(res)
      } catch (e) {
        if (!res.headersSent) res.writeHead(502, CORS)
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
        res.writeHead(400, CORS).end('bad url')
        return
      }
      const host = target.hostname.toLowerCase()
      const allowed =
        host === '163cn.tv' ||
        host.endsWith('.163cn.tv') ||
        host === 'music.163.com' ||
        host.endsWith('.music.163.com')
      if (!allowed) {
        res.writeHead(403, CORS).end('host not allowed')
        return
      }
      try {
        const { res: up, finalUrl } = await request(target.toString(), { method: 'HEAD' })
        up.resume()
        const m = finalUrl.match(/[?&]id=(\d+)/)
        // sendJson 自己会 stringify；传对象，别传已经 stringify 过的字符串（会被双重编码）
        await sendJson(res, { finalUrl, id: m ? m[1] : null })
      } catch (e) {
        if (!res.headersSent) res.writeHead(502, CORS)
        res.end('resolve failed: ' + (e?.message || 'unknown'))
      }
      return
    }

    const isPlaylist = p === '/api/v6/playlist/detail'
    const isLyric = p === '/api/song/lyric'
    const isSongDetail = p === '/api/v3/song/detail'
    const isAudio = p === '/song/media/outer/url'

    if (!isPlaylist && !isLyric && !isSongDetail && !isAudio) {
      res.writeHead(404, CORS).end('unsupported')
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
        res.writeHead(up.statusCode, CORS).end('upstream ' + up.statusCode)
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
      if (!res.headersSent) res.writeHead(502, CORS)
      res.end('proxy error: ' + (e?.message || 'unknown'))
    }
  }
}
