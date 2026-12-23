# TIMING.md — 哪些是源码常数，哪些只是校准

> 这份文档回答一个问题：**什么能由 pinned 源码证明，什么必须等 HDMI 抓帧后才能说。**
> 本原型没有连接 Tiliqua，没有收集任何 HDMI/亮度/音频数据。

来源固定为 Tiliqua v1.2.1，commit `3f2f297ff1c17cf549b672fa0ec8c584cd1638c3`。路径均可在 [source-manifest.json](./provenance/source-manifest.json) 找到 sha256。上游链接使用固定 commit。

## 1. 硬事实：源码给出的常数与结构

### 显示

`DVIModeline::default()`（`gateware/src/rs/hal/src/dma_framebuffer.rs`）默认：

| 字段 | 值 |
| --- | --- |
| h_active | 1280 |
| h_total | 1650 |
| h_sync_start / end | 1390 / 1430 |
| v_active | 720 |
| v_total | 750 |
| v_sync_start / end | 725 / 730 |
| pixel_clk_mhz | 74.25 |
| computed refresh | `74.25e6 / (1650 × 750) = 60.0 Hz` |

这解释为什么本原型把画布固定为 1280×720 并引用“v1.2.1/1280x720@60.0Hz”；**不是**实测你的板子一定跑该模式（bootloader 可以按 EDID 配动态 modeline，实际取 720p 或 720×720 等）。本页只用 1280×720 的默认取值，符合用户指定的源板 frame。

### 1.2 帧缓冲大小

- active pixels: `1280 × 720 = 921,600`
- HI8 / Palette pixel: 8 bit = 1 byte → framebuffer = `921,600 bytes`
- Wishbone data width 32 bit → 4 pixels/word → `230,400 words`（`persist.py:54-55` 的 `fb_len_words` 公式）
- Persist FIFO depth `16 words`（`persist.py:29`），一个 chunk 最多 64 pixels；全帧 `14,400 chunks`（`921,600 / 64`；只表示分块，不等于实测 pass 数）。

### 1.3 音频 → vector：192 kHz × 8

- CLI 有 `--fs-192khz` 选项（`tiliqua/build/cli.py`）。
- XBEAM top：`self.n_upsample = 8 if self.clock_settings.audio_clock.is_192khz() else 32`（`gateware/src/top/xbeam/top.py:288`）。
- 四个通道经过 `dsp.Resample(fs_in=fs, n_up=n_upsample, m_down=1, shape=PSQ)`（`xbeam/top.py:373`）。
- 所以 **192 kHz 时**：`192,000 × 8 = 1,536,000 samples/s`；48 kHz 时 `48,000 × 32 = 1,536,000 samples/s`。后级采样率相同，插值滤波器工作点不同。
- 输入音频→ASQ：±1 表示 ±8.192 V（`dsp/__init__.py` 的 `asq_from_volts`）；PSQ 用 `fixed.SQ(1, 13)` 并 reshape 到 15 fractional bits（`raster/__init__.py`）。
- `VectorPeripheral.pixels_per_volt = psq_from_volts(1).reshape(15)`，其 unsigned 值为 **4000**；`pixels_per_div = 4000 >> 6 = 62`（`hal/vector.rs` + `lib/scope.rs` 的 VScale::Scale1V→6）。默认 Vector x/y scale 是 `Scale2V→7`；默认 offset 每单位 `(62/4) = 15 px`（整数截断）。
- README 的 `sampleToScreen` 测试验证：`sampleX=4000 → 640 + 31 = 671`；`sampleY=4000 → 360 + (-32) = 328`（y 的算术右移对负数向下取整，因此是 -32 而不是 -31），x/y 取负规则照 `stroke.py`。

**没有由源码证明的**：实际音频输入、FIR 滤波器的准确响应/群延迟、USB/ADC 噪声、PSRAM backpressure 下整套链路的延迟。浏览器直接生成后级 1.536 MS/s 的合成样本，是对被验证的 vector 映射的测试信号，不是“音频实测”。

### 1.4 Persist engine 的时序结构

`gateware/src/tiliqua/raster/persist.py`（CERN-OHL-S-2.0）：

