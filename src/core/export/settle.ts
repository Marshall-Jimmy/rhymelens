/** 异步任务统一终态：成功 / 失败 / 取消只执行一个，清理也只做一次 */
export function createSettler<T = void>(
  onCleanup: () => void,
  onResult: (ok: boolean, value?: T) => void,
): { settle: (ok: boolean, value?: T) => void; settled: () => boolean } {
  let done = false
  return {
    settled: () => done,
    settle: (ok, value) => {
      if (done) return
      done = true
      onCleanup()
      onResult(ok, value)
    },
  }
}
