<p align="center">
  <img src="docs/preview.png" alt="韵镜 RhymeLens 预览" width="760">
</p>

<h1 align="center">韵镜 · RhymeLens</h1>

<p align="center">
  说唱韵脚检查器 · 逐字染色 · 自由标注 · 样式与视频导出
</p>

<p align="center">
  <a href="https://github.com/Marshall-Jimmy/rhymelens/releases/latest"><img alt="version" src="https://img.shields.io/github/v/release/Marshall-Jimmy/rhymelens?color=ff4d5e&label=version"></a>
  <a href="https://github.com/Marshall-Jimmy/rhymelens/blob/main/LICENSE"><img alt="license" src="https://img.shields.io/badge/license-MIT-4a9eff"></a>
  <img alt="platform" src="https://img.shields.io/badge/platform-Windows-4a9eff">
  <img alt="stack" src="https://img.shields.io/badge/stack-Tauri%202%20%7C%20React%2018%20%7C%20Vite-7b61ff">
</p>

RhymeLens 把说唱歌词按押韵关系逐字染色，像短视频里的「韵脚检查」那样，把单押、双押、隔句、跳押、句中押一眼标出来。内置 8 首抖音「韵脚检查」系列样例，主力用法是**导入自己的网易云歌单**；结果是**可编辑**的——不认同自动识别就能直接点字改色，也能一键恢复。

界面是深色玻璃拟态，交互反馈统一由 GSAP 驱动；标注与样式可导出成预设分享码，画面可以录成 WebM 视频或导出高清 PNG。

## 下载

