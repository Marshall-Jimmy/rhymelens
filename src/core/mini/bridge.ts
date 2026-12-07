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
  /** 单调递增；小窗丢弃乱序/重复消息 */
  seq: number
  /** 歌词内容版本；变了才需要重发整份 lines */
  revision: string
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
  /** 只在换曲 / 小窗刚打开时发送；小窗自己缓存，避免 4Hz 重复传整首歌词 */
  lines?: MiniLine[]
}

export type MiniCommand = 'toggle' | 'prev' | 'next' | 'open-main' | 'close' | 'sync' | 'ready' | 'visible' | 'hidden'

async function api() {
  if (!inTauri) return null
  const ev = await import('@tauri-apps/api/event')
  return ev
}

export async function emitMiniState(state: MiniState) {
  const ev = await api()
  if (!ev) return
  await ev.emitTo('mini', STATE_EVT, state)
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
  await ev.emitTo('main', CMD_EVT, cmd)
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
let creating: Promise<void> | null = null

export async function showMiniWindow() {
  if (!inTauri) return
  // 连点按钮时复用同一个创建 promise；Rust 侧也有幂等保护。
  if (creating) return creating
  creating = (async () => {
    // 由 Rust 同步建窗：JS 侧 new WebviewWindow() 的创建是异步的，
    // 紧接着 show() 会拿不到窗口，错误还被吞在 promise 里（实测点按钮毫无反应）。
    const { invoke } = await import('@tauri-apps/api/core')
    // 把主窗口当前 URL 传给 Rust，新窗口用完全相同的入口，避免第二个 WebView 白屏。
    await invoke('ensure_mini_window', { url: location.href.split('?')[0] })
    const w = await findWindow('mini')
    if (!w) throw new Error('桌面歌词窗口没有创建成功')
    await w.show()
    await w.setFocus()
    // 打开瞬间补一帧状态，否则新窗口最长要等 250ms 才会显示曲目和歌词。
    await sendMiniCommand('sync')
  })()
  try {
    await creating
  } finally {
    creating = null
  }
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
