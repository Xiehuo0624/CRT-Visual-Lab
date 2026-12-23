// SPDX-License-Identifier: CERN-OHL-S-2.0
// CRT Visual Lab / Source-Reference UI + browser model.
// Portions derived from Tiliqua v1.2.1. Independent source-reference research prototype.
(function () {
  'use strict';
  const C = window.TLQCore;
  const DATA = C.DATA;
  const $ = (id) => document.getElementById(id);
  const W = C.W, H = C.H, NPIX = C.NPIX;
  const SAMPLE_RATE = DATA.derived.sampleRateAfterUpsample; // 192000 * 8 = 1536000
  const STATIC_WARMUP = 0.8; // browser presentation choice, not a source constant
  const TAU = Math.PI * 2;
  const reduceMq = window.matchMedia('(prefers-reduced-motion: reduce)');

  const settings = { bootLoopHz: 180, decayHz: 60, uiRedrawHz: 60, persist: 15, palette: 'linear', grid: 'cross', showOptions: false };
  const limits = { bootLoopHz: [10, 240], decayHz: [5, 240], uiRedrawHz: [10, 120], persist: [1, 80] };

  const canvas = $('screen');
  const ctx = canvas.getContext('2d', { alpha: false });
  const image = ctx.createImageData(W, H);
  const out32 = new Uint32Array(image.data.buffer);
  const pal32 = {};
  for (const name of C.PALETTE_NAMES) pal32[name] = C.makePaletteU32(name);

  let fb = new C.Framebuffer();
  let lfsr = new C.Lfsr();
  let scene = 'boot';
  let running = !reduceMq.matches;
  let pausedMid = false;
  let reducedOverride = false; // user explicitly chose to start motion despite prefers-reduced-motion
  let boot = null;
  let xbm = null;
  let rafHandle = 0;
  let lastFrameTs = 0;
  let fpsWindow = [];
  let fpsValue = 0;
  let overlayCache = { key: '', data: null };
  let persistPreviewTimer = 0;

  function clampSetting(name, value) {
    const lim = limits[name];
    let v = Number(value);
    if (!Number.isFinite(v)) v = settings[name];
    v = Math.round(v);
    if (v < lim[0]) v = lim[0];
    if (v > lim[1]) v = lim[1];
    return v;
  }
  function overlayData() {
    const key = settings.grid;
    if (overlayCache.key !== key) {
      overlayCache = { key, data: C.buildOverlayIndices(key, C.PIXELS_PER_DIV, 4, 10) };
    }
    return overlayCache.data;
  }

  function render() {
    const paletteName = scene === 'boot' ? 'linear' : settings.palette;
    const pal = pal32[paletteName] || pal32.linear;
    const src = fb.data;
    for (let i = 0; i < NPIX; i++) out32[i] = pal[src[i]];
    if (scene === 'xbeam' && settings.grid !== 'off') {
      const ov = overlayData();
      for (let k = 0; k < ov.indices.length; k++) {
        const i = ov.indices[k];
        const I = src[i] >> 4;
        const ni = I + 4 >= 15 ? 15 : I + 4;
        out32[i] = pal[(ni << 4) | 10];
      }
    }
    ctx.putImageData(image, 0, 0);
  }

  // ---------- Boot simulation ----------
  function bootLoopOnce() {
    C.drawBootChrome(fb);
    for (let k = 0; k < 3; k++) {
      C.drawBootLogo(fb, W / 2, 130, boot.ix);
      boot.ix = (boot.ix + 1) % 176;
    }
    boot.loops++;
  }
  function advanceBoot(dt) {
    if (!boot) return;
    boot.time += dt;
    let guard = 0;
    for (;;) {
      const next = Math.min(boot.nextLoop, boot.nextDecay);
      if (next > boot.time + 1e-9) break;
      if (boot.nextDecay <= boot.nextLoop + 1e-12) {
        C.decayPass(fb, 64, lfsr); // bootloader main.rs:852, persist.set_persistence(64)
        boot.passes++;
        boot.nextDecay = next + 1 / settings.decayHz;
      } else {
        bootLoopOnce();
        boot.nextLoop = next + 1 / settings.bootLoopHz;
      }
      if (++guard > 4000) break;
    }
  }
  function initBoot(mode) {
    fb.clear(); lfsr.reset();
    boot = { time: 0, ix: 0, nextLoop: 0, nextDecay: 0, loops: 0, passes: 0, static: false };
    if (mode === 'static') {
      C.drawBootFullStatic(fb);
      boot.static = true;
    } else {
      advanceBoot(0);
    }
  }

  // ---------- XBEAM simulation ----------
  // Synthetic input, explicitly NOT a firmware feature: two-channel Lissajous test signal generated
  // directly at the post-resampler rate 1.536 MS/s (192 kHz x 8). No FIR/ADC emulation.
  function generateXbeamSamples(from, to) {
    for (let n = from; n < to; n++) {
      const t = n / SAMPLE_RATE;
      const x = 0.90 * Math.sin(TAU * 211 * t + 0.55 * Math.sin(TAU * 0.065 * t));
      const y = 0.90 * Math.sin(TAU * 317 * t);
      const ix = Math.max(-32768, Math.min(32767, Math.round(x * 32768)));
      const iy = Math.max(-32768, Math.min(32767, Math.round(y * 32768)));
      // stroke.py produces signed 12-bit relative PlotRequest x/y, then plot.py adds center (640,360).
      const sx = C.signed12(ix >> 7), sy = C.signed12((-iy) >> 7);
      fb.additive(sx + (W >> 1), sy + (H >> 1), 10, 4); // default c_offset=10, i_offset=4
    }
  }
  function advanceXbeam(dt) {
    if (!xbm) return;
    xbm.time += dt;
    const target = Math.floor(xbm.time * SAMPLE_RATE);
    if (target > xbm.sampleIndex) {
      generateXbeamSamples(xbm.sampleIndex, target);
      xbm.samples += target - xbm.sampleIndex;
      xbm.sampleIndex = target;
    }
    while (xbm.nextDecay <= xbm.time + 1e-9) {
      C.decayPass(fb, settings.persist, lfsr);
      xbm.passes++;
      xbm.nextDecay += 1 / settings.decayHz;
    }
    if (settings.showOptions) {
      while (xbm.nextUi <= xbm.time + 1e-9) {
        C.drawXbeamOptions(fb, { uiHue: 10 }); // actual draw_options coordinates; redrawn through REPLACE
        xbm.nextUi += 1 / settings.uiRedrawHz;
      }
    } else {
      xbm.nextUi = xbm.time;
    }
  }
  function newXbeamState() {
    return { time: 0, sampleIndex: 0, nextDecay: 0, nextUi: 0, passes: 0, samples: 0, static: false };
  }
  function initXbeam(mode) {
    fb.clear(); lfsr.reset();
    xbm = newXbeamState();
    if (mode === 'static') {
      const steps = Math.round(STATIC_WARMUP * 60);
      for (let i = 0; i < steps; i++) advanceXbeam(1 / 60);
      xbm.static = true;
    } else {
      advanceXbeam(0);
    }
  }

  function resetCurrent(mode) {
    clearTimeout(persistPreviewTimer); persistPreviewTimer = 0;
    if (scene === 'boot') initBoot(mode); else initXbeam(mode);
    lastFrameTs = 0; fpsWindow = []; fpsValue = 0;
  }

  // ---------- Frame scheduler ----------
  function scheduleRaf() {
    if (rafHandle) return;
    rafHandle = requestAnimationFrame(onFrame);
  }
  function cancelRaf() {
    if (rafHandle) cancelAnimationFrame(rafHandle);
    rafHandle = 0;
  }
  let perfProbe = { frames: 0, simMs: 0, renderMs: 0, hudMs: 0, gapMs: 0, lastEnd: 0 };
  function stopForReducedMotion() {
    if (!running) return;
    running = false; pausedMid = true; cancelRaf(); lastFrameTs = 0; fpsWindow = []; fpsValue = 0;
    syncStatus(); updateHud(true);
  }
  function onFrame(ts) {
    rafHandle = 0;
    if (!running) return;
    if (reduceMq.matches && !reducedOverride) { stopForReducedMotion(); return; } // polling fallback if the change event is missed
    const now = performance.now(); // wall clock, not the rAF timestamp (headless timestamps can hold 60 Hz cadence under drop)
    if (perfProbe.lastEnd) perfProbe.gapMs += Math.max(0, now - perfProbe.lastEnd);
    if (lastFrameTs === 0) lastFrameTs = now - 16.7;
    let dt = (now - lastFrameTs) / 1000;
    lastFrameTs = now;
    if (dt < 0) dt = 0;
    if (dt > 0.066) dt = 0.066; // performance cap; timing calibration remains explicit
    const t0 = performance.now();
    if (scene === 'boot') advanceBoot(dt); else advanceXbeam(dt);
    const t1 = performance.now();
    render();
    const t2 = performance.now();
    perfProbe.frames++; perfProbe.simMs += t1 - t0; perfProbe.renderMs += t2 - t1;
    fpsWindow.push(now);
    while (fpsWindow.length > 1 && fpsWindow[0] < now - 1100) fpsWindow.shift();
    fpsValue = fpsWindow.length > 1 ? (fpsWindow.length - 1) * 1000 / (fpsWindow[fpsWindow.length - 1] - fpsWindow[0]) : 0;
    const t3 = performance.now();
    if (!perfProbe.lastHudUpdate || now - perfProbe.lastHudUpdate > 250) { updateHud(false); perfProbe.lastHudUpdate = now; }
    perfProbe.hudMs += performance.now() - t3;
    perfProbe.lastEnd = performance.now();
    rafHandle = requestAnimationFrame(onFrame);
  }

  // ---------- DOM sync ----------
  function fmtTime(t) {
    const m = Math.floor(t / 60), s = t - m * 60;
    return 'T+' + String(m).padStart(2, '0') + ':' + s.toFixed(3).padStart(6, '0');
  }
  function fmtInt(n) { return Number(n).toLocaleString('en-US'); }
  function updateHud(force) {
    let text = '';
    if (scene === 'boot' && boot) {
      if (!running && !pausedMid && boot.static) text = 'STATIC · LOGO 176/176 · full menu · persist 64 · no decay pass';
      else text = fmtTime(boot.time) + ' · LOOP ' + boot.loops + ' · LOGO ' + boot.ix + '/176 · PASS ' + boot.passes + ' · persist 64';
    } else if (scene === 'xbeam' && xbm) {
      const opt = settings.showOptions ? 'OPTIONS ON' : 'OPTIONS OFF';
      const pre = (!running && !pausedMid && xbm.static) ? 'STATIC' : fmtTime(xbm.time);
      text = pre + ' · SAMPLES ' + fmtInt(xbm.samples) + ' · PASS ' + xbm.passes + ' · ' + opt + ' · LFSR 0x' + (lfsr.lfsr1 >>> 0).toString(16).padStart(8, '0');
    }
    const hudText = $('hudText'); if (force || hudText.textContent !== text) hudText.textContent = text;
    const fpsText = running ? (fpsValue > 0 ? Math.round(fpsValue) + ' fps' : '… fps') : '— fps';
    const fEl = $('fpsReadout'); if (fEl.textContent !== fpsText) fEl.textContent = fpsText;
  }
  function syncSceneUI() {
    document.querySelectorAll('.scene-btn').forEach((b) => {
      const on = b.dataset.scene === scene;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
    document.querySelectorAll('[data-scene-only]').forEach((el) => { el.hidden = el.dataset.sceneOnly !== scene; });
    $('legendPath').textContent = scene === 'boot' ? 'BOOT / REPLACE UI' : 'XBEAM / ADDITIVE VECTOR';
    $('legendOverlay').textContent = scene === 'boot' ? '无（Boot 不启用）' : (settings.grid === 'off' ? 'Off（不叠加）' : (settings.grid === 'grid' ? 'Grid · DVI 后级叠加' : 'Cross · DVI 后级叠加'));
    $('screen').setAttribute('aria-label', scene === 'boot'
      ? 'Tiliqua v1.2.1 bootloader 的代表性 1280×720 帧：177 点 logo 与菜单共用同一帧缓冲，UI 用 REPLACE，异步 persist 衰减。'
      : 'XBEAM 矢量模式 1280×720 帧：后级 1.536 MS/s 合成 Lissajous 输入以 ADDITIVE 写入共享帧缓冲，另带 DVI 阶段 Cross 叠加。');
  }
  function syncStatus() {
    document.body.classList.toggle('is-paused', !running);
    $('playToggle').textContent = running ? '暂停' : (pausedMid ? '继续播放' : '开始播放');
    $('playToggle').setAttribute('aria-pressed', running ? 'true' : 'false');
    if (running) {
      $('runBadge').textContent = reduceMq.matches ? '动态 · 你已主动开启' : '自然动态';
      $('runHint').textContent = '正在重演 · 暂停可冻结此帧';
    } else if (pausedMid) {
      $('runBadge').textContent = '已暂停';
      $('runHint').textContent = '帧已冻结；「继续播放」从当前时刻接着走';
    } else {
      $('runBadge').textContent = reduceMq.matches ? '静止 · 系统 reduced-motion' : '静止 · 代表帧';
      $('runHint').textContent = '这是静止代表帧；「开始播放」从零重演';
    }
  }
  function syncControlValues() {
    $('bootLoopHz').value = settings.bootLoopHz;
    $('decayHz').value = settings.decayHz;
    $('uiRedrawHz').value = settings.uiRedrawHz;
    $('persistInput').value = settings.persist;
    $('paletteSelect').value = settings.palette;
    $('gridSelect').value = settings.grid;
    $('showOptions').checked = settings.showOptions;
    $('bootLoopHzOut').textContent = settings.bootLoopHz;
    $('decayHzOut').textContent = settings.decayHz;
    $('uiRedrawHzOut').textContent = settings.uiRedrawHz;
    $('persistOut').textContent = settings.persist;
    const r64 = C.persistRegs(64), rp = C.persistRegs(settings.persist);
    $('bootPersistRegs').textContent = 'decay ' + r64.decay + ' · holdoff ' + r64.holdoff + ' · skip ' + r64.skip;
    $('persistRegs').textContent = 'p=' + settings.persist + ' → decay ' + rp.decay + ' · holdoff ' + rp.holdoff + ' · skip ' + rp.skip;
    $('bootLoopDerived').textContent = '= ' + (3 * settings.bootLoopHz) + ' segments/s → 176 段一圈约 ' + (176 / (3 * settings.bootLoopHz)).toFixed(2) + ' s（估计）';
    $('sampleRateLine').textContent = fmtInt(SAMPLE_RATE) + ' samples/s（192 kHz × 8）';
  }
  function refresh() {
    syncControlValues();
    syncSceneUI();
    syncStatus();
    render();
    updateHud(true);
  }

  // ---------- State transitions ----------
  function resetCurrentAndRefresh(mode) {
    resetCurrent(mode);
    refresh();
  }
  function switchScene(next) {
    if (next === scene) return;
    cancelRaf();
    scene = next;
    pausedMid = false;
    resetCurrent(running ? 'run' : 'static');
    refresh();
    if (running) scheduleRaf();
  }
  function toggleRunning() {
    if (running) {
      running = false; pausedMid = true;
      cancelRaf(); lastFrameTs = 0; fpsWindow = []; fpsValue = 0;
      syncStatus(); updateHud(true);
      return;
    }
    if (pausedMid) {
      running = true; pausedMid = false; lastFrameTs = 0; fpsWindow = []; fpsValue = 0;
      if (reduceMq.matches) reducedOverride = true;
      syncStatus(); scheduleRaf();
      return;
    }
    // starting from the static representative frame: replay from the source-defined initial state
    running = true; pausedMid = false; lastFrameTs = 0; fpsWindow = []; fpsValue = 0;
    if (reduceMq.matches) reducedOverride = true;
    resetCurrent('run');
    refresh();
    scheduleRaf();
  }
  function resetScene() {
    cancelRaf();
    pausedMid = false;
    resetCurrent(running ? 'run' : 'static');
    refresh();
    if (running) { lastFrameTs = 0; fpsWindow = []; fpsValue = 0; scheduleRaf(); }
  }
  function replayAt(sceneName, seconds) {
    cancelRaf();
    running = false; pausedMid = false; lastFrameTs = 0; fpsWindow = []; fpsValue = 0;
    scene = sceneName === 'xbeam' ? 'xbeam' : 'boot';
    if (scene === 'boot') initBoot('run'); else initXbeam('run');
    advanceSim(seconds || 0);
    syncStatus(); syncSceneUI(); updateHud(true);
    return getState();
  }
  function advanceSim(seconds) {
    let remain = Math.max(0, Math.min(Number(seconds) || 0, 60));
    while (remain > 1e-12) {
      const dt = Math.min(remain, 1 / 120);
      if (scene === 'boot') advanceBoot(dt); else advanceXbeam(dt);
      remain -= dt;
    }
    render(); updateHud(true);
    return getState();
  }

  // ---------- Settings ----------
  function schedulePersistPreview() {
    clearTimeout(persistPreviewTimer);
    if (running || scene !== 'xbeam') return;
    persistPreviewTimer = setTimeout(() => {
      if (!running && scene === 'xbeam') { pausedMid = false; resetCurrent('static'); refresh(); }
    }, 220);
  }
  function applySetting(name, value) {
    if (!(name in settings)) throw new Error('unknown setting ' + name);
    if (name === 'palette') {
      if (!C.PALETTE_NAMES.includes(value)) throw new Error('unknown palette');
      settings.palette = value;
    } else if (name === 'grid') {
      if (!['off', 'grid', 'cross'].includes(value)) throw new Error('unknown grid');
      settings.grid = value;
    } else if (name === 'showOptions') {
      const v = !!value;
      if (v !== settings.showOptions) {
        settings.showOptions = v;
        if (scene === 'xbeam') {
          if (!running) { pausedMid = false; resetCurrent('static'); refresh(); return; }
          if (xbm) xbm.nextUi = xbm.time;
        }
      }
    } else {
      const v = clampSetting(name, value);
      if (v === settings[name]) { syncControlValues(); return; }
      settings[name] = v;
      if (name === 'bootLoopHz' && boot) boot.nextLoop = boot.time;
      if (name === 'decayHz') { if (boot) boot.nextDecay = boot.time; if (xbm) xbm.nextDecay = xbm.time; }
      if (name === 'uiRedrawHz' && xbm) xbm.nextUi = xbm.time;
      if (name === 'persist') schedulePersistPreview();
    }
    refresh();
  }

  // ---------- Wiring ----------
  function initControls() {
    const sel = $('paletteSelect');
    for (const name of C.PALETTE_NAMES) {
      const o = document.createElement('option'); o.value = name; o.textContent = C.PALETTE_LABELS[name] || name; sel.appendChild(o);
    }
    document.querySelectorAll('.scene-btn').forEach((b, idx, arr) => {
      b.addEventListener('click', () => switchScene(b.dataset.scene));
      b.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const next = arr[(idx + (e.key === 'ArrowRight' ? 1 : arr.length - 1)) % arr.length];
        next.focus(); switchScene(next.dataset.scene);
      });
    });
    $('playToggle').addEventListener('click', toggleRunning);
    $('resetBtn').addEventListener('click', resetScene);
    $('bootLoopHz').addEventListener('input', (e) => applySetting('bootLoopHz', Number(e.target.value)));
    $('decayHz').addEventListener('input', (e) => applySetting('decayHz', Number(e.target.value)));
    $('uiRedrawHz').addEventListener('input', (e) => applySetting('uiRedrawHz', Number(e.target.value)));
    $('persistInput').addEventListener('input', (e) => applySetting('persist', Number(e.target.value)));
    $('paletteSelect').addEventListener('change', (e) => applySetting('palette', e.target.value));
    $('gridSelect').addEventListener('change', (e) => applySetting('grid', e.target.value));
    $('showOptions').addEventListener('change', (e) => applySetting('showOptions', e.target.checked));
    reduceMq.addEventListener('change', (e) => {
      if (e.matches) { if (running && !reducedOverride) stopForReducedMotion(); }
      else { reducedOverride = false; syncStatus(); }
    });
    document.addEventListener('visibilitychange', () => { lastFrameTs = 0; fpsWindow = []; fpsValue = 0; });
  }

  function getState() {
    return {
      scene, running, pausedMid, prefersReducedMotion: reduceMq.matches, settings: Object.assign({}, settings),
      boot: boot ? Object.assign({}, boot) : null, xbeam: xbm ? Object.assign({}, xbm) : null,
      fps: fpsValue, sampleRate: SAMPLE_RATE, overlayCount: scene === 'xbeam' ? overlayData().indices.length : 0,
      lfsr: { lfsr0: lfsr.lfsr0 >>> 0, lfsr1: lfsr.lfsr1 >>> 0, steps: lfsr.steps },
      perf: perfProbe.frames ? { frames: perfProbe.frames, avgSimMs: perfProbe.simMs / perfProbe.frames, avgRenderMs: perfProbe.renderMs / perfProbe.frames, avgHudMs: perfProbe.hudMs / perfProbe.frames, avgGapMs: perfProbe.gapMs / perfProbe.frames } : null,
    };
  }
  function hashFrame() {
    let h = 0x811c9dc5;
    const d = fb.data;
    for (let i = 0; i < NPIX; i++) { h ^= d[i]; h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(16).padStart(8, '0');
  }
  function regionStat(x0, y0, x1, y1) {
    let nz = 0, hue10 = 0, maxI = 0, sumI = 0;
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) {
      for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) {
        const p = fb.data[y * W + x], I = p >> 4;
        if (I) { nz++; if ((p & 15) === 10) hue10++; if (I > maxI) maxI = I; sumI += I; }
      }
    }
    return { nz, hue10, maxI, sumI };
  }

  function pixelAt(x, y) {
    const v = fb.data[y * W + x];
    return { hue: v & 15, intensity: v >> 4, raw: v };
  }
  function fillPixelForTest(x, y, hue, intensity) { fb.replace(x, y, ((intensity & 15) << 4) | (hue & 15)); render(); return pixelAt(x, y); }
  function additivePixelForTest(x, y, hue, intensity) { fb.additive(x, y, hue, intensity); render(); return pixelAt(x, y); }

  function init() {
    // Chrome headless does not promote the static CSS layer reliably before first paint; forcing an
    // inline style flush prevents whole-page repaints for every canvas update in this long document.
    const promoteCanvas = () => {
      canvas.style.willChange = 'transform';
      canvas.style.contain = 'paint';
      canvas.style.transform = 'translateZ(0)';
      void canvas.offsetWidth;
    };
    promoteCanvas();
    setTimeout(promoteCanvas, 80);
    setTimeout(promoteCanvas, 600);
    initControls();
    syncControlValues();
    scene = 'boot';
    running = !reduceMq.matches;
    pausedMid = false;
    resetCurrent(running ? 'run' : 'static');
    refresh();
    if (running) scheduleRaf();
    window.TLQApp = {
      getState, hashFrame, pixelAt, regionStat, advanceSim, replayAt,
      switchScene, toggleRunning, resetScene,
      pause: () => { if (running) toggleRunning(); },
      play: () => { if (!running) toggleRunning(); },
      setSetting: applySetting,
      add: (x, y, hue, intensity) => { fb.additive(x, y, hue, intensity); render(); },
      replace: (x, y, hue, intensity) => { fb.replace(x, y, ((intensity & 15) << 4) | (hue & 15)); render(); },
      fillPixelForTest, additivePixelForTest,
      constants: { W, H, NPIX, SAMPLE_RATE, STATIC_WARMUP, PIXELS_PER_DIV: C.PIXELS_PER_DIV, SAMPLE_SHIFT: C.SAMPLE_SHIFT },
    };
    window.TLQ_READY = true;
  }
  init();
})();
