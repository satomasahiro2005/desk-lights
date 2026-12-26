// Keychron J9 の Raw HID。色の送信と、終わったときの復元
export const FILTER = { vendorId: 0x3434, productId: 0x0412, usagePage: 0xff60, usage: 0x61 };
export const N = 84;
const RGB = 0xa8, OFF = [0, 0, 0, 0, 0, 0, 0, 0], REST = [...OFF, ...OFF];
const chunks = (size) => Array.from({ length: Math.ceil(N / size) }, (_, i) => [i * size, Math.min(size, N - i * size)]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const effect = (id, sat, speed) => [[id, 0, sat, speed, 0x88, 0x13, 0, 0, ...REST], REST];
const PWM = Uint8Array.from({ length: 256 }, (_, i) => Math.round(255 * (i / 255) ** 2.2));

export class J9 {
  constructor(device) {
    this.dev = device; this.wait = []; this.lost = 0; this.row = 0; this.last = null; this.state = null; this.stray = [[], []];
    this.onreport = (e) => {
      const r = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);
      const i = this.wait.findIndex((w) => w.head.every((b, k) => r[k] === b));
      if (i >= 0) this.wait.splice(i, 1)[0].done(r);
      else if (r[0] === RGB && r[1] === 10) this.stray[0] = [...this.stray[0].slice(-3), performance.now()];
      else if (r[0] === 8 && r[1] === 3) this.stray[1] = [...this.stray[1].slice(-1), performance.now()];
    };
  }
  // 頼んでいない返事が続く = mpv側も動いている。返事はつないでいる全員に届く。
  // 色が変わらない間は色の返事が来ないので、0.7秒ごとの見張りの返事でも見分ける
  get shared() { const [c, h] = this.stray, t = performance.now(); return (c.length === 4 && t - c[0] < 1000) || (h.length === 2 && t - h[0] < 2200); }
  async open() { if (!this.dev.opened) await this.dev.open(); this.dev.addEventListener('inputreport', this.onreport); }
  async close() { this.dev.removeEventListener('inputreport', this.onreport); if (this.dev.opened) await this.dev.close(); }

  send(b, head, ms) {
    const p = new Promise((resolve) => {
      const w = { head: b.slice(0, head), done: (r) => { clearTimeout(t); resolve(r); } };
      const t = setTimeout(() => { this.wait = this.wait.filter((x) => x !== w); resolve(null); }, ms);
      this.wait.push(w);
    });
    const d = new Uint8Array(32); d.set(b);
    return this.dev.sendReport(0, d).then(() => p);
  }
  // どの命令も2回送って害はないので、返事が抜けたら送り直す
  async ask(b, head = 2) {
    for (let i = 0; i < 4; i++) { const r = await this.send(b, head, 300); if (r) return r; }
    throw new Error('J9から返事がありません');
  }
  // 4個ずつまとめて送る。抜けたら false(次のコマで全部送り直す)
  async many(list) {
    for (let i = 0; i < list.length; i += 4) {
      const r = await Promise.all(list.slice(i, i + 4).map((b) => this.send(b, 2, 150)));
      if (r.includes(null)) { this.lost++; if (++this.row > 20) throw new Error('J9から返事がありません'); return false; }
    }
    this.row = 0; return true;
  }
  async setEffect(region, e) { await this.ask([RGB, 15, region, 0, 3, ...e[0]]); await this.ask([RGB, 15, region, 3, 2, ...e[1].slice(0, 16)]); }

  async read() {
    const s = { mode: (await this.ask([8, 3, 2], 3))[3], type: (await this.ask([RGB, 7]))[3], ind: [...(await this.ask([RGB, 3])).slice(4, 6)], colors: [], regions: [], effects: [] };
    for (const [a, n] of chunks(9)) s.colors.push(...(await this.ask([RGB, 9, a, n])).slice(3, 3 + n * 3));
    for (const [a, n] of chunks(28)) s.regions.push(...(await this.ask([RGB, 12, a, n])).slice(3, 3 + n));
    for (const r of [0, 1]) s.effects.push([[...(await this.ask([RGB, 14, r, 0, 3])).slice(3, 27)], [...(await this.ask([RGB, 14, r, 3, 2])).slice(3, 19)]]);
    return s;
  }
  // saved: 前回きちんと終われなかったときに控えておいた元の状態
  async start(saved) {
    this.state = saved || await this.read();
    // 直接モードの途中だった(mpv側が表示中か、途中で切れた)。そこへ戻すと固まるので、終わったら本体の標準にする
    if (this.state.mode === 23 && this.state.ind[0] & 0x80) this.state.mode = 5; this.state.ind[0] &= 0x7f; this.last = null;
    const [flag, pin] = this.state.ind;
    // 改造ファームは設定欄の後ろ2バイトにピンの値を書き続ける。公式ファームは送った値のまま
    await this.ask([RGB, 4, flag & 0x7f, pin, 0, 255]); await sleep(60);
    const r = await this.ask([RGB, 3]); this.full = !(r[6] === 0 && r[7] === 255);
    await this.ask([RGB, 8, 0]);
    if (this.full) {
      for (const [a, n] of chunks(9)) await this.ask([RGB, 10, a, n, ...Array(n * 3).fill(0)]);
      await this.ask([RGB, 4, flag | 0x80, pin, 0, 255]); await this.ask([7, 3, 2, 23], 3);
    } else {
      for (const [a, n] of chunks(28)) await this.ask([RGB, 13, a, n, ...Array(n).fill(1)]);
      await this.setEffect(1, effect(18, 0, 255)); await this.setEffect(0, effect(23, 255, 127)); await this.ask([7, 3, 2, 24], 3);
    }
    return this.state;
  }
  // mpv側の表示も同じモードを使い、終わるときに切っていく。切られていたら入れ直す
  async hold() {
    const s = this.state; if (!s || !this.full) return false;
    const mode = (await this.ask([8, 3, 2], 3))[3], r = await this.ask([RGB, 3]);
    if (mode === 23 && r[4] & 0x80) return false;
    await this.ask([RGB, 8, 0]); await this.ask([RGB, 4, s.ind[0] | 0x80, s.ind[1], 0, 255]); await this.ask([7, 3, 2, 23], 3); this.last = null; return true;
  }
  // rgb: 84キー × RGB(ガンマ2.2)
  async show(rgb) {
    const v = this.full ? this.direct(rgb) : this.tinted(rgb), p = this.last, list = [];
    const differs = (a, b, from, to) => { for (let i = from; i < to; i++) if (a[i] !== b[i]) return true; return false; };
    for (const [a, n] of chunks(9)) if (!p || differs(v.c, p.c, a * 3, (a + n) * 3)) list.push([RGB, 10, a, n, ...v.c.slice(a * 3, (a + n) * 3)]);
    if (!this.full) for (const [a, n] of chunks(28)) if (!p || differs(v.r, p.r, a, a + n)) list.push([RGB, 13, a, n, ...v.r.slice(a, a + n)]);
    this.last = (await this.many(list)) ? v : null;
    return this.last !== null;
  }
  direct(d) { const c = []; for (let i = 0; i < N; i++) c.push(PWM[d[i * 3 + 1]], PWM[d[i * 3]], PWM[d[i * 3 + 2]]); return { c }; }
  // 公式ファーム: 色合いと鮮やかさだけ。暗いキーは消す
  tinted(d) {
    const c = [], r = [];
    for (let i = 0; i < N; i++) {
      const [R, G, B] = [0, 1, 2].map((k) => (d[i * 3 + k] / 255) ** 2.2), x = Math.max(R, G, B), m = x - Math.min(R, G, B);
      const h = m ? (x === R ? ((G - B) / m + 6) % 6 : x === G ? (B - R) / m + 2 : (R - G) / m + 4) : 0;
      c.push(Math.floor(h / 6 * 255) & 0xfc, Math.round(x ? m / x * 255 : 0) & 0xf8, 255); r.push(Math.max(...d.slice(i * 3, i * 3 + 3)) < 40 ? 1 : 0);
    }
    return { c, r };
  }
  async stop() {
    const s = this.state; if (!s) return; this.state = null; this.last = null;
    await this.setEffect(0, s.effects[0]); await this.setEffect(1, s.effects[1]);
    for (const [a, n] of chunks(28)) await this.ask([RGB, 13, a, n, ...s.regions.slice(a, a + n)]);
    await this.ask([7, 3, 2, s.mode], 3); await this.ask([RGB, 4, s.ind[0] & 0x7f, s.ind[1], 0, 255]);
    for (const [a, n] of chunks(9)) await this.ask([RGB, 10, a, n, ...s.colors.slice(a * 3, (a + n) * 3)]);
    await this.ask([RGB, 8, s.type]);
  }
}
