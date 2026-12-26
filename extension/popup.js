import { FILTER } from './j9.js';
const $ = (q) => document.querySelector(q); let set = { mode: 'mid', crop: 80 }, st = {};
const draw = () => { $(`[value=${set.mode}]`).checked = true; $('output').textContent = `範囲${set.crop}%`; $('#go').textContent = !st.ready ? 'J9を接続' : st.tab !== null ? '止める' : 'このタブを映す'; $('#err').textContent = st.error || ''; };
const save = () => { draw(); chrome.storage.local.set({ set }); };
const ask = async (cmd) => { st = await chrome.runtime.sendMessage({ cmd }); draw(); };
$('#go').onclick = async () => {
  try {
    if (!st.ready) await navigator.hid.requestDevice({ filters: [FILTER] });
    else if (st.tab !== null) return ask('stop');
    else { const [t] = await chrome.tabs.query({ active: true, currentWindow: true }); await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['sampler.js'] }); await new Promise((r) => setTimeout(r, 600)); }
    await ask('status');
  } catch (e) { st.error = /Cannot access|cannot be scripted/.test(e.message) ? 'このページでは使えません' : e.message; draw(); }
};
document.querySelectorAll('[name=mode]').forEach((r) => (r.onchange = () => { set.mode = r.value; save(); }));
$('#dn').onclick = () => { set.crop = Math.max(20, set.crop - 5); save(); }; $('#up').onclick = () => { set.crop = Math.min(100, set.crop + 5); save(); };
set = (await chrome.storage.local.get('set')).set || set; await ask('status');
