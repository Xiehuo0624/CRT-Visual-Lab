# PORTING.md — 从 Tiliqua v1.2.1 到 Source-Reference

Reference only: Tiliqua **v1.2.1**, commit `3f2f297ff1c17cf549b672fa0ec8c584cd1638c3`. Facts were read with `git show <commit>:<path>` from the local read-only repo; no worktree read, build, flash, USB or HDMI access. All source hashes are in [provenance/source-manifest.json](./provenance/source-manifest.json).

## 1. 许可与标识

- 衍生自 Tiliqua 的部分按 **CERN-OHL-S-2.0**；完整文本：[LICENSE](./LICENSE)、[provenance/LICENSE-CERN-OHL-S-2.0.txt](./provenance/LICENSE-CERN-OHL-S-2.0.txt)。新增源码均带 SPDX header。
- 原代码版权：Copyright (c) 2024 Seb Holzapfel / Tiliqua contributors（各源文件头；README 总体声明 “Copyright (C) 2024 Sebastian Holzapfel”）。上游 README addendum 限制 apf.audio 名称/作者名用于衍生硬件或营销；这里只是本地私有研究，不是产品。
- Tiliqua HAL crate（`persist.rs`, `dma_framebuffer.rs`, `vector.rs`）的完整 BSD-3-Clause 文本原样复制为 [provenance/LICENSE-tiliqua-hal-BSD-3-Clause.txt](./provenance/LICENSE-tiliqua-hal-BSD-3-Clause.txt)。
- `gateware/src/tiliqua/pll.py` 是 BSD-3-Clause（© 2024 S. Holzapfel），只引用其时钟说明；独立文本 [provenance/LICENSE-pll-BSD-3-Clause.txt](./provenance/LICENSE-pll-BSD-3-Clause.txt)。
- 字体 raw 与元数据来自 **embedded-graphics 0.8.1 fork**，commit `a293ee309587bbb03152458da34075b96c8cdca9`（三个 Cargo.lock 钉住）。上游 <https://github.com/vk2seb/embedded-graphics>；本地只读 Cargo checkout 的 `fonts/raw/ascii/font_9x15.raw` 与 `font_9x15_bold.raw`。许可 **MIT OR Apache-2.0**：[LICENSE-embedded-graphics-MIT.txt](./provenance/LICENSE-embedded-graphics-MIT.txt)、[LICENSE-embedded-graphics-APACHE.txt](./provenance/LICENSE-embedded-graphics-APACHE.txt)。regular 的 SHA-256 与 Tiliqua 仓内 `gateware/tests/data/font_9x15.raw` 字节相同（`ebae68c5…b02b1`）。
- 本目录新代码是浏览器移植，作为衍生作品同样以 CERN-OHL-S-2.0 提供。仅本地私有预览，不发布、不营销、不称官方或受认可。

## 2. 源 → 本原型 对照

