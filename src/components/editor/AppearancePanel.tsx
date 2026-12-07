import type { RefObject } from 'react'
import type { Song } from '../../core/lyrics/types'
import type { Preset } from '../../core/preset/types'
import { FONT_PRESETS } from '../../core/preset/types'
import { useBgVideo } from '../../state/bgvideo'
import { ColorInput, Group, Row, Slider } from './controls'

export default function AppearancePanel({
  preset, setPath, song, coverColors, coverFallback, vidRef, bgVideoName, palette,
}: {
  preset: Preset
  setPath: (path: string, value: unknown) => void
  song: Song
  coverColors: string[]
  coverFallback: boolean
  vidRef: RefObject<HTMLInputElement>
  bgVideoName: string
  palette: { key: string; label: string; value: string }[]
}) {
  const wantsEffectBg = preset.bg.mode === 'flow' || preset.bg.mode === 'aurora'
  const usesCover = preset.bg.mode === 'cover' || wantsEffectBg
  return (
          <>
            <Group title="背景">
              <Row label="类型">
                <select className="set-select" value={preset.bg.mode} onChange={(e) => setPath('bg.mode', e.target.value)}>
                  <option value="cover">封面柔光（用这张封面）</option>
                  <option value="video">视频 / 壁纸</option>
                  <option value="flow">流体（封面取色）</option>
                  <option value="aurora">极光（封面取色）</option>
                  <option value="black">纯黑</option>
                  <option value="solid">纯色</option>
                  <option value="gradient">渐变</option>
                  <option value="random">随机取色</option>
                </select>
              </Row>
              {preset.bg.mode === 'video' && (
                <>
                  <Row label="视频">
                    <button className="set-mini" onClick={() => vidRef.current?.click()}>
                      {bgVideoName ? '换一个' : '选择文件'}
                    </button>
                  </Row>
                  <input
                    ref={vidRef}
                    type="file"
                    accept="video/*"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (f) useBgVideo.getState().set(URL.createObjectURL(f), f.name)
                    }}
                  />
                  <div className="set-hint">
                    {bgVideoName
                      ? `当前：${bgVideoName}。视频不进预设（预设要能分享），换电脑需要重选；高速导出会逐帧使用它。`
                      : '选一段循环视频当背景（mp4/webm）。视频不入预设，只是在当前会话里用；高速导出会逐帧使用它。'}
                  </div>
                </>
              )}
              {usesCover && (
                <div className="cover-swatch">
                  {song.cover && <img className="cover-swatch__art" src={song.cover} alt="" />}
                  <span className="cover-swatch__label">
                    {coverFallback ? '无彩色 · 用灰调' : '这张封面采到'}
                  </span>
                  {coverColors.length ? (
                    coverColors.map((c, i) => (
                      <i key={i} className="cover-swatch__dot" style={{ background: c }} title={c} />
                    ))
                  ) : (
                    <span className="cover-swatch__label">采样中…</span>
                  )}
                </div>
              )}
              {usesCover && (
                <>
                  <Row label="柔化">
                    <Slider value={preset.bg.blur} min={0} max={120} onChange={(v) => setPath('bg.blur', v)} suffix="px" />
                  </Row>
                  <Row label="封面显影">
                    <Slider value={preset.bg.reveal} min={0} max={1} step={0.02} onChange={(v) => setPath('bg.reveal', v)} />
                  </Row>
                  <div className="set-hint">
                    色相和构图都来自这张封面：柔化越小越像原图；显影再叠一层更清晰的原图，只负责把轮廓点出来。
                  </div>
                </>
              )}
              {wantsEffectBg && (
                <>
                  <Row label="流动速度">
                    <Slider value={preset.bg.effectSpeed} min={0.2} max={2} step={0.05} onChange={(v) => setPath('bg.effectSpeed', v)} />
                  </Row>
                  <Row label="色彩强度">
                    <Slider value={preset.bg.effectIntensity} min={0.4} max={1.4} step={0.05} onChange={(v) => setPath('bg.effectIntensity', v)} />
                  </Row>
                </>
              )}
              {preset.bg.mode === 'solid' && (
                <Row label="颜色">
                  <ColorInput value={preset.bg.color} onChange={(v) => setPath('bg.color', v)} />
                </Row>
              )}
              {(preset.bg.mode === 'gradient' || preset.bg.mode === 'random') &&
                preset.bg.colors.map((c, i) => (
                  <Row key={i} label={`配色 ${i + 1}`}>
                    <ColorInput
                      value={c}
                      onChange={(v) => {
                        const next = preset.bg.colors.slice()
                        next[i] = v
                        setPath('bg.colors', next)
                      }}
                    />
                  </Row>
                ))}
              <Row label="压暗">
                <Slider value={preset.bg.dim} min={0} max={1} step={0.02} onChange={(v) => setPath('bg.dim', v)} />
              </Row>
              <Row label="光晕">
                <input type="checkbox" checked={preset.bg.glow} onChange={(e) => setPath('bg.glow', e.target.checked)} />
              </Row>
              <Row label="电影镜头">
                <Slider value={preset.bg.camera} min={0} max={1} step={0.05} onChange={(v) => setPath('bg.camera', v)} />
              </Row>
              <Row label="星河流">
                <Slider value={preset.bg.particles} min={0} max={1} step={0.05} onChange={(v) => setPath('bg.particles', v)} />
              </Row>
              <Row label="节拍冲击">
                <Slider value={preset.bg.beat} min={0} max={1} step={0.05} onChange={(v) => setPath('bg.beat', v)} />
              </Row>
              <Row label="封面涟漪">
                <Slider value={preset.bg.ripple} min={0} max={1} step={0.05} onChange={(v) => setPath('bg.ripple', v)} />
              </Row>
              <Row label="封面背板">
                <Slider value={preset.bg.backplate} min={0} max={1} step={0.05} onChange={(v) => setPath('bg.backplate', v)} />
              </Row>
              <Row label="颗粒">
                <input type="checkbox" checked={preset.bg.grain} onChange={(e) => setPath('bg.grain', e.target.checked)} />
              </Row>
              <Row label="逐字点亮">
                <input type="checkbox" checked={preset.lyric.lit} onChange={(e) => setPath('lyric.lit', e.target.checked)} />
              </Row>
              <Row label="封面方图">
                <input type="checkbox" checked={preset.bg.showCover} onChange={(e) => setPath('bg.showCover', e.target.checked)} />
              </Row>
            </Group>

            <Group title="字体" open={false}>
              <Row label="字体">
                <select className="set-select" value={preset.font.family} onChange={(e) => setPath('font.family', e.target.value)}>
                  {FONT_PRESETS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                </select>
              </Row>
              <Row label="字重">
                <select className="set-select" value={preset.font.weight} onChange={(e) => setPath('font.weight', Number(e.target.value))}>
                  <option value={400}>常规</option>
                  <option value={500}>中等</option>
                  <option value={700}>粗体</option>
                  <option value={900}>特粗</option>
                </select>
              </Row>
              <Row label="字号">
                <Slider value={preset.font.size} min={20} max={72} onChange={(v) => setPath('font.size', v)} suffix="px" />
              </Row>
              <Row label="行距">
                <Slider value={preset.font.lineHeight} min={48} max={140} onChange={(v) => setPath('font.lineHeight', v)} suffix="px" />
              </Row>
              <Row label="字间距">
                <Slider value={preset.font.letterSpacing} min={-0.05} max={0.2} step={0.005} onChange={(v) => setPath('font.letterSpacing', v)} />
              </Row>
            </Group>

            <Group title="歌词">
              <Row label="样式">
                <select className="set-select" value={preset.lyric.style} onChange={(e) => setPath('lyric.style', e.target.value)}>
                  <option value="solid">实心</option>
                  <option value="outline">描边</option>
                  <option value="neon">霓虹</option>
                  <option value="shadow">投影</option>
                </select>
              </Row>
              <Row label="对齐">
                <select className="set-select" value={preset.lyric.align} onChange={(e) => setPath('lyric.align', e.target.value)}>
                  <option value="left">左</option>
                  <option value="center">中</option>
                  <option value="right">右</option>
                </select>
              </Row>
              <Row label="当前行">
                <ColorInput value={preset.lyric.nowColor} onChange={(v) => setPath('lyric.nowColor', v)} />
              </Row>
              <Row label="过去行">
                <ColorInput value={preset.lyric.pastColor} onChange={(v) => setPath('lyric.pastColor', v)} />
              </Row>
              <Row label="未来行">
                <ColorInput value={preset.lyric.futureColor} onChange={(v) => setPath('lyric.futureColor', v)} />
              </Row>
              <Row label="放大">
                <Slider value={preset.lyric.activeScale} min={1} max={1.3} step={0.005} onChange={(v) => setPath('lyric.activeScale', v)} />
              </Row>
              <Row label="光晕">
                <Slider value={preset.lyric.activeGlow} min={0} max={90} onChange={(v) => setPath('lyric.activeGlow', v)} suffix="px" />
              </Row>
              <Row label="其他行">
                <Slider value={preset.lyric.dimOpacity} min={0.1} max={1} step={0.02} onChange={(v) => setPath('lyric.dimOpacity', v)} />
              </Row>
              <Row label="上下淡出">
                <input type="checkbox" checked={preset.lyric.mask} onChange={(e) => setPath('lyric.mask', e.target.checked)} />
              </Row>
              <Row label="韵脚标签">
                <input type="checkbox" checked={preset.lyric.showTag} onChange={(e) => setPath('lyric.showTag', e.target.checked)} />
              </Row>
              <Row label="曲名水印">
                <input type="checkbox" checked={preset.lyric.showWatermark} onChange={(e) => setPath('lyric.showWatermark', e.target.checked)} />
              </Row>
            </Group>

            <Group title="韵色" open={false}>
              <div className="set-palette">
                {palette.map((c) => (
                  <Row key={c.key} label={c.label}>
                    <ColorInput value={c.value} onChange={(v) => setPath(`rhyme.palette.${c.key}`, v)} />
                  </Row>
                ))}
              </div>
              <Row label="押韵字光晕">
                <Slider value={preset.rhyme.glow} min={0} max={40} onChange={(v) => setPath('rhyme.glow', v)} suffix="px" />
              </Row>
              <Row label="斜韵虚线">
                <input type="checkbox" checked={preset.rhyme.nearUnderline} onChange={(e) => setPath('rhyme.nearUnderline', e.target.checked)} />
              </Row>
              <Row label="点亮动画">
                <input type="checkbox" checked={preset.rhyme.pop} onChange={(e) => setPath('rhyme.pop', e.target.checked)} />
              </Row>
            </Group>
          </>
  )
}
