#!/usr/bin/env node
/**
 * 发布 RhymeLens 到 GitHub Release（幂等）。
 * 本机 github.com:443 不通，走 api.github.com + uploads.github.com REST API。
 *
 *   node tools/release.mjs            # 默认 dry-run：只列出产物与版本校验
 *   node tools/release.mjs --publish  # 确认后真正上传
 *   GH_REPO=owner/name node tools/release.mjs
 *
 * 行为：
 *  1. 读取 releases/v<版本>/ 下的全部文件；
 *  2. 若同名 tag 的 Release 已存在则复用，否则新建；
 *  3. 同名 asset 先删再传（保证重跑后内容与本地一致）；
 *  4. 校验上传后的 asset 数量与本地一致。
 * 认证复用 gh auth token。
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const VER = PKG.version
const REPO = process.env.GH_REPO || 'Marshall-Jimmy/rhymelens'
const TAG = `v${VER}`
const DIR = path.join(ROOT, 'releases', TAG)
const PUBLISH = process.argv.includes('--publish')
const dryRun = !PUBLISH

// 版本一致性：package.json / tauri.conf.json / updater 都必须对齐
const tauri = JSON.parse(fs.readFileSync(path.join(ROOT, 'src-tauri/tauri.conf.json'), 'utf8'))
if (tauri.version !== VER) throw new Error(`版本不一致：package.json=${VER} tauri.conf.json=${tauri.version}`)

if (!fs.existsSync(DIR)) throw new Error(`找不到产物目录：${DIR}（先跑 npm run package）`)
const files = fs.readdirSync(DIR).filter((n) => fs.statSync(path.join(DIR, n)).isFile()).sort()
if (!files.length) throw new Error(`${DIR} 是空的`)

async function api(endpoint, init = {}) {
  const res = await fetch(`https://api.github.com${endpoint}`, {
    ...init,
    headers: { ...headers, 'Content-Type': 'application/json', ...(init.headers || {}) },
  })
  const text = await res.text()
  const data = text ? JSON.parse(text) : null
  if (!res.ok) throw new Error(`${init.method || 'GET'} ${endpoint} → ${res.status} ${text.slice(0, 500)}`)
  return data
}

console.log(`→ ${REPO} ${TAG}：${files.length} 个 asset`)
for (const n of files) console.log(`   ${(fs.statSync(path.join(DIR, n)).size / 1024 / 1024).toFixed(2)} MB  ${n}`)
if (dryRun) {
  console.log('\n[dry-run] 未上传任何内容。确认清单后加 --publish 才真正发布。')
  process.exit(0)
}

const token = execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim()
if (!token) throw new Error('没有 GitHub token，请先 gh auth login')
const headers = {
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'rhymelens-release',
}


// 已存在则复用，否则新建
let release
try {
  release = await api(`/repos/${REPO}/releases/tags/${TAG}`)
  console.log(`  复用已有 Release #${release.id}`)
} catch (err) {
  if (!/404/.test(err.message)) throw err
  release = await api(`/repos/${REPO}/releases`, {
    method: 'POST',
    body: JSON.stringify({
      tag_name: TAG,
      name: `韵镜 RhymeLens ${TAG}`,
      body: [
        `RhymeLens ${TAG}`,
        '',
        '- 应用内扫码登录（网易云），登录态本地持久化',
        '- 登录后导入自己的歌单（含私密歌单）',
        '- 网页版与桌面版行为一致',
        '',
        '下载：便携版解压即用；安装版支持自动更新。校验见 SHA256SUMS.txt。',
      ].join('\n'),
      draft: false,
      prerelease: false,
    }),
  })
  console.log(`  新建 Release #${release.id}`)
}

// 同名 asset 先删后传，保证幂等
const existing = await api(`/repos/${REPO}/releases/${release.id}/assets?per_page=100`)
for (const a of existing) {
  if (files.includes(a.name)) {
    await api(`/repos/${REPO}/releases/assets/${a.id}`, { method: 'DELETE' })
    console.log(`  删除旧 asset: ${a.name}`)
  }
}

for (const name of files) {
  const buf = fs.readFileSync(path.join(DIR, name))
  const url = `https://uploads.github.com/repos/${REPO}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'rhymelens-release',
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(buf.length),
    },
    body: buf,
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`上传 ${name} → ${res.status} ${text.slice(0, 400)}`)
  let size = 0
  try { size = JSON.parse(text).size } catch {}
  if (size !== buf.length) throw new Error(`${name} 上传大小不符：本地 ${buf.length} / 远端 ${size}`)
  console.log(`  ✓ ${name} (${(buf.length / 1024 / 1024).toFixed(2)} MB)`)
}

const final = await api(`/repos/${REPO}/releases/${release.id}/assets?per_page=100`)
const remoteNames = final.map((a) => a.name).sort()
if (JSON.stringify(remoteNames) !== JSON.stringify(files)) {
  throw new Error(`asset 不一致：本地 ${files.join(',')} / 远端 ${remoteNames.join(',')}`)
}
console.log(`\n✓ 发布完成：https://github.com/${REPO}/releases/tag/${TAG}`)
console.log(`  ${remoteNames.length} 个 asset 校验通过`)
