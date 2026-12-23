# CRT Visual Lab — Source Reference

An independent browser research prototype exploring a source-grounded vector/CRT framebuffer effect. This is not an official Tiliqua release, firmware, hardware product, capture or endorsement. The project name and identity are independent. Upstream names and logo geometry appear only inside the clearly attributed technical reconstruction of the original boot drawing algorithm; they are not our project mark or marketing material.

## Use

Open index.html in a browser, or serve the directory with any static HTTP server. No network, hardware, install or bundler is needed for the rendering. This implements a 1280×720 HI8 buffer, REPLACE UI drawing, ADDITIVE vector plotting, palette LUT, and shared persistence decay. The technical reference is Tiliqua v1.2.1, pinned commit 3f2f297ff1c17cf549b672fa0ec8c584cd1638c3. The boot view is representative; synthetic Lissajous input and timing calibration are not a measured physical board.

- Source: https://github.com/apfaudio/tiliqua/tree/3f2f297ff1c17cf549b672fa0ec8c584cd1638c3
- See PORTING.md and TIMING.md for mapping, assumptions and limits.
- See provenance/source-manifest.json for pinned source hashes, original fonts and generated data.
- Technical checks: node --test tests/core.test.cjs; optional node tests/browser-smoke.mjs (Chrome; CHROME_BIN can select the browser). Browser test generates local screenshots and report, not distributed assets.
- Optional source re-extraction: set TILIQUA_REPO to a local clone with the pinned commit, then node tools/export-source-data.mjs. Raw font sheets are included with their original notices.

## Licence and attribution

CERN-OHL-S-2.0, with upstream notices retained. See LICENSE and provenance/THIRD_PARTY_NOTICES.md; HAL and PLL BSD-3-Clause, embedded-graphics MIT OR Apache-2.0. The original upstream boot screenshot is linked, not copied. No original logo imagery is repurposed as our project identity, and no product or hardware compatibility is claimed. See upstream README derivative hardware naming addendum.

Unverified: physical display timing, GPIO/USB/audio, hardware capture, Safari or physical phones. This is an open-source technical research implementation, not a replacement for the device.
