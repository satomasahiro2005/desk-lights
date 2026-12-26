import test from 'node:test'; import assert from 'node:assert/strict'; import { J9, N } from '../extension/j9.js';
// J9 の応答をまねる。full=改造ファーム
class Fake extends EventTarget {
  constructor(full, drop = 0) { super(); this.full = full; this.drop = drop; this.opened = false; this.s = { mode: 5, type: 0, ind: [0, 0x90, 250, 83], c: Array.from({ length: N * 3 }, (_, i) => (i * 7) & 255), r: Array.from({ length: N }, (_, i) => i % 5 === 0 ? 1 : 0), e: [0, 1].map((r) => Array.from({ length: 40 }, (_, i) => r * 50 + i)) }; }
  async open() { this.opened = true; } async close() { this.opened = false; }
  async sendReport(id, d) {
    const b = [...d], s = this.s; assert.equal(b.length, 32);
    if (b[0] === 8) b[3] = s.mode; else if (b[0] === 7) s.mode = b[3];
    else if (b[0] === 0xa8) { const [, k, a, n] = b, put = (v) => { b[2] = 0; v.forEach((x, i) => (b[3 + i] = x)); };
      if (k === 3) { if (this.full) { s.ind[2] = 250; s.ind[3] = 83; } put([0, ...s.ind]); } else if (k === 4) { s.ind = b.slice(2, 6); b[2] = 0; } else if (k === 7) put([s.type]); else if (k === 8) { s.type = a; b[2] = 0; }
      else if (k === 9) put(s.c.slice(a * 3, (a + n) * 3)); else if (k === 10) { assert.ok(n <= 9 && a + n <= N); s.c.splice(a * 3, n * 3, ...b.slice(4, 4 + n * 3)); b[2] = 0; }
      else if (k === 12) put(s.r.slice(a, a + n)); else if (k === 13) { assert.ok(n <= 28); s.r.splice(a, n, ...b.slice(4, 4 + n)); b[2] = 0; }
      else if (k === 14) put(s.e[a].slice(n * 8, (n + b[4]) * 8)); else if (k === 15) { s.e[a].splice(n * 8, b[4] * 8, ...b.slice(5, 5 + b[4] * 8)); b[2] = 0; } }
    if (Math.random() < this.drop) return;
    setImmediate(() => { const e = new Event('inputreport'); e.data = new DataView(Uint8Array.from(b).buffer); this.dispatchEvent(e); });
  }
}
const frame = () => Array.from({ length: N * 3 }, () => Math.floor(Math.random() * 256));
const core = (s) => JSON.stringify({ ...s, ind: s.ind.slice(0, 2) });
for (const full of [true, false]) for (const drop of [0, 0.02]) test(`${full ? '改造' : '公式'}ファーム 返事の抜け${drop * 100}%`, async () => {
  const f = new Fake(full, drop), before = core(f.s), k = new J9(f); await k.open(); await k.start(); assert.equal(k.full, full); assert.equal(f.s.mode, full ? 23 : 24); assert.equal(f.s.ind[0] & 0x80, full ? 0x80 : 0);
  let d; for (let i = 0; i < 40; i++) { d = frame(); await k.show(d); } while (!(await k.show(d)));
  if (full) assert.deepEqual(f.s.c, k.direct(d).c); else { assert.deepEqual(f.s.c, k.tinted(d).c); assert.deepEqual(f.s.r, k.tinted(d).r); }
  await k.stop(); await k.close(); assert.equal(core(f.s), before);
});
test('途中で切れたあと、控えから元に戻せる', async () => {
  const f = new Fake(true), before = core(f.s), a = new J9(f); await a.open(); const saved = JSON.parse(JSON.stringify(await a.start())); await a.show(frame()); a.dev.removeEventListener('inputreport', a.onreport);
  const b = new J9(f); await b.open(); await b.start(saved); await b.show(frame()); await b.stop(); assert.equal(core(f.s), before);
});
test('mpv側が表示中に始めても、終わったら固まらず標準に戻る', async () => {
  const f = new Fake(true); f.s.mode = 23; f.s.ind[0] = 0x80; const k = new J9(f); await k.open(); await k.start(); await k.show(frame()); await k.stop(); assert.equal(f.s.mode, 5); assert.equal(f.s.ind[0], 0);
});
test('ひとりで送っている間は譲らない', async () => { const k = new J9(new Fake(true)); await k.open(); await k.start(); for (let i = 0; i < 30; i++) { await k.show(frame()); await k.hold(); assert.equal(k.shared, false); } });
test('mpv側が色を送っている間と、色が変わらず見張りだけの間は譲る', async () => {
  const f = new Fake(true), a = new J9(f), b = new J9(f), wait = (ms) => new Promise((r) => setTimeout(r, ms)); await a.open(); await b.open(); await a.start(); await b.start(); await wait(5);
  a.stray = [[], []]; await b.show(frame()); assert.equal(a.shared, true);
  a.stray = [[], []]; await b.hold(); assert.equal(a.shared, false); await wait(700); await b.hold(); assert.equal(a.shared, true);
  await wait(2300); assert.equal(a.shared, false);
});
