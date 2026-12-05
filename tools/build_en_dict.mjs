/**
 * 生成英文韵脚词典（CMUdict → 紧凑 JSON）
 *
 * 只保留常用词（google-10000），每个词记「韵尾音节序列」：
 *   money  /M AH1 N IY0/  →  AHN|IY
 *   honey  /HH AH1 N IY0/ →  AHN|IY      → 双押
 *   standing /S T AE1 N D IH0 NG/ → AEND|IHNG
 *
 * 用法：node tools/build_en_dict.mjs
 */
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DICT = path.join(ROOT, 'tools/dict/cmudict.dict')
const FREQ = path.join(ROOT, 'tools/dict/google-10000.txt')
const OUT = path.join(ROOT, 'src/data/en-rhyme.txt')

function ensure(file, url) {
  if (fs.existsSync(file)) return
  fs.mkdirSync(path.dirname(file), { recursive: true })
  console.log('下载', path.basename(file))
  const r = execFileSync('curl', ['-sL', '--max-time', '180', '--noproxy', '*', '-o', file, url])
  return r
}

const VOWELS = new Set([
  'AA', 'AE', 'AH', 'AO', 'AW', 'AY', 'EH', 'ER', 'EY', 'IH', 'IY', 'OW', 'OY', 'UH', 'UW',
])
const MAX_SYL = 3

const base = (p) => p.replace(/\d/g, '')

function rimes(phonemes) {
  const out = []
  for (let i = 0; i < phonemes.length; i++) {
    if (!VOWELS.has(base(phonemes[i]))) continue
    let key = base(phonemes[i])
    let j = i + 1
    while (j < phonemes.length && !VOWELS.has(base(phonemes[j]))) {
      key += base(phonemes[j])
      // 词尾的单个辅音保留，连续辅音也只保留，够区分
      j++
    }
    out.push(key)
    i = j - 1
  }
  return out
}

function parseDict(text) {
  const map = new Map()
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith(';;;')) continue
    const sp = line.indexOf(' ')
    if (sp < 0) continue
    let word = line.slice(0, sp).toLowerCase()
    if (word.endsWith(')')) continue // 取第一读音
    word = word.replace(/[^a-z']/g, '')
    if (!word) continue
    const phones = line
      .slice(sp + 1)
      .split(/\s+/)
      .filter(Boolean)
    const r = rimes(phones)
    if (!r.length) continue
    map.set(word, r.slice(-MAX_SYL))
  }
  return map
}

// 词典不入库，缺了就现拉（这一步需要网络）
ensure(DICT, 'https://gh-proxy.com/https://raw.githubusercontent.com/cmusphinx/cmudict/master/cmudict.dict')
ensure(FREQ, 'https://gh-proxy.com/https://raw.githubusercontent.com/first20hours/google-10000-english/master/google-10000-english.txt')

const dict = parseDict(fs.readFileSync(DICT, 'utf8'))
const freq = fs
  .readFileSync(FREQ, 'utf8')
  .split('\n')
  .map((w) => w.trim().toLowerCase())
  .filter(Boolean)

const out = {}
let hit = 0
for (const w of freq) {
  const r = dict.get(w)
  if (!r) continue
  hit++
  out[w] = r.join('|')
}

// 用「每行 word\t韵尾1|韵尾2」的纯文本：gzip 后只有 JSON 进 JS 包的三分之一
fs.writeFileSync(OUT, Object.entries(out).map(([w, k]) => `${w}\t${k}`).join('\n'))
const kb = (fs.statSync(OUT).size / 1024).toFixed(0)
console.log(`cmudict ${dict.size} 词 → 常用词命中 ${hit}/${freq.length}，输出 ${kb}KB`)

for (const w of ['money', 'honey', 'standing', 'landing', 'life', 'knife', 'me', 'see', 'rhyme', 'time']) {
  console.log(w.padEnd(9), dict.get(w)?.join('|') ?? '(missing)')
}
