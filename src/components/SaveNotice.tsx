import { useRef, useState, type ChangeEvent } from 'react'
import { backupJson, useLibrary } from '../state/library'
import { useAnnotations } from '../state/annotations'

/**
 * 保存状态提示：曲库与人工标注任一处失败都会出现，
 * 提供重试、导出完整备份（schema3，含标注）与从备份恢复。
 */
export default function SaveNotice() {
  const lib = useLibrary((s) => s.saveState)
  const ann = useAnnotations((s) => s.saveState)
  const retryLib = useLibrary((s) => s.retrySave)
  const retryAnn = useAnnotations((s) => s.retrySave)
  const restore = useLibrary((s) => s.restoreBackup)
  const fileRef = useRef<HTMLInputElement>(null)
  const [notice, setNotice] = useState('')

  const download = () => {
    const blob = new Blob([backupJson(useLibrary.getState().songs)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `rhymelens-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const onRestore = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const res = restore(await file.text())
      setNotice(res.message)
    } catch (err: any) {
      setNotice(`恢复失败：${err?.message || '读取文件失败'}`)
    }
  }

  if (lib.status === 'idle' && ann.status === 'idle' && !notice) return null
  const libMessage =
    lib.status === 'error' || lib.status === 'warning' ? lib.message : ''
  const annMessage = ann.status === 'error' ? ann.message : ''

  return (
    <div className="save-notice" role="alert">
      <span className="save-notice__dot" />
      <span>
        {libMessage ? `曲库：${libMessage}。` : ''}
        {annMessage ? `标注未能保存（${annMessage}）。` : ''}
        {notice || ''}
      </span>
      {(lib.status === 'error' || ann.status === 'error') && (
        <button
          className="save-notice__btn"
          onClick={() => {
            retryLib()
            retryAnn()
          }}
        >
          重试保存
        </button>
      )}
      <button className="save-notice__btn" onClick={download}>导出备份</button>
      <button className="save-notice__btn" onClick={() => fileRef.current?.click()}>从备份恢复</button>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={onRestore}
      />
    </div>
  )
}