- 输入/输出各一次 DMA burst，`fifo_depth=16`（16 个 32-bit word = 64 pixels）。
- `BURST-IN` 等 FIFO 写满到 `w_level == fifo_depth-1`，随后 `PREFETCH`；一次 full pass 内 FIFO 共处理全部 230,400 words。
- 所有 64 个像素的 intensity 都是 0 时，走 fast path：`DRAIN` 不写回；有任一非零则进 `BURST-OUT` → `HOLDOFF`。所以 **写 burst 数/耗时取决于画面内容**，不能只看常数。
- `HOLDOFF` 用 32-bit `holdoff_count`，每 sync 周期 +1，直到 `holdoff_count > self.holdoff` 才回 `BURST-IN`（`persist.py:188-192`）。`set_persistence` 的 `holdoff` 是 16 bit（mapping 见 README）。
- 每 4 个像素（一个 32-bit word）在 `BURST-OUT` 用当前 `lfsr1` 的四个字节分别和 `skip_latch` 比较：`skip_this = lfsr1[8n:8n+8] < skip`。命中就保持像素，否则按 decay 减 intensity（到 0 为止）；hue 不变。
- 两个 LFSR（seed `0x67452301 / 0xefcdab89`）**每个 sync 周期**更新一次：`lfsr1_next = lfsr1 + lfsr0; lfsr1 = next; lfsr0 ^= next`。无论当前是在读、写还是 holdoff？——源码把更新放在无条件 `m.d.sync` 里，因此是自由的同步计数器；并非只随 pixel 写拍更新。
- `decay_latch`/`skip_latch` 在 `BURST-IN` 锁存（`persist.py:113-115`）。
- 时钟文档（`gateware/src/tiliqua/pll.py`，BSD-3-Clause）：`sync, usb = 60 MHz；fast = 120 MHz (PSRAM DDR)`；audio 为 12.288 或 49.152 MHz 外接 PLL（/256 → 48k/192k）。该文件提供的是文档化常量，不是本次抓取的 PLL 配置证明，且读到的 `pll.py` 无任何运行时调整值。**这些 60/120 MHz 是工程参数引用，不是本浏览器帧率的实测。**

### 1.5 对“pass 率”的算术示例（不是默认假设）

如果（仅仅是如果）一个 32-bit word 的读或写 burst transfer 恰占 1 个 60 MHz sync 周期，且没有 FSM/预取开销、没有零像素 fast path，则每个 64-pixel chunk 至少是：

`16（读 words） + 16（写 words） + holdoff 32 = 64 cycles`

`14,400 chunks × 64 cycles / 60,000,000 Hz ≈ 0.01536 s` → **约 65 pass/s 的上界段位例子**。

这个数值**不**是测量结论（真实 PSRAM 有 latency/wait state、cache/arbiter 竞争，fast path、holdoff 的实际退出还有多 1–2 个 cycle 的边沿等）；写在这里是为了说明为什么浏览器默认的 60 pass/s 只是一个**量级相近的演示假设**，不是 175 Hz 或任何“原板实测”。若把实际知道的部分代入，请改成你自己的 calibration 值。

## 2. Boot loop 的时序结构

`gateware/src/top/bootloader/fw/src/main.rs` 的主循环没有 `delay_ms` 或固定 sleep：

- 每 iteration：从 UI 状态取 opts → 无条件 `draw_options`（约 8 行菜单）→ `draw_name` → 若 `selected` 有值则 `draw_summary` + `draw_tiliqua` + 一条竖线 → `for _ in 0..3 { draw_boot_logo(...); logo_coord_ix += 1; }`。
- `const LINES_PER_LOOP: usize = 3`（`main.rs:972`）；`logo_coord_ix` 每 loop +1，函数内部 `p = (ix % 176)+1`。所以 176 段完整遍历 = `ceil(176/3) = 59` 个 loop 的末尾附近（更准确地，第 0..58 个 loop 覆盖到 176+；后面重叠进入下一轮）。
- 因此：**若 HDMI 录到一轮（174? 176 段）的绝对时间 `T_cycle`，可用 `bootLoopHz ≈ 176 / (3 × T_cycle)` 反推 loop 率。** 例如我们默认 180 loop/s → `T_cycle = 176/(3×180) = 0.3259 s` ≈ 20 个 60 pass/s 的 pass。
- 源码只证明了调用次数/顺序，不证明 loop 的真实周期。循环里每条 text draw / FIFO busy-wait 都依赖 CPU、cache、PSRAM 状态和取指；没抓帧前不能写“原版是 xx ms”或“完成了 logo 用了 xx 秒”。

