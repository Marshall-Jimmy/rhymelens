#!/usr/bin/env node
/**
 * 打包 RhymeLens：每个版本产出「便携版 zip + 安装包 exe」，并只保留最近 3 个版本。
 *
 *   node tools/package.mjs            # 构建 + 打包 + 清理旧版本
 *   node tools/package.mjs --no-build # 复用现有构建产物，只做打包
 *
 * 产物：releases/v0.1.0/
 *   RhymeLens_0.1.0_x64-portable.zip   便携版（exe + 使用说明，解压即用）
 *   RhymeLens_0.1.0_x64-setup.exe      NSIS 安装包
 *   RhymeLens_0.1.0_x64-setup.exe.sig  更新签名
 *   latest.json                        Tauri updater 端点文件
 *   SHA256SUMS.txt                     文件校验和
 *
 * 签名私钥放在仓库外，默认 C:/Users/cronu/Documents/Workspace/.rhymelens-keys/rhymelens.key，
 * 可用 TAURI_SIGNING_PRIVATE_KEY 环境变量覆盖。丢失私钥后无法为已安装用户发布更新。
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const VERSION = PKG.version
const RELEASES = path.join(ROOT, 'releases')
const OUT = path.join(RELEASES, `v${VERSION}`)
const NO_BUILD = process.argv.includes('--no-build')
const REPO = process.env.RHYMELENS_REPO || 'Marshall-Jimmy/rhymelens'
const KEY = process.env.TAURI_SIGNING_PRIVATE_KEY
  || path.join(path.dirname(ROOT), '.rhymelens-keys', 'rhymelens.key')
const FFMPEG_BIN = path.join(ROOT, 'src-tauri/binaries/ffmpeg-x86_64-pc-windows-msvc.exe')

function run(cmd, args, env = {}) {
  console.log(`\n$ ${cmd} ${args.join(' ')}`)
  execFileSync(cmd, args, {
    cwd: ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, ...env },
  })
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function semverKey(dir) {
  const m = /^v(\d+)\.(\d+)\.(\d+)$/.exec(dir)
  return m ? [+m[1], +m[2], +m[3]] : null
}

function prune() {
  const dirs = fs.readdirSync(RELEASES, { withFileTypes: true })
    .filter((d) => d.isDirectory() && semverKey(d.name))
    .map((d) => d.name)
    .sort((a, b) => {
      const x = semverKey(a), y = semverKey(b)
      for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return y[i] - x[i]
      return 0
    })
  for (const stale of dirs.slice(3)) {
    fs.rmSync(path.join(RELEASES, stale), { recursive: true, force: true })
    console.log(`  removed old version: ${stale}`)
  }
  console.log(`  kept: ${dirs.slice(0, 3).join(', ')}`)
}

/** 内置 ffmpeg 不入库（62MB），优先用本地已有的，其次从 PATH 复制 */
function ensureFfmpeg() {
  if (fs.existsSync(FFMPEG_BIN)) return
  fs.mkdirSync(path.dirname(FFMPEG_BIN), { recursive: true })
  // 常见安装位置
  const candidates = [
    'C:/Users/cronu/.workbuddy/binaries/ffmpeg/ffmpeg.exe',
    'C:/Users/cronu/Desktop/ffmpeg/ffmpeg.exe',
    'C:/ffmpeg/bin/ffmpeg.exe',
  ]
  const found = candidates.find((p) => fs.existsSync(p))
  if (!found) {
    console.warn('⚠ 未找到 ffmpeg.exe：快速导出不可用。')
    console.warn('  请下载 https://www.gyan.dev/ffmpeg/builds/ 的 essentials 版，')
    console.warn(`  放到 ${FFMPEG_BIN}`)
    return
  }
  fs.copyFileSync(found, FFMPEG_BIN)
  console.log(`  已从 ${found} 复制内置 ffmpeg`)
}

if (!NO_BUILD) {
  if (!fs.existsSync(KEY)) {
    throw new Error(`找不到更新签名私钥：${KEY}\n请设置 TAURI_SIGNING_PRIVATE_KEY 或恢复该文件。`)
  }
  ensureFfmpeg()
  run('npm', ['run', 'build'])
  run('npx', ['tauri', 'build'], { TAURI_SIGNING_PRIVATE_KEY: KEY })
}

