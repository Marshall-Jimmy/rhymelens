import type { FastCodec, FastQuality } from '../../core/export/fast'
import type { Song } from '../../core/lyrics/types'
import type { SchemeAnalysis } from '../../core/rhyme/scheme'
import { Group, Row } from './controls'
import { useExportJob } from './useExportJob'

export default function ExportPanel({
  song, scheme, duration, flash,
}: {
  song: Song
  scheme: SchemeAnalysis | null
  duration: number
  flash: (msg: string) => void
}) {
  const j = useExportJob(song, scheme, duration, flash)
  const {
    preset, setPath, previewRef, previewAt,
    clipStart, setClipStart, clipEnd, setClipEnd,
    codec, setCodec, withAudio, setWithAudio,
    stillScale, setStillScale, stillBusy, doStill,
    progress, doExport, cancelExport,
    fastCap, fastCodec, setFastCodec, fastQuality, setFastQuality,
    fastFps, setFastFps, fastSubtitle, setFastSubtitle,
    fastBusy, fastProgress, doFast, cancelFast,
  } = j
  return (
          <>
            <div className="set-meta">
              {preset.stage.width}×{preset.stage.height} · MP4 / WebM
            </div>

            {/* U4：导出预览 —— 用的是导出真正走的 drawFrame，
                调节背景/字体/裁剪点时能当场看到成片长什么样 */}
            <div className="set-preview">
              <canvas
                ref={previewRef}
                width={preset.stage.width}
                height={preset.stage.height}
                aria-label="导出画面预览"
              />
              <span className="set-preview__tag">{previewAt.toFixed(1)}s</span>
            </div>

            <Row label="起点秒">
              <input className="set-num" type="number" min={0} max={duration} step={0.5} value={clipStart} onChange={(e) => setClipStart(Number(e.target.value))} />
            </Row>
            <Row label="终点秒">
              <input className="set-num" type="number" min={0} max={duration} step={0.5} value={clipEnd} onChange={(e) => setClipEnd(Number(e.target.value))} />
            </Row>
            <Row label="画布">
              <select
                className="set-select"
                value={`${preset.stage.width}x${preset.stage.height}`}
                onChange={(e) => {
                  const [w, h] = e.target.value.split('x').map(Number)
                  setPath('stage.width', w)
                  setPath('stage.height', h)
                }}
              >
                <option value="1280x720">1280 × 720</option>
                <option value="1920x1080">1920 × 1080</option>
                <option value="1080x1080">1080 × 1080</option>
                <option value="1080x1920">1080 × 1920（竖屏）</option>
              </select>
            </Row>
            <Row label="录入音频">
              <input type="checkbox" checked={withAudio} onChange={(e) => setWithAudio(e.target.checked)} />
            </Row>

            <div className="fx">
              <div className="fx__head">
                <span className="fx__badge">快速</span>
                <span>离屏渲染 + 本地编码，导出不再等实时时长</span>
              </div>
              <Row label="编码">
                <select className="set-select" value={fastCodec} onChange={(e) => setFastCodec(e.target.value as FastCodec)}>
                  <option value="software">x264 通用</option>
                  <option value="hardware" disabled={!fastCap?.nvenc}>
                    NVIDIA 硬件加速{fastCap?.nvenc ? '' : '（不可用）'}
                  </option>
                </select>
              </Row>
              <Row label="质量">
                <select className="set-select" value={fastQuality} onChange={(e) => setFastQuality(e.target.value as FastQuality)}>
                  <option value="fast">快速</option>
                  <option value="balanced">均衡</option>
                  <option value="quality">高清</option>
                </select>
              </Row>
              <Row label="帧率">
                <select className="set-select" value={fastFps} onChange={(e) => setFastFps(Number(e.target.value))}>
                  <option value={24}>24 fps</option>
                  <option value={30}>30 fps</option>
                  <option value={60}>60 fps</option>
                </select>
              </Row>
              <Row label="字幕轨">
                <input type="checkbox" checked={fastSubtitle} onChange={(e) => setFastSubtitle(e.target.checked)} />
              </Row>
              <button className="set-export" onClick={doFast} disabled={fastBusy || fastCap === null}>
                {fastBusy ? fastProgress?.message || '导出中…' : fastCap === null ? '仅桌面版可用' : '快速导出 MP4'}
              </button>
              {fastBusy && (
                <button className="set-export set-export--cancel" onClick={cancelFast}>
                  取消导出
                </button>
              )}
              {fastProgress && (
                <div
                  className="set-progress"
                  data-phase={fastProgress.ratio < 0.6 ? 'render' : 'encode'}
                  title={fastProgress.ratio < 0.6 ? '离屏渲染' : 'ffmpeg 编码'}
                >
                  <span style={{ width: `${Math.round(fastProgress.ratio * 100)}%` }} />
                </div>
              )}
              <div className="fx__note">
                {fastCap?.available
                  ? `ffmpeg 已就绪 · ${fastCap.nvenc ? '支持硬件加速' : '软件编码'}`
                  : '未检测到 ffmpeg，请检查安装包'}
              </div>
            </div>

            <Group title="兼容模式（浏览器实时录制）" open={false}>
              <Row label="编码">
                <select className="set-select" value={codec} onChange={(e) => setCodec(e.target.value as typeof codec)}>
                  <option value="fast">快速（VP8）</option>
                  <option value="balanced">均衡（VP9）</option>
                  <option value="quality">高清（VP9 高码率）</option>
                </select>
              </Row>
              <button className="set-export set-export--still" onClick={doExport} disabled={progress?.phase === 'recording'}>
                {progress?.phase === 'recording' ? progress.message : '录制 WebM'}
              </button>
              {progress && (
                <div className="set-progress"><span style={{ width: `${Math.round(progress.ratio * 100)}%` }} /></div>
              )}
              {progress?.phase === 'recording' && (
                <button className="set-link set-link--center" onClick={cancelExport}>取消录制</button>
              )}
            </Group>

            <div className="set-sub">高清图片</div>
            <Row label="倍率">
              <select className="set-select" value={stillScale} onChange={(e) => setStillScale(Number(e.target.value))}>
                <option value={2}>2× · {preset.stage.width * 2}×{preset.stage.height * 2}</option>
                <option value={3}>3× · {preset.stage.width * 3}×{preset.stage.height * 3}</option>
                <option value={4}>4× · {preset.stage.width * 4}×{preset.stage.height * 4}</option>
              </select>
            </Row>
            <button className="set-export set-export--still" onClick={doStill} disabled={stillBusy}>
              {stillBusy ? '正在生成…' : '导出当前帧 PNG'}
            </button>
            <div className="set-hint">染色、字体、背景与当前画面一致。快速导出为离屏渲染，耗时取决于渲染与编码速度。</div>
          </>
  )
}
