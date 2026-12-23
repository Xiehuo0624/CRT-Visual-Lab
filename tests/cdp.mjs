// SPDX-License-Identifier: CERN-OHL-S-2.0
// Minimal dependency-free Chrome DevTools Protocol helper for the real-browser smoke tests.
// Uses only Node 24 built-ins (child_process, fs, WebSocket, fetch).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export async function launchChrome({ width = 1440, height = 1050, extraArgs = [] } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'crtlab-chrome-'));
  const args = [
    '--headless=new', '--no-sandbox', '--remote-debugging-port=0', '--user-data-dir=' + profile,
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--disable-crash-reporter',
    '--disable-background-networking', '--disable-component-update', '--disable-sync',
    '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows', '--autoplay-policy=no-user-gesture-required',
    '--window-size=' + width + ',' + height, ...extraArgs, 'about:blank'
  ];
  const child = spawn(CHROME, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = ''; child.stderr.on('data', d => { stderr += d.toString(); });
  const portFile = path.join(profile, 'DevToolsActivePort');
  let port = 0; const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (fs.existsSync(portFile)) { const lines = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/); if (lines[0]) { port = Number(lines[0]); break; } }
    if (child.exitCode !== null) break;
    await sleep(80);
  }
  if (!port) { child.kill('SIGKILL'); try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} throw new Error('Chrome did not expose a DevTools port: ' + stderr.slice(-1000)); }
  const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const page = list.find(t => t.type === 'page');
  if (!page) { child.kill('SIGKILL'); throw new Error('No page target found'); }
  const cdp = new CDP(page.webSocketDebuggerUrl, child, profile);
  await cdp.open();
  await cdp.send('Page.enable'); await cdp.send('Runtime.enable'); await cdp.send('Log.enable'); await cdp.send('Network.enable');
  await cdp.setViewport(width, height, 1);
  cdp.child = child; cdp.profile = profile;
  return cdp;
}

export class CDP {
  constructor(wsUrl, child, profile) { this.wsUrl = wsUrl; this.child = child; this.profile = profile; this.nextId = 1; this.pending = new Map(); this.events = new Map(); this.console = []; this.exceptions = []; this.requests = []; }
  open() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.addEventListener('open', () => resolve());
      this.ws.addEventListener('error', e => reject(new Error('WebSocket error')));
      this.ws.addEventListener('message', ev => {
        const msg = JSON.parse(ev.data);
        if (msg.id) { const p = this.pending.get(msg.id); if (!p) return; this.pending.delete(msg.id); if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error))); else p.resolve(msg.result); return; }
        if (msg.method === 'Runtime.consoleAPICalled') this.console.push({ type: msg.params.type, text: (msg.params.args || []).map(a => a.value !== undefined ? String(a.value) : (a.description || a.type)).join(' ') });
        if (msg.method === 'Runtime.exceptionThrown') this.exceptions.push(msg.params.exceptionDetails.text + ' ' + (msg.params.exceptionDetails.exception?.description || ''));
        if (msg.method === 'Log.entryAdded') this.console.push({ type: msg.params.entry.level, text: msg.params.entry.text });
        if (msg.method === 'Network.requestWillBeSent') this.requests.push(msg.params.request.url);
        const handlers = this.events.get(msg.method); if (handlers) for (const h of handlers.slice()) h(msg.params);
      });
    });
  }
  on(method, cb) { if (!this.events.has(method)) this.events.set(method, []); this.events.get(method).push(cb); return () => { const a = this.events.get(method); const i = a.indexOf(cb); if (i >= 0) a.splice(i, 1); }; }
  waitEvent(method, timeoutMs = 15000) { return new Promise((resolve, reject) => { const timer = setTimeout(() => { off(); reject(new Error('Timed out waiting for ' + method)); }, timeoutMs); const off = this.on(method, p => { clearTimeout(timer); off(); resolve(p); }); }); }
  send(method, params = {}) { const id = this.nextId++; return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async evaluate(expression, options = {}) { const r = await this.send('Runtime.evaluate', { expression, awaitPromise: options.awaitPromise !== false, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error('Evaluation failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result?.value; }
  async navigate(url, { waitForApp = true } = {}) {
    const loaded = this.waitEvent('Page.loadEventFired', 20000).catch(() => null);
    await this.send('Page.navigate', { url }); await loaded;
    await this.waitFor('document.readyState === "complete"' + (waitForApp ? ' && window.TLQ_READY === true' : ''), 15000);
  }
  async waitFor(expression, timeoutMs = 10000, intervalMs = 60) {
    const end = Date.now() + timeoutMs; let last;
    while (Date.now() < end) { try { last = await this.evaluate('!!(' + expression + ')', { awaitPromise: false }); if (last) return true; } catch (e) { last = e.message; } await sleep(intervalMs); }
    throw new Error('waitFor timed out: ' + expression + ' (last=' + last + ')');
  }
  async setViewport(width, height, dpr = 1, mobile = false) {
    await this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile, screenWidth: width, screenHeight: height });
  }
  async emulateMedia(media) { await this.send('Emulation.setEmulatedMedia', { features: Object.entries(media).map(([name, value]) => ({ name, value })) }); }
  async screenshot(file, options = {}) {
    let clip = options.clip;
    if (options.fullPage) {
      const m = await this.send('Page.getLayoutMetrics'); const s = m.cssContentSize || m.contentSize;
      clip = { x: 0, y: 0, width: Math.ceil(s.width), height: Math.ceil(s.height), scale: 1 };
    }
    const r = await this.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: !!options.fullPage, ...(clip ? { clip } : {}) });
    fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(r.data, 'base64')); return file;
  }
  async reload() { const loaded = this.waitEvent('Page.loadEventFired', 20000).catch(() => null); await this.send('Page.reload', { ignoreCache: true }); await loaded; await this.waitFor('document.readyState === "complete" && window.TLQ_READY === true', 15000); }
  async close() { try { this.ws.close(); } catch {} try { this.child.kill('SIGTERM'); } catch {} await sleep(250); try { if (this.child.exitCode === null) this.child.kill('SIGKILL'); } catch {} try { fs.rmSync(this.profile, { recursive: true, force: true }); } catch {} }
}
