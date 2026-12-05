import { build } from 'esbuild'
import { pathToFileURL } from 'node:url'
import fs from 'node:fs'
import path from 'node:path'

/**
 * 把引擎标注和原视频人工标注逐字对比，用来调参。
 * 用法：node tools/compare_marks.mjs [曲目号]
 */

const rawPlugin = {
  name: 'raw',
  setup(b) {
    b.onResolve({ filter: /\?raw$/ }, (args) => ({
      path: path.resolve(args.resolveDir, args.path.replace(/\?raw$/, '')),
      namespace: 'raw',
    }))
    b.onLoad({ filter: /.*/, namespace: 'raw' }, (args) => ({
      contents: `export default ${JSON.stringify(fs.readFileSync(args.path, 'utf8'))}`,
      loader: 'js',
    }))
  },
}

const entry = path.resolve('tools/_cmp_entry.ts')
const out = path.resolve('tools/_cmp_bundle.mjs')
fs.writeFileSync(
  entry,
  `import { analyzeScheme } from '../src/core/rhyme/scheme'
import { SONGS } from '../src/data'
export async function run() {
  const res = []
  for (const song of SONGS) {
    if (!song.lines.some((l) => l.marks?.length)) continue
    const a = await analyzeScheme(song)
    res.push({ id: song.id, title: song.title, lines: song.lines.map((l, i) => ({
      text: l.text,
      manual: l.marks ?? [],
      engine: a.marks[i] ?? [],
      tag: a.tags[i]?.label ?? '',
      mod: a.tags[i]?.mod ?? '',
    })) })
  }
  return res
}
`,
)
await build({
  entryPoints: [entry],
  bundle: true,
  format: 'esm',
  outfile: out,
  plugins: [rawPlugin],
  logLevel: 'error',
})
const { run } = await import(pathToFileURL(out).href)
const all = await run()
const only = process.argv[2]

function cover(marks) {
  const set = new Set()
  for (const m of marks) for (let i = 0; i < (m.len || 1); i++) set.add(m.at + i)
  return set
}

let totalHit = 0
let totalManual = 0
let totalEngine = 0
for (const song of all) {
  if (only && song.id !== only && !song.title.includes(only)) continue
  let hit = 0
  let man = 0
  let eng = 0
  const wrong = []
  for (const [i, l] of song.lines.entries()) {
    const a = cover(l.manual)
    const b = cover(l.engine)
    for (const x of a) man++
    for (const x of b) eng++
    for (const x of a) if (b.has(x)) hit++
    const extra = [...b].filter((x) => !a.has(x))
    const miss = [...a].filter((x) => !b.has(x))
    if (extra.length || miss.length) {
      wrong.push(
        `  ${String(i + 1).padStart(2)} ${l.text}\n` +
          `      人工: ${markChars(l.text, a)}\n` +
          `      引擎: ${markChars(l.text, b)}  ${l.tag}${l.mod ? '·' + l.mod : ''}`,
      )
    }
  }
  totalHit += hit
  totalManual += man
  totalEngine += eng
  console.log(
    `\n=== ${song.title} (${song.id}) ===\n` +
      `人工 ${man} 字 / 引擎 ${eng} 字 / 命中 ${hit}  ` +
      `召回 ${((hit / Math.max(man, 1)) * 100).toFixed(0)}%  精确 ${((hit / Math.max(eng, 1)) * 100).toFixed(0)}%`,
  )
  console.log(wrong.slice(0, 12).join('\n'))
}
console.log(
  `\n合计: 人工 ${totalManual} / 引擎 ${totalEngine} / 命中 ${totalHit}  ` +
    `召回 ${((totalHit / Math.max(totalManual, 1)) * 100).toFixed(1)}%  ` +
    `精确 ${((totalHit / Math.max(totalEngine, 1)) * 100).toFixed(1)}%`,
)

function markChars(text, set) {
  return [...text].map((c, i) => (set.has(i) ? `[${c}]` : c)).join('')
}
