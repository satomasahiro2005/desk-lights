// キーに出す前の明暗と色の調整。画面ごとに明るさの幅を測り、キーの出せる幅いっぱいに広げる。
// 白っぽい映像は明るい所を残したまま暗い側へ広がり、薄い色は濃くなる
(() => {
  const N = 84, at = (a, p) => a[Math.min(N - 1, Math.round((N - 1) * p))];
  // OKLab: 見た目の明るさと色を分けて扱う
  const lab = (r, g, b) => {
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const rgb = (L, a, b) => {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  };
  const inside = (c) => c.every((v) => v >= -0.0005 && v <= 1.0005);
  // lin: 84キー × RGB(直線の明るさ 0〜1)。boost: 0=そのまま 1=いっぱい。st: 前のコマまでの幅(ちらつき防止)
  const tone = (lin, st, boost, now) => {
    const p = []; for (let i = 0; i < N; i++) p.push(lab(lin[i * 3], lin[i * 3 + 1], lin[i * 3 + 2]));
    const Ls = p.map((v) => v[0]).sort((x, y) => x - y), Cs = p.map((v) => Math.hypot(v[1], v[2])).sort((x, y) => x - y), cur = [at(Ls, 0.06), at(Ls, 0.94), at(Cs, 0.85)];
    if (!st.v) st.v = cur.slice(); else { const cut = Math.abs(cur[0] - st.v[0]) + Math.abs(cur[1] - st.v[1]) > 0.3, k = 1 - Math.exp(-Math.min(200, now - st.t) / (cut ? 60 : 400)); st.v = st.v.map((v, i) => v + (cur[i] - v) * k); }
    st.t = now; const [lo, hi, ch] = st.v, mix = (x) => 1 + boost * (x - 1);
    const gain = mix(Math.min(4, Math.max(1, 0.75 / Math.max(hi - lo, 0.001)))), top = hi + boost * (Math.max(hi, Math.min(1, hi * 1.3)) - hi), color = mix(Math.min(3.5, Math.max(1, 0.17 / Math.max(ch, 0.03))));
    // 明るい映像では一番暗い所も消さずに色を残す。もともと暗い映像では残さない
    const floor = boost * 0.24 * Math.min(1, Math.max(0, (lo - 0.15) / 0.45)), knee = floor + 0.22;
    const out = [];
    for (const [L0, a0, b0] of p) {
      let L = top - (hi - L0) * gain; if (floor > 0 && L < knee) L = floor + 0.22 * Math.exp((L - knee) / 0.22); L = Math.min(1, Math.max(0, L));
      // 濃い色は、白くなるまで明るくしない
      if (L > L0 && !inside(rgb(L, a0, b0))) { let x = L0, y = L; for (let i = 0; i < 8; i++) { const m = (x + y) / 2; if (inside(rgb(m, a0, b0))) x = m; else y = m; } L = x; }
      let a = a0 * color, b = b0 * color, c = rgb(L, a, b);
      if (!inside(c)) { let x = 0, y = 1; for (let i = 0; i < 8; i++) { const m = (x + y) / 2; if (inside(rgb(L, a * m, b * m))) x = m; else y = m; } c = rgb(L, a * x, b * x); }
      for (const v of c) out.push(Math.round(255 * Math.min(1, Math.max(0, v)) ** (1 / 2.2)));
    }
    return out;
  };
  globalThis.j9tone = tone;
})();
