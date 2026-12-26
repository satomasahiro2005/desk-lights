import { J9, FILTER } from './j9.js';
let j9 = null, port = null, tab = null, next = null, error = '', chain = Promise.resolve(), pumping = false;
const queue = (f) => (chain = chain.then(f, f));                 // 開始と終了が重ならないように1つずつ
const device = async () => (await navigator.hid.getDevices()).find((d) => d.vendorId === FILTER.vendorId && d.productId === FILTER.productId && d.collections.some((c) => c.usagePage === FILTER.usagePage));

async function pump() {
  if (pumping) return; pumping = true;
  try { while (j9 && next) { const f = next; next = null; if (!(await j9.show(f)) && !next) next = f; } } catch (e) { fail(e.message); }
  pumping = false;
}
function fail(m) { error = m; next = null; const p = port; port = null; p?.disconnect(); queue(end); }
async function end() {
  next = null; tab = null; while (pumping) await new Promise((r) => setTimeout(r, 10));
  const k = j9; j9 = null; if (!k) return;
  try { await k.stop(); await chrome.storage.local.remove('saved'); await k.close(); } catch { /* 抜かれた。挿し直せば元の光り方に戻る */ if (!(await device())) await chrome.storage.local.remove('saved'); }
}
async function begin(p) {
  const d = await device(); if (!d) throw new Error('J9を接続してください');
  const k = new J9(d); await k.open();
  const { saved } = await chrome.storage.local.get('saved');      // 残っていれば前回は途中で切れている
  await chrome.storage.local.set({ saved: await k.start(saved) });
  if (port !== p) { j9 = k; return end(); }
  j9 = k; pump();
}
chrome.runtime.onConnect.addListener((p) => {
  if (p.name !== 'frames') return;
  const old = port; port = p; tab = p.sender.tab?.id ?? null; error = ''; const mine = tab; old?.disconnect();
  queue(async () => { await end(); if (port !== p) return; tab = mine; try { await begin(p); } catch (e) { error = e.message; if (port === p) port = null; p.disconnect(); tab = null; } });
  p.onMessage.addListener((m) => { if (port !== p) return; if (m.error) return fail(m.error); next = m; pump(); });
  p.onDisconnect.addListener(() => { if (port === p) { port = null; queue(end); } });
});
navigator.hid?.addEventListener('disconnect', (e) => { if (j9 && e.device === j9.dev) { j9 = null; chrome.storage.local.remove('saved'); fail('J9が外れました'); } });
chrome.runtime.onMessage.addListener((m, _, reply) => {
  (async () => {
    if (m.cmd === 'stop') { const p = port; port = null; p?.disconnect(); await queue(end); }
    return { ready: !!(await device()), tab, error };
  })().then(reply);
  return true;
});
