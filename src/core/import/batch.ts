/**
 * 批量导入的进度与顺序：以「不可变的初始批次」为唯一真相。
 *
 * 旧实现让 3 个 worker 从共享队列 shift()，却把进度分母读成 queue.length（剩余数），
 * 会出现「已完成 > 总数」；收尾又用被取空的队列 findIndex 排序（恒为 -1），
 * 导致落库顺序和首播曲由网络返回快慢决定。这里全部改为按初始批次计算。
 */

export type BatchItem<T> = { item: T; index: number }

export type BatchResult<T, R> = {
  /** 成功项，按初始顺序排列 */
  ok: R[]
  /** 失败项，保留原始条目与索引，供重试 */
  failed: BatchItem<T>[]
  /** 完成数（恒 ≤ total） */
  done: number
  total: number
}

/**
 * 并发跑批，onDone 收到的是「已完成数」与固定的 total。
 * 结果按输入索引排序，与请求返回顺序无关。
 */
export async function runBatch<T, R>(
  input: T[],
  concurrency: number,
  task: (item: T, index: number) => Promise<R>,
  onDone?: (done: number, total: number) => void,
): Promise<BatchResult<T, R>> {
  const total = input.length
  // 固定清单：每项带上原始索引，worker 只读不写
  const jobs: BatchItem<T>[] = input.map((item, index) => ({ item, index }))
  let cursor = 0
  let done = 0
  const okWithIndex: { value: R; index: number }[] = []
  const failed: BatchItem<T>[] = []

  const worker = async () => {
    for (;;) {
      const job = jobs[cursor++]
      if (!job) return
      try {
        okWithIndex.push({ value: await task(job.item, job.index), index: job.index })
      } catch {
        failed.push(job)
      } finally {
        done++
        // 分母固定为 total，不会随取走而缩小
        onDone?.(Math.min(done, total), total)
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(concurrency, total || 1)) }, worker),
  )

  okWithIndex.sort((a, b) => a.index - b.index)
  failed.sort((a, b) => a.index - b.index)
  return { ok: okWithIndex.map((x) => x.value), failed, done, total }
}
