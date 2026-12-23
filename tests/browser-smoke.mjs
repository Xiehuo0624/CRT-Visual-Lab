// SPDX-License-Identifier: CERN-OHL-S-2.0
// Real-browser smoke/evidence runner for CRT Visual Lab / Source-Reference.
// Node 24 built-ins + local Chrome via CDP. No network service is used; page is file://.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchChrome } from './cdp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });
const URL = pathToFileURL(path.join(ROOT, 'index.html')).href;
const report = { startedAt: new Date().toISOString(), checks: [], metrics: {}, failures: 0 };
const checks = report.checks;
function check(name, ok, detail) {
  checks.push({ name, ok: !!ok, detail: detail === undefined ? '' : detail });
  if (!ok) report.failures++;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail === undefined ? '' : '  — ' + detail));
}
function section(label) { console.log('\n— ' + label); }

const cdp = await launchChrome({ width: 1440, height: 1100 });
try {
  await cdp.navigate(URL);
  await cdp.waitFor('window.TLQ_READY === true', 10000);
  report.environment = await evalJson('({ua:navigator.userAgent, platform:navigator.platform, dpr:devicePixelRatio, innerWidth, innerHeight, devicePixelRatio})');

  async function evalJson(expr) { return JSON.parse(await cdp.evaluate('JSON.stringify(' + expr + ')')); }
  async function state() { return evalJson('TLQApp.getState()'); }
  async function canvasPng(name) {
    const dataUrl = await cdp.evaluate('document.getElementById("screen").toDataURL("image/png")');
    const file = path.join(SHOTS, name);
    fs.writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
    return file;
  }
  async function pagePng(name) { return cdp.screenshot(path.join(SHOTS, name), { fullPage: true }); }
  async function getCanvasPixel(x, y) {
    return evalJson('(()=>{const d=document.getElementById("screen").getContext("2d").getImageData(' + x + ',' + y + ',1,1).data;return [d[0],d[1],d[2],d[3]]})()');
  }

  section('1. default Boot playback / pause-resume / deterministic replay');
  let reach50 = false;
  try { await cdp.waitFor('TLQApp.getState().fps >= 50 && TLQApp.getState().boot && TLQApp.getState().boot.loops > 4', 12000); reach50 = true; } catch {}
  const s0 = await state();
  report.metrics.defaultBoot = { fps: s0.fps, loops: s0.boot.loops, passes: s0.boot.passes, time: s0.boot.time };
  check('default page loads at 1280x720 canvas with valid boot state', s0.scene === 'boot' && (await cdp.evaluate('document.getElementById("screen").width === 1280 && document.getElementById("screen").height === 720')));
  check('default scene runs the Boot loop at >=50 browser fps in this environment', reach50 && s0.fps >= 50, 'fps=' + s0.fps.toFixed(1));
  check('default UI settings match documented calibration defaults', s0.settings.bootLoopHz === 180 && s0.settings.decayHz === 60 && s0.settings.uiRedrawHz === 60 && s0.settings.persist === 15 && s0.settings.palette === 'linear' && s0.settings.grid === 'cross' && s0.settings.showOptions === false, JSON.stringify(s0.settings));
  check('Boot loop advances (time, loops, 3-per-loop segment index)', s0.boot.loops > 4 && s0.boot.ix === (s0.boot.loops * 3) % 176 && s0.boot.passes >= 1, 'loops=' + s0.boot.loops + ' ix=' + s0.boot.ix + ' passes=' + s0.boot.passes);

  await cdp.evaluate('TLQApp.pause()'); await sleep(260);
  const p1 = await state(); await sleep(240); const p2 = await state();
  check('pause freezes time and loop count (no simulation after pause)', p1.running === false && p1.pausedMid === true && p1.boot.time === p2.boot.time && p1.boot.loops === p2.boot.loops && p1.boot.passes === p2.boot.passes, 't=' + p1.boot.time);
  await cdp.evaluate('TLQApp.play()');
  try { await cdp.waitFor('TLQApp.getState().running && TLQApp.getState().boot.time > ' + (p2.boot.time + 0.03), 3000); } catch {}
  const sp = await state();
  check('play resumes from the paused moment (time advances, running true)', sp.running === true && sp.pausedMid === false && sp.boot.time > p2.boot.time, 't=' + sp.boot.time);
  await cdp.evaluate('TLQApp.pause()');

  const bootStart = Date.now();
  const rb = await evalJson('TLQApp.replayAt("boot", 0.35)');
  const bootReplayMs = Date.now() - bootStart;
  report.metrics.bootReplay = { seconds: 0.35, ms: bootReplayMs, loops: rb.boot.loops, ix: rb.boot.ix, passes: rb.boot.passes, time: rb.boot.time };
  check('deterministic boot replay at 0.35s: 180 loops/s -> 64 loops, 60 pass/s -> 22 passes, ix=16',
    Math.abs(rb.boot.loops - 64) <= 1 && Math.abs(rb.boot.passes - 22) <= 1 && Math.abs(rb.boot.time - 0.35) < 1e-6 && rb.boot.ix === (rb.boot.loops * 3) % 176,
    'loops=' + rb.boot.loops + ' passes=' + rb.boot.passes + ' ix=' + rb.boot.ix + ' time=' + rb.boot.time + ' replay=' + bootReplayMs + 'ms');
  const bh1 = await cdp.evaluate('TLQApp.hashFrame()');
  const rb2 = await evalJson('TLQApp.replayAt("boot", 0.35)'); const bh2 = await cdp.evaluate('TLQApp.hashFrame()');
  report.metrics.bootFrameHash = bh1;
  check('Boot replay is deterministic (same 0.35s state -> same full-framebuffer hash)', bh1 === bh2 && rb2.boot.loops === rb.boot.loops, 'hash=' + bh1);
  check('Boot frame contains visible logo/menu pixels after 0.35 s', (await evalJson('TLQApp.regionStat(430,60,850,210)')).nz > 100 && (await evalJson('TLQApp.regionStat(50,290,930,560)')).nz > 500, 'logoN=' + (await evalJson('TLQApp.regionStat(430,60,850,210)')).nz);
  const bootColorExpr = "(() => { const c = document.getElementById(\"screen\"); const d = c.getContext(\"2d\").getImageData(0,0,1280,720).data; const pal = TLQ_SOURCE_DATA.palettes.linear; let checked = 0, bad = 0; for (let y = 60; y < 700; y += 5) for (let x = 40; x < 1000; x += 5) { const p = TLQApp.pixelAt(x,y); if (p.intensity) { const j = (y*1280+x)*4, o = p.raw*6; const rr = parseInt(pal.slice(o,o+2),16), gg = parseInt(pal.slice(o+2,o+4),16), bb = parseInt(pal.slice(o+4,o+6),16); if (d[j] !== rr || d[j+1] !== gg || d[j+2] !== bb) bad++; checked++; } } return { checked, bad }; })()";
  const bootColorCheck = await evalJson(bootColorExpr);
  check('Boot pixel readback: all sampled non-zero pixels equal Linear LUT output (Hue 0, intensity 10/15)', bootColorCheck.checked > 100 && bootColorCheck.bad === 0, JSON.stringify(bootColorCheck));
  await pagePng('desktop-boot.png'); await canvasPng('canvas-boot.png');
  report.metrics.bootShotViewport = await evalJson('({w:innerWidth,h:innerHeight,sw:document.documentElement.scrollWidth,sh:document.documentElement.scrollHeight})');

  section('2. XBEAM vector mode: 1.536 MS/s synthetic stream -> ADDITIVE, grid overlay, shared decay');
  const rx = await evalJson('TLQApp.replayAt("xbeam", 0.8)');
  report.metrics.xbeamReplay = { time: rx.xbeam.time, samples: rx.xbeam.samples, passes: rx.xbeam.passes, overlayCount: rx.overlayCount };
  check('XBEAM replay at 0.8s: 1.536 MS/s sample stream advances (192 kHz x 8)', Math.abs(rx.xbeam.samples - 0.8 * 1536000) <= 2 && rx.xbeam.time >= 0.799 && rx.xbeam.time < 0.81, 'samples=' + rx.xbeam.samples + ' time=' + rx.xbeam.time);
  check('XBEAM default persist 15/Linear/Cross grid: 49 passes and 2318 overlay pixels', rx.xbeam.passes === 49 && rx.overlayCount === 2318 && rx.settings.persist === 15 && rx.settings.palette === 'linear' && rx.settings.grid === 'cross', 'passes=' + rx.xbeam.passes + ' overlay=' + rx.overlayCount);
  const xh = await cdp.evaluate('TLQApp.hashFrame()');
  report.metrics.xbeamFrameHash = xh;
  check('XBEAM trace frame is visible but not the Boot frame', xh !== bh1 && (await evalJson('TLQApp.regionStat(380,100,900,620)')).nz > 5000, 'hash=' + xh);
  const gridOn = await getCanvasPixel(700, 360);
  const gridFb = await evalJson('TLQApp.pixelAt(700,360)');
  const gridExpected = await evalJson('(()=>{const pal=TLQ_SOURCE_DATA.palettes.linear;const i=Math.min(15,(' + gridFb.intensity + ')+4),o=((i<<4)|10)*6;return [parseInt(pal.slice(o,o+2),16),parseInt(pal.slice(o+2,o+4),16),parseInt(pal.slice(o+4,o+6),16),255]})()');
  check('DVI overlay: on center row x=700, canvas = palette(min(15, fbI+4) hue10) (not stored in fb)', JSON.stringify(gridOn) === JSON.stringify(gridExpected), 'fbI=' + gridFb.intensity + ' canvas=' + gridOn + ' expected=' + gridExpected);
  await cdp.evaluate('TLQApp.setSetting("grid","off")');
  const gridOff = await getCanvasPixel(700, 360); const sg = await state();
  check('grid=off removes overlay without modifying framebuffer pixel/hash', sg.overlayCount === 0 && (await cdp.evaluate('TLQApp.hashFrame()')) === xh && JSON.stringify(gridOff) !== JSON.stringify(gridOn) && gridOff[0] === 0 && gridOff[1] === 0 && gridOff[2] === 0, JSON.stringify({ before: gridOn, after: gridOff }));
  await cdp.evaluate('TLQApp.setSetting("grid","cross")');
  await pagePng('desktop-xbeam.png'); await canvasPng('canvas-xbeam.png');

  section('3. Representative VECTOR options page, REPLACE + shared persist decay');
  const preMenu = await evalJson('TLQApp.regionStat(1010,330,1280,520)');
  await cdp.evaluate('TLQApp.setSetting("showOptions", true)');
  const optState = await state();
  const postMenu = await evalJson('TLQApp.regionStat(1010,330,1280,520)');
  report.metrics.optionsMenuRegion = { before: preMenu.nz, after: postMenu.nz, hues: postMenu.hue10 };
  check('VECTOR options (draw_options) appears in the same framebuffer, hue 10 only', postMenu.nz > preMenu.nz + 200 && postMenu.hue10 === postMenu.nz && postMenu.nz > 300, JSON.stringify(report.metrics.optionsMenuRegion));
  check('showOptions change while paused rebuilds the static representative XBEAM frame', optState.xbeam.static === true && optState.settings.showOptions === true && optState.running === false, 'static=' + optState.xbeam.static);
  await pagePng('desktop-xbeam-options.png'); await canvasPng('canvas-xbeam-options.png');

  await cdp.evaluate('TLQApp.play()');
  let reached = false;
  try { await cdp.waitFor('TLQApp.getState().running && TLQApp.getState().xbeam && !TLQApp.getState().xbeam.static && TLQApp.getState().xbeam.time > 0.85', 5000); reached = true; } catch {}
  check('XBEAM can resume into a live run; options page redraws through the shared buffer', reached && (await evalJson('TLQApp.regionStat(1010,330,1280,520)')).nz > 100, 'reached=' + reached);
  const preFade = await evalJson('TLQApp.regionStat(1010,330,1280,520)');
  await cdp.evaluate('TLQApp.setSetting("showOptions", false)');
  let fadedZero = false, lastFade = null;
  try {
    await cdp.waitFor('TLQApp.regionStat(1010,330,1280,520).nz === 0', 3500, 80);
    fadedZero = true;
  } catch {}
  report.metrics.optionsFade = { before: preFade.nz, after: fadedZero ? 0 : (await evalJson('TLQApp.regionStat(1010,330,1280,520)')).nz };
  check('after stopping REPLACE redraws, old options pixels decay to zero from the shared buffer (persist 15)', fadedZero && preFade.nz > 100, JSON.stringify(report.metrics.optionsFade));
  check('the vector trace remains after menu fade (persist affects both, not a DOM overlay)', (await evalJson('TLQApp.regionStat(380,100,900,620)')).nz > 2000);
  await cdp.evaluate('TLQApp.pause()');

  section('4. Palette + persist UI source mappings');
  await cdp.evaluate('TLQApp.setSetting("palette","inferno"); TLQApp.setSetting("grid","off")');
  const bgInf = await getCanvasPixel(0, 0);
  const infPal = await evalJson('TLQ_SOURCE_DATA.palettes.inferno.slice(0,6)');
  check('palette selection uses exact LUT: inferno background is 000004', infPal === '000004' && bgInf[0] === 0 && bgInf[1] === 0 && bgInf[2] === 4, JSON.stringify(bgInf));
  await cdp.evaluate('TLQApp.setSetting("palette","linear"); TLQApp.setSetting("grid","cross")');
  const beforePersist = await evalJson('({out:document.getElementById("persistOut").textContent,regs:document.getElementById("persistRegs").textContent,hash:TLQApp.hashFrame()})');
  await cdp.evaluate('TLQApp.setSetting("persist",64)');
  const afterPersist = await evalJson('({out:document.getElementById("persistOut").textContent,regs:document.getElementById("persistRegs").textContent,hash:TLQApp.hashFrame(),summary:document.getElementById("bootPersistRegs").textContent})');
  check('persist control maps p=64 to decay1/holdoff32/skip192 and updates readout', afterPersist.out === '64' && afterPersist.regs.includes('skip 192') && afterPersist.regs.includes('holdoff 32') && afterPersist.summary.includes('skip 192'), JSON.stringify(afterPersist));
  await cdp.evaluate('TLQApp.setSetting("persist",15)');
  check('Boot persist readout is fixed 64 and still shows skip 192', (await cdp.evaluate('document.getElementById("bootPersistRegs").textContent')).includes('skip 192'));
  check('persist slider output before/after changes (UI reflects source mapping)', beforePersist.out === '15' && beforePersist.regs.includes('p=15') && beforePersist.regs.includes('skip 0'), beforePersist.regs);

  section('5. prefers-reduced-motion -> static representative frame, explicit play');
  await cdp.emulateMedia({ 'prefers-reduced-motion': 'reduce' });
  await cdp.reload();
  await cdp.waitFor('window.TLQ_READY === true', 10000);
  await sleep(300);
  const rm1 = await state();
  const rmHash1 = await cdp.evaluate('TLQApp.hashFrame()');
  await sleep(320);
  const rm2 = await state();
  const rmHash2 = await cdp.evaluate('TLQApp.hashFrame()');
  report.metrics.reducedMotion = { running: rm2.running, pausedMid: rm2.pausedMid, static: rm2.boot.static, loops: rm2.boot.loops, hashEqual: rmHash1 === rmHash2 };
  check('prefers-reduced-motion boots into a static Boot frame (running=false, static=true, no loops/passes)', rm1.prefersReducedMotion === true && rm2.running === false && rm2.pausedMid === false && rm2.boot.static === true && rm2.boot.loops === 0 && rm2.boot.passes === 0, JSON.stringify(report.metrics.reducedMotion));
  check('reduced-motion frame is frozen (state + full-frame hash stay identical after 320 ms)', rm1.boot.time === rm2.boot.time && rmHash1 === rmHash2 && (await cdp.evaluate('document.getElementById("playToggle").textContent')) === '开始播放', 'hash=' + rmHash1);
  check('reduced-motion static frame still shows the complete logo+menu (not blank)', (await evalJson('TLQApp.regionStat(430,60,850,210)')).nz > 1000 && (await evalJson('TLQApp.regionStat(50,290,930,560)')).nz > 500);
  await pagePng('desktop-boot-reduced-motion.png');
  await cdp.evaluate('document.getElementById("playToggle").click()');
  try { await cdp.waitFor('TLQApp.getState().running && TLQApp.getState().boot && !TLQApp.getState().boot.static && TLQApp.getState().boot.loops > 2', 5000); } catch {}
  const rmPlayed = await state();
  check('explicit play after reduced-motion starts a real running Boot replay', rmPlayed.running === true && rmPlayed.pausedMid === false && rmPlayed.boot.static === false && rmPlayed.boot.loops > 0, 'loops=' + rmPlayed.boot.loops);
  await cdp.evaluate('TLQApp.pause()');

  await cdp.emulateMedia({ 'prefers-reduced-motion': 'no-preference' });
  await cdp.reload(); await cdp.waitFor('window.TLQ_READY === true', 10000);
  await sleep(250); // let the fresh window's media-query listener settle before changing preference
  let runningBefore = false;
  try { await cdp.waitFor('TLQApp.getState().running === true', 3000); runningBefore = true; } catch {}
  await cdp.emulateMedia({ 'prefers-reduced-motion': 'reduce' });
  try { await cdp.waitFor('TLQApp.getState().running === false', 4000); } catch {}
  const runtimeReduce = await state();
  runtimeReduce.runningBefore = runningBefore;
  await cdp.emulateMedia({ 'prefers-reduced-motion': 'no-preference' });
  await sleep(300);
  const afterPrefRestore = await state();
  check('runtime switch to reduce stops a running page; switching preference back does not auto-play', runtimeReduce.running === false && runtimeReduce.pausedMid === true && afterPrefRestore.running === false, JSON.stringify({ runningBefore: runtimeReduce.runningBefore, runtimeReduce: { running: runtimeReduce.running, pausedMid: runtimeReduce.pausedMid, pref: runtimeReduce.prefersReducedMotion }, afterRestore: afterPrefRestore.running }));
  await cdp.evaluate('TLQApp.play()');
  try { await cdp.waitFor('TLQApp.getState().running === true', 3000); } catch {}
  check('user can explicitly resume after runtime reduced-motion pause', (await state()).running === true);
  await cdp.evaluate('TLQApp.pause()');

  await cdp.emulateMedia({ 'prefers-reduced-motion': 'no-preference' });
  await cdp.reload(); await cdp.waitFor('window.TLQ_READY === true', 10000);

  section('6. mobile 390px viewport: aspect-preserving 1280x720 framebuffer');
  await cdp.setViewport(390, 844, 1, true);
  await cdp.reload(); await cdp.waitFor('window.TLQ_READY === true', 10000);
  await cdp.evaluate('TLQApp.replayAt("boot", 0.35)');
  const mob = await evalJson('(()=>{const c=document.getElementById("screen"),r=c.getBoundingClientRect();return {innerWidth,scrollWidth:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth,left:r.left,right:r.right,top:r.top,width:r.width,height:r.height,ratio:r.width/r.height,canvasW:c.width,canvasH:c.height,tabs:[...document.querySelectorAll(".scene-btn")].map(b=>b.getBoundingClientRect().width)}})()');
  report.metrics.mobile = mob;
  check('390 px viewport has no horizontal overflow', mob.scrollWidth <= mob.innerWidth + 1 && mob.clientWidth <= mob.innerWidth + 1, JSON.stringify({ sw: mob.scrollWidth, iw: mob.innerWidth }));
  check('phone layout preserves the 16:9 canvas ratio and keeps the whole canvas in viewport', Math.abs(mob.ratio - 16 / 9) < 0.01 && mob.left >= 0 && mob.right <= mob.innerWidth + 1 && mob.canvasW === 1280 && mob.canvasH === 720, JSON.stringify({ ratio: mob.ratio, width: mob.width, height: mob.height, left: mob.left, right: mob.right }));
  check('scene tabs remain usable at 390px', mob.tabs.length === 2 && mob.tabs.every((w) => w > 90));
  await pagePng('mobile-boot.png'); await canvasPng('mobile-boot-canvas.png');
  await cdp.evaluate('TLQApp.switchScene("xbeam")');
  await sleep(100);
  const mobx = await state();
  const mobRect = await evalJson('(()=>{const r=document.getElementById("screen").getBoundingClientRect();return {w:r.width,h:r.height,sw:document.documentElement.scrollWidth,iw:innerWidth}})()');
  check('mobile XBEAM scene switches and keeps the 16:9 canvas + no overflow', mobx.scene === 'xbeam' && Math.abs(mobRect.w / mobRect.h - 16 / 9) < 0.01 && mobRect.sw <= mobRect.iw + 1, JSON.stringify(mobRect));
  await pagePng('mobile-xbeam.png'); await canvasPng('mobile-xbeam-canvas.png');

  section('7. network, console and integrity');
  await cdp.setViewport(1440, 1100, 1, false);
  await cdp.reload(); await cdp.waitFor('window.TLQ_READY === true', 10000);
  const badReq = cdp.requests.filter((u) => !u.startsWith('file:'));
  check('all network requests are local file: URLs (no external service)', badReq.length === 0, 'requests=' + cdp.requests.length + ' external=' + JSON.stringify(badReq.slice(0, 3)));
  const errors = cdp.console.filter((c) => c.type === 'error');
  check('no browser exceptions or console errors throughout all reloads/scenes', cdp.exceptions.length === 0 && errors.length === 0, JSON.stringify({ exceptions: cdp.exceptions, errors }));
  check('final reload still has the default running Boot state', (await state()).scene === 'boot' && (await state()).running === true);
  report.completedAt = new Date().toISOString();
  report.environment.finalUserAgent = await cdp.evaluate('navigator.userAgent');
} catch (err) {
  report.uncaughtError = String(err && err.stack || err);
  console.error('UNCAUGHT', err);
  report.failures++;
} finally {
  await cdp.close();
}
report.passed = checks.filter((c) => c.ok).length;
report.failed = checks.filter((c) => !c.ok).length;
report.total = checks.length;
fs.writeFileSync(path.join(ROOT, 'tests/last-browser-report.json'), JSON.stringify(report, null, 2) + '\n');
console.log('\nSUMMARY ' + report.passed + ' passed, ' + report.failed + ' failed, total ' + report.total);
if (report.failures || report.failed) process.exitCode = 1;
