import { J9, FILTER } from './j9.js';
let j9 = null, port = null, tab = null, next = null, error = '', chain = Promise.resolve(), pumping = false, held = 0, cur = null, gave = false;
const queue = (f) => (chain = chain.then(f, f));                 // 開始と終了が重ならないように1つずつ
const device = async () => (await navigator.hid.getDevices()).find((d) => d.vendorId === FILTER.vendorId && d.productId === FILTER.productId && d.collections.some((c) => c.usagePage === FILTER.usagePage));

async function pump() {
  if (pumping) return; pumping = true;
  try { if (j9 && Date.now() - held > 700) { held = Date.now(); if (await j9.hold()) next ??= cur; } if (gave && j9 && !j9.shared) { gave = false; next ??= cur; }
    // 同時に送るとちらつくので、mpv側が出している間は譲る
    while (j9 && next) { const f = cur = next; next = null; if (j9.shared) { gave = true; break; } if (await j9.show(f)) port?.postMessage(1); else next ??= f; } } catch (e) { fail(e.message); }
  pumping = false;
}
// YouTubeのボタンに今の状態を伝える
const tell = (id, on, why = '') => id !== null && chrome.tabs.sendMessage(id, { j9: on, error: why }).catch(() => {});
// 入にしたことを覚えておき、ページを読み直しても続ける
const want = (on) => chrome.storage.session.set({ want: on });
const start = (id) => chrome.scripting.executeScript({ target: { tabId: id }, files: ['tone.js', 'sampler.js'] });
// 機器を選ぶ画面は、ポップアップや小窓から出すとすぐ閉じるので、普通のタブで出す
const connect = async (id) => { const t = await chrome.tabs.get(id); await chrome.tabs.create({ url: `connect.html?tab=${id}`, index: t.index + 1, openerTabId: id }); };
function fail(m) { error = m; next = null; tell(tab, false, m); const p = port; port = null; p?.disconnect(); queue(end); }
async function end() {
  next = cur = null; tell(tab, false); tab = null; while (pumping) await new Promise((r) => setTimeout(r, 10));
  const k = j9; j9 = null; if (!k) return;
  try { await k.stop(); await chrome.storage.local.remove('saved'); await k.close(); } catch { /* 抜かれた。挿し直せば元の光り方に戻る */ if (!(await device())) await chrome.storage.local.remove('saved'); }
}
async function begin(p) {
  const d = await device(); if (!d) throw new Error('J9を接続してください');
  const k = new J9(d); await k.open();
  const { saved } = await chrome.storage.local.get('saved');      // 残っていれば前回は途中で切れている
  await chrome.storage.local.set({ saved: await k.start(saved) });
  if (port !== p) { j9 = k; return end(); }
  j9 = k; tell(tab, true); pump();
}
setInterval(() => { if (j9) pump(); }, 1000);          // 動画が止まっていて何も届かない間も見張る
chrome.runtime.onConnect.addListener((p) => {
  if (p.name !== 'frames') return;
  const old = port; port = p; tab = p.sender.tab?.id ?? null; error = ''; const mine = tab; old?.disconnect();
  queue(async () => { await end(); if (port !== p) return; tab = mine; try { await begin(p); } catch (e) { error = e.message; tell(mine, false, error); if (port === p) port = null; p.disconnect(); tab = null; } });
  p.onMessage.addListener((m) => { if (port !== p) return; if (m.error) return fail(m.error); next = m; pump(); });
  p.onDisconnect.addListener(() => { if (port === p) { port = null; queue(end); } });
});
navigator.hid?.addEventListener('disconnect', (e) => { if (j9 && e.device === j9.dev) { j9 = null; chrome.storage.local.remove('saved'); fail('J9が外れました'); } });
chrome.runtime.onMessage.addListener((m, from, reply) => {
  (async () => {
    if (m.cmd === 'stop') { await want(false); const p = port; port = null; p?.disconnect(); await queue(end); }
    if (m.cmd === 'toggle') { const id = from.tab.id; if (tab === id) { await want(false); const p = port; port = null; p?.disconnect(); await queue(end); } else if (await device()) { await want(true); await start(id); } else await connect(id); }
    if (m.cmd === 'connect') await connect(m.tab);
    if (m.cmd === 'hello' && (await chrome.storage.session.get('want')).want && (tab === null || tab === from.tab.id) && await device()) await start(from.tab.id);
    if (m.cmd === 'start') { error = ''; await want(true); await start(m.tab); await chrome.tabs.update(m.tab, { active: true }); }
    return { ready: !!(await device()), tab, error };
  })().then(reply, (e) => reply({ ready: false, tab, error: /Cannot access|cannot be scripted/.test(e.message) ? 'このページでは使えません' : e.message }));
  return true;
});
