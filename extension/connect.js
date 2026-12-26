import { FILTER } from './j9.js';
const say = (t) => (document.querySelector('p').textContent = t), tab = Number(new URLSearchParams(location.search).get('tab'));
document.querySelector('button').onclick = async () => {
  try {
    say(''); if (!(await navigator.hid.requestDevice({ filters: [FILTER] })).length) return;
    const r = await chrome.runtime.sendMessage({ cmd: 'start', tab }); if (r.error) return say(r.error);
    window.close();
  } catch (e) { say(e.message); }
};
