#!/usr/bin/env node
// SPDX-License-Identifier: CERN-OHL-S-2.0
// Rebuilds src/data.js and provenance/source-manifest.json from pinned source.
// Source access is git show ONLY; this script never writes to the Tiliqua repo.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const REPO = process.env.TILIQUA_REPO;
if (!REPO) throw new Error('Set TILIQUA_REPO to a local read-only clone of the pinned upstream source.');
const COMMIT = '3f2f297ff1c17cf549b672fa0ec8c584cd1638c3';
const TAG = 'v1.2.1';
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

const FILES = [
  ['LICENSE', 'Root licence (CERN-OHL-S-2.0)', 'CERN-OHL-S-2.0'],
  ['gateware/src/rs/lib/src/logo_coords.rs', '177 BOOT_LOGO_COORDS points', 'CERN-OHL-S-2.0'],
  ['gateware/src/rs/lib/src/draw.rs', 'draw_boot_logo, draw_options, draw_summary, draw_name, draw_tiliqua', 'CERN-OHL-S-2.0'],
  ['gateware/src/rs/lib/src/palette.rs', 'All 7 ColorPalette LUT gen_* functions', 'CERN-OHL-S-2.0'],
  ['gateware/src/rs/lib/src/color.rs', 'HI8 = intensity<<4 | hue', 'CERN-OHL-S-2.0'],
  ['gateware/src/rs/lib/src/scope.rs', 'VScale labels and to_scale_bits', 'CERN-OHL-S-2.0'],
  ['gateware/src/rs/hal/src/persist.rs', 'set_persistence mapping 1..80', 'BSD-3-Clause (hal/LICENSE.txt)'],
  ['gateware/src/rs/hal/src/dma_framebuffer.rs', 'DVIModeline defaults, DrawTarget usage', 'BSD-3-Clause (hal/LICENSE.txt)'],
  ['gateware/src/rs/hal/src/vector.rs', 'VectorStatus scale / intensity / px_div', 'BSD-3-Clause (hal/LICENSE.txt)'],
  ['gateware/src/rs/hal/LICENSE.txt', 'HAL BSD-3-Clause notice', 'BSD-3-Clause'],
  ['gateware/src/top/bootloader/fw/src/main.rs', 'Boot loop lines, LINES_PER_LOOP=3, persist 64, layout calls', 'CERN-OHL-S-2.0'],
  ['gateware/src/top/bootloader/fw/src/options.rs', 'Boot slot0..slot7 option fields', 'CERN-OHL-S-2.0'],
  ['gateware/src/top/bootloader/top.py', 'Boot bitstream top', 'CERN-OHL-S-2.0'],
  ['gateware/src/top/xbeam/fw/src/main.rs', 'XBEAM vector loop, draw_options coordinates, overlay setup, persist 64-help case', 'CERN-OHL-S-2.0'],
  ['gateware/src/top/xbeam/fw/src/options.rs', 'XBEAM option names and defaults', 'CERN-OHL-S-2.0'],
  ['gateware/src/top/xbeam/top.py', 'XBEAM help fields, 192k n_upsample=8, resampler wiring', 'CERN-OHL-S-2.0'],
  ['gateware/src/tiliqua/raster/persist.py', 'DMA persist FSM, LFSR, skip/decay rules, FIFO 16', 'CERN-OHL-S-2.0'],
  ['gateware/src/tiliqua/raster/plot.py', 'REPLACE/ADDITIVE blending and bounds', 'CERN-OHL-S-2.0'],
  ['gateware/src/tiliqua/raster/stroke.py', 'vector sample transform, additive request, center offset', 'CERN-OHL-S-2.0'],
  ['gateware/src/tiliqua/raster/scope.py', 'VectorPeripheral register and ppv derivation', 'CERN-OHL-S-2.0'],
  ['gateware/src/tiliqua/raster/__init__.py', 'PSQ fixed-point shape and psq_from_volts', 'CERN-OHL-S-2.0'],
  ['gateware/src/tiliqua/raster/blit.py', 'Font bit order in 1bpp spritesheet', 'CERN-OHL-S-2.0'],
  ['gateware/src/tiliqua/raster/line.py', 'Line peripheral coordinate request semantics', 'CERN-OHL-S-2.0'],
  ['gateware/src/tiliqua/video/types.py', 'Pixel layout', 'CERN-OHL-S-2.0'],
  ['gateware/src/tiliqua/video/framebuffer.py', 'Framebuffer modeline / timing definitions', 'CERN-OHL-S-2.0'],
  ['gateware/src/tiliqua/periph/overlay.py', 'GridOverlay CROSS/GRID hit logic', 'CERN-OHL-S-2.0'],
  ['gateware/src/tiliqua/pll.py', 'sync=60 MHz and fast=120 MHz clock-tree documentation', 'BSD-3-Clause'],
  ['gateware/src/tiliqua/tiliqua_soc.py', 'UI_NAME/UI_TAG generation, PSRAM/fb wiring', 'CERN-OHL-S-2.0'],
  ['gateware/src/tiliqua/build/cli.py', '--fs-192khz flag, UI name/tag defaults', 'CERN-OHL-S-2.0'],
  ['gateware/src/tiliqua/dsp/__init__.py', 'ASQ shape and sample scaling', 'CERN-OHL-S-2.0'],
  ['gateware/src/tiliqua/dsp/resample.py', 'Resample(n_up, m_down) wiring', 'CERN-OHL-S-2.0'],
  ['gateware/tests/data/font_9x15.raw', 'Repo copy of the 9x15 regular font sheet', 'MIT OR Apache-2.0 (embedded-graphics 0.8.1 fork)'],
  ['gateware/tests/test_raster.py', 'Font raw test data usage and blit packing', 'CERN-OHL-S-2.0'],
  ['gateware/src/rs/lib/Cargo.lock', 'embedded-graphics git pin a293ee3...', 'CERN-OHL-S-2.0 / lock metadata'],
  ['gateware/src/top/xbeam/fw/Cargo.lock', 'embedded-graphics git pin a293ee3...', 'lock metadata'],
  ['gateware/src/top/bootloader/fw/Cargo.lock', 'embedded-graphics git pin a293ee3...', 'lock metadata'],
  ['gateware/docs/_static/bootloader_screen.png', 'Upstream docs capture used only as visual reference', 'CERN-OHL-S-2.0'],
  ['gateware/docs/bootloader.rst', 'Bootloader documentation context', 'CERN-OHL-S-2.0'],
];
const git = (...args) => execFileSync('git', ['-C', REPO, ...args], { maxBuffer: 64 * 1024 * 1024 });
const actualCommit = git('rev-parse', TAG + '^{commit}').toString().trim();
if (actualCommit !== COMMIT) throw new Error('tag does not point at pinned commit: ' + actualCommit);
const sourceFiles = [];
for (const [p, role, license] of FILES) {
  const bytes = git('show', COMMIT + ':' + p);
  let blob;
  try { blob = git('rev-parse', COMMIT + ':' + p).toString().trim(); } catch {}
  const head = bytes.toString('utf8', 0, Math.min(bytes.length, 600));
  const notice = (head.split('\n').slice(0, 8).filter((l) => /Copyright|SPDX/.test(l)).join(' ') || '').trim();
  sourceFiles.push({ path: p, role, license, sha256: sha(bytes), bytes: bytes.length, gitBlob: blob, notice });
}

