// YouTubeのプレーヤーに「J9に映す」ボタンを置く
(() => {
  const NS = 'http://www.w3.org/2000/svg', el = (n, a, ...c) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); e.append(...c); return e; };
  const b = document.createElement('button'); b.className = 'ytp-button j9-button'; b.title = 'J9に映す'; b.setAttribute('aria-label', 'J9に映す'); b.setAttribute('aria-pressed', 'false');
  const svg = el('svg', { viewBox: '0 0 24 24', width: 24, height: 24, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round' }, el('rect', { x: 2.5, y: 6.5, width: 19, height: 11, rx: 1.5 }), el('path', { d: 'M6 10h.01M9 10h.01M12 10h.01M15 10h.01M18 10h.01M8 14h8' }));
  svg.style.cssText = 'position:static;width:24px;height:24px;pointer-events:none'; b.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;vertical-align:top;color:#fff'; b.append(svg);
  const note = document.createElement('div'); note.style.cssText = 'position:absolute;right:16px;bottom:72px;z-index:70;padding:8px 14px;border-radius:8px;background:rgba(0,0,0,.8);color:#fff;font:14px sans-serif;pointer-events:none'; let t;
  const say = (s) => { note.textContent = s; document.querySelector('#movie_player')?.append(note); clearTimeout(t); t = setTimeout(() => note.remove(), 3000); };
  b.addEventListener('click', async (e) => { e.stopPropagation(); try { const r = await chrome.runtime.sendMessage({ cmd: 'toggle' }); if (r?.error) say(r.error); } catch { say('ページを再読み込みしてください'); } });
  chrome.runtime.onMessage.addListener((m) => { if (!('j9' in m)) return; b.setAttribute('aria-pressed', String(m.j9)); svg.style.color = m.j9 ? '#6ea8ff' : '#fff'; b.title = m.j9 ? 'J9に映すのをやめる' : 'J9に映す'; if (m.error) say(m.error); });
  const place = () => { const c = document.querySelector('#movie_player .ytp-right-controls'); if (c && !c.contains(b)) (c.querySelector('.ytp-right-controls-left') || c).prepend(b); };
  place(); setInterval(place, 1000); chrome.runtime.sendMessage({ cmd: 'hello' }).catch(() => {});
})();
