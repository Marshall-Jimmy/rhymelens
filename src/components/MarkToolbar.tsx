import type { Song } from '../core/lyrics/types'
import { COLOR_ORDER } from '../core/lyrics/types'
import { COLOR_LABELS } from '../core/preset/types'
import { useAnnotations } from '../state/annotations'
import { usePreset } from '../state/preset'

/** 标注时贴在舞台底部的轻工具条：选色、橡皮、恢复、完成 */
export default function MarkToolbar({
  song,
  line,
  onDone,
}: {
  song: Song
  line: number
  onDone: () => void
}) {
  const palette = usePreset((s) => s.preset.rhyme.palette)
  const brush = useAnnotations((s) => s.brush)
  const setBrush = useAnnotations((s) => s.setBrush)
  const brushNear = useAnnotations((s) => s.brushNear)
  const setBrushNear = useAnnotations((s) => s.setBrushNear)
  const eraser = useAnnotations((s) => s.eraser)
  const setEraser = useAnnotations((s) => s.setEraser)
  const overrides = useAnnotations((s) => s.overrides)
  const resetLine = useAnnotations((s) => s.resetLine)
  const resetSong = useAnnotations((s) => s.resetSong)

  const changed = Object.keys(overrides[song.id]?.lines || {}).length

  return (
    <div className="markbar" data-origin="center bottom" role="toolbar" aria-label="韵脚标注工具">
      <span className="markbar__hint">点字改色 · 拖过连续</span>
      <div className="markbar__colors">
        {COLOR_ORDER.map((c) => (
          <button
            key={c}
            className="markbar__dot"
            data-on={!eraser && brush === c}
            style={{ background: palette[c] }}
            title={COLOR_LABELS[c]}
            aria-label={COLOR_LABELS[c]}
            onClick={() => setBrush(c)}
          />
        ))}
      </div>

      <span className="markbar__sep" />
      <button
        className="markbar__tool"
        data-on={eraser}
        onClick={() => setEraser(!eraser)}
        title="点字只清除染色"
      >
        橡皮
      </button>
      <button
        className="markbar__tool"
        data-on={brushNear}
        onClick={() => setBrushNear(!brushNear)}
        title="斜韵用虚线标出"
      >
        斜韵
      </button>

      <span className="markbar__sep" />
      {line >= 0 && (
        <button className="markbar__tool" onClick={() => resetLine(song.id, line)}>
          本行恢复
        </button>
      )}
      <button
        className="markbar__tool"
        disabled={changed === 0}
        onClick={() => resetSong(song.id)}
      >
        全部恢复
      </button>

      <span className="markbar__sep" />
      <button className="markbar__done" onClick={onDone}>
        完成
      </button>
    </div>
  )
}