- **`logo_coords.rs: BOOT_LOGO_COORDS`（177 对 i16）→ `src/data.js logoCoords`。** 逐点原样，顺序/重复点不变；`logoCoordsSha256 = 68688220…8641`。
- **`draw.rs:305-324 draw_boot_logo` → `core.js bootLogoGeometry()/drawBootLogo()`。** 176 段，`p=(ix%176)+1`，x=`coord.x/2`，y=`-coord.y/2`，1px，`HI8::WHITE=0xF0`；中心 (640,130) 由调用传入。首尾点不相同，没有额外的闭合段。
- **`draw.rs:17-95 draw_options / 163-250 draw_summary / 327-362 draw_name / 633-766 draw_tiliqua` → `core.js drawOptions / drawBootSummary / drawName / drawTiliqua`。** 字体 raw 精确；x/y、对齐、行距、列距照源。线用标准 Bresenham；椭圆轮廓是自写 1px 近似（见第 4 节）。
- **bootloader `main.rs:949-979` 顺序 + `LINES_PER_LOOP=3` → `app.js bootLoopOnce()`。** 每 loop：menu → name → summary/mini → 竖线 → 三次 logo；ix 递增。`persist 64` 固定在 `main.rs:852`；默认 palette 为 `ColorPalette::default() = Linear`。
- **`rs/hal/src/persist.rs:41-59 set_persistence` → `core.js setPersistence()/persistRegs()` + `data.js persist[80]`。** 1..15、16..64、65..80 三段全项复制；边界经单测。boot p64→decay1/holdoff32/skip192；XBEAM 默认 p15→1/32/0。
- **`palette.rs:72-199 gen_*` → `core.js paletteFormula()` + `data.js palettes[7×256]` + `tools/verify-palettes.rs`。** JS 与独立编译 Rust f64 ground truth 对比；数据采用该 ground truth。每个 6 hex char packed，共 1536 hex chars；7 个 hash 见 manifest。
- **`color.rs HI8` / `video/types.py Pixel` ↔ `Framebuffer.data`。** 一字节 = `(intensity << 4)|hue`；低 nibble hue；palette 索引就是这个字节。
- **`plot.py:49-73, 192-235, 279-327` → `Framebuffer.replace()/additive()`。** REPLACE 直接写；ADDITIVE 为 `min(15, oldI + reqI)`，hue 直接取最新请求；越界忽略。
- **`stroke.py:63-93` → `core.js sampleToScreen()/sampleIntensity()` + `app.js generateXbeamSamples()`。** y 取负；arithmetic right shift；12-bit signed wrap；默认 shift 7、offset 0，vector 的中心由 plot 端加到 (640,360)。默认 i=4、c=10、i_scale=c_scale=0。
- **`hal/vector.rs px_div` / `lib/scope.rs VScale` → constants。** `pixels_per_volt=4000`，`Scale1V=6` → `px_div=62`；默认 `Scale2V=7`；offset 每单位 `62/4 = 15px`。
- **`xbeam/fw/src/options.rs/defaults` → `XBEAM_OPTIONS / XBEAM_DEFAULTS`。** 展示的 VECTOR 页值：`x-offset 0.00d, x-scale 2V/d, y-offset 0.00d, y-scale 2V/d, i-offset 4, i-scale 0, c-offset 10, c-scale 0`。
- **`xbeam/top.py:288,373`：`n_upsample = 8 if is_192khz() else 32` → `SAMPLE_RATE=1536000`。** 直接在后级速率生成合成 Lissajous；**没有 FIR**。
- **`persist.py:18-194` → `core.js Lfsr + decayPass()`。** FIFO depth16/64px 是时序文档的常数；full pass 遍历 230,400 words；LFSR seed/feedback/byte compare 精确；LFSR cadence 为浏览器近似（第 4 节）。fast path 不改变 framebuffer 结果，也没用来投机 pass 率。
- **`overlay.py` + `xbeam/fw/src/main.rs:359-393` → `core.js buildOverlayIndices()` + `app.js render()`。** 静态 mask：spacing 62，x 从 21、y 从 51，TICK_HALF 5，center (640,360)；Cross/Grid/Off；命中时 `intensity=min(15, fbI+4)`、hue=ui_hue=10；仅在显示端、不入 framebuffer、不 decay。
- **`draw_name` 的 modeline `显示的 tag` → `MODELINE_TEXT = "v1.2.1/1280x720@60.0Hz"`。** 固定使用目标 tag；pinned docs 截图显示的旧 tag `98ffcea7` 没被照抄。
- **`dma_framebuffer.rs DVIModeline::default` / `pll.py` → TIMING.md + derived。** 1280×720、h_total1650、v_total750、pclk 74.25MHz → 60.0Hz；sync 60MHz、fast 120MHz；不声称实际 PLL 状态。

未移植其余 Help/Scope 页、delay 设置、USB audio、编码器、闪存 manifest、自动启动、硬件等——只做用户指定的两条 representative 路径。

## 3. 落地时要记住的源行为

- **中心只加一次。** 源 `stroke.py` 发 signed PlotRequest（`OffsetMode.CENTER`），`plot.py:192-205` 再加 `h_active/2, v_active/2`。我们一开始在 sample 生成处也加了中心，浏览器截图立刻落在右下角；最终 `sampleToScreen(0,0)=(640,360)`，没有再重复。
- **负 y 算术右移。** `stroke.py` 先对 sample y 取负再 >>7；JS 同样用 `(-iy) >> 7`。因此 +1V 的 y 是 `360 + (-4000 >> 7)=328`，而 x 是 `640+31=671`；这个不对称单测有。
- **Hue 不清零。** Persist 减 intensity 到 0 时保留 hue；ADDITIVE 即使 intensity=0 也用最新 hue 覆盖。两者单测覆盖。
- **p=64 skip=192** 来自 `min((64-16)<<2,255)`；**p80 的 skip=255、holdoff=256** 是 clamping 边界。skip 是基于 32-bit LFSR 的实际字节，不是四舍五入概率。
- **Palette 是 f64 截断。** Rust const f64 → `as u8`；JS 按同运算顺序与 `Math.trunc`；Rust ground truth 直接对比。`tools/palettes.rust.json` 不来自网络。
- **字体没有替代。** 两个 raw 是 144×90 的 16×6 glyph sheet，每行 18 bytes，MSB-first，glyph index=ASCII−32；字符 9×15、baseline 11、spacing0。对齐公式来自 embedded-graphics 的 Text：Right 减 `count×9−1`，Center 再除 2，baseline 从 y 减 11。逐区域包围盒与 pinned docs 截图 1–2px 内对齐（[inspections/upstream-docs-layout-compare.txt](./inspections/upstream-docs-layout-compare.txt)）。
- **Boot logo 是连续的 176 段路径，不是闭合多边形。** `ix=0` 从 points0→1，`ix=175` 到 175→176，`ix=176` 回到 0→1；没有连接最后点到首点的额外线。
- **代表 menu 数据**：slot0 XBEAM、slot1 POLYSYN、slot2 MACRO-OSC、slot3 SID、slot4 SELFTEST、slot5 DSP-MDIFF、slot6 DSP-NCO、slot7 MACRO-OSC；help 文案来自 docs 截图。tag 用 `v1.2.1`。这不是你板子 flash 的真实回读。
- **无审美后处理：** 7 个 palette 来自源码，无 P1 滤镜/CRT glow/gamma/bloom。默认 Linear 的 hue0 intensity15 输出 `fde0e0`（偏粉近白），hue10 intensity4 是深蓝；官方截图更亮是采集/屏响应。