到 [Releases](https://github.com/Marshall-Jimmy/rhymelens/releases) 下载对应版本，每次发布保留最近 **3 个版本**，每版两件：

| 文件 | 说明 |
|---|---|
| `RhymeLens_x.x.x_x64-setup.exe` | 安装版，双击安装，带开始菜单 / 桌面快捷方式 |
| `RhymeLens_x.x.x_x64-portable.zip` | 便携版，解压后双击 `RhymeLens.exe`，无需安装 |

两个版本功能完全一致。Windows 需有 WebView2 运行时（Win11 / 较新 Win10 一般已内置）；`SHA256SUMS.txt` 可校验下载完整性。

### 自动更新（仅桌面版）

安装版内置 Tauri updater，可在**编辑 → 更新**里设置：

- **检查方式**：启动时检查 / 每天检查一次 / 关闭自动检查；
- **立即检查更新**：手动触发；
- 发现新版本会显示版本号、发布日期和更新说明，由你决定何时「下载并安装」，安装后自动重启；也可「跳过此版本」。

更新包经过签名验证，端点为 `https://github.com/Marshall-Jimmy/rhymelens/releases/latest/download/latest.json`。
浏览器版无需更新，刷新页面即为最新。便携版不带更新器，需要更新时重新下载新版 zip。

> 桌面端为兼容本机安全策略，在 `tauri.conf.json` 里带了 `--no-sandbox --disable-gpu-sandbox`。在普通环境里如不需要，可自行移除这两个参数。

## 从源码运行

需要 Node.js 18+ 与 npm。

```bash
npm install
npm run app        # 推荐：起本地服务并打开浏览器
npm run dev        # 开发模式 http://127.0.0.1:1420
npx tauri dev      # 桌面窗口（开发）
npx tauri build    # 桌面安装包
npm run package    # 一键打包：便携版 + 签名安装包 + latest.json，只留最近 3 版
npm test           # 44 个单元测试
```

**为什么推荐浏览器版 + 本地服务**：网易云音频外链会 302 到 CDN，浏览器直连会被跨域拦掉（没声音、没波形）。`server/ne.mjs` 在服务端跟随跳转、透传 `Range`，把音频变成同源资源。桌面端没有这层转发，导入曲目走 https 直连；内置 8 首样例的音频随包嵌入，任何模式都能播。

## 使用

### 导入曲目

点顶栏「导入」，贴网易云分享文本、`163cn.tv` 短链、完整歌单链接或歌单 ID → 解析出列表 → 单首导入或「全部导入」。大歌单会按 `trackIds` 补拉详情（实测 1523 首约 4 秒），单次导入上限 150 首，避免上千次歌词请求。导入曲目存在 localStorage，下次打开还在。

### 界面布局

顶栏只留品牌与操作（标注 / 编辑 / 导入 / 窗口按钮）；当前曲目在**底部播放条最左侧**，点它打开向上弹出的曲库面板：搜索、按「已导入 / 内置样例」分组、当前项高亮，导入曲目可移除。底部从左到右是：当前曲目、播放、时钟、波形、押韵统计、对齐。

波形区上方叠了一条**实时频谱波浪**：从解码后的 PCM 按当前播放位置取 2048 采样做 FFT，
对数分频后画成上下镜像的平滑曲线，颜色取自当前封面。播放时起伏、暂停时缓慢落下，
拖动定位后也会显示对应位置的频谱。静态波形退到底层作为参照，点击/拖拽仍然可用。

快捷键：`空格` 播放/暂停，`←/→` 快退快进 5 秒，`Shift + ←/→` 微调歌词对齐（±0.5s），`Ctrl/Cmd + E` 打开设置弹层。

### 标注韵脚

点顶栏「标注」进入标注态，直接在歌词上点字换色；同色再点一次取消，按住拖过可连续上色。底部浮出轻工具条：11 种颜色、橡皮、斜韵、本行恢复、全部恢复、完成。歌词全程可见，不需要选行或从下拉框挑字。手动标注按歌曲存本地，不改动原曲数据。

### 编辑与导出

点顶栏「编辑」弹出小玻璃面板，分三页：

- **外观**：背景（**封面柔光** / **流体** / **极光** / **视频·壁纸** / 纯黑 / 纯色 / 渐变 / 随机、
  柔化、封面显影、压暗、噪点）、**电影镜头**、**星河流**、**节拍冲击**、**封面涟漪**、**封面背板**、字体、
  歌词（实心 / 描边 / 霓虹 / 投影、对齐、三态颜色、光晕）、11 种韵色；分组可折叠。
  - *流体 / 极光*：从当前歌曲封面采样主色（缩图 32×32 + 24° 色相分桶 + 加权平均），
    用低分辨率 Canvas 画多个缓慢漂移的色斑或弧形光幕，再由 CSS 模糊放大到全屏。
    色相来自封面，只做轻度提亮；**黑白封面采不到色相时会退化为封面明度推导的灰调**，
    而不是套用固定配色。编辑面板会实时显示这次采到的三个颜色，可直接核对。
    速度与色彩强度可调；系统开启「减少动态效果」时自动静止。
  - *封面柔光*：背景就是这张封面本身——只做轻度柔化（默认 34px）与轻微降亮度，
    保得住构图，所以一眼能认出是哪张；再叠一层更清晰的原图做「显影」，把轮廓描回来。
    光晕不写死在左上角，而是**钉在封面真正最亮的那块**（最亮 6% 像素的重心）。
  - *电影镜头*：整首只算一次的 40Hz 能量图（低频包络 + 起音检测 + 自相关 BPM + 相位对齐拍点），
    驱动背景极慢推近，鼓点时轻推一下。**导出与预览用同一套参数**，不含随机。
  - *星河流 / 涟漪 / 节拍冲击*：粒子沿 5 条车道流动、鼓点从封面高光处荡开一圈、
    整屏极淡地闪一下；三者都由拍点算出来，逐帧可复现，导出里同样有。
  - *桌面歌词 / 迷你窗*：顶栏「迷你窗」或 `Ctrl/Cmd + Shift + M` 呼出置顶小窗，只画三行歌词和进度条，
    不重复解码音频；小窗的按钮回传主窗口控制播放与切歌。
  - *3D 歌词舞台*：行按与当前句的距离后退（`perspective` + `translateZ`），配合缩放出景深；
    **逐字点亮**按「发音单元」估算逐字时间（网易云的逐字歌词要登录态才给）：汉字一字一拍、
    英文整个单词一拍，读头那个字带一点光；**节拍网格**把拍点画在波形上，每 2 拍一条、每 4 拍一小节，并给出 BPM 估算。
- **预设**：6 套内置样式，可保存自己的预设；`RL1.` 分享码复制即用，也可导入导出 JSON。
- **导出**：
  - *快速导出 MP4*（桌面版）：离屏 canvas 全速逐帧渲染，交给 Rust 调内置 ffmpeg 编码。
    耗时取决于渲染 + 编码，不再等于片段时长——实测 60 帧 1280×720 带音频约 1.2 秒。
    可选 x264 通用 / NVIDIA 硬件加速、三档质量、帧率、是否录入音频与外挂 SRT 字幕。
  - *兼容模式*：浏览器 MediaRecorder 实时录制 WebM，耗时约等于片段时长。音频取不到时降级为纯画面。
  - *高清 PNG*：当前帧按 2×/3×/4× 重新绘制，默认 1280×720 即 2560×1440 起。

ffmpeg 已随安装包内置（`src-tauri/binaries/`），用户机器无需另外安装；本机若支持 NVENC，可在编码里选硬件加速。

> 从源码打包时，ffmpeg 二进制（约 62MB）不入库，`npm run package` 会自动从本机常见位置复制；
> 也可以手动下载 [gyan.dev 的 essentials 版](https://www.gyan.dev/ffmpeg/builds/)，
> 放到 `src-tauri/binaries/ffmpeg-x86_64-pc-windows-msvc.exe`。

## 实现要点

- **押韵引擎**（`src/core/rhyme/`）：中文用 `pinyin-pro` 整句取音（多音字靠上下文），拆声母 / 韵腹 / 韵尾，映射十三辙；英文用 CMU 发音词典（9433 词）取末元音 + 尾辅音。枚举每行 1~6 音节窗口，按「位置 → 音节数 → 正/斜」贪心配对，识别连押、隔句、跳押、句中押、重复句、变调、换韵、押韵行与韵式。双声 / 叠韵 / 顶真等诗词格律术语明确不计入说唱押韵。
- **歌词时间轴**：导入曲目使用网易云官方 LRC 时间；内置样例逐帧校对。字形、颜色与波形完全由本地状态驱动。
- **音源兜底**：官方增强接口 → 官方外链 → 自定义端点（可选）→ ByFuns → Meting。
  可用 `NE_AUDIO_LEVEL=lossless node server/serve.mjs` 切换音质档位，或用 `NETEASE_COOKIE="MUSIC_U=..." node server/serve.mjs` 使用自己的账号（Cookie 只在进程环境，不落盘）。
  公共解析站稳定性差（2026-12 实测 ByFuns / Meting 大面积失效），**VIP、下架或版权受限曲目没有登录态时任何公开接口都拿不到完整音源**。真要稳定播这些歌，自己部署一个解析服务再指给它：
  `NE_CUSTOM_API="http://127.0.0.1:3000/song/url/v1?id={id}&level=exhigh" node server/serve.mjs`
  （支持 NeteaseCloudMusicApi / api-enhanced；返回纯直链或 `{url}` / `{data:{url}}` JSON，`{id}` 是占位符。）
- **扫码登录（推荐）**：顶栏点「登录」，用手机网易云 App 扫码并在手机确认。登录态本地持久化（网页版存 `.netease-cookie`，桌面版存应用数据目录），重启自动恢复。登录后：
  - 「我的歌单」标签直接列出你的歌单（含私密），点一下就导入；
  - 官方接口给 320kbps 高音质，有权限的 VIP 曲目也能完整播放。
  - 账号风险由使用者自行承担；扫码走网易云官方 eapi，登录态不上传、不入库。
  - 命令行也可扫码：`node tools/netease_login.mjs`（`--check` 查状态）。
  - 桌面版通过内建本地代理（`127.0.0.1:17823`）走同一套接口，两版行为一致。
- **封面代理**：`/ne/cover?url=` 只转发网易云图床（`*.music.126.net` 白名单），用于让 canvas 能读取封面像素做取色；不是通用代理。
- **歌词焦点景深**：离当前行越远，字号略微缩小、透明度略微降低（不做模糊，模糊反而难读）；
  当前行再叠加预设的放大倍数与光晕。
- **性能**：歌词舞台只订阅「当前行号」，20Hz 的播放时钟不触发 React 重渲染；歌词滚动用复用的 `gsap.quickTo`，时钟只改文本节点。实测播放中 rAF 约 60fps，4 秒内 DOM 变更仅 4 次文本。

## 目录

```
src/
  core/rhyme/       押韵引擎（中文 / 英文 / 方案分析）
  core/import/      网易云接口、LRC 解析
  core/preset/      预设类型、默认值、分享码编解码
  core/export/      标注合成、Canvas 渲染、浏览器录制、Rust 高速导出客户端
  core/bg/          封面取色（缩图 + 色相分桶，供流体/极光背景）
  core/lyrics/      数据类型
  data/songs/       8 首内置样例（逐字标注）
  components/       界面
  state/            播放状态、曲库、预设、标注、更新
  anim/             统一 GSAP 动效层
server/             本地静态服务 + 网易云转发（零依赖）
tools/              打包、CDP 验收、素材处理脚本
src-tauri/          Tauri 2 桌面壳；src/fast_export.rs 是 ffmpeg 高速编码命令
src-tauri/binaries/ 内置 ffmpeg（随安装包分发）
releases/           打包产物（每个版本便携版 + 安装版，保留最近 3 版）
```

## 发布新版本

1. 更新 `package.json` 与 `src-tauri/tauri.conf.json` 里的 `version`；
2. `npm run package`（需要更新签名私钥，默认在仓库外的 `.rhymelens-keys/rhymelens.key`，
   可用 `TAURI_SIGNING_PRIVATE_KEY` 覆盖；**私钥丢失后已安装用户将无法收到更新**）；
3. `node tools/release.mjs` 创建 Release 并上传全部 assets（幂等，可重跑）；
4. `node tools/push.mjs "chore: release vX.Y.Z"` 推送源码。

`latest.json` 里的下载地址指向该 Release，公钥写在 `tauri.conf.json`，私钥绝不入库。

发布前还需确认：

- **Webview2 沙箱**：默认 `compat` 模式（关沙箱）是为绕开部分机器上的白屏问题。
  在干净 Win10/Win11 上可试严格模式：`node tools/sandbox_mode.mjs strict && npm run package`；
  白屏再切回 `compat`。详见 `tools/sandbox_mode.mjs`。
- **素材授权**：内置音频与封面的逐项来源、授权状态见 [ASSETS.md](ASSETS.md)。
  标记为「未确认」的素材在公开分发前建议替换为自制或明确授权的版本。
- **CI**：`.github/workflows/ci.yml` 在每次 push/PR 跑 `npm ci`、`npm test`、
  `npm run build`，包含曲库持久化与批量导入顺序的回归测试。

## 许可与说明

代码以 [MIT](LICENSE) 开源。歌词 / 音频 / 封面等素材仅用于个人学习与效果演示，原曲版权归各自权利人所有，请勿商用（逐项来源见 [ASSETS.md](ASSETS.md)）。字体 Noto Sans SC 遵循 SIL Open Font License。项目不内置任何账号凭据。
