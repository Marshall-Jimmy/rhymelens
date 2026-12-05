import { build } from 'esbuild'
import { pathToFileURL } from 'node:url'
import fs from 'node:fs'
import path from 'node:path'

/**
 * 在 Node 里跑韵脚引擎（esbuild 把 TS 打成一个临时模块），
 * 用来快速核对判定质量，不用开浏览器。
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

const entry = path.resolve('tools/_scheme_entry.ts')
fs.writeFileSync(
  entry,
  `import { analyzeScheme } from '../src/core/rhyme/scheme'
import { SONGS } from '../src/data'
import { wuti } from '../src/data/songs/02-wuti'

const arg = process.argv[2]
const en = {
  id: 'en', title: 'EN fixture', artist: '', duration: 60, audio: '',
  lines: [
    'counting all the money',
    'she only want the honey',
    'I keep standing in the rain',
    'you keep landing on the plane',
    'hold on to the life',
    'sharp as a knife',
    'they running through the city',
    'such a pity, this city',
  ].map((text, i) => ({ id: i + 1, t: i * 3, text })),
}
const zh = {
  id: 'zh', title: 'ZH fixture', artist: '', duration: 60, audio: '',
  lines: [
    '我走过这条街的夜晚',
    '路灯照不亮我的孤单',
    '谁还记得那条街的夜晚',
    '时间把承诺都吹散',
    '只剩我还在原地打转',
    '像一段没结尾的片段',
    '还是那条街的夜晚吗',
  ].map((text, i) => ({ id: i + 1, t: i * 3, text })),
}
const rapgod = {
  id: 'rapgod', title: 'Rap God (fast part)', artist: 'Eminem', duration: 60, audio: '',
  lines: [
    "Uh, summa lumma, dooma lumma, you assumin' I'm a human",
    "What I gotta do to get it through to you I'm superhuman?",
    "Innovative and I'm made of rubber so that anything you say is ricochetin' off of me",
    "and it'll glue to you and I'm devastating, more than ever demonstrating",
    "How to give a motherfuckin' audience a feeling like it's levitating",
    'Never fading, and I know the haters are forever waiting',
    "For the day that they can say I fell off, they'll be celebrating",
    "'Cause I know the way to get 'em motivated",
    'I make elevating music, you make elevator music',
  ].map((text, i) => ({ id: i + 1, t: i * 3, text })),
}
const song = arg === 'en' ? en : arg === 'zh' ? zh : arg === 'rapgod' ? rapgod : arg ? SONGS.find(s => s.id === arg || s.title.includes(arg)) ?? wuti : wuti

const r = await analyzeScheme(song)
console.log('曲目', song.title, '行数', song.lines.length)
console.log('韵式', r.scheme)
console.log('统计', r.stats)
song.lines.forEach((l, i) => {
  const t = r.tags[i]
  const k = r.links[i]
  const mark = r.marks[i].map(m => l.text.slice(m.at, m.at + m.len)).join(' ')
  console.log(
    String(i + 1).padStart(2),
    (t ? (t.mod ? t.mod + '·' : '') + t.label : '—').padEnd(9),
    l.text.slice(0, 26).padEnd(28),
    k ? \`↔\${k.partner + 1} \${k.len}字 \${k.textA}/\${k.textB}\` : '',
    ' | ' + mark,
  )
})
`,
)

const out = path.resolve('tools/_scheme_bundle.mjs')
await build({ entryPoints: [entry], bundle: true, format: 'esm', outfile: out, plugins: [rawPlugin], logLevel: 'error' })
await import(pathToFileURL(out).href)
