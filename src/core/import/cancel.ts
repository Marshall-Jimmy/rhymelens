/** 导入链路的取消工具：统一 AbortError 名字，便于 UI 区分取消与失败 */

export function abortError(): Error {
  const e = new Error('已取消')
  e.name = 'AbortError'
  return e
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError()
}

export function isAbortError(e: any): boolean {
  return e?.name === 'AbortError'
}
