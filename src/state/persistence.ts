/**
 * 合并写入调度：曲库与标注共用同一套 dirty/flush，避免各自 setTimeout 导致
 * 「关窗时只落了一半」和 retrySave 被旧 pending 覆盖。
 */
export type WriteOutcome = { ok: true } | { ok: false; message: string }

type Task = () => WriteOutcome
type Sink = (result: WriteOutcome) => void

let timer: ReturnType<typeof setTimeout> | null = null
const tasks = new Map<string, Task>()
const failed = new Map<string, Task>()
const sinks = new Map<string, Sink>()

export function onWriteResult(key: string, fn: Sink) {
  sinks.set(key, fn)
}

/** 同一 key 的任务被最新数据替换；不同 key 在 flush 时一次性写完 */
export function scheduleWrite(key: string, task: Task, delay = 150) {
  tasks.set(key, task)
  if (timer) return
  timer = setTimeout(() => flushWrites(), delay)
}

export function cancelWrite(key: string) {
  tasks.delete(key)
  failed.delete(key)
}

function runWrite(key: string, task: Task) {
  let result: WriteOutcome
  try {
    result = task()
  } catch (e: any) {
    result = { ok: false, message: e?.message || '写入失败' }
  }
  if (result.ok) failed.delete(key)
  else failed.set(key, task)
  sinks.get(key)?.(result)
}

/** 仅重试本项，优先写最新的待处理快照。读取失败时没有写任务，因此不覆盖原数据。 */
export function retryWrite(key: string) {
  const task = tasks.get(key) ?? failed.get(key)
  if (!task) return
  tasks.delete(key)
  runWrite(key, task)
}

/** 立即写完待处理写入；失败留给显式重试，不在后台循环重试。 */
export function flushWrites() {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
  const snapshot = Array.from(tasks.entries())
  tasks.clear()
  for (const [key, task] of snapshot) runWrite(key, task)
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', flushWrites)
  // Tauri 关闭窗口也会先卸载页面；显式 onCloseRequested 由 main.tsx 注册，
  // 这里只保证浏览器标签页关闭时的兜底。
}
