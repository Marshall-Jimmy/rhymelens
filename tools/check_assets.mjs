#!/usr/bin/env node
/** 构建前素材索引校验：只检查存在性与路径一致性，不判断授权（见 ASSETS.md） */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const songsDir = path.join(ROOT, 'src/data/songs')
const problems = []
let count = 0
for (const file of fs.readdirSync(songsDir).filter((f) => f.endsWith('.ts'))) {
  const src = fs.readFileSync(path.join(songsDir, file), 'utf8')
  const audio = /audio:\s*'([^']+)'/.exec(src)?.[1]
  const cover = /cover:\s*'([^']+)'/.exec(src)?.[1]
  if (!audio) problems.push(`${file}: 缺少 audio 路径`)
  else if (!fs.existsSync(path.join(ROOT, 'public', audio.replace(/^\//, '')))) problems.push(`${file}: 音频不存在 ${audio}`)
  if (cover && /^\/covers\//.test(cover) && !fs.existsSync(path.join(ROOT, 'public', cover.replace(/^\//, '')))) {
    problems.push(`${file}: 封面不存在 ${cover}`)
  }
  count++
}
if (!fs.existsSync(path.join(ROOT, 'ASSETS.md'))) problems.push('缺少 ASSETS.md 素材授权说明')
if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log(`✓ ${count} 首内置曲目的素材索引完整（授权状态见 ASSETS.md）`)