const logoSource = git('show', COMMIT + ':gateware/src/rs/lib/src/logo_coords.rs').toString('utf8');
const coordsBlock = logoSource.slice(logoSource.indexOf('['), logoSource.lastIndexOf(']') + 1);
const coords = [...coordsBlock.matchAll(/\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)/g)].map((m) => [Number(m[1]), Number(m[2])]);
if (coords.length !== 177) throw new Error('expected 177 logo coords, got ' + coords.length);

const fontRegular = fs.readFileSync(path.join(ROOT, 'assets/fonts/font_9x15.raw'));
const fontBold = fs.readFileSync(path.join(ROOT, 'assets/fonts/font_9x15_bold.raw'));
const rustPalettes = JSON.parse(fs.readFileSync(path.join(HERE, 'palettes.rust.json'), 'utf8'));
const paletteOrder = ['exp', 'linear', 'dim', 'gray', 'invGray', 'inferno', 'hueswap'];
for (const k of paletteOrder) if (!rustPalettes[k] || rustPalettes[k].length !== 1536) throw new Error('bad palette ' + k);
const paletteHashes = Object.fromEntries(paletteOrder.map((k) => [k, sha(rustPalettes[k])]));

const persist = [];
const setPersistence = (value) => {
  const p = value;
  if (p <= 15) return { decay: 16 - p, holdoff: 32, skip: 0 };
  const t = p - 16;
  return {
    decay: 1,
    skip: Math.min(t << 2, 255),
    holdoff: p <= 64 ? 32 : Math.min(32 + ((p - 65) << 5), 256),
  };
};
for (let p = 1; p <= 80; p++) persist.push({ p, ...setPersistence(p) });

