#!/usr/bin/env node
/**
 * 通过 Git Data API 推送源码到 GitHub。
 * 本机 api.github.com 可达但 github.com:443 不通（git push 会超时），
 * 所以这里用 REST API 建 blob/tree/commit，再移动分支指针；产出的都是正常 commit。
 *
 *   node tools/push.mjs                 # 推送当前工作树到 main
 *   node tools/push.mjs "commit message"
 *   GH_REPO=owner/name GH_BRANCH=main node tools/push.mjs
 *
 * 认证复用 `gh auth token`（需 repo scope）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const REPO = process.env.GH_REPO || 'Marshall-Jimmy/rhymelens'
const BRANCH = process.env.GH_BRANCH || 'main'
const MESSAGE = process.argv[2] || `feat: update RhymeLens · ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`

const token = execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim()
if (!token) throw new Error('没有 GitHub token，请先 gh auth login')

async function api(endpoint, init = {}) {
  const res = await fetch(`https://api.github.com${endpoint}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      'User-Agent': 'rhymelens-push',
      ...(init.headers || {}),
    },
  })
  const text = await res.text()
  const data = text ? JSON.parse(text) : null
  if (!res.ok) {
    // 次要速率限制（并发建 blob 很容易触发）与 5xx 退避重试
    const retryable = res.status === 403 || res.status === 429 || res.status >= 500
    if (retryable && (init.__try || 0) < 4) {
      const wait = 1500 * Math.pow(2, init.__try || 0)
      await new Promise((r) => setTimeout(r, wait))
      return api(endpoint, { ...init, __try: (init.__try || 0) + 1 })
    }
    throw new Error(`${init.method || 'GET'} ${endpoint} → ${res.status} ${text.slice(0, 400)}`)
  }
  return data
}

async function pool(items, limit, fn) {
  const results = new Array(items.length)
  let cursor = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++
      results[i] = await fn(items[i])
    }
  }))
  return results
}

// 用 git 自己的忽略规则决定文件清单：cached（已跟踪） + others（未跟踪且未忽略）
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
  cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
}).split('\0').filter(Boolean).sort()
console.log(`→ ${REPO}@${BRANCH}：${files.length} 个文件`)

// 空仓库没有 ref，Git Data API 会失败，先用 contents API 播一个初始 commit
async function ensureInitialized() {
  try {
    await api(`/repos/${REPO}/git/ref/heads/${BRANCH}`)
  } catch (err) {
    if (!/40[49]/.test(err.message)) throw err
    await api(`/repos/${REPO}/contents/.gitkeep`, {
      method: 'PUT',
      body: JSON.stringify({ message: 'chore: initialize repository', content: '', branch: BRANCH }),
    })
    console.log('  已创建初始提交')
  }
}
await ensureInitialized()

/** 远端当前树的 path → blob sha，用来跳过没变的文件（否则每次全量上传，必撞速率限制） */
async function remoteBlobs() {
  try {
    const ref = await api(`/repos/${REPO}/git/ref/heads/${BRANCH}`)
    const commit = await api(`/repos/${REPO}/git/commits/${ref.object.sha}`)
    const tree = await api(`/repos/${REPO}/git/trees/${commit.tree.sha}?recursive=1`)
    const map = new Map()
    for (const t of tree.tree || []) if (t.type === 'blob') map.set(t.path, t.sha)
    return map
  } catch {
    return new Map()
  }
}
const existing = await remoteBlobs()

/** 本地内容 hash（与 GitHub 的 blob sha 同一套算法），用来判断要不要重传 */
function blobSha(file) {
  try {
    return execFileSync('git', ['hash-object', file], { cwd: ROOT, encoding: 'utf8' }).trim()
  } catch {
    return ''
  }
}

let done = 0
let reused = 0
const entries = await pool(files, 4, async (file) => {
  const local = blobSha(file)
  const hit = local && existing.get(file) === local
  if (hit) {
    reused += 1
    return { path: file, mode: '100644', type: 'blob', sha: local }
  }
  const buf = fs.readFileSync(path.join(ROOT, file))
  const blob = await api(`/repos/${REPO}/git/blobs`, {
    method: 'POST',
    body: JSON.stringify({ content: buf.toString('base64'), encoding: 'base64' }),
  })
  done += 1
  process.stdout.write(`\r  上传 ${done}（复用 ${reused}）/${files.length}`)
  return { path: file, mode: '100644', type: 'blob', sha: blob.sha }
})
process.stdout.write(`\n  共 ${files.length} 个文件，新上传 ${done} 个，复用 ${reused} 个\n`)

// 全量快照：清单外的文件在新 commit 中会被删除
const tree = await api(`/repos/${REPO}/git/trees`, {
  method: 'POST',
  body: JSON.stringify({ tree: entries }),
})

let parent = null
try {
  const ref = await api(`/repos/${REPO}/git/ref/heads/${BRANCH}`)
  parent = ref.object.sha
} catch (err) {
  if (!/40[49]/.test(err.message)) throw err
}

const commit = await api(`/repos/${REPO}/git/commits`, {
  method: 'POST',
  body: JSON.stringify({ message: MESSAGE, tree: tree.sha, parents: parent ? [parent] : [] }),
})

try {
  await api(`/repos/${REPO}/git/refs/heads/${BRANCH}`, {
    method: 'PATCH',
    body: JSON.stringify({ sha: commit.sha, force: true }),
  })
} catch (err) {
  if (!/42[12]|404/.test(err.message)) throw err
  await api(`/repos/${REPO}/git/refs`, {
    method: 'POST',
    body: JSON.stringify({ ref: `refs/heads/${BRANCH}`, sha: commit.sha }),
  })
}

console.log(`✓ ${commit.sha.slice(0, 7)} pushed`)
console.log(`  https://github.com/${REPO}/commit/${commit.sha}`)
