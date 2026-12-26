// 拡張全体をChromiumで動かす。J9は偽物: node test/browser.mjs <playwright-core> <動画> <chrome.exe>
import { createRequire } from 'node:module'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import assert from 'node:assert/strict';
const [, , core, movie, exe] = process.argv, { chromium } = createRequire(import.meta.url)(core), ext = path.resolve('extension');
const url = 'https://www.youtube.com/watch?v=test', html = '<!doctype html><input id=i><div id=movie_player style="position:relative;width:640px;height:400px"><video src=/v.webm autoplay muted loop width=640></video><div class=ytp-right-controls style="background:#222;height:48px"></div></div>';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'j9-')), ctx = await chromium.launchPersistentContext(dir, { executablePath: exe, headless: true, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
await ctx.route('https://www.youtube.com/**', (r) => r.request().url().endsWith('/v.webm') ? r.fulfill({ contentType: 'video/webm', body: fs.readFileSync(movie) }) : r.fulfill({ contentType: 'text/html', body: html }));
try {
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 10000 }), id = new URL(sw.url()).host;
  console.log('hid in service worker:', await sw.evaluate(() => typeof navigator.hid));
  await sw.evaluate(() => {
    const s = (self.fake = { mode: 5, type: 0, ind: [0, 0x90, 250, 83], c: Array(252).fill(9), r: Array(84).fill(0), e: [Array(40).fill(1), Array(40).fill(2)], frames: 0 });
    class D extends EventTarget { vendorId = 0x3434; productId = 0x0412; collections = [{ usagePage: 0xff60 }]; opened = false; async open() { this.opened = true; } async close() { this.opened = false; }
      async sendReport(_, d) { const b = [...d], [o, k, a, n] = b, put = (v) => { b[2] = 0; v.forEach((x, i) => (b[3 + i] = x)); };
        if (o === 8) b[3] = s.mode; else if (o === 7) s.mode = b[3]; else if (k === 3) { s.ind[2] = 250; s.ind[3] = 83; put([0, ...s.ind]); } else if (k === 4) { s.ind = b.slice(2, 6); b[2] = 0; } else if (k === 7) put([s.type]); else if (k === 8) { s.type = a; b[2] = 0; }
        else if (k === 9) put(s.c.slice(a * 3, (a + n) * 3)); else if (k === 10) { s.c.splice(a * 3, n * 3, ...b.slice(4, 4 + n * 3)); b[2] = 0; if (a === 0) s.frames++; } else if (k === 12) put(s.r.slice(a, a + n)); else if (k === 13) { s.r.splice(a, n, ...b.slice(4, 4 + n)); b[2] = 0; }
        else if (k === 14) put(s.e[a].slice(n * 8, (n + b[4]) * 8)); else if (k === 15) { s.e[a].splice(n * 8, b[4] * 8, ...b.slice(5, 5 + b[4] * 8)); b[2] = 0; }
        const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); const e = new Event('inputreport'); e.data = new DataView(Uint8Array.from(b).buffer); this.dispatchEvent(e); }; c.port2.postMessage(0); } }
    self.unplugged = true; const d = new D(); navigator.hid.getDevices = async () => (self.unplugged ? [] : [d]);
  });
  const st = () => sw.evaluate(() => ({ ...self.fake, c: self.fake.c.slice(), lit: self.fake.c.filter((x) => x > 0).length })), orig = JSON.stringify((({ frames, lit, ind, ...x }) => x)(await st()));
  const page = ctx.pages()[0]; await page.goto(url); await page.waitForFunction(() => document.querySelector('video').readyState >= 2);
  const popup = await ctx.newPage(); await popup.goto(`chrome-extension://${id}/popup.html`); await popup.waitForFunction(() => document.querySelector('#go').textContent);
  console.log('ボタン:', await popup.textContent('#go')); await popup.screenshot({ path: path.join(path.dirname(movie), 'popup.png'), clip: { x: 0, y: 0, width: 340, height: 260 } });
  const button = page.locator('.j9-button'); await page.bringToFront(); await button.waitFor(); await page.screenshot({ path: path.join(path.dirname(movie), 'yt.png'), clip: { x: 0, y: 0, width: 660, height: 440 } });
  const [pick] = await Promise.all([ctx.waitForEvent('page'), button.click()]); await pick.waitForLoadState(); assert.match(pick.url(), /connect\.html\?tab=\d+/); await pick.screenshot({ path: path.join(path.dirname(movie), 'connect.png') });
  await pick.evaluate(() => { navigator.hid.requestDevice = async () => []; }); await pick.click('button'); await pick.waitForTimeout(300); assert.equal(pick.isClosed(), false); console.log('選ばずに閉じても待っている');
  await sw.evaluate(() => { self.unplugged = false; }); await pick.evaluate(() => { navigator.hid.requestDevice = async () => [1]; }); await Promise.all([pick.waitForEvent('close'), pick.click('button')]); console.log('J9を選ぶと接続タブが閉じて始まる');
  await page.bringToFront(); await page.waitForTimeout(1500); const a = await st(); await page.waitForTimeout(3000); const b = await st();
  console.log('モード', b.mode, '直接', b.ind[0], '光っている値', b.lit, '毎秒', Math.round((b.frames - a.frames) / 3), '動画', await page.evaluate(() => { const q = document.querySelector('video').getVideoPlaybackQuality(); return q.totalVideoFrames - q.droppedVideoFrames; }), 'コマ(累計)'); assert.equal(b.mode, 23); assert.equal(b.ind[0], 0x80); assert.ok(b.lit > 50 && b.frames - a.frames > 60);
  const set = () => sw.evaluate(async () => (await chrome.storage.local.get('set')).set); await page.keyboard.press('q'); await page.waitForTimeout(150); assert.equal((await set()).mode, 'avg'); await page.keyboard.press('['); await page.waitForTimeout(150); assert.equal((await set()).crop, 75);
  await page.click('#i'); await page.keyboard.type('q[]'); assert.equal(await page.inputValue('#i'), 'q[]'); assert.equal((await set()).crop, 75); console.log('キー操作 OK / 入力欄では普通に文字が入る');
  await popup.bringToFront(); await popup.reload(); await popup.waitForFunction(() => document.querySelector('#go').textContent === '止める'); assert.equal(await popup.textContent('output'), '範囲75%'); await popup.click('#go'); await popup.waitForFunction(() => document.querySelector('#go').textContent === 'このタブを映す');
  assert.equal(JSON.stringify((({ frames, lit, ind, ...x }) => x)(await st())), orig); console.log('止めると元に戻る');
  await page.bringToFront(); assert.equal(await button.getAttribute('aria-pressed'), 'false'); await button.click(); await page.waitForTimeout(1200); assert.equal((await st()).mode, 23); assert.equal(await button.getAttribute('aria-pressed'), 'true'); await button.click(); await page.waitForTimeout(800); assert.equal((await st()).mode, 5); console.log('YouTubeのボタンで入切できる'); await button.click(); await page.waitForTimeout(1200); assert.equal((await st()).mode, 23); await page.goto('about:blank'); await page.waitForTimeout(1500); assert.equal(JSON.stringify((({ frames, lit, ind, ...x }) => x)(await st())), orig); console.log('ページを離れても元に戻る');
} finally { await ctx.close(); fs.rmSync(dir, { recursive: true, force: true }); }