const exe = path.join(ROOT, 'src-tauri/target/release/rhymelens.exe')
const setup = path.join(ROOT, `src-tauri/target/release/bundle/nsis/RhymeLens_${VERSION}_x64-setup.exe`)
for (const f of [exe, setup]) {
  if (!fs.existsSync(f)) throw new Error(`找不到构建产物：${f}（先不带 --no-build 跑一次）`)
}

fs.mkdirSync(OUT, { recursive: true })

// 便携版：exe + 使用说明，python zipfile 压缩（本机 python 可用，避免额外 npm 依赖）
const staging = path.join(OUT, '_portable')
fs.mkdirSync(staging, { recursive: true })
fs.copyFileSync(exe, path.join(staging, 'RhymeLens.exe'))
fs.writeFileSync(path.join(staging, '使用说明.txt'), [
  '韵镜 RhymeLens — 便携版',
  '',
  `版本：${VERSION}`,
  '',
  '直接双击 RhymeLens.exe 即可运行，无需安装、无需 Node 环境。',
  '依赖 Windows 自带的 WebView2 运行时（Win11 / 较新 Win10 一般已内置）。',
  '',
  '功能：播放说唱歌曲、逐句歌词滚动、韵脚染色、手动标注、样式自定义、',
  '      导出视频与高清图片、导入网易云歌单。',
  '',
  '提示：内置 8 首样例音频随程序打包；导入的网易云曲目走网络，',
  '      浏览器版配合本地服务可获得完整音源与歌词。',
  '',
  '更多说明见项目 README：https://github.com/Marshall-Jimmy/rhymelens',
].join('\n'), 'utf8')

const portable = path.join(OUT, `RhymeLens_${VERSION}_x64-portable.zip`)
const zipPy = "import zipfile,os,sys; z=zipfile.ZipFile(sys.argv[2],'w',zipfile.ZIP_DEFLATED,compresslevel=6); [z.write(os.path.join(sys.argv[1],n),n) for n in sorted(os.listdir(sys.argv[1]))]; z.close()"
execFileSync('python', ['-c', zipPy, staging, portable], { cwd: ROOT, stdio: 'inherit' })
fs.rmSync(staging, { recursive: true, force: true })

// 安装包 + 更新签名
const setupOut = path.join(OUT, path.basename(setup))
fs.copyFileSync(setup, setupOut)
const sig = setup + '.sig'
if (!fs.existsSync(sig)) {
  throw new Error(`找不到更新签名：${sig}\n请用不带 --no-build 的方式打包，确保私钥环境变量生效。`)
}
const sigOut = path.join(OUT, path.basename(sig))
fs.copyFileSync(sig, sigOut)

// Tauri updater 端点：指向本版本 Release 的安装包与签名
const downloadBase = `https://github.com/${REPO}/releases/download/v${VERSION}`
const latest = {
  version: VERSION,
  notes: `RhymeLens v${VERSION}`,
  pub_date: new Date().toISOString(),
  platforms: {
    'windows-x86_64': {
      signature: fs.readFileSync(sigOut, 'utf8').trim(),
      url: `${downloadBase}/${path.basename(setupOut)}`,
    },
  },
}
fs.writeFileSync(path.join(OUT, 'latest.json'), JSON.stringify(latest, null, 2) + '\n', 'utf8')

// 校验和（含所有分发文件）
const sums = [path.basename(portable), path.basename(setupOut), path.basename(sigOut)]
  .map((n) => `${sha256(path.join(OUT, n))}  ${n}`)
  .join('\n') + '\n'
fs.writeFileSync(path.join(OUT, 'SHA256SUMS.txt'), sums, 'utf8')

prune()
console.log(`\n✓ 打包完成：${OUT}`)
for (const n of fs.readdirSync(OUT)) {
  const f = path.join(OUT, n)
  console.log(`  ${(fs.statSync(f).size / 1024 / 1024).toFixed(2)} MB  ${n}`)
}
