import { APP_VERSION, isDesktop, useUpdater, type UpdateMode } from '../../state/updater'
import { Group, Row } from './controls'

/** 更新页：自动更新模式、检查、下载进度、安装 */
function UpdatePanel() {
  const mode = useUpdater((s) => s.mode)
  const setMode = useUpdater((s) => s.setMode)
  const checking = useUpdater((s) => s.checking)
  const available = useUpdater((s) => s.available)
  const progress = useUpdater((s) => s.progress)
  const error = useUpdater((s) => s.error)
  const lastCheck = useUpdater((s) => s.lastCheck)
  const checkNow = useUpdater((s) => s.checkNow)
  const install = useUpdater((s) => s.install)
  const skip = useUpdater((s) => s.skip)
  const desktop = isDesktop()

  const last = lastCheck ? new Date(lastCheck).toLocaleString('zh-CN', { hour12: false }) : '从未检查'

  return (
    <>
      <div className="upd-head">
        <div className="upd-ver">
          <span className="upd-ver__label">当前版本</span>
          <b>v{APP_VERSION}</b>
        </div>
        <span className="upd-env">{desktop ? '桌面版' : '浏览器版'}</span>
      </div>

      <Group title="自动更新" open={true}>
        <Row label="检查方式">
          <select
            className="set-select"
            value={mode}
            onChange={(e) => setMode(e.target.value as UpdateMode)}
          >
            <option value="startup">启动时检查</option>
            <option value="daily">每天检查一次</option>
            <option value="off">关闭自动检查</option>
          </select>
        </Row>
        <div className="set-hint">
          {desktop
            ? '发现新版本会在这里提示，由你决定何时安装；安装后自动重启。'
            : '自动更新仅桌面版可用；浏览器版刷新页面即为最新。'}
        </div>
      </Group>

      <div className="upd-actions">
        <button className="set-export" onClick={checkNow} disabled={checking}>
          {checking ? '正在检查…' : '立即检查更新'}
        </button>
        <div className="upd-last">上次检查：{last}</div>
      </div>

      {error && <div className="upd-error">{error}</div>}

      {available && (
        <div className="upd-found">
          <div className="upd-found__top">
            <span>发现新版本</span>
            <b>v{available.version}</b>
          </div>
          {available.date && (
            <div className="upd-found__date">
              发布于 {new Date(available.date).toLocaleDateString('zh-CN')}
            </div>
          )}
          {available.notes && <div className="upd-found__notes">{available.notes}</div>}
          {progress !== null && (
            <div className="set-progress"><span style={{ width: `${Math.round(progress * 100)}%` }} /></div>
          )}
          <div className="upd-found__actions">
            <button className="set-export" onClick={install} disabled={progress !== null}>
              {progress !== null ? `下载中 ${Math.round(progress * 100)}%` : '下载并安装'}
            </button>
            <button className="set-link" onClick={skip}>跳过此版本</button>
          </div>
        </div>
      )}
    </>
  )
}

export default UpdatePanel
