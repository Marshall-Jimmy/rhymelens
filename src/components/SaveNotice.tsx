import { backupJson, useLibrary } from '../state/library'

/**
 * 曲库保存失败提示。只在写入失败后出现：明确告诉用户「改动没有落盘」，
 * 并给出重试与导出备份两条出路，绝不静默截断数据。
 */
export default function SaveNotice() {
  const state = useLibrary((s) => s.saveState)
  const retry = useLibrary((s) => s.retrySave)
  if (state.status !== 'error') return null

  const download = () => {
    const blob = new Blob([backupJson(useLibrary.getState().songs)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `rhymelens-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className="save-notice" role="alert">
      <span className="save-notice__dot" />
      <span>曲库未能保存（{state.message}），本次改动只存在于当前页面。</span>
      <button className="save-notice__btn" onClick={retry}>重试保存</button>
      <button className="save-notice__btn" onClick={download}>导出备份</button>
    </div>
  )
}
