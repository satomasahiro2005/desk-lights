// 動画からキー84個分の色を読む。ページに注入される
(() => {
  window.__j9video?.stop();
  const port = chrome.runtime.connect({ name: 'frames' }), S = 4, W = 64, H = 24, MODES = ['near', 'mid', 'avg'], NAME = { near: 'ニアレスト', mid: '中間', avg: '平均' }, SWAYS = ['off', 'fast', 'slow'], PX = [1, 2, 3, 4, 6, 8, 12, 16, 24], SWAY = { off: '揺らしなし', fast: '速い揺らし', slow: 'ゆっくり揺らし' };
  const one = (n) => Array(n).fill(1), C = { near: [], mid: [], avg: [] };
  [one(16), [...one(13), 2, 1], [1.5, ...one(12), 1.5, 1], [1.75, ...one(11), 2.25, 1], [2.25, ...one(10), 1.75, 1, 1], [1.25, 1.25, 1.25, 6.25, ...one(6)]].forEach((row, y) => {
    let x = 0;
    for (const w of row) {
      const c = (x + w / 2) * S; x += w;
      const box = (h) => { const a = []; for (let yy = y * S + 2 - h; yy < y * S + 2 + h; yy++) for (let xx = Math.max(0, Math.round(c - h)); xx < Math.min(W, Math.round(c + h)); xx++) a.push((yy * W + xx) * 4); return a; };
      C.near.push([((y * S + 2) * W + Math.min(W - 1, Math.floor(c))) * 4]); C.mid.push(box(1)); C.avg.push(box(2));
    }
  });
  // 高画質の動画を直接読むと遅いので、縮小してから読む。平均は直線の明るさで取り、ガンマ2.2に戻して送る
  const small = new OffscreenCanvas(W, H), gs = small.getContext('2d'), g = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true });
  const LIN = Float64Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2);
  let set = { mode: 'mid', crop: 80, boost: 100, sway: 'slow', px: 3 }, range = {}, phase = 0, shown = 0, prev = '', label, timer;
  const video = () => [...document.querySelectorAll('video')].filter((v) => v.videoWidth && v.readyState >= 2).sort((a, b) => (a.paused - b.paused) || b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
  // 読む位置を全部のキーでそろえてずらす。幅は縦1080の動画でのピクセル数。速い: 4か所を順に、ゆっくり: 1.6秒で円を1周
  const shift = () => { if (set.sway === 'fast') return [[-1, -1], [1, 1], [1, -1], [-1, 1]][phase % 4]; if (set.sway === 'slow') { const a = performance.now() / 1600 * 2 * Math.PI; return [Math.cos(a), Math.sin(a)]; } return [0, 0]; };
  const tick = () => {
    const v = video(); if (!v) return;
    try {
      const f = set.crop / 100, w = v.videoWidth, h = v.videoHeight; gs.imageSmoothingEnabled = set.mode !== 'near'; gs.imageSmoothingQuality = 'high';
      const [dx, dy] = shift(), r = set.px * h / 1080, sx = w * (1 - f) / 2 + dx * r, sy = h * (1 - f) / 2 + dy * r;
      gs.drawImage(v, Math.min(w * (1 - f), Math.max(0, sx)), Math.min(h * (1 - f), Math.max(0, sy)), w * f, h * f, 0, 0, W, H); g.drawImage(small, 0, 0);
      const d = g.getImageData(0, 0, W, H).data, lin = [];
      for (const a of C[set.mode]) {
        const s = [0, 0, 0]; for (const p of a) for (let k = 0; k < 3; k++) s[k] += LIN[d[p + k]];
        for (const x of s) lin.push(x / a.length);
      }
      const out = globalThis.j9tone(lin, range, (set.boost ?? 100) / 100, performance.now()), t = out.join(); if (t !== prev || set.sway === 'fast') { prev = t; port.postMessage(out); }
    } catch (e) { stop(); port.postMessage({ error: e.name === 'SecurityError' ? 'このサイトの動画は読み取れません' : String(e.message || e) }); }
  };
  const show = () => {
    const v = video(); if (!v) return; const r = v.getBoundingClientRect();
    if (!label) { label = document.createElement('div'); label.style.cssText = 'position:fixed;z-index:2147483647;padding:10px 18px;font:bold 28px sans-serif;color:#fff;background:rgba(0,0,0,.75);border-radius:8px;pointer-events:none'; }
    label.style.left = Math.max(0, r.left) + 24 + 'px'; label.style.top = Math.max(0, r.top) + 24 + 'px'; label.textContent = `${NAME[set.mode]} ${set.crop}%${set.sway === 'off' ? '' : ` ${SWAY[set.sway]} ${set.px}px`}`;
    (document.fullscreenElement || document.body).append(label); clearTimeout(timer); timer = setTimeout(() => label.remove(), 1500);
  };
  const key = (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.composedPath()[0].closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false])')) return;
    if (e.code === 'KeyQ') set.mode = MODES[(MODES.indexOf(set.mode) + 1) % 3]; else if (e.code === 'KeyW') set.sway = SWAYS[(SWAYS.indexOf(set.sway) + 1) % 3]; else if (e.shiftKey && e.code === 'BracketLeft') set.px = PX.findLast((v) => v < set.px) ?? PX[0]; else if (e.shiftKey && e.code === 'BracketRight') set.px = PX.find((v) => v > set.px) ?? PX.at(-1); else if (e.code === 'BracketLeft') set.crop = Math.max(20, set.crop - 5); else if (e.code === 'BracketRight') set.crop = Math.min(100, set.crop + 5); else return;
    e.preventDefault(); e.stopImmediatePropagation(); show(); chrome.storage.local.set({ set });
  };
  const changed = (c) => { if (c.set?.newValue) set = { ...set, ...c.set.newValue }; };
  // 速い揺らしは、キーボードが1コマ出し終えるたびに次の位置を読む(時計で読むと位置が飛んでムラになる)
  port.onMessage.addListener(() => { const now = performance.now(), wait = Math.max(0, 16 - (now - shown)); shown = now + wait; if (set.sway === 'fast') setTimeout(() => { phase++; tick(); }, wait); });
  const id = setInterval(() => { if (set.sway !== 'fast' || performance.now() - shown > 100) tick(); }, 16);
  const stop = () => { clearInterval(id); removeEventListener('keydown', key, true); chrome.storage?.onChanged.removeListener(changed); label?.remove(); delete window.__j9video; };
  chrome.storage.local.get('set').then((s) => { if (s.set) set = { ...set, ...s.set }; }); chrome.storage.onChanged.addListener(changed); addEventListener('keydown', key, true); port.onDisconnect.addListener(stop);
  window.__j9video = { stop: () => { stop(); port.disconnect(); } };
})();
