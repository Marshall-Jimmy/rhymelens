/**
 * 主窗口 ↔ 桌面歌词（mini）窗口之间的消息。
 *
 * 两个窗口共用 localStorage 与同一份前端代码，但各有各的 Zustand store 和
 * wavesurfer 实例。让 mini 再解码一遍音频纯属浪费，所以：
 *   - 主窗口算出「该显示什么」，用 Tauri 事件推给 mini（4Hz，载荷很小）
 *   - mini 只负责画和发按钮指令，真正的播放控制留在主窗口
 * 浏览器里没有 Tauri 事件总线，所有函数都静默降级，方便用 dev server 调试。
 */

export const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

const STATE_EVT = 'rhymelens-mini-state'
const CMD_EVT = 'rhymelens-mini-command'

export type MiniLine = { t: number; text: string }

export type MiniState = {
  songId: string
  title: string
  artist: string
  cover: string
  /** 当前行下标 */
  idx: number
  time: number
  duration: number
  playing: boolean
  /** 进度条与读头用的强调色 */
  accent: string
  fontFamily: string
  lines: MiniLine[]
}

export type MiniCommand = 'toggle' | 'prev' | 'next' | 'open-main' | 'close'

async function api() {
  if (!inTauri) return null
  const ev = await import('@tauri-apps/api/event')
  return ev
}

export async function emitMiniState(state: MiniState) {
  const ev = await api()
  if (!ev) return
  await ev.emit(STATE_EVT, state)
}

export async function onMiniState(cb: (s: MiniState) => void) {
  const ev = await api()
  if (!ev) return () => {}
  const un = await ev.listen<MiniState>(STATE_EVT, (e) => cb(e.payload))
  return un
}

export async function sendMiniCommand(cmd: MiniCommand) {
  const ev = await api()
  if (!ev) return
  await ev.emit(CMD_EVT, cmd)
}

export async function onMiniCommand(cb: (cmd: MiniCommand) => void) {
  const ev = await api()
  if (!ev) return () => {}
  const un = await ev.listen<MiniCommand>(CMD_EVT, (e) => cb(e.payload))
  return un
}

/** 这个版本的 getByLabel 会返回一个「空壳」handle，调用 show() 才报 window not found；
 *  所以必须用 getAll() 真查一遍。 */
async function findWindow(label: string) {
  const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow')
  const all = await WebviewWindow.getAll()
  return all.find((w) => w.label === label) || null
}

/** 打开（或唤回）桌面歌词窗口。 */
export async function showMiniWindow() {
  if (!inTauri) return
  const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow')
  let w = await findWindow('mini')
  if (!w) {
    // 不要写进 tauri.conf.json：启动阶段创建的第二个 webview 会抢在
    // 自定义协议注册之前导航，结果是个 Chromium 离线页（实测）。
    // 用的时候再建，就不会有这个竞态。
    w = new WebviewWindow('mini', {
      url: '/?mini=1',
      title: '韵镜 · 桌面歌词',
      width: 520,
      height: 168,
      minWidth: 360,
      minHeight: 120,
      resizable: false,
      decorations: false,
      shadow: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      center: true,
      theme: 'dark',
    })
  }
  await w.show()
  await w.setFocus()
}

export async function hideMiniWindow() {
  if (!inTauri) return
  const w = await findWindow('mini')
  if (w) await w.hide()
}

export async function showMainWindow() {
  if (!inTauri) return
  const w = await findWindow('main')
  if (w) {
    await w.show()
    await w.setFocus()
  }
}