const modeline = { hActive: 1280, vActive: 720, hTotal: 1650, vTotal: 750, pixelClockMHz: 74.25 };
modeline.refreshHz = 74.25e6 / (modeline.hTotal * modeline.vTotal);
const derived = {
  logoCoords: 177, logoTraversalSegments: 176, linesPerLoop: 3,
  framebufferPixels: 1280 * 720, framebufferBytes: 1280 * 720, framebufferWords: 1280 * 720 / 4,
  persistFifoDepth: 16, pixelsPerChunk: 64, chunksPerPass: 14400,
  syncMHz: 60, fastMHz: 120, busDataBits: 32,
  audioFs: 192000, upsampleAt192k: 8, sampleRateAfterUpsample: 192000 * 8,
  psqBaseFbits: 15, pixelsPerVolt: 4000, scale1VBits: 6, scale2VBits: 7, defaultPixelsPerDiv: 62, offsetPxPerUnit: 15,
  modeline,
};
const data = {
  meta: {
    title: 'CRT Visual Lab / Source-Reference',
    source: 'Tiliqua', repo: 'https://github.com/apfaudio/tiliqua', tag: TAG, commit: COMMIT,
    license: 'CERN-OHL-S-2.0',
    readMethod: 'git show <commit>:<path> only; no working-tree reads, writes, builds or hardware access',
    generatedNote: 'Local private research preview. Not an official Tiliqua artifact; do not publish.',
  },
  logoCoords: coords,
  logoCoordsSha256: sha(JSON.stringify(coords)),
  logoSourceSha256: sha(logoSource),
  fonts: {
    regular: { b64: fontRegular.toString('base64'), sha256: sha(fontRegular), width: 9, height: 15, baseline: 11, glyphs: 96, sheet: [144, 90], source: 'embedded-graphics font_9x15.raw' },
    bold: { b64: fontBold.toString('base64'), sha256: sha(fontBold), width: 9, height: 15, baseline: 11, glyphs: 96, sheet: [144, 90], source: 'embedded-graphics font_9x15_bold.raw' },
  },
  palettes: rustPalettes,
  paletteHashes,
  persist,
  derived,
};
const preamble = [
  '// SPDX-License-Identifier: CERN-OHL-S-2.0',
  '// Generated by tools/export-source-data.mjs. Do not hand-edit.',
  '// Tiliqua v1.2.1 @ 3f2f297ff1c17cf549b672fa0ec8c584cd1638c3; independent source-reference research prototype.',
];
fs.writeFileSync(path.join(ROOT, 'src/data.js'), preamble.join('\n') + '\n' + 'globalThis.TLQ_SOURCE_DATA = ' + JSON.stringify(data) + ';\n');

