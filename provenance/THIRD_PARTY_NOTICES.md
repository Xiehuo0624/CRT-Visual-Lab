# THIRD-PARTY NOTICES / PROVENANCE NOTICE

**CRT Visual Lab / Source-Reference** is an independent source-reference research prototype, not an official Tiliqua release, product or endorsed derivative. The upstream names, graph marks, author names and logos remain with their authors; do not use them as a project brand, in marketing or derivative-hardware naming. See Tiliqua README's addendum quoted in [source-manifest.json](./source-manifest.json) source.note.

## Tiliqua — primary source reference

- Upstream: <https://github.com/apfaudio/tiliqua>
- Version/tag: **v1.2.1**
- Commit: **`3f2f297ff1c17cf549b672fa0ec8c584cd1638c3`** (`v1.2.1^{commit}` verified)
- Read from the local repository only with `git show <commit>:<path>`. This checkout's HEAD is a different branch; the worktree was not read for facts, and no build/run/flash was done.
- Main licence: **CERN-OHL-S-2.0**. Full text: [../LICENSE](../LICENSE) (byte-identical to [LICENSE-CERN-OHL-S-2.0.txt](./LICENSE-CERN-OHL-S-2.0.txt), from pinned upstream `LICENSE`).
- Upstream general copyright notice (README): Copyright (C) 2024 Sebastian Holzapfel. File-level notices/SPDX retained where present; 38 source files and their SHA-256/git-blob entries are enumerated in [source-manifest.json](./source-manifest.json). Files whose header had no SPDX are labelled in the manifest by the repository's overall CERN-OHL-S declaration, except the HAL crate and pll.py below.
- We reference/port the following upstream paths: `rs/lib/src/logo_coords.rs`, `rs/lib/src/draw.rs`, `rs/lib/src/palette.rs`, `rs/lib/src/color.rs`, `rs/lib/src/scope.rs`, `rs/hal/src/persist.rs`, `rs/hal/src/dma_framebuffer.rs`, `rs/hal/src/vector.rs`, `top/bootloader/fw/src/main.rs`, `top/bootloader/fw/src/options.rs`, `top/bootloader/top.py`, `top/xbeam/fw/src/main.rs`, `top/xbeam/fw/src/options.rs`, `top/xbeam/top.py`, `tiliqua/raster/{persist,plot,stroke,scope,blit,line}.py`, `tiliqua/video/types.py`, `tiliqua/video/framebuffer.py`, `tiliqua/periph/overlay.py`, `tiliqua/pll.py`, `tiliqua/tiliqua_soc.py`, `tiliqua/build/cli.py`, `tiliqua/dsp/{__init__,resample}.py`, and the upstream docs assets listed in the manifest. Not every referenced file was copied; the manifest records exact hashes for the version used.
- External upstream reference image (not redistributed): [upstream-bootloader_screen.png](https://github.com/apfaudio/tiliqua/blob/3f2f297ff1c17cf549b672fa0ec8c584cd1638c3/gateware/docs/_static/bootloader_screen.png) = `gateware/docs/_static/bootloader_screen.png` at the same pinned commit. It is a static docs screenshot, tagged `98ffcea7` inside, not this prototype's capture. It remains available for local comparison; do not republish it as our own screenshot.
- Upstream README license addendum (paraphrase): the names `apf.audio`, `apf.audio` products and author names are not to be used in derivative hardware/marketing except for attribution and copyright. This project is an independent source-reference research artifact, not a marketed hardware product.

## Tiliqua HAL crate — BSD-3-Clause

Files used from `gateware/src/rs/hal`: `persist.rs` (persistence mapping), `dma_framebuffer.rs` (DVI modeline/DMA framebuffer conventions), `vector.rs` (vector scaling docs), plus the overall crate's license. The upstream location is `gateware/src/rs/hal/LICENSE.txt`; the complete text is copied as [LICENSE-tiliqua-hal-BSD-3-Clause.txt](./LICENSE-tiliqua-hal-BSD-3-Clause.txt). Its notice lists:
- Copyright (c) Antoine van Gelder <antoine@greatscottgadgets.com>
- Copyright (c) 2023, Great Scott Gadgets <info@greatscottgadgets.com>
- Copyright (c) 2024, S. Holzapfel <me@sebholzapfel.com>

## tiliqua/pll.py — BSD-3-Clause

We only cite this file's clock-tree documentation (sync 60 MHz, fast 120 MHz, audio external PLL). Its header: Copyright (c) 2024 S. Holzapfel <me@sebholzapfel.com>; SPDX-License-Identifier: BSD-3-Clause. The full BSD-3-Clause text with that copyright is [LICENSE-pll-BSD-3-Clause.txt](./LICENSE-pll-BSD-3-Clause.txt).

## embedded-graphics 0.8.1 fork — font data, MIT OR Apache-2.0

- Repository dependency from `gateware/src/rs/hal/Cargo.toml`: <https://github.com/vk2seb/embedded-graphics.git> branch `seb/fast-draw`.
- Pinned commit: **`a293ee309587bbb03152458da34075b96c8cdca9`** (Cargo.lock entries: `gateware/src/rs/lib/Cargo.lock:253-255`, `gateware/src/top/xbeam/fw/Cargo.lock:134-136`, `gateware/src/top/bootloader/fw/Cargo.lock:128-130`).
- We copied two raw font sheets from the local Cargo checkout of exactly that commit:
  - `fonts/raw/ascii/font_9x15.raw` → [../assets/fonts/font_9x15.raw](../assets/fonts/font_9x15.raw), SHA-256 `ebae68c5e467b6b05b36dbdc746ccf58fdd76cb1dff4cfc98c6e0ae20b02b1`; byte-identical to Tiliqua's test copy `gateware/tests/data/font_9x15.raw`.
  - `fonts/raw/ascii/font_9x15_bold.raw` → [../assets/fonts/font_9x15_bold.raw](../assets/fonts/font_9x15_bold.raw), SHA-256 `6a576677ed2d7b598a835ce2acd4ff473e4a60402bcc1462d8ebd4babc39f2fb`.
- Metadata transcribed from `src/mono_font/generated/ascii.rs`: `FONT_9X15` / `FONT_9X15_BOLD`, image size 144×90, character_size 9×15, spacing 0, baseline 11, mapping::ASCII covers U+0020..U+007F. Full ASCII font bitmaps included, not a substitute.
- License: embedded-graphics README says MIT OR Apache-2.0. Full texts: [LICENSE-embedded-graphics-MIT.txt](./LICENSE-embedded-graphics-MIT.txt), [LICENSE-embedded-graphics-APACHE.txt](./LICENSE-embedded-graphics-APACHE.txt) as copied from the pinned checkout. No extra font-specific restriction was found in that checkout.

## The new Source-Reference code and texts

The browser implementation, tests, data packaging, documentation and illustrations in this folder are new derivative work, made 2026-12-23, provided under **CERN-OHL-S-2.0** with upstream notices retained and SPDX headers in source files. This public subset omits private workspace preservation hashes, original comparison images and personal project files.

There is **no warranty**, no hardware measurement claim, no distribution as an upstream product, and no Bluetooth/USB/HDMI/data-collection code. For downstream redistribution or any marketed use, re-check the full upstream licences, the names/policy addendum, the third-party licences, and the marks in the screenshots.
