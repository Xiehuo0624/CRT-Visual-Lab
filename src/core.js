// SPDX-License-Identifier: CERN-OHL-S-2.0
// CRT Visual Lab / Source-Reference core.
// Portions derived from Tiliqua v1.2.1 (commit 3f2f297ff1c17cf549b672fa0ec8c584cd1638c3)
// Copyright (c) 2024 Seb Holzapfel <me@sebholzapfel.com> and Tiliqua contributors.
// Font bitmaps: embedded-graphics 0.8.1 fork pin a293ee309587bbb03152458da34075b96c8cdca9 (MIT OR Apache-2.0).
// Independent source-reference research prototype; see provenance/ and PORTING.md. Not an official Tiliqua artifact.
(function (root) {
  'use strict';
  const DATA = root.TLQ_SOURCE_DATA;
  if (!DATA) throw new Error('TLQ_SOURCE_DATA missing');
  const W = 1280, H = 720, NPIX = W * H;
  const LINE_H = 15, GLYPH_W = 9, BASELINE = 11, CHUNK = 64, FB_WORDS = W * H / 4;
  const PERSIST = DATA.persist;

  function decodeBase64(s) {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function makeFont(spec) {
    const bytes = decodeBase64(spec.b64);
    if (bytes.length !== 1620) throw new Error('unexpected font byte length');
    const bytesPerRow = spec.sheet[0] / 8;
    return {
      width: spec.width, height: spec.height, baseline: spec.baseline, bytes: bytes,
      pixelsToGlyph: 16, glyphCount: spec.glyphs,
      bit(px, py) {
        if (px < 0 || py < 0 || px >= spec.sheet[0] || py >= spec.sheet[1]) return 0;
        const byte = bytes[py * bytesPerRow + (px >> 3)];
        return (byte >> (7 - (px & 7))) & 1;
      },
    };
  }
  const FONTS = { regular: makeFont(DATA.fonts.regular), bold: makeFont(DATA.fonts.bold) };

  class Framebuffer {
    constructor() {
      this.data = new Uint8Array(NPIX);
      this.activeBeat = new Uint8Array(NPIX >> 2); // bookkeeping only: one bit per 4-pixel word
      this.replaces = 0; this.additions = 0;
    }
    clear() { this.data.fill(0); this.activeBeat.fill(0); }
    replace(x, y, value) {
      if (x < 0 || x >= W || y < 0 || y >= H) return false;
      const i = y * W + x, beat = i >> 2, bit = 1 << (i & 3);
      const v = value & 0xff; this.data[i] = v;
      if (v & 0xf0) this.activeBeat[beat] |= bit; else this.activeBeat[beat] &= ~bit;
      this.replaces++;
      return true;
    }
    // Latest hue wins, intensity saturates at 15 (plot.py BLEND-PROCESS).
    additive(x, y, color, intensity) {
      if (x < 0 || x >= W || y < 0 || y >= H) return false;
      const i = y * W + x, beat = i >> 2, bit = 1 << (i & 3);
      const oldI = this.data[i] >> 4;
      const newI = oldI + intensity >= 15 ? 15 : oldI + intensity;
      this.data[i] = (newI << 4) | (color & 15);
      if (newI) this.activeBeat[beat] |= bit; else this.activeBeat[beat] &= ~bit;
      this.additions++;
      return true;
    }
  }

  // One-pixel Bresenham line, both endpoints inclusive. Coordinates are clipped by Framebuffer.
  function drawLine(fb, x0, y0, x1, y1, value) {
    x0 = Math.trunc(x0); y0 = Math.trunc(y0); x1 = Math.trunc(x1); y1 = Math.trunc(y1);
    const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      fb.replace(x0, y0, value);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }

  function measureText(text) { return { width: text.length * GLYPH_W, height: LINE_H, glyphs: text.length }; }

  // embedded-graphics 0.8.1: Text defaults to Baseline::Alphabetic and its baseline offset is font.baseline.
  // Horizontal anchors use bb_width = count*9 - spacing; next_position = position + bb_width.x_axis();
  // then subtract (next_position - Point::new(1, 0)) for Right and half of that for Center.
  function drawText(fb, text, anchorX, anchorY, opts) {
    if (!text || !text.length) return;
    const style = opts || {};
    const font = style.bold ? FONTS.bold : FONTS.regular;
    const align = style.align || 'left';
    const hue = (style.hue === undefined ? 0 : style.hue) & 15;
    const intensity = (style.intensity === undefined ? 15 : style.intensity) & 15;
    const value = (intensity << 4) | hue;
    const width = text.length * GLYPH_W;
    let x = Math.trunc(anchorX);
    if (align === 'right') x -= width - 1;
    else if (align === 'center') x -= Math.trunc((width - 1) / 2);
    const y = Math.trunc(anchorY) - BASELINE;
    for (let n = 0; n < text.length; n++) {
      let code = text.charCodeAt(n);
      if (code < 32 || code > 127) code = 63;
      const gi = code - 32;
      const gx = (gi % 16) * 9, gy = Math.floor(gi / 16) * 15;
      for (let py = 0; py < LINE_H; py++) {
        for (let px = 0; px < GLYPH_W; px++) {
          if (font.bit(gx + px, gy + py)) fb.replace(x + n * GLYPH_W + px, y + py, value);
        }
      }
    }
  }

  // outline of an axis-aligned ellipse whose bounding box is [left..left+w-1] x [top..top+h-1].
  function drawEllipseOutline(fb, left, top, w, h, value) {
    const inside = (px, py) => {
      const a = w * w, b = h * h;
      const nx = 2 * px - (w - 1), ny = 2 * py - (h - 1);
      return b * nx * nx + a * ny * ny < 4 * a * b;
    };
    for (let py = -1; py <= h; py++) {
      for (let px = -1; px <= w; px++) {
        if (px < 0 || py < 0 || px >= w || py >= h) continue;
        if (!inside(px, py)) continue;
        if (!inside(px - 1, py) || !inside(px + 1, py) || !inside(px, py - 1) || !inside(px, py + 1)) {
          fb.replace(left + px, top + py, value);
        }
      }
    }
  }

  function hexToRgb(hex, i) {
    const j = i * 6;
    return [parseInt(hex.slice(j, j + 2), 16), parseInt(hex.slice(j + 2, j + 4), 16), parseInt(hex.slice(j + 4, j + 6), 16)];
  }

  // ---- Palette formulas transcribed from gateware/src/rs/lib/src/palette.rs ----
  function constPow(base, exp) {
    let result = 1.0, i = 0;
    const b = exp < 0 ? 1.0 / base : base, n = exp < 0 ? -exp : exp;
    while (i < n) { result *= b; i++; }
    return result;
  }
  function hue2rgb(p, q, t) {
    if (t < 0.0) t += 1.0;
    if (t > 1.0) t -= 1.0;
    if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
    if (t < 0.5) return q;
    if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
    return p;
  }
  function clampByte(v) { return v < 0 ? 0 : v > 255 ? 255 : Math.trunc(v); }
  function hsl2rgb(h, s, l) {
    if (s === 0.0) { const gray = clampByte(l * 255.0); return [gray, gray, gray]; }
    const q = l < 0.5 ? l * (1.0 + s) : l + s - l * s;
    const p = 2.0 * l - q;
    return [clampByte(hue2rgb(p, q, h + 1.0 / 3.0) * 255.0),
            clampByte(hue2rgb(p, q, h) * 255.0),
            clampByte(hue2rgb(p, q, h - 1.0 / 3.0) * 255.0)];
  }
  const INFERNO_16 = [[0,0,4],[10,7,34],[32,12,74],[60,9,101],[87,16,110],[114,25,110],[140,41,99],[165,62,79],[187,86,57],[206,114,36],[222,143,17],[234,176,5],[242,210,37],[248,238,85],[252,252,139],[252,255,164]];
  function paletteFormula(kind) {
    const out = [];
    for (let i = 0; i < 16; i++) {
      for (let h = 0; h < 16; h++) {
        let rgb;
        if (kind === 'exp') rgb = hsl2rgb(h / 16, 0.9, constPow(1.35, i + 1) / constPow(1.35, 16));
        else if (kind === 'linear') rgb = hsl2rgb(h / 16, 0.9, i / 16);
        else if (kind === 'dim') { rgb = hsl2rgb(h / 16, 0.9, i / 16); rgb = [rgb[0] >> 1, rgb[1] >> 1, rgb[2] >> 1]; }
        else if (kind === 'gray') rgb = [i * 16, i * 16, i * 16];
        else if (kind === 'invGray') rgb = [255 - i * 16, 255 - i * 16, 255 - i * 16];
        else if (kind === 'inferno') rgb = INFERNO_16[i];
        else if (kind === 'hueswap') rgb = i === 0 ? [0, 0, 0] : hsl2rgb(i / 16, 0.9, h / 16);
        else throw new Error('unknown palette ' + kind);
        out.push(rgb.map((v) => v.toString(16).padStart(2, '0')).join(''));
      }
    }
    return out.join('');
  }

  const PALETTE_NAMES = ['exp', 'linear', 'dim', 'gray', 'invGray', 'inferno', 'hueswap'];
  const PALETTE_LABELS = { exp: 'Exp', linear: 'Linear (default)', dim: 'Dim', gray: 'Gray', invGray: 'InvGray', inferno: 'Inferno', hueswap: 'Hueswap' };
  const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0x01020304]).buffer)[0] === 4;
  function makePaletteU32(kind) {
    if (!LITTLE_ENDIAN) throw new Error('canvas u32 fast path requires little endian');
    const hex = DATA.palettes[kind], lut = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      const [r, g, b] = hexToRgb(hex, i);
      lut[i] = (255 << 24) | (b << 16) | (g << 8) | r;
    }
    return lut;
  }

  // ---- Persist mapping: verbatim transcription of gateware/src/rs/hal/src/persist.rs ----
  function setPersistence(value) {
    const p = value;
    if (p <= 15) return { decay: 16 - p, holdoff: 32, skip: 0 };
    const t = p - 16;
    const skip = Math.min(t << 2, 255);
    if (p <= 64) return { decay: 1, holdoff: 32, skip };
    const h = p - 65;
    return { decay: 1, holdoff: Math.min(32 + (h << 5), 256), skip };
  }
  function persistRegs(value) {
    const map = PERSIST[value - 1];
    if (!map) throw new Error('persist out of range 1..80: ' + value);
    const f = setPersistence(value);
    if (map.decay !== f.decay || map.holdoff !== f.holdoff || map.skip !== f.skip) throw new Error('persist table conflict at ' + value);
    return { decay: map.decay, holdoff: map.holdoff, skip: map.skip };
  }

  // Hardware LFSR seeds exactly from persist.py, updated once per browser-modelled write beat.
  class Lfsr {
    constructor() { this.lfsr0 = 0x67452301; this.lfsr1 = 0xefcdab89; this.steps = 0; }
    reset() { this.lfsr0 = 0x67452301; this.lfsr1 = 0xefcdab89; this.steps = 0; }
    advance() {
      const next = (this.lfsr1 + this.lfsr0) >>> 0;
      this.lfsr1 = next;
      this.lfsr0 = (this.lfsr0 ^ next) >>> 0;
      this.steps++;
      return next;
    }
    bytes() { const v = this.lfsr1 >>> 0; return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]; }
  }

  // One whole-framebuffer persistence pass. The real FSM reads/writes 16-word (64 pixel) FIFO chunks,
  // compares lfsr1 byte n against skip for the n-th pixel of each 4-pixel beat, and advances the LFSR
  // every sync cycle. Browser calibration: one LFSR step per 4-pixel beat; bus/holdoff cycle phase is
  // NOT claimed. See TIMING.md. All arithmetic on intensity matches BURST-OUT.
  function decayPass(fb, persist, lfsr) {
    const regs = persistRegs(persist);
    const decay = regs.decay, skip = regs.skip, data = fb.data, active = fb.activeBeat;
    let removed = 0, skipped = 0;
    // activeBeat lets the browser skip 4-pixel words with no light. The LFSR still advances for
    // every word exactly as in the unoptimised per-beat model; results are bit-identical to it.
    let l0 = lfsr.lfsr0 >>> 0, l1 = lfsr.lfsr1 >>> 0;
    for (let beat = 0; beat < FB_WORDS; beat++) {
      const flags = active[beat];
      if (flags) {
        let keep = 0;
        for (let n = 0; n < 4; n++) {
          const bit = 1 << n;
          if (!(flags & bit)) continue;
          const idx = (beat << 2) + n;
          const p = data[idx];
          const I = p >> 4;
          if (!I) continue;
          const rr = (l1 >>> (n << 3)) & 255;
          if (rr < skip) { skipped++; keep |= bit; continue; }
          const ni = I >= decay ? I - decay : 0;
          if (ni !== I) { data[idx] = (ni << 4) | (p & 15); removed += I - ni; }
          if (ni) keep |= bit;
        }
        active[beat] = keep;
      }
      const next = (l1 + l0) >>> 0;
      l1 = next; l0 = (l0 ^ next) >>> 0;
    }
    lfsr.lfsr0 = l0; lfsr.lfsr1 = l1; lfsr.steps += FB_WORDS;
    fb.passCount = (fb.passCount || 0) + 1;
    return { removed, skipped, regs };
  }

  // ---- Boot scene: coordinates/layout from draw.rs and bootloader/fw/src/main.rs ----
  const BOOT_OPTIONS = ['slot0', 'slot1', 'slot2', 'slot3', 'slot4', 'slot5', 'slot6', 'slot7'];
  // Representative slot values are read from the pinned upstream docs capture, not from any device or SPI flash.
  const BOOT_VALUES = ['XBEAM', 'POLYSYN', 'MACRO-OSC', 'SID', 'SELFTEST', 'DSP-MDIFF', 'DSP-NCO', 'MACRO-OSC'];
  const BOOT_HELP = {
    brief: 'Scope / Vectorscope / USB audio.',
    video: '<match-bootloader>',
    tag: 'v1.2.1',
    ioLeft: ['x / in0', 'y / in1', 'intensity / in2', 'color / in3', 'out0', 'out1', 'out2', 'out3'],
    ioRight: ['navigate menu', '4x4 audio device', 'video out', '', '', ''],
  };
  const UI_NAME = 'BOOTLOADER';
  const MODELINE_TEXT = 'v1.2.1/1280x720@60.0Hz';

  function hi8(hue, intensity) { return ((intensity & 15) << 4) | (hue & 15); }
  const WHITE_HI8 = hi8(0, 15), GREY_HI8 = hi8(0, 10);

  // Port of draw.rs::draw_options (text + separator positions). selected=null means screen highlight.
  function drawOptions(fb, spec) {
    const vx = spec.vx, vy = spec.vy, hue = spec.hue & 15;
    const selected = spec.selected === undefined ? null : spec.selected;
    const modify = !!spec.modify;
    const screenHL = selected === null;
    drawText(fb, spec.page, vx - 12, vy, { align: 'right', bold: screenHL, hue, intensity: screenHL ? 15 : 10 });
    if (screenHL && modify) drawText(fb, '^', vx - 12, vy + 18, { align: 'right', bold: true, hue, intensity: 15 });
    const x = vx - 2;
    spec.options.forEach((opt, n) => {
      let bold = false, intensity = 10;
      if (selected !== null && selected === n) { bold = true; intensity = 15; }
      if (selected !== null && selected === n && modify) {
        drawText(fb, '<', x + 150 + 2, vy + 18 * n, { align: 'left', bold: true, hue, intensity: 15 });
      }
      drawText(fb, opt.name, x + 5, vy + 18 * n, { align: 'left', bold, hue, intensity });
      drawText(fb, opt.value, x + 150, vy + 18 * n, { align: 'right', bold, hue, intensity });
    });
    drawLine(fb, x - 3, vy - 10, x - 3, vy - 13 + 18 * spec.options.length, hi8(hue, 10));
  }

  function drawName(fb, posX, posY, hue, name, modelineText) {
    drawText(fb, name, posX, posY, { align: 'center', bold: true, hue, intensity: 15 });
    drawText(fb, modelineText, posX, posY + 18, { align: 'center', hue, intensity: 10 });
  }

  const TILIQ_A_LINES = [
    [63,14,63,146],[97,14,97,146],[63,14,97,14],[63,147,97,147],[90,62,90,77],[85,65,85,74],
    [85,64,90,62],[85,75,90,77],[85,84,85,98],[90,83,90,98],[85,83,90,83],[86,98,89,98],
    [90,105,90,119],[85,105,85,119],[85,104,90,104],[86,119,89,119],[66,24,94,24],[66,136,94,136],
    [58,33,60,31],[60,31,58,29],[58,47,60,45],[58,61,60,59],[60,45,58,43],[60,59,58,57],
    [58,75,60,73],[60,73,58,71],[45,101,47,103],[45,101,47,99],[45,87,47,89],[45,87,47,85],
    [45,115,47,117],[45,115,47,113],[45,129,47,131],[45,129,47,127],[101,129,103,131],[101,129,103,127],
    [60,31,45,31],[60,45,45,45],[60,59,45,59],[60,73,45,73],[59,87,45,87],[59,101,45,101],[59,115,45,115],[59,129,45,129],
    [115,33,101,33],[115,55,101,55],[115,69,101,69],[115,90,101,90],[115,111,101,111],[115,129,101,129],
  ];
  const TILIQ_A_ELLIPSES = [[70,19,4,2],[90,19,4,2],[70,142,4,2],[90,142,4,2],[88,33,6,6],[88,46,5,2],[88,55,5,2],[89,129,4,4],[71,129,4,4],[71,115,4,4],[71,101,4,4],[71,87,4,4],[71,73,4,4],[71,59,4,4],[71,45,4,4],[71,31,4,4]];
  function drawTiliqua(fb, x, y, hue) {
    const value = hi8(hue, 10);
    for (const [cx, cy, sx, sy] of TILIQ_A_ELLIPSES) drawEllipseOutline(fb, x + cx - sx, y + cy - sy, sx * 2, sy * 2, value);
    for (const l of TILIQ_A_LINES) drawLine(fb, x + l[0], y + l[1], x + l[2], y + l[3], value);
    const leftY = [31,45,59,73,87,101,115,129], rightY = [33,55,69,90,111,129];
    for (let n = 0; n < 8; n++) drawText(fb, BOOT_HELP.ioLeft[n], x + 45 - 6, y + leftY[n] + 5, { align: 'right', hue, intensity: 10 });
    for (let n = 0; n < 6; n++) drawText(fb, BOOT_HELP.ioRight[n], x + 115 + 7, y + rightY[n] + 3, { align: 'left', hue, intensity: 10 });
  }

  function drawBootSummary(fb) {
    const cx = W / 2, cy = H / 2, or = -20, ot = -110, hue = 0;
    const labelX = cx - 10 + or, valueX = cx + or;
    const rows = [['brief:', BOOT_HELP.brief, 20], ['video:', BOOT_HELP.video, 40], ['tag:', BOOT_HELP.tag, 60]];
    for (const [label, value, dy] of rows) {
      drawText(fb, label, labelX, cy + dy + ot, { align: 'right', hue, intensity: 10 });
      drawText(fb, value, valueX, cy + dy + ot, { align: 'left', hue, intensity: 10 });
    }
    // startup_report is empty in the representative state (no startup error lines).
    drawText(fb, 'Select a bitstream. To return here, hold encoder down for 3sec.', cx, H - 180, { align: 'center', hue, intensity: 10 });
    if (BOOT_HELP.ioLeft) drawTiliqua(fb, Math.trunc(cx + 30), Math.trunc(cy - 40), hue);
  }

  function drawBootChrome(fb) {
    drawOptions(fb, {
      page: 'BOOT', options: BOOT_OPTIONS.map((name, i) => ({ name, value: BOOT_VALUES[i] })),
      vx: 80, vy: H / 2 - 50, hue: 0, selected: 0, modify: false,
    });
    drawName(fb, W / 2, H - 50, 0, UI_NAME, MODELINE_TEXT);
    drawBootSummary(fb);
    drawLine(fb, (W / 2) - 100, (H / 2) - 100 + 4, (W / 2) - 100, (H / 2) + 100 + 4, hi8(0, 10));
  }

  // draw.rs::draw_boot_logo: p = (ix % (len-1)) + 1; endpoints use integer /2 and negated y.
  function bootLogoGeometry(ix) {
    const coords = DATA.logoCoords;
    const p = (ix % (coords.length - 1)) + 1;
    return {
      p,
      x0: Math.trunc(coords[p - 1][0] / 2), y0: Math.trunc(-coords[p - 1][1] / 2),
      x1: Math.trunc(coords[p][0] / 2), y1: Math.trunc(-coords[p][1] / 2),
    };
  }
  function drawBootLogo(fb, sx, sy, ix) {
    const g = bootLogoGeometry(ix);
    drawLine(fb, sx + g.x0, sy + g.y0, sx + g.x1, sy + g.y1, WHITE_HI8);
  }
  function drawBootFullStatic(fb) {
    fb.clear();
    drawBootChrome(fb);
    for (let ix = 0; ix < 176; ix++) drawBootLogo(fb, W / 2, 130, ix);
    drawBootChrome(fb);
  }

  // ---- XBEAM vector mapping and representative options page ----
  const XBEAM_OPTIONS = [
    { name: 'x-offset', value: '0.00d' }, { name: 'x-scale', value: '2V/d' },
    { name: 'y-offset', value: '0.00d' }, { name: 'y-scale', value: '2V/d' },
    { name: 'i-offset', value: '4' }, { name: 'i-scale', value: '0' },
    { name: 'c-offset', value: '10' }, { name: 'c-scale', value: '0' },
  ];
  const XBEAM_DEFAULTS = { persist: 15, uiHue: 10, grid: 'cross', gridI: 4, palette: 'linear', help: 'on' };
  const VSCALE_BITS = { '8V/d': 9, '4V/d': 8, '2V/d': 7, '1V/d': 6, '500mV/d': 5, '250mV/d': 4, '125mV/d': 3, '64mV/d': 2 };
  const PIXELS_PER_VOLT = 4000, PIXELS_PER_DIV = PIXELS_PER_VOLT >> VSCALE_BITS['1V/d'];
  const SAMPLE_SHIFT = VSCALE_BITS['2V/d'];
  const OFFSET_PX_PER_UNIT = Math.trunc(PIXELS_PER_DIV / 4);

  function signed12(v) { v &= 0xfff; return v >= 0x800 ? v - 0x1000 : v; }
  function s16(v) { v &= 0xffff; return v >= 0x8000 ? v - 0x10000 : v; }
  // 16-bit signed post-resample sample -> the exact 12-bit signed PlotRequest.x/y for default options.
  function sampleToScreen(sampleX, sampleY) {
    const x = signed12((s16(Math.trunc(sampleX)) >> SAMPLE_SHIFT) + 0);
    const y = signed12((s16(-Math.trunc(sampleY)) >> SAMPLE_SHIFT) + 0);
    return { x: x + (W >> 1), y: y + (H >> 1), rawX: x, rawY: y };
  }
  // Default VectorOpts: i_offset=4, c_offset=10, i_scale=0 & c_scale=0 disable modulation (csr scale=0xf).
  function sampleIntensity(sampleI, sampleC) {
    // With i_scale=c_scale=0 the CSRs hold 0xf and both sample terms are forced to 0.
    const p = 0, c = 0, sum = p + 4;
    return { intensity: (sum > 0 && sum <= 15) ? sum : 0, color: (c + 10) & 15 };
  }

  function gridColumns(ppd, centerX) {
    const start = centerX % ppd;
    const xs = [];
    for (let x = start + 1; x < W; x += ppd) xs.push(x);
    return xs;
  }
  function gridRows(ppd, centerY) {
    const start = (centerY + 1) % ppd;
    const ys = [];
    for (let y = start; y < H; y += ppd) ys.push(y);
    return ys;
  }
  // Source-derived steady-state interpretation of overlay.py (see TIMING.md / PORTING.md).
  // Not cycle-accurate to the DVI stream: positions follow the register start/spacing and hit predicates.
  function buildOverlayIndices(style, ppd, gridI, uiHue) {
    const cols = gridColumns(ppd, W >> 1), rows = gridRows(ppd, H >> 1);
    const onX = new Uint8Array(W), onY = new Uint8Array(H);
    for (const x of cols) onX[x] = 1; for (const y of rows) onY[y] = 1;
    const hit = new Uint8Array(NPIX);
    const mark = (x, y) => { hit[y * W + x] = 1; };
    if (style === 'grid') {
      for (const x of cols) for (let y = 0; y < H; y++) mark(x, y);
      for (const y of rows) for (let x = 0; x < W; x++) mark(x, y);
    } else if (style === 'cross') {
      const cx = W >> 1, cy = H >> 1, half = 5;
      for (let x = 0; x < W; x++) mark(x, cy);
      for (let y = 0; y < H; y++) mark(cx, y);
      for (const x of cols) for (let y = cy - half; y <= cy + half; y++) if (y >= 0 && y < H) mark(x, y);
      for (const y of rows) for (let x = cx - half; x <= cx + half; x++) if (x >= 0 && x < W) mark(x, y);
    } else { // off
      return { indices: new Uint32Array(0), pixelByte: hi8(uiHue, gridI), count: 0 };
    }
    const list = []; for (let i = 0; i < NPIX; i++) if (hit[i]) list.push(i);
    return { indices: Uint32Array.from(list), pixelByte: hi8(uiHue, gridI), count: list.length, cols, rows };
  }

  function drawXbeamOptions(fb, state) {
    const s = Object.assign({}, XBEAM_DEFAULTS, state || {});
    drawOptions(fb, { page: 'VECTOR', options: XBEAM_OPTIONS, vx: W - 200, vy: H / 2, hue: s.uiHue, selected: null, modify: false });
    drawName(fb, W / 2, H - 50, s.uiHue, 'XBEAM', MODELINE_TEXT);
  }

  function exportForUi() {
    return {
      W, H, NPIX, CHUNK, FB_WORDS, FONTS, DATA, PERSIST, PALETTE_NAMES, PALETTE_LABELS,
      XBEAM_DEFAULTS, XBEAM_OPTIONS, BOOT_OPTIONS, BOOT_VALUES, BOOT_HELP, UI_NAME, MODELINE_TEXT,
      hi8, drawLine, drawText, drawEllipseOutline, drawOptions, drawName, drawBootChrome, drawBootLogo,
      drawBootSummary, drawTiliqua, drawBootFullStatic, bootLogoGeometry, drawXbeamOptions,
      paletteFormula, makePaletteU32, persistRegs, setPersistence, decayPass, Lfsr,
      sampleToScreen, sampleIntensity, buildOverlayIndices, gridColumns, gridRows,
      PIXELS_PER_VOLT, PIXELS_PER_DIV, SAMPLE_SHIFT, OFFSET_PX_PER_UNIT, signed12, s16,
    };
  }
  root.TLQCore = {
    W, H, NPIX, CHUNK, FB_WORDS, FONTS, DATA, PERSIST, PALETTE_NAMES, PALETTE_LABELS,
    XBEAM_DEFAULTS, XBEAM_OPTIONS, BOOT_OPTIONS, BOOT_VALUES, BOOT_HELP, UI_NAME, MODELINE_TEXT,
    hi8, drawLine, drawText, drawEllipseOutline, drawOptions, drawName, drawBootChrome, drawBootLogo,
    drawBootSummary, drawTiliqua, drawBootFullStatic, bootLogoGeometry, drawXbeamOptions,
    paletteFormula, makePaletteU32, persistRegs, setPersistence, decayPass, Lfsr,
    sampleToScreen, sampleIntensity, buildOverlayIndices, gridColumns, gridRows,
    PIXELS_PER_VOLT, PIXELS_PER_DIV, SAMPLE_SHIFT, OFFSET_PX_PER_UNIT, signed12, s16,
    Framebuffer,
  };
})(typeof window !== 'undefined' ? window : globalThis);
