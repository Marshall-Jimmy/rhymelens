#!/usr/bin/env node
/**
 * 切换 WebView2 沙箱模式。
 *
 *   node tools/sandbox_mode.mjs            # 查看当前模式
 *   node tools/sandbox_mode.mjs compat     # 兼容模式（默认，关沙箱）
 *   node tools/sandbox_mode.mjs strict     # 严格模式（系统默认沙箱，隔离更完整）
 *
 * 背景：本项目的 WebView2 在部分机器（含开发机）上，默认沙箱会让 renderer 被安全策略
 * 拦截、整页白屏，历史上靠 `--no-sandbox --disable-gpu-sandbox` 解决。因此发行版默认
 * 是 compat。若目标机器干净、Webview2 版本较新，建议先用 strict 试跑：
 *   node tools/sandbox_mode.mjs strict && npm run package
 * 若白屏则切回 compat。发布版默认不改，避免回归白屏。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const CONF = path.join(ROOT, 'src-tauri', 'tauri.conf.json')
const COMPAT = '--no-sandbox --disable-gpu-sandbox'
const mode = process.argv[2]

const conf = JSON.parse(fs.readFileSync(CONF, 'utf8'))
const win = conf.app.windows.find((w) => w.additionalBrowserArgs !== undefined)

if (!mode || !['compat', 'strict'].includes(mode)) {
  const current = win?.additionalBrowserArgs ? 'compat' : 'strict'
  console.log(`当前模式：${current}（${win?.additionalBrowserArgs || '系统默认沙箱'}）`)
  process.exit(0)
}

if (mode === 'compat') {
  win.additionalBrowserArgs = COMPAT
} else {
  delete win.additionalBrowserArgs
}
fs.writeFileSync(CONF, JSON.stringify(conf, null, 2) + '\n', 'utf8')
console.log(`已切换到 ${mode} 模式；打包前请重新跑 npm run package。`)