const manifest = {
  schema: 'crt-visual-lab/source-reference-provenance/v1',
  generatedAt: new Date().toISOString(),
  status: 'independent source-reference research prototype; no endorsement or hardware measurement claim',
  source: {
    name: 'Tiliqua', repository: 'https://github.com/apfaudio/tiliqua', tag: TAG, commit: COMMIT,
    tagPointsAtCommit: actualCommit,

    extraction: 'git show <commit>:<path> (pinned commit); local checkout HEAD and worktree were not used for facts',

    license: 'CERN-OHL-S-2.0', licenseFiles: ['provenance/LICENSE-CERN-OHL-S-2.0.txt', 'provenance/LICENSE-tiliqua-hal-BSD-3-Clause.txt'],
    note: 'README license addendum: apf.audio/product/author names not to be used in derivative hardware or marketing; this is independent source-reference research, not a product or marketing material.',
  },
  files: sourceFiles,
  fonts: {
    repository: 'https://github.com/vk2seb/embedded-graphics', version: '0.8.1',
    commit: 'a293ee309587bbb03152458da34075b96c8cdca9',
    pinEvidence: ['gateware/src/rs/lib/Cargo.lock:253-255', 'gateware/src/top/xbeam/fw/Cargo.lock:134-136', 'gateware/src/top/bootloader/fw/Cargo.lock:128-130'],
    obtainedFrom: 'pinned embedded-graphics git checkout (exact raw files, read-only copy)',
    files: [
      { path: 'fonts/raw/ascii/font_9x15.raw', sha256: sha(fontRegular), bytes: fontRegular.length, localCopy: 'assets/fonts/font_9x15.raw', note: 'byte-identical to Tiliqua gateware/tests/data/font_9x15.raw' },
      { path: 'fonts/raw/ascii/font_9x15_bold.raw', sha256: sha(fontBold), bytes: fontBold.length, localCopy: 'assets/fonts/font_9x15_bold.raw' },
      { path: 'fonts/raw/ascii/font_9x15.raw', sha256: sha(fontRegular), note: 'repo copy at gateware/tests/data/font_9x15.raw matches exactly' },
    ],
    metadata: 'FONT_9X15 / FONT_9X15_BOLD: character_size (9,15), spacing 0, baseline 11, ASCII mapping 0x20..0x7f, 144x90 sheet',
    license: 'MIT OR Apache-2.0 (embedded-graphics README, 2026-12-23 read)',
    licenseFiles: ['provenance/LICENSE-embedded-graphics-MIT.txt', 'provenance/LICENSE-embedded-graphics-APACHE.txt'],
  },
  derived: { ...derived, logoCoordsSha256: data.logoCoordsSha256, paletteHashes, persistCount: persist.length },
  referenceImages: [
    { url: 'https://github.com/apfaudio/tiliqua/blob/3f2f297ff1c17cf549b672fa0ec8c584cd1638c3/gateware/docs/_static/bootloader_screen.png', upstreamPath: 'gateware/docs/_static/bootloader_screen.png', role: 'external upstream docs visual reference; not redistributed', note: 'tag shown there is 98ffcea7; actual target commit tag is v1.2.1' },
  ],
  exclusions: [
    'No firmware built, flashed or connected.', 'No HDMI capture; all timing frequencies except source-constant display/audio/clock facts are calibration assumptions.',
    'No hardware write, no USB/audio I/O, no remote acquisition.',
  ],
};
fs.writeFileSync(path.join(ROOT, 'provenance/source-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('Wrote data.js:', fs.statSync(path.join(ROOT, 'src/data.js')).size, 'bytes; manifest files:', sourceFiles.length, 'logo:', coords.length, 'persist:', persist.length);
console.log('palette hashes:', paletteHashes);
