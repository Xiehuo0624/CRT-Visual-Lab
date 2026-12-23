// SPDX-License-Identifier: CERN-OHL-S-2.0
// CRT Visual Lab / Source-Reference model tests (Node built-ins only).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const ROOT = path.resolve(__dirname, '..');
const sha = (x) => crypto.createHash('sha256').update(x).digest('hex');
const norm = (x) => JSON.parse(JSON.stringify(x)); // vm-context containers -> host containers
const hex = (x) => crypto.createHash('sha256').update(x).digest('hex');

function loadCore() {
  const ctx = { console, atob, Uint8Array, Uint32Array, Math, Object, Number, JSON, String };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/data.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/core.js'), 'utf8'), ctx);
  return { C: ctx.TLQCore, D: ctx.TLQ_SOURCE_DATA };
}
const { C, D } = loadCore();
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'provenance/source-manifest.json'), 'utf8'));

test('logo: exactly 177 points, pinned-source hash, first/last point and 176-segment traversal cycle', () => {
  assert.equal(D.logoCoords.length, 177);
  assert.equal(manifest.derived.logoCoords, 177);
  assert.equal(D.logoCoordsSha256, manifest.derived.logoCoordsSha256);
  assert.equal(sha(JSON.stringify(D.logoCoords)), D.logoCoordsSha256);
  assert.equal(D.logoCoordsSha256, '68688220d41b7cb86a508e4d8a7deeb6ba545511ddb11a1ede21d5bda8ed8641');
  assert.deepEqual(norm(D.logoCoords[0]), [-348, -100]);
  assert.deepEqual(norm(D.logoCoords[176]), [316, -100]);
  assert.notDeepEqual(norm(D.logoCoords[176]), norm(D.logoCoords[0])); // the source path is open; no invented closing stroke
  const lf = manifest.files.find((f) => f.path.endsWith('/logo_coords.rs'));
  assert.equal(lf.sha256, D.logoSourceSha256);
  assert.equal(manifest.source.commit, '3f2f297ff1c17cf549b672fa0ec8c584cd1638c3');
  assert.equal(manifest.source.tag, 'v1.2.1');
  assert.equal(manifest.source.tagPointsAtCommit, manifest.source.commit);
});

test('boot logo: /2 and negated y, p=(ix%176)+1, 3 segments per loop, wraps exactly after 176', () => {
  const g0 = C.bootLogoGeometry(0);
  assert.deepEqual([g0.p, g0.x0, g0.y0, g0.x1, g0.y1], [1, -174, 50, -182, 46]);
  const g175 = C.bootLogoGeometry(175);
  assert.equal(g175.p, 176);
  const g176 = C.bootLogoGeometry(176);
  assert.deepEqual(g176, g0);
  assert.equal(C.bootLogoGeometry(9999).p, (9999 % 176) + 1);
  // sequential 3-per-loop schedule as in bootloader/fw/src/main.rs:972-979
  const p = [];
  for (let i = 0; i < 177; i++) p.push(C.bootLogoGeometry(i).p);
  assert.equal(new Set(p.slice(0, 176)).size, 176);       // every segment exactly once
  assert.equal(p[175], 176);
  assert.equal(p[176], 1);                                  // first segment of the next cycle
  assert.equal(Math.ceil(176 / 3), 59);                    // 59 loops contain all 176 segments
  // endpoints remain inside the 1280x720 frame for every segment
  for (let i = 0; i < 176; i++) { const g = C.bootLogoGeometry(i); for (const [x, y] of [[g.x0, g.y0], [g.x1, g.y1]]) { assert.ok(640 + x >= 0 && 640 + x < 1280 && 130 + y >= 0 && 130 + y < 720); } }
});

