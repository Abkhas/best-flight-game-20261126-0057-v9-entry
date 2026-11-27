// capture.mjs — EMBERLINE v9: fly one real sortie + capture 4 shots + checks.
// Headless Chromium over CDP (Node's built-in WebSocket), game/ served from
// localhost. Run: node capture.mjs
// Output: screenshots/01-cover.jpg, 02-scoop.jpg, 03-debrief.jpg, 04-title.jpg
//         contact-sheet.jpg + checks.json at the repo root.
// The harness FLIES ONE REAL SORTIE through the game's own input path: it
// starts the sortie, sets 4x time, and hands the autopilot the waypoint list
// (take off from Tanker Base 7, scoop a full tank off Bluebird Lake, drop it
// on the Town Edge fire line, land at Pine Hollow and board 8 evacuees, then
// RTB and land). The cover score, drops, acres saved, evacuees, fuel and
// flight time are earned in that flown run; the four shots are staged renders
// of the same frozen record, so every number agrees across all four frames.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(ROOT, 'screenshots');
const SCRATCH = '/home/hatch/workspace/makefun-flight-game-20261126-0057-dev-scratch';
fs.mkdirSync(OUT, { recursive: true });
const PORT = 8339;
const CDP_PORT = 9233;
const CHROME = process.env.HOME + '/.cache/ms-playwright/chromium-1148/chrome-linux/chrome';
const BASE = `http://127.0.0.1:${PORT}/game/index.html`;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg' };

const server = http.createServer((req, res) => {
  try {
    const url = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    const file = path.join(ROOT, url);
    if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  } catch (e) { res.writeHead(500); res.end(String(e)); }
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const checks = {};
const check = (name, ok, detail = '') => {
  checks[name] = { pass: !!ok, detail: String(detail).slice(0, 300) };
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
};

// Minimal CDP client over Node's built-in WebSocket.
class Cdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.ready = new Promise((res, rej) => {
      this.ws.onopen = res;
      this.ws.onerror = rej;
    });
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        this.pending.get(msg.id)(msg);
        this.pending.delete(msg.id);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        console.log('PAGE EXCEPTION:', JSON.stringify(msg.params.exceptionDetails).slice(0, 400));
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        console.log('PAGE CONSOLE ERROR:', JSON.stringify(msg.params.args).slice(0, 300));
      }
    };
  }
  async send(method, params = {}, sessionId) {
    await this.ready;
    const id = this.nextId++;
    const p = new Promise((res) => this.pending.set(id, res));
    const msg = { id, method, params };
    if (sessionId) msg.sessionId = sessionId;
    this.ws.send(JSON.stringify(msg));
    const resp = await p;
    if (resp.error) throw new Error(`${method}: ${JSON.stringify(resp.error)}`);
    return resp.result;
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(r.exceptionDetails).slice(0, 500));
    return r.result?.value;
  }
  async shot(file, quality = 82) {
    const r = await this.send('Page.captureScreenshot', { format: 'jpeg', quality, captureBeyondViewport: true });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
  }
  close() { try { this.ws.close(); } catch {} }
}

async function getWsUrl() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
      const j = await res.json();
      return j.webSocketDebuggerUrl;
    } catch { await sleep(500); }
  }
  throw new Error('chromium devtools did not come up');
}

