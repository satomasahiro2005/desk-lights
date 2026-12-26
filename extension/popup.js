const $ = (q) => document.querySelector(q); let set = { mode: 'mid', crop: 80, boost: 100, sway: 'slow', px: 3 }, st = {}; const PX = [1, 2, 3, 4, 6, 8, 12, 16, 24];
const draw = () => { $(`[value=${set.mode}]`).checked = $(`[value=${set.sway}]`).checked = true; $('#px').textContent = `揺れ幅${set.px}px`; $('#crop').textContent = `範囲${set.crop}%`; $('#boost').textContent = `強調${set.boost}%`; $('#go').textContent = !st.ready ? 'J9を接続' : st.tab !== null ? '止める' : 'このタブを映す'; $('#err').textContent = st.error || ''; };
const save = () => { draw(); chrome.storage.local.set({ set }); };
const ask = async (cmd) => { st = await chrome.runtime.sendMessage({ cmd }); draw(); };
$('#go').onclick = async () => {
  if (st.tab !== null) return ask('stop');
  const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
  st = await chrome.runtime.sendMessage({ cmd: st.ready ? 'start' : 'connect', tab: t.id });
  if (st.error) return draw(); window.close();
};
document.querySelectorAll('[name=mode]').forEach((r) => (r.onchange = () => { set.mode = r.value; save(); }));
document.querySelectorAll('[name=sway]').forEach((r) => (r.onchange = () => { set.sway = r.value; save(); }));
$('#nar').onclick = () => { set.px = PX.findLast((v) => v < set.px) ?? PX[0]; save(); }; $('#wid').onclick = () => { set.px = PX.find((v) => v > set.px) ?? PX.at(-1); save(); };
$('#dn').onclick = () => { set.crop = Math.max(20, set.crop - 5); save(); }; $('#up').onclick = () => { set.crop = Math.min(100, set.crop + 5); save(); };
$('#less').onclick = () => { set.boost = Math.max(0, set.boost - 25); save(); }; $('#more').onclick = () => { set.boost = Math.min(100, set.boost + 25); save(); };
set = { ...set, ...(await chrome.storage.local.get('set')).set }; await ask('status');
