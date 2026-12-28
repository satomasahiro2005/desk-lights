// The cover of what is playing, or the short film some songs have, on the keyboard
// and the strip of lights, in time with the music. A Spicetify extension: it tells
// the server (server/server.js), which lights them.
(async function lights() {
  // Spicetify puts another Player and another GraphQL in place of the first ones while it
  // starts, and those never hear of a song. So nothing of it is kept here but what is
  // Spotify's own: the player behind them, which is there first.
  const now = (there) => { try { return there(); } catch (e) { return null; } };
  const until = async (there) => { for (let v; ;) { v = now(there); if (v) return v; await new Promise((r) => setTimeout(r, 200)); } };
  const player = await until(() => Spicetify.LocalStorage && Spicetify.Platform.PlayerAPI._state && Spicetify.Platform.PlayerAPI);
  const { LocalStorage } = Spicetify;
  const AT = "http://127.0.0.1:8778/spotify";
  const SIDE = 128;
  let on = LocalStorage.get("lights:on") !== "no";
  let line = null, turn = 0;
  let beats = { uri: "", at: [] };
  let said = {};                 // what the server has been told: the song, and whether it plays

  const say = (what) => fetch(AT, { method: "POST", mode: "no-cors", body: JSON.stringify(what) }).catch(() => {});

  // The pixels of the cover, or white where there is none.
  async function cover(item) {
    const m = (item && item.metadata) || {};
    const at = String(m.image_xlarge_url || m.image_large_url || m.image_url || "").replace(/^spotify:image:/, "https://i.scdn.co/image/");
    const c = new OffscreenCanvas(SIDE, SIDE), x = c.getContext("2d");
    x.fillStyle = "#fff";
    x.fillRect(0, 0, SIDE, SIDE);
    x.imageSmoothingQuality = "high";
    if (/^https:/.test(at)) {
      try {
        const im = new Image();
        im.crossOrigin = "anonymous";
        await new Promise((yes, no) => { im.onload = yes; im.onerror = no; setTimeout(no, 8000); im.src = at; });
        x.drawImage(im, 0, 0, SIDE, SIDE);
      } catch (e) { /* white */ }
    }
    const d = x.getImageData(0, 0, SIDE, SIDE).data;
    let s = "";
    for (let i = 0; i < d.length; i += 8192) s += String.fromCharCode(...d.subarray(i, i + 8192));
    return btoa(s);
  }

  async function film(item) {
    if (!/^spotify:track:/.test((item && item.uri) || "")) return "";
    try {
      const { GraphQL } = Spicetify;
      const r = await GraphQL.Request(GraphQL.Definitions.canvas, { uri: item.uri, trackUri: item.uri });
      return (r.data.trackUnion.canvas || {}).url || "";
    } catch (e) { return ""; }
  }

  // Between how many beats a minute the song is, by Spotify's own analysis of it, or
  // null, and when each beat falls, in milliseconds. A slow one is counted double.
  async function tempo(item) {
    beats = { uri: item && item.uri, at: [] };
    if (!/^spotify:track:/.test((item && item.uri) || "") || !Spicetify.getAudioData) return null;
    try {
      const a = await Promise.race([Spicetify.getAudioData(item.uri), new Promise((_, no) => setTimeout(no, 8000))]);
      const all = a.beats.map((b) => 60 / b.duration).filter((v) => v > 20 && v < 400).sort((x, y) => x - y);
      if (all.length < 16) return null;
      const at = (k) => all[Math.floor(k * (all.length - 1))];
      let by = 1;
      while (at(0.5) * by < 80) by *= 2;
      while (at(0.5) * by > 240) by /= 2;
      if (player._state.item && player._state.item.uri === item.uri) {
        const all = a.beats.flatMap((b) => Array.from({ length: Math.max(1, by) }, (_, i) => Math.round(1000 * (b.start + b.duration * i / Math.max(1, by)))));
        beats.at = by < 1 ? all.filter((_, i) => i % (1 / by) === 0) : all;
      }
      const [low, high] = [at(0.05) * by * 0.94, at(0.95) * by * 1.06].map((v) => Math.min(240, Math.max(40, v)));
      return high < low * 1.8 ? [low, high] : null;
    } catch (e) { return null; }
  }

  const playing = () => player._state.isPaused === false;
  // The device it plays on, when that is not this computer: then there is nothing to hear.
  const away = () => { const d = now(() => Spicetify.Platform.ConnectAPI.getState().activeDevice); return d && d.isLocal === false ? d : null; };

  // The cover at once, the film when there turns out to be one.
  async function song(item) {
    const mine = ++turn, gone = () => mine !== turn;
    // These two are Spicetify's, and not there yet when Spotify has only just started.
    const [counts, films] = [() => Spicetify.Player.origin && Spicetify.getAudioData, () => Spicetify.GraphQL.Definitions.canvas && Spicetify.GraphQL.Request];
    if (!now(counts)) say({ tempo: null });
    until(() => gone() || now(counts)).then(() => (gone() ? null : tempo(item))).then((r) => { if (!gone()) say({ tempo: r }); });
    const later = until(() => gone() || now(films)).then(() => (gone() ? "" : film(item)));
    const c = await cover(item);
    if (gone()) return;
    await say({ playing: playing(), cover: c });
    const url = await later;
    if (url && !gone()) say({ film: url });
  }

  // What a remote shows of it.
  function shown(item) {
    const m = (item && item.metadata) || {}, api = Spicetify.Platform.PlaybackAPI;
    const volume = now(() => api._volume);
    return {
      title: (item && item.name) || m.title || "", artist: ((item && item.artists) || []).map((a) => a.name).join(", ") || m.artist_name || "",
      art: String(m.image_url || "").replace(/^spotify:image:/, "https://i.scdn.co/image/"), volume: typeof volume === "number" ? volume : null, device: (away() || {}).name || "",
    };
  }

  // Also looks for itself, in case it is not told.
  function look() {
    if (!line || line.readyState !== EventSource.OPEN) return;
    const { item } = player._state, plays = playing();
    const about = shown(item), text = JSON.stringify(about);
    if (text !== said.about) { said.about = text; say({ now: about }); }
    if (on !== said.on) { said.on = on; say({ on }); }
    const s = player._state, there = !!away(), start = s.timestamp - s.positionAsOfTimestamp;
    const has = beats.uri === (item && item.uri) ? beats.at.length : 0;
    if (there ? !said.there || Math.abs(start - said.start) > 80 || has !== said.has : said.there) {
      Object.assign(said, { there, start, has });
      say({ score: there ? { start, beats: has ? beats.at : [] } : null });
    }
    if (item && item.uri && item.uri !== said.uri) {
      Object.assign(said, { uri: item.uri, playing: plays });
      song(item).catch((e) => say({ trouble: String((e && e.stack) || e) }));
    } else if (plays !== said.playing) {
      said.playing = plays;
      say({ playing: plays });
    }
  }

  let button = null;
  function light(to) {
    on = to;
    LocalStorage.set("lights:on", on ? "yes" : "no");
    if (button) button.active = on;
    look();
  }

  // Somebody at a remote.
  async function asked({ do: what, volume, lights }) {
    if (typeof lights === "boolean") light(lights);
    if (typeof volume === "number") await Spicetify.Platform.PlaybackAPI.setVolume(volume);
    if (what === "next") await player.skipToNext();
    if (what === "previous") await player.skipToPrevious();
    if (what === "toggle") await (playing() ? player.pause() : player.resume());
    look();
  }

  // For as long as this is open the server knows that Spotify is there.
  function open() {
    if (line) return;
    const l = line = new EventSource(AT);
    l.onopen = () => { said = {}; look(); };
    l.addEventListener("ask", (e) => { asked(JSON.parse(e.data)).catch((x) => say({ trouble: String((x && x.stack) || x) })); });
    l.onerror = () => {
      if (l.readyState !== EventSource.CLOSED || line !== l) return; // it tries again by itself
      line = null;
      setTimeout(open, 10000);
    };
  }

  if (player._events && player._events.addListener) player._events.addListener("update", look);
  setInterval(look, 1000);
  open();

  // The bar it goes into comes later, and only once Spotify is to be seen.
  await until(() => Spicetify.Playbar.Button && document.querySelector(".main-nowPlayingBar-container, [data-testid=now-playing-bar]"));
  const ja = String(Spicetify.Locale && Spicetify.Locale.getLocale && Spicetify.Locale.getLocale()).startsWith("ja");
  const icon = '<svg role="img" height="16" width="16" viewBox="0 0 16 16" fill="currentColor"><path d="M8 1a5 5 0 0 0-3 9v1.75c0 .4.35.75.75.75h4.5c.4 0 .75-.35.75-.75V10a5 5 0 0 0-3-9zm0 1.5a3.5 3.5 0 0 1 1.8 6.5l-.3.2V11h-3V9.2l-.3-.2A3.5 3.5 0 0 1 8 2.5zM6 13.5h4V14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1z"/></svg>';
  const name = ja ? "ライト" : "Lights";
  button = new Spicetify.Playbar.Button(name, icon, () => light(!on), false, on);
  button.element.setAttribute("aria-label", name);

})();
