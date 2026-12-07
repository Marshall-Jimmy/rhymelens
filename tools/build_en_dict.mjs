/**
 * 生成英文韵脚词典（CMUdict → 紧凑 TSV）
 *
 * 与旧版的关键差别：
 *   1. 保留重音数字（0/1/2）。严格档从「最后一个有重音的元音」比到词尾，
 *      避免 nation/motion 只比弱读 AHN 得出过强结论。
 *   2. 保留多读音（最多 3 个），read 同时有 EH1D（过去式）与 IY1D（现在式）。
 *      读音歧义词标 multi=true，运行时按低置信度处理，不与单读音命中混算。
 *   3. 每个词输出：word \t 严格韵尾(逗号分隔) \t 弱读韵尾(逗号分隔)
 *
 * 输出例：
 *   money   EY1|IY0            （弱读尾单独记，仅作候选）
 *   read    EH1D,IY1D
 *   nation  EY1SH|AH0N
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
  execFileSync('curl', ['-sL', '--max-time', '180', '--noproxy', '*', '-o', file, url])
}

// 功能词的多读音只是强弱读变体（to = UW1/IH0/AH0），不构成语义歧义，
// 取第一读音即可；若也标 ambiguous，会把 do to / to you 这类正常韵脚排除掉。
const FUNCTION_WORDS = new Set([
  'the', 'of', 'to', 'and', 'a', 'an', 'in', 'on', 'at', 'for', 'is', 'are', 'was', 'were',
  'be', 'been', 'being', 'as', 'or', 'but', 'if', 'so', 'no', 'not', 'do', 'does', 'did',
  'have', 'has', 'had', 'will', 'would', 'can', 'could', 'shall', 'should', 'may', 'might',
  'with', 'from', 'by', 'it', 'its', 'you', 'your', 'we', 'our', 'they', 'their', 'he', 'she',
  'his', 'her', 'i', 'me', 'my', 'us', 'them', 'this', 'that', 'these', 'those', 'there',
])

const VOWELS = new Set([
  'AA', 'AE', 'AH', 'AO', 'AW', 'AY', 'EH', 'ER', 'EY', 'IH', 'IY', 'OW', 'OY', 'UH', 'UW',
])
const MAX_SYL = 3
const MAX_PRON = 3
const base = (p) => p.replace(/[0-9]/g, '')

/** 把音素序列切成「元音+其后辅音」的音节韵尾串，保留重音数字 */
function rimes(phonemes) {
  const out = []
  for (let i = 0; i < phonemes.length; i++) {
    const p = phonemes[i]
    if (!VOWELS.has(base(p))) continue
    let key = p // 含重音数字
    let j = i + 1
    while (j < phonemes.length && !VOWELS.has(base(phonemes[j]))) {
      key += phonemes[j]
      j++
    }
    out.push(key)
    i = j - 1
  }
  return out
}

/** 从最后重音元音切到词尾；无重音则退回最后一个音节 */
function strictTail(syllables) {
  let last = -1
  for (let i = 0; i < syllables.length; i++) {
    const s = syllables[i]
    if (/[12]/.test(s)) last = i
  }
  if (last < 0) last = syllables.length - 1
  return syllables.slice(last).slice(-MAX_SYL)
}

function parseDict(text) {
  const map = new Map()
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith(';;;')) continue
    const sp = line.indexOf(' ')
    if (sp < 0) continue
    let word = line.slice(0, sp).toLowerCase()
    if (word.endsWith("'s") || word.endsWith("'")) continue // 跳过所有格
    word = word.replace(/[^a-z']/g, '')
    if (!word) continue
    // 多读音：read / read(2) 都收，去重
    const key = word.replace(/\(\d+\)$/, '')
    const phones = line.slice(sp + 1).split(/\s+/).filter(Boolean)
    const syllables = rimes(phones)
    if (!syllables.length) continue
    if (!map.has(key)) map.set(key, [])
    const arr = map.get(key)
    if (arr.length < MAX_PRON) arr.push(strictTail(syllables))
  }
  return map
}

ensure(DICT, 'https://gh-proxy.com/https://raw.githubusercontent.com/cmusphinx/cmudict/master/cmudict.dict')
ensure(FREQ, 'https://gh-proxy.com/https://raw.githubusercontent.com/first20hours/google-10000-english/master/google-10000-english.txt')

const dict = parseDict(fs.readFileSync(DICT, 'utf8'))
const freq = fs
  .readFileSync(FREQ, 'utf8')
  .split('\n')
  .map((w) => w.trim().toLowerCase())
  .filter(Boolean)

// 输出：word \t 严格韵尾(逗号分隔多读音)
const out = {}
let hit = 0
let multi = 0
for (const w of freq) {
  let prons = dict.get(w)
  if (!prons?.length) continue
  hit++
  if (FUNCTION_WORDS.has(w)) {
    // 功能词取「有重音的读音」（the → EY1 而非弱读 AH0），与旧词典行为一致，
    // 避免 the/a 弱读同形把 life/knife 的单押撑成双押。
    const stressed = prons.filter((p) => p.some((s) => /[12]/.test(s)))
    prons = (stressed.length ? stressed : prons).slice(0, 1)
  }
  if (prons.length > 1) multi++
  out[w] = prons.map((p) => p.join('|')).join(',')
}

fs.writeFileSync(OUT, Object.entries(out).map(([w, k]) => `${w}\t${k}`).join('\n'))
const kb = (fs.statSync(OUT).size / 1024).toFixed(0)
console.log(`cmudict ${dict.size} 词 → 常用词命中 ${hit}/${freq.length}（多读音 ${multi}），输出 ${kb}KB`)
for (const w of ['money', 'honey', 'read', 'seed', 'nation', 'motion', 'life', 'knife']) {
  console.log(w.padEnd(9), out[w] ?? '(missing)')
}