## 3. 浏览器模型到底做了什么（和没做什么）

**做了：**

| 动作 | 浏览器实现 |
| --- | --- |
| 所有写入 | 一个 `Uint8Array(921600)` framebuffer 字节；REPLACE/ADDITIVE 都改它（单测证明两个语义） |
| Boot 每 loop | `drawBootChrome()` → 3 × `drawBootLogo()`；固定 persist 64、Linear palette |
| XBEAM vector | 按前级输入直接产生的 1.536 MS/s 样本；`>>7` 映射、y 取负、+center、ADDITIVE intensity+4 hue10 |
| persist | 全帧 230,400 words 的 `decayPass`；每个 4-pixel beat 推进一次 LFSR、用 lfsr1 字节比较 skip；decay 规则完全照源 |
| overlay | 只读显示阶段的 4px 加 brightness + hue10；不写 framebuffer、不参与 persist（按源，overlay 在 DVI 域） |
| 空闲优化 | `activeBeat` 只跳过“全零的 4-pixel word”；LFSR 仍对每个 word 前进；与 naive 结果逐字节等价（单测） |
| 时间校准 | 可见的 `Boot loop rate`、`Persist pass rate`、`XBEAM UI redraw` |
| reduced motion | 首屏 static representative；不自动播放；显式 play 可用户覆盖；运行中切 reduce 会停且切回不自动启动（rAF 轮询兜底） |

**没有做 / 不声称：**

- 没有模拟 PSRAM 的实际 burst 延迟、cache、DMA 仲裁、FSM 每周期过渡、`HOLDOFF` 的逐 cycle 数。
- LFSR 不是每个 60 MHz sync cycle 推进，而是每个 4-pixel **写 beat** 推进一次。这改变了 skip 的相位序列（但 seed/feedback/byte compare 忠实），所以拿真实抓帧逐帧比较时可能出现像素级 skip 差异。它是带插件的统计近似，不是硬件等价。
- 没有逐 DVI 周期模拟 overlay counter。Cross 的 2318 / Grid 28969 像素是按 `spacing=(20,51) / TICK_HALF=5 / center=(640,360)` 与源 hit 公式的 steady-state 推导；其 x/y 边界可能因同步拍相差 1px，抓帧可校准。
- 没有 FIR 重采样系数、没有 192 kHz 音频输入的真实样本、没有 ADC 噪声/USB；直接生成后级 Lissajous 并明确标注。
- 没有 fast-path 计时缩减；这只是时间建模，没拿来“掩盖” pass 率。
- Boot 菜单/总结不是从实际 SPI flash 读取：slot 名/说明取自 v1.2.1 docs 截图+源码；tag 是固定 tag `v1.2.1`。
- 浏览器 fps 与 **显示 modeline 的 60Hz** 无关：仿真使用 `performance.now()` 的 dt（单帧上限 66ms）按配置的 loop/pass 频率推进，fps 只报告浏览器渲染帧率；在慢设备上时间校准会落后（不会声称实时）。初始 headless 预热约 2–3s 后达到 ~50–60fps。
- 无实机、无固件烧录、无 flash、无 USB/串口/SSH/远程采集。没有运行或构建 Tiliqua。

## 4. 校准项（明确可调，非实测）

| 名称（UI） | JS setting | 默认 | 范围 | 可调结果 | 原板抓帧后可填 |
| --- | --- | --- | --- | --- | --- |
| Boot loop rate | `bootLoopHz` | **180** loop/s | 10..240 | 每 loop 3 段对 logo 圈时长；也控制菜单重画频率 | HDMI 中一轮完成的时间 → `176/(3T)` |
| Persist 全屏 pass rate | `decayHz` | **60** pass/s | 5..240 | 影响所有像素的强度衰减快慢（和 Boot/Vector 的残留） | 从 p=15 的明显亮度衰减/像素消失曲线拟合；或记录完整扫描周期 |
| XBEAM UI redraw | `uiRedrawHz` | **60** Hz | 10..120 | 只有 VECTOR options 页可见时重画速度；关掉则只衰减 | 如果录制到 VECTOR 菜单重绘节奏；主要用于代表画面可读性 |

