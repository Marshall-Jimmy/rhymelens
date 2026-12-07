/**
 * 导出任务的统一清理契约：无论工作成功、抛错还是用户取消，
 * 监听、位图与临时目录都必须释放。fastExport 的 finally 遵循同一顺序。
 */
export type CleanupActions = {
  unlisten: () => void
  closeBitmap: () => void
  cleanupDir: () => void | Promise<void>
}

export async function runWithCleanup<T>(actions: CleanupActions, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } finally {
    // 每步独立保护：一个清理失败不影响后续清理，也不掩盖原始错误
    try { actions.unlisten() } catch { /* ignore */ }
    try { actions.closeBitmap() } catch { /* ignore */ }
    try { await actions.cleanupDir() } catch { /* ignore */ }
  }
}