test('fonts: exact pinned raw bytes, fixed hashes, ASCII glyph map and embedded-graphics metadata', () => {
  for (const name of ['regular', 'bold']) {
    const f = D.fonts[name];
    assert.equal(f.width, 9); assert.equal(f.height, 15); assert.equal(f.baseline, 11);
    assert.equal(f.glyphs, 96); assert.deepEqual(norm(f.sheet), [144, 90]);
    const bytes = Buffer.from(f.b64, 'base64');
    assert.equal(bytes.length, 1620);
    assert.equal(sha(bytes), f.sha256);
    assert.equal(sha(fs.readFileSync(path.join(ROOT, 'assets/fonts', 'font_9x15' + (name === 'bold' ? '_bold' : '') + '.raw'))), f.sha256);
    assert.equal(manifest.fonts.files.find((x) => x.sha256 === f.sha256).sha256, f.sha256);
  }
  assert.equal(sha(fs.readFileSync(path.join(ROOT, 'assets/fonts/font_9x15.raw'))), 'ebae68c5e467b6b05bdd36dbdc746ccf58fdd76cb1dff4cfc98c6e0ae20b02b1');
  assert.equal(sha(fs.readFileSync(path.join(ROOT, 'assets/fonts/font_9x15_bold.raw'))), '6a576677ed2d7b598a835ce2acd4ff473e4a60402bcc1462d8ebd4babc39f2fb');
  assert.equal(manifest.fonts.commit, 'a293ee309587bbb03152458da34075b96c8cdca9');
  assert.equal(C.FONTS.regular.bytes.length, 1620);
  // Glyph 'A' (index 33) has its central bar at glyph y=8, x=1..7; row 0 is blank.
  for (let x = 1; x <= 7; x++) assert.equal(C.FONTS.regular.bit((33 % 16) * 9 + x, Math.floor(33 / 16) * 15 + 8), 1);
  assert.equal(C.FONTS.regular.bit(0, 0), 0);
});