## 4. 有意近似，绝不写成“逐像素硬件等价”

1. **LFSR cadence**：源码里 `lfsr0/lfsr1` 每 60MHz sync cycle 更新；浏览器每个 4-pixel 写 beat 一步。seed、加法/XOR 反馈、小端字节切片 `n*8`、`< skip` 比较精确；绝对相位不同。`activeBeat` 跳过全零 word，但仍逐 word 推进；与我们的 naive per-beat 模型 9 个连续 pass 完全逐字节一致（单测），不是对硬件逐帧的证明。
2. **PSRAM/DMA/FSM**：不模拟 16-word burst latency、`HOLDOFF` 实际 cycle、fast path、cache、arbiter；只用 `fifo_depth=16`、`holdoff` 映射与 decay/skip 语义。全 pass 速率由 calibration 的 `decayHz` 压缩；`TIMING.md` 里的 65/s 是算术示例，不是该原型的默认预估值。
3. **Overlay**：`overlay.py` 是 cycle 级 DVI 设计；我们按 start/spacing/center/tick 常量做 steady-state mask。没有逐 VSYNC/DE 周期复现 `prev_de`/counter 加载，边界可能差 1px；这是待抓帧项。
4. **Line/ellipse**：1px line 为 Bresenham；`draw_tiliqua` 的 Ellipse 轮廓为自写 1px 近似；不保证与 embedded-graphics 的 tie/边界逐点一致。Glyph 位图、坐标、baseline 是对比官方 docs 截图检查过的。
5. **对照像素数**：官方截图带额外 glow/亮度；亮像素数约为我们的 2 倍，但区域包围盒 1–2px 内对齐。不能拿它当“100% 像素截图相等”证明。
6. **输入**：合成 Lissajous（211/317Hz + 慢相位调制，幅度0.9）在后级 1.536MS/s 直接生成，无 FIR/ADC/USB。画面是这个测试信号经源码默认映射的演示。
7. **Static prewarm**：reduced-motion 的 XBEAM 静态帧用 0.8s 预热（展示选择，不是 source 常数）；Boot 静态帧直接画完 176 段。
8. **浏览器时间**：`requestAnimationFrame + performance.now()`，dt 上限66ms；按配置的 loop/pass/redraw 频率离散事件推进，不是逐周期；慢时校准会落后墙钟（不声称实时）。预热约2–3s 后 headless 50–60fps。
9. **不构建固件/不碰硬件**：没有 bootloader ROM、启动代码、EDID 动态模式、输入、USB、烧录。只从帧缓冲行为重画两个代表界面。

## 5. 新加工程部分

- `src/data.js` 由 `tools/export-source-data.mjs` 从 pinned commit `git show` + Cargo cache 同 commit 字体 raw 生成；含 source hashes/derived。
- `tools/verify-palettes.rs`：独立编译的 Rust f64 ground truth → `tools/palettes.rust.json`。
- `src/core.js`：Framebuffer/字体/线/椭圆/palette 公式/activeBeat；`src/app.js`：状态机、调度、XBEAM 输入、UI、reduced-motion、测试 API；`tests/`：14 单测 + 37 浏览器检查 + CDP helper。
- `provenance/`（manifest、licenses 与上游独立链接；不包含内部对照截图或旧工作区清单）。
- 新增文本 SPDX=CERN-OHL-S-2.0；旧文件不动（legacy hash 43 files）。

## 6. 可复现

```bash
git -C "<tiliqua>" show 3f2f297ff1c17cf549b672fa0ec8c584cd1638c3:gateware/src/rs/lib/src/logo_coords.rs | head
node tools/export-source-data.mjs
rustc --edition 2021 tools/verify-palettes.rs -O -o /tmp/verify-palettes
/tmp/verify-palettes > tools/palettes.rust.json
node --test tests/core.test.cjs
node tests/browser-smoke.mjs
```

提取脚本只读 `git show/rev-parse/describe`，不 checkout/fetch/build/write Tiliqua。字体从本机 Cargo cache 同 commit 读取，无联网抓取。

## 7. 与上一版 upstream-notes 的关系

上一版 `CRT-Beam-Lab/docs/upstream-notes.md` 有遗漏（177 点、3 段循环、persist mapping/LFSR、REPLACE/ADDITIVE、精确字体未完整列出）。**旧文件原样保留**；本目录不复用其摘录，只以 source-manifest 与 pinned commit 为依据。旧原型与新目录并存。
