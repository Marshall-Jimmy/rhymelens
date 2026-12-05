/**
 * 本地运行时：静态站点 + 网易云转发
 *
 * 用 node 直接跑，不依赖 vite，启动快、也没有 dev 依赖。
 * 用法：node server/serve.mjs [port]
 */
import http from 'node:http'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createNeHandler } from './ne.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const PORT = Number(process.argv[2] || process.env.PORT || 4173)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon',
}

const ne = createNeHandler()

function safeJoin(base, target) {
  const p = path.normalize(path.join(base, decodeURIComponent(target)))
  return p.startsWith(base) ? p : null
}

async function serveFile(req, res, filePath) {
  const stat = await fsp.stat(filePath)
  const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream'
  const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`

  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { ETag: etag }).end()
    return
  }

  const range = req.headers.range
  if (range && type.startsWith('audio/')) {
    const m = /bytes=(\d*)-(\d*)/.exec(range)
    if (m) {
      const start = m[1] ? Number(m[1]) : 0
      const end = m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1
      if (start <= end) {
        res.writeHead(206, {
          'Content-Type': type,
          'Content-Range': `bytes ${start}-${end}/${stat.size}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': end - start + 1,
          ETag: etag,
        })
        fs.createReadStream(filePath, { start, end }).pipe(res)
        return
      }
    }
  }

  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': stat.size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': type.startsWith('audio/') || type.startsWith('image/') ? 'public, max-age=86400' : 'no-cache',
    ETag: etag,
  })
  fs.createReadStream(filePath).pipe(res)
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1')

  // 转发层优先
  if (url.pathname.startsWith('/ne/')) {
    ne(req, res, () => res.writeHead(404).end('not found'))
    return
  }

  const filePath = safeJoin(ROOT, url.pathname === '/' ? '/index.html' : url.pathname)
  if (filePath) {
    try {
      const stat = await fsp.stat(filePath)
      if (stat.isFile()) {
        await serveFile(req, res, filePath)
        return
      }
    } catch {
      /* 落到 index.html */
    }
  }

  // SPA 回退
  try {
    await serveFile(req, res, path.join(ROOT, 'index.html'))
  } catch {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('dist/index.html 不存在，先运行 npm run build')
  }
})

server.listen(PORT, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${PORT}/`
  console.log(`韵镜 RhymeLens → ${url}`)
  if (process.argv.includes('--open') && process.platform === 'win32') {
    import('node:child_process').then(({ exec }) => exec(`start "" "${url}"`))
  }
})
