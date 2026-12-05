import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
// @ts-ignore 转发层是纯 ESM 的 .mjs，没有类型声明
import { createNeHandler } from './server/ne.mjs'

/**
 * Tauri 的 WebView2 在加载 tauri.localhost 资源时会对 crossorigin 属性做 CORS 检查，
 * 去掉它，否则模块脚本被拦截，整页白屏。
 */
function stripCrossorigin(): Plugin {
  return {
    name: 'strip-crossorigin',
    enforce: 'post',
    transformIndexHtml(html) {
      return html.replace(/\s+crossorigin(="[^"]*")?/g, '')
    },
  }
}

/** 开发/预览时也挂上同一套网易云转发，保证音频同源 */
function neProxy(): Plugin {
  const handler = createNeHandler()
  return {
    name: 'ne-proxy',
    configureServer(server) {
      server.middlewares.use(handler)
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler)
    },
  }
}

export default defineConfig({
  plugins: [react(), stripCrossorigin(), neProxy()],
  // Tauri 打包后走 tauri:// 协议，必须用相对路径
  base: './',
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: '127.0.0.1',
  },
  envPrefix: ['VITE_', 'TAURI_'],
  // 只跑自己的用例，别去扫 node_modules / whisper 源码里的示例测试
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
  build: {
    target: 'chrome105',
    minify: 'esbuild',
    sourcemap: false,
    modulePreload: false,
    // 沙箱环境禁止递归删除目录，改为覆盖写入
    emptyOutDir: false,
  },
})