为什么默认不是显示 60Hz 而是 Boot 180？**这是展示选择**：60 pass/s 下若 Boot loop 只有 60/s，一圈 logo 跨 ~29 个 pass，skip 192 会让许多线在写完前暗到看不清；180/s 让一圈跨约 20 passes，截图可读。这是 calibration 的默认，不是源事实。校准可随时改，不影响 persist 映射/坐标/LUT 等源码数值。

### 抓帧之后建议怎样回填

1. **先抓一段无压缩 HDMI**：从 bootloader 重启（不需要动固件烧写）开始，至少覆盖第一轮 logo 完整结束 + 菜单出现。
2. 用最高帧率采，数“从一个清楚可重复的 logo 段到它再次出现”的时间 `T_cycle`；用上述 `176/(3T)` 设 `bootLoopHz`（也可观测 refresh 3 个 lines/loop，若 loop 比帧快则只能由亮度累积反推）。
3. 观察 p=64 的残留/亮度衰减：在屏幕不太多纹理的位置选一个白字像素，比较多么快降到背景。调节 `decayHz` 到与录像的同一衰减曲线；记录你最终填的值，而不是把默认值写进证据表。若可以进到 XBEAM 的 Beam 页，把 p 设 15（decay1 skip0）更快/更清晰，能用同样方法更直接校准 pass 率。
4. 在 XBEAM VECTOR options 页可见时，录菜单亮度重绘/重新出现节奏；这是 `uiRedrawHz` 的校准。此频率只影响浏览器显示的代表帧，不是硬件固定值。
5. Grid 位置、vector 位置/幅度/颜色、亮度：抓帧逐像素对照。若 canvas 落点比实机差 1px，优先怀疑 overlay counter 相位/整数右移（这是已知近似），不是“再画一个滤镜”。
6. **还没有这些数据前，不要声称绝对时序**。本仓库的默认值只叫“calibration default”。

## 5. 待原板比对清单

- [ ] Boot 轮时间：启动到完整 logo、每个 loop 菜单重画周期、自动进入 XBEAM 的时间。
- [ ] Persist 的真实全帧 pass 率（p=15 / p=64 / p=80）与残影时长；DMA/fastpath 对 timing 的影响。
- [ ] Boot 菜单实际 slot0..7 名、tag、modeline、是否 autoboot；本页只是 docs 代表值。
- [ ] XBEAM 实际输入（192 kHz USB audio 或模拟 in0/in1）的 x/y 映射、幅度、偏移、实际 i/c 响应。
- [ ] Grid Cross/Grid 的逐像素位置、tick 长度、中心相位。
- [ ] 实屏/采集卡的调色板、亮度、色温、光晕/CRT 后级；本原型用源码的纯 RGB LUT，没有加 bloom。
- [ ] 192 kHz×8 与 48 kHz×32 的 FIR 波形/群延迟和 ADC/模拟噪声。
- [ ] 固件完整页面、输入交互、USB、Flash，以及任一真实 bitstream 的 build/flash 工作。本原型不碰它们。

## 6. 结论

| 类别 | 项目 |
| --- | --- |
| 源码可直接验证 | 177 coordinates；/2 & negated y；p=(ix%176)+1；3 lines/loop 调用顺序；9×15 fonts & layout; 7×256 palette；HI8；REPLACE/ADDITIVE；80 persist mappings；LFSR seed/feedback/byte compare；PSRAM FIFO size；vector fixed-point mapping；modeline constants；1.536 MS/s |
| 浏览器校准假设 | Boot loop 180/s；persist pass 60/s；XBEAM UI redraw 60/s；LFSR 每写 beat 一步；active-word 的计时无关跳过；grid steady-state mask；静态帧 0.8s 预热；合成 Lissajous；fps 是浏览器渲染而非显示 |
| 待原板 / 以后用 HDMI 抓帧 | 所有实际时间；DMA/bus；真实输入；实际 Boot flash 内容；overlay 相位；物理显示颜色/光晕；完整固件行为 |

相关：[README.md](./README.md) · [PORTING.md](./PORTING.md) · [source-manifest.json](./provenance/source-manifest.json) · [last-browser-report.json](./tests/last-browser-report.json)