test('text anchors: left/center/right use the embedded-graphics formula and baseline 11', () => {
  const fb = new C.Framebuffer();
  C.drawText(fb, 'A', 100, 100, { align: 'left', hue: 0, intensity: 10 });
  const bbox = (fb) => { let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1; for (let y = 0; y < C.H; y++) for (let x = 0; x < C.W; x++) if (fb.data[y * C.W + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return [x0, y0, x1, y1]; };
  const left = bbox(fb);
  assert.equal(left[1], 100 - 11 + 2);        // baseline 11 : glyph 'A' first lit row is 2
  assert.equal(left[0], 100 + 1);         // glyph A's leftmost lit column is at glyph x=1
  for (const [align, expectedX] of [['center', 100 - Math.trunc((9 - 1) / 2)], ['right', 100 - (9 - 1)]]) {
    const g = new C.Framebuffer();
    C.drawText(g, 'A', 100, 100, { align, hue: 0, intensity: 10 });
    const b = bbox(g);
    assert.equal(b[0], expectedX + 1);     // glyph A's leftmost lit column is +1
    assert.deepEqual([b[2] - b[0], b[3] - b[1]], [left[2] - left[0], left[3] - left[1]]);
  }
  const two = new C.Framebuffer();
  C.drawText(two, 'AB', 100, 100, { align: 'left' });
  assert.deepEqual(bbox(two).slice(0, 1), [101]);
});

test('palettes: all seven 256-entry LUTs equal Rust f64 ground truth and JS transcription', () => {
  assert.deepEqual(Object.keys(D.palettes), Array.from(C.PALETTE_NAMES));
  for (const name of C.PALETTE_NAMES) {
    const lut = D.palettes[name];
    assert.equal(lut.length, 1536, name + ' has 256 RGB triples');
    assert.equal(sha(lut), D.paletteHashes[name]);
    assert.equal(manifest.derived.paletteHashes[name], D.paletteHashes[name]);
    assert.equal(C.paletteFormula(name), lut, name + ' JS formula must equal Rust-computed table');
  }
  assert.equal(D.palettes.linear.slice(0, 6), '000000');
  assert.equal(D.palettes.gray.slice(15 * 16 * 6, 15 * 16 * 6 + 6), 'f0f0f0');
  assert.equal(D.palettes.invGray.slice(0, 6), 'ffffff');
  const rust = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/palettes.rust.json'), 'utf8'));
  for (const name of C.PALETTE_NAMES) assert.equal(rust[name], D.palettes[name]);
});

test('persist 1..80: exact HAL mapping table (decay/holdoff/skip) and boundaries', () => {
  assert.equal(D.persist.length, 80);
  const calc = (p) => {
    if (p <= 15) return { decay: 16 - p, holdoff: 32, skip: 0 };
    const t = p - 16, skip = Math.min(t << 2, 255);
    if (p <= 64) return { decay: 1, holdoff: 32, skip };
    return { decay: 1, holdoff: Math.min(32 + ((p - 65) << 5), 256), skip };
  };
  for (let p = 1; p <= 80; p++) {
    assert.deepEqual({ decay: D.persist[p - 1].decay, holdoff: D.persist[p - 1].holdoff, skip: D.persist[p - 1].skip }, calc(p), 'p=' + p);
    assert.equal(D.persist[p - 1].p, p);
    assert.deepEqual(norm(C.persistRegs(p)), calc(p));
  }
  assert.deepEqual(norm(C.persistRegs(1)), { decay: 15, holdoff: 32, skip: 0 });
  assert.deepEqual(norm(C.persistRegs(15)), { decay: 1, holdoff: 32, skip: 0 });
  assert.deepEqual(norm(C.persistRegs(64)), { decay: 1, holdoff: 32, skip: 192 }); // bootloader fixed value
  assert.deepEqual(norm(C.persistRegs(65)), { decay: 1, holdoff: 32, skip: 196 });
  assert.deepEqual(norm(C.persistRegs(66)), { decay: 1, holdoff: 64, skip: 200 });
  assert.deepEqual(norm(C.persistRegs(80)), { decay: 1, holdoff: 256, skip: 255 });
});

test('LFSR: exact seeds, addition/XOR feedback, little-endian byte slices and snapshot', () => {
  const l = new C.Lfsr();
  assert.equal(l.lfsr0, 0x67452301); assert.equal(l.lfsr1, 0xefcdab89);
  assert.deepEqual(Array.from(l.bytes()), [0x89, 0xab, 0xcd, 0xef]);
  l.advance();
  assert.equal(l.lfsr0, 0x3057ed8b); assert.equal(l.lfsr1, 0x5712ce8a);
  // independent BigInt reference for 500 steps
  let a = 0x67452301n, b = 0xefcdab89n;
  for (let i = 0; i < 500; i++) { const n = (b + a) & 0xffffffffn; b = n; a = (a ^ n) & 0xffffffffn; }
  const l2 = new C.Lfsr(); for (let i = 0; i < 500; i++) l2.advance();
  assert.equal(l2.lfsr0, Number(a)); assert.equal(l2.lfsr1, Number(b)); assert.equal(l2.steps, 500);
});

test('REPLACE vs ADDITIVE: shared byte, saturate intensity at 15, latest hue wins, zero-intensity still sets hue, bounds clip', () => {
  const fb = new C.Framebuffer();
  assert.equal(fb.replace(10, 10, C.hi8(3, 5)), true);
  assert.deepEqual(fb._pixel ? fb._pixel(10, 10) : { hue: fb.data[10 * C.W + 10] & 15, intensity: fb.data[10 * C.W + 10] >> 4 }, { hue: 3, intensity: 5 });
  assert.equal(fb.additive(10, 10, 9, 14), true);
  assert.deepEqual({ hue: fb.data[10 * C.W + 10] & 15, intensity: fb.data[10 * C.W + 10] >> 4 }, { hue: 9, intensity: 15 });
  fb.additive(10, 10, 2, 0);
  assert.deepEqual({ hue: fb.data[10 * C.W + 10] & 15, intensity: fb.data[10 * C.W + 10] >> 4 }, { hue: 2, intensity: 15 });
  fb.replace(10, 10, C.hi8(7, 1));
  assert.deepEqual({ hue: fb.data[10 * C.W + 10] & 15, intensity: fb.data[10 * C.W + 10] >> 4 }, { hue: 7, intensity: 1 });
  assert.equal(fb.additive(-1, 0, 1, 1), false); assert.equal(fb.replace(C.W, 0, 1), false);
  // Boot UI uses REPLACE; after painting text at the same coordinate twice the later value wins without summing.
  fb.replace(20, 20, C.hi8(0, 10)); fb.replace(20, 20, C.hi8(0, 15));
  assert.equal(fb.data[20 * C.W + 20], C.hi8(0, 15));
});

function naiveDecayPass(data, persist, lfsr) {
  const regs = C.persistRegs(persist); const decay = regs.decay, skip = regs.skip;
  for (let beat = 0; beat < C.FB_WORDS; beat++) {
    const word = lfsr.lfsr1;
    for (let n = 0; n < 4; n++) {
      const idx = beat * 4 + n; const p = data[idx]; const I = p >> 4; if (!I) continue;
      const byte = (word >>> (n * 8)) & 255; if (byte < skip) continue;
      const ni = I >= decay ? I - decay : 0; data[idx] = (ni << 4) | (p & 15);
    }
    lfsr.advance();
  }
}
test('decay pass: active-beat optimisation is exactly equivalent to naive spectrum over all 230400 words, incl. skip comparison', () => {
  const fb = new C.Framebuffer();
  let seed = 0x12345678;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed; };
  const W = C.W, H = C.H;
  for (let i = 0; i < 16000; i++) {
    const x = rnd() % W, y = rnd() % H, hue = rnd() & 15, intensity = 1 + (rnd() % 15);
    if (i % 5 === 0) fb.additive(x, y, hue, intensity); else fb.replace(x, y, C.hi8(hue, intensity));
  }
  const ref = new Uint8Array(fb.data); const l1 = new C.Lfsr(), l2 = new C.Lfsr();
  for (const p of [64, 15, 64, 80, 31, 64, 1, 17, 15]) {
    C.decayPass(fb, p, l1); naiveDecayPass(ref, p, l2);
    assert.deepEqual(Array.from(fb.data), Array.from(ref), 'data after p=' + p);
    assert.equal(l1.lfsr1, l2.lfsr1); assert.equal(l1.lfsr0, l2.lfsr0); assert.equal(l1.steps, l2.steps);
  }
});

test('decay arithmetic: p15 removes one level per pass; p1 wipes in one pass; p64 skip can hold a pixel', () => {
  const fb = new C.Framebuffer(); fb.replace(5, 5, C.hi8(10, 15));
  const l = new C.Lfsr();
  C.decayPass(fb, 15, l); assert.equal(fb.data[5 * C.W + 5] >> 4, 14);
  C.decayPass(fb, 1, l); assert.equal(fb.data[5 * C.W + 5] >> 4, 0); assert.equal(fb.data[5 * C.W + 5] & 15, 10); // intensity 0, hue is retained by source
  fb.replace(5, 5, C.hi8(10, 15));
  const l64 = new C.Lfsr();
  let unchanged = false;
  for (let i = 0; i < 20; i++) { const before = fb.data[5 * C.W + 5] >> 4; C.decayPass(fb, 64, l64); if ((fb.data[5 * C.W + 5] >> 4) === before) unchanged = true; }
  assert.equal(unchanged, true, 'persist 64 has probabilistic skip');
});

test('clock/modeline/geometry constants: 192kHz x 8, 1280x720, 921600 B, 16-word FIFO / 64 px chunks, 74.25 MHz 60 Hz', () => {
  const d = D.derived;
  assert.equal(d.audioFs, 192000); assert.equal(d.upsampleAt192k, 8); assert.equal(d.sampleRateAfterUpsample, 1536000);
  assert.equal(d.framebufferPixels, 1280 * 720); assert.equal(d.framebufferBytes, 921600);
  assert.equal(d.framebufferWords, 230400); assert.equal(d.persistFifoDepth, 16); assert.equal(d.pixelsPerChunk, 64);
  assert.equal(d.chunksPerPass, 14400); assert.equal(d.busDataBits, 32);
  assert.equal(d.syncMHz, 60); assert.equal(d.fastMHz, 120);
  assert.equal(d.pixelsPerVolt, 4000); assert.equal(d.scale1VBits, 6); assert.equal(d.scale2VBits, 7); assert.equal(d.defaultPixelsPerDiv, 62); assert.equal(d.offsetPxPerUnit, 15);
  assert.equal(d.modeline.hActive, 1280); assert.equal(d.modeline.vActive, 720); assert.equal(d.modeline.hTotal, 1650); assert.equal(d.modeline.vTotal, 750); assert.equal(d.modeline.pixelClockMHz, 74.25); assert.ok(Math.abs(d.modeline.refreshHz - 60) < 1e-9);
  assert.equal(d.logoCoords, 177); assert.equal(d.logoTraversalSegments, 176); assert.equal(d.linesPerLoop, 3);
  assert.equal(C.PIXELS_PER_DIV, 62); assert.equal(C.SAMPLE_SHIFT, 7); assert.equal(C.OFFSET_PX_PER_UNIT, 15);
});

test('vector default transform: center offset 640/360, positive y goes up, 1 V -> 4000 -> >>7, offsets and i/c defaults', () => {
  assert.deepEqual(norm(C.sampleToScreen(0, 0)), { x: 640, y: 360, rawX: 0, rawY: 0 });
  assert.deepEqual(norm(C.sampleToScreen(4000, 0)), { x: 671, y: 360, rawX: 31, rawY: 0 });
  assert.deepEqual(norm(C.sampleToScreen(0, 4000)), { x: 640, y: 328, rawX: 0, rawY: -32 });
  assert.deepEqual(norm(C.sampleToScreen(16000, -16000)), { x: 765, y: 485, rawX: 125, rawY: 125 }); // negated input y means up
  assert.deepEqual(norm(C.sampleIntensity(0, 0)), { intensity: 4, color: 10 });
  assert.equal(C.signed12(0xfff), -1); assert.equal(C.signed12(2048), -2048); assert.equal(C.signed12(2047), 2047);
});

test('overlay constants from overlay.py setup: cross 2318 pixels, grid 28969, centre lines/tick spacing 62, TICK_HALF 5', () => {
  assert.deepEqual(Array.from(C.gridColumns(62, 640)), [21,83,145,207,269,331,393,455,517,579,641,703,765,827,889,951,1013,1075,1137,1199,1261]);
  assert.deepEqual(Array.from(C.gridRows(62, 360)), [51,113,175,237,299,361,423,485,547,609,671]);
  assert.equal(C.buildOverlayIndices('cross', 62, 4, 10).count, 2318);
  assert.equal(C.buildOverlayIndices('grid', 62, 4, 10).count, 28969);
  assert.equal(C.buildOverlayIndices('off', 62, 4, 10).count, 0);
  const ov = C.buildOverlayIndices('cross', 62, 4, 10);
  const set = new Set(ov.indices);
  for (const i of [360 * 1280 + 640, 360 * 1280 + 0, 0 * 1280 + 640, 361 * 1280 + 640]) assert.ok(set.has(i));
  assert.equal(set.has(360 * 1280 + 0) && set.has(0 * 1280 + 640), true);
});

test('boot static frame is deterministic and uses Linear hue-0 white/grey pixels', () => {
  const fb = new C.Framebuffer(); C.drawBootFullStatic(fb);
  const nz = fb.data.reduce((n, v) => n + (v ? 1 : 0), 0);
  assert.ok(nz > 8000, 'static frame has logo + menu pixels: ' + nz);
  assert.equal(new Set(fb.data).size, 3); // 0, HI8 grey (int 10), HI8 white (int 15)
  let h = 0x811c9dc5; for (let i = 0; i < fb.data.length; i++) { h ^= fb.data[i]; h = Math.imul(h, 0x01000193); }
  assert.equal((h >>> 0).toString(16).padStart(8, '0'), 'b4eb4a35');
  // Boot palette is fixed Linear: hue 0 at intensity 15 is near-white/red as the official docs screenshot.
  const white = D.palettes.linear.slice((15 * 16) * 6, (15 * 16 + 1) * 6);
  assert.equal(white, 'fde0e0');
});