async function main() {
  await new Promise((res) => server.listen(PORT, '127.0.0.1', res));
  const chrome = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
    `--user-data-dir=/tmp/ember-chrome-profile-${process.pid}`,
    `--remote-debugging-port=${CDP_PORT}`, '--window-size=1280,720', 'about:blank',
  ], { stdio: 'ignore' });
  let record = null;
  try {
    const wsUrl = await getWsUrl();
    const browser = new Cdp(wsUrl);
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    // Page commands ride the browser connection, tagged with the session id.
    const page = {
      send: (m, p = {}) => browser.send(m, p, sessionId),
      async eval(expression) {
        const r = await page.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
        if (r.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(r.exceptionDetails).slice(0, 500));
        return r.result?.value;
      },
      async shot(file, quality = 82) {
        const r = await page.send('Page.captureScreenshot', { format: 'jpeg', quality, captureBeyondViewport: true });
        fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
      },
      close() {},
    };
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.navigate', { url: BASE });
    await sleep(2500);
    const hasEmber = await page.eval(`!!window.__ember`);
    check('game loads', hasEmber === true);
    if (!hasEmber) throw new Error('window.__ember missing — game did not boot');

    // --- fly the real sortie ---
    await page.eval(`window.__ember.startSortie(); window.__ember.setTimeScale(4); window.__ember.flySortieRecord(); 'go'`);
    const t0 = Date.now();
    let lastLog = 0;
    while (Date.now() - t0 < 300000) {
      const st = await page.eval(`(() => { const s = window.__ember.getState(); return { phase: s.phase, x: Math.round(s.ac.x), z: Math.round(s.ac.z), alt: Math.round(s.ac.altM), spd: Math.round(s.ac.speedKt), fuel: Math.round(s.ac.fuelPct), water: Math.round(s.ac.waterGal), pax: s.ac.pax, drops: s.campaign.drops, evac: s.campaign.evacueesSaved, sim: Math.round(s.campaign.simTimeS), score: s.campaign.score }; })()`);
      if (Date.now() - lastLog > 15000) {
        lastLog = Date.now();
        console.log(`FLY ${st.phase} sim=${st.sim}s pos=(${st.x},${st.z}) alt=${st.alt}m spd=${st.spd}kt fuel=${st.fuel}% water=${st.water} pax=${st.pax} drops=${st.drops} evac=${st.evac} score=${st.score}`);
      }
      if (st.phase === 'debrief') { record = await page.eval(`window.__ember.getRecord()`); break; }
      if (st.phase === 'crashed') {
        const ev = await page.eval(`JSON.stringify(window.__ember.getState().campaign.events.slice(-3))`);
        throw new Error('sortie crashed: ' + ev);
      }
      await sleep(1000);
    }
    if (!record) throw new Error('flown sortie did not reach debrief in 300s');
    record.events = await page.eval(`window.__ember.getState().campaign.events`);
    fs.writeFileSync(path.join(SCRATCH, 'v9-flown-record.json'), JSON.stringify(record, null, 2));
    console.log('FLOWN RECORD:', JSON.stringify(record));
    check('flown drop >= 1', record.drops >= 1, `${record.drops} drops`);
    check('flown evac >= 1', record.evacueesSaved >= 1, `${record.evacueesSaved} evacuees`);
    check('flown score > 0', record.score > 0, `score ${record.score}`);
    check('flown fuel left > 0', record.fuelPct > 0, `${Math.round(record.fuelPct)}%`);
    check('flown time > 60s', record.timeS > 60, `${Math.round(record.timeS)}s`);
    check('flown acres > 0', record.acresSaved > 0, `${Math.round(record.acresSaved)} acres`);

    // --- staged shots from the frozen record ---
    const shots = [
      ['01-cover.jpg', 'cover'],
      ['02-scoop.jpg', 'scoop'],
      ['03-debrief.jpg', 'debrief'],
      ['04-title.jpg', 'title'],
    ];
    for (const [file, shot] of shots) {
      await page.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `window.__emberRecord = ${JSON.stringify(record)};`,
      });
      await page.send('Page.navigate', { url: `${BASE}?shot=${shot}&seed=1` });
      await sleep(2200);
      const ok = await page.eval(`!!window.__ember`);
      if (!ok) throw new Error(`shot ${shot}: game did not boot`);
      await page.shot(path.join(OUT, file), 82);
      const size = fs.statSync(path.join(OUT, file)).size;
      check(`shot ${file} <= 256 KiB`, size <= 262144, `${size} bytes`);
    }

    // --- contact sheet: cover large on top, 3 small below (composed in-page) ---
    const sheetSrc = path.join(ROOT, 'contact-sheet-src.html');
    fs.writeFileSync(sheetSrc, `<html><body style="margin:0;background:#14100c"><div style="width:1280px">
      <img src="screenshots/01-cover.jpg" style="width:1280px;display:block">
      <div style="display:flex"><img src="screenshots/02-scoop.jpg" style="width:426px"><img src="screenshots/03-debrief.jpg" style="width:427px"><img src="screenshots/04-title.jpg" style="width:427px"></div>
      </div></body></html>`);
    await page.send('Page.navigate', { url: `http://127.0.0.1:${PORT}/contact-sheet-src.html` });
    await sleep(1200);
    await page.shot(path.join(ROOT, 'contact-sheet.jpg'), 80);
    fs.unlinkSync(sheetSrc);
    const sheetSize = fs.statSync(path.join(ROOT, 'contact-sheet.jpg')).size;
    check('contact-sheet <= 256 KiB', sheetSize <= 262144, `${sheetSize} bytes`);

    // Re-check cover size at the sheet's quality if needed (already checked above).
    page.close();
    browser.close();
  } finally {
    try { chrome.kill('SIGKILL'); } catch {}
    server.close();
  }

  fs.writeFileSync(path.join(ROOT, 'checks.json'), JSON.stringify({ generated: new Date().toISOString(), record, checks }, null, 2));
  const fails = Object.values(checks).filter((c) => !c.pass).length;
  console.log(`CHECKS: ${Object.keys(checks).length - fails}/${Object.keys(checks).length} pass, ${fails} failures`);
  if (fails > 0) process.exitCode = 1;
}

main().catch((e) => { console.error('CAPTURE FAILED:', e.stack || e.message); process.exit(1); });
