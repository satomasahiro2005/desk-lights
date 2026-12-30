// Decides what the lights show: the window of a video player, or what Spotify is
// playing. Each of them tells it what it is doing; lights.exe does the rest.
//
//   node server/server.js [how the last one ended]
//
// Stays up, on this machine only; a second copy finds the port taken and leaves. What
// install.ps1 sets up starts it again when it ends with anything but 0, and says with what.
//
//   POST /video    { window, paused, on } from a player, on every change and every few
//                  seconds: the title of its window, "" once that is closed.
//   GET  /spotify  held open by spicetify/lights.js for as long as Spotify is there
//   POST /spotify  { playing, cover, film, tempo, score, on, now }, whichever of them has changed
//   GET  /control  what there is to see on a remote: how the lights look, and the song
//   POST /control  { look: { level, white, keys, strip, bar, beat } }, whichever of them is to change, or
//                  { spotify: { do: "toggle" | "next" | "previous" } | { volume } | { lights } }
//   GET  /view     a page that draws the lights as they are now (view.html), from /view/live
//
// /control is for a server elsewhere that has a page of its own, through something like
//   tailscale serve --bg --tcp 8778 tcp://127.0.0.1:8778
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Lights, clip, film } from "./lights.js";

const PORT = 8778;
const PAGE = fileURLToPath(new URL("view.html", import.meta.url));
const SPOTIFY = "https://xpui.app.spotify.com";

const LOOK = { level: 100, white: 100, keys: true, strip: true, bar: true, beat: true };

// Only what may be in it, over what there was.
export function dressed(was, b) {
  const to = { ...was };
  for (const k of ["keys", "strip", "bar", "beat"]) if (typeof b[k] === "boolean") to[k] = b[k];
  for (const [k, least] of [["level", 1], ["white", 0]]) if (Number.isFinite(b[k])) to[k] = Math.min(100, Math.max(least, Math.round(b[k])));
  return to;
}

// look: how the lights looked the last time. keep: told when that changes.
// silent: a player that says nothing for so many milliseconds is gone.
export function serve({ lights, log, ffmpeg = "", silent = 15000, look = {}, keep = () => {} }) {
  const video = { window: "", paused: false, on: true, heard: 0 };
  // Between two songs, or while skipping, it may stop for a moment.
  const spotify = { line: null, playing: false, stopped: 0, song: 0, on: true, now: null };
  look = dressed(LOOK, look);
  lights.wear(look);

  function light() {
    const now = Date.now();
    if (!look.keys && !look.strip && !look.bar) return lights.want("");
    const music = spotify.line && spotify.on && (spotify.playing || now - spotify.stopped < 1500);
    const seen = video.window && video.on && now - video.heard < silent;
    if (seen && !(music && video.paused)) lights.want("window", video.window); else lights.want(music ? "music" : "");
  }
  const watch = setInterval(light, silent / 3);

  function player(b) {
    video.window = typeof b.window === "string" ? b.window.slice(0, 200) : "";
    video.paused = b.paused === true;
    video.on = b.on !== false;
    video.heard = Date.now();
    light();
  }

  function control(b) {
    if (b.look) {
      look = dressed(look, Object(b.look));
      lights.wear(look);
      keep(look);
      light();
    }
    const to = Object(b.spotify), ask = {};
    if (["toggle", "next", "previous"].includes(to.do)) ask.do = to.do;
    if (Number.isFinite(to.volume)) ask.volume = Math.min(1, Math.max(0, to.volume));
    if (typeof to.lights === "boolean") ask.lights = to.lights;
    if (spotify.line && Object.keys(ask).length) spotify.line.write("event: ask\ndata: " + JSON.stringify(ask) + "\n\n");
  }

  const seen = () => ({
    lights: lights.here, look, shows: lights.source || "",
    spotify: spotify.line ? { playing: spotify.playing, lights: spotify.on, ...spotify.now } : null,
  });

  function song(b) {
    if (typeof b.on === "boolean") spotify.on = b.on;
    if (b.now && typeof b.now === "object") {
      const { title, artist, art, volume, device } = b.now, line = (v) => String(v || "").slice(0, 300);
      spotify.now = { title: line(title), artist: line(artist), art: /^https:\/\/[\w.-]+\.(scdn\.co|spotifycdn\.com)\//.test(art) ? art : "", volume: Number.isFinite(volume) ? volume : null, device: line(device) };
    }
    if (Object.keys(b).some((k) => k !== "now")) log("SPOTIFY", ...Object.keys(b).map((k) => (["playing", "tempo", "trouble", "on"].includes(k) ? k + "=" + JSON.stringify(b[k]) : k)));
    if (typeof b.cover === "string") {
      spotify.song++;
      const c = clip(128, 128, 0, Buffer.from(b.cover, "base64"));
      if (c) lights.show(c);
    }
    if (b.tempo !== undefined) lights.beat(b.tempo);
    if (b.score !== undefined) lights.play(b.score);
    // An extension cannot open the file in Spotify's page, so it is done here.
    if (ffmpeg && /^https:\/\/canvaz\.scdn\.co\/[\w\/.-]+$/.test(b.film)) {
      const mine = spotify.song;
      film(ffmpeg, b.film).then((c) => { if (c && mine === spotify.song) lights.show(c); }, (e) => log("FILM-FAIL", b.film, String(e.message || e)));
    }
    if (typeof b.playing === "boolean" && b.playing !== spotify.playing) {
      spotify.playing = b.playing;
      if (!b.playing) { spotify.stopped = Date.now(); setTimeout(light, 1600); }
    }
    light();
  }

  // Those who look at /view. One that does not keep up misses some.
  const eyes = new Set();
  const see = (now) => { for (const e of eyes) if (e.writableLength < 65536) e.write(now); };

  const server = http.createServer(async (req, res) => {
    const { origin } = req.headers;
    const here = !origin && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || "");
    // A page on the web always says where it is from when it posts, a player never does.
    if (req.url === "/video" && req.method === "POST" && !origin) {
      player(await body(req));
      return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ lights: lights.here }));
    }
    // Nor does a server. A page that has had its name pointed here still says its name.
    if (req.url === "/control" && here) {
      if (req.method === "POST") control(await body(req));
      else if (req.method !== "GET") return res.writeHead(405).end();
      return res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(seen()));
    }
    if (req.url === "/view" && here && req.method === "GET") return res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(fs.readFileSync(PAGE));
    if (req.url === "/view/live" && here && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/octet-stream", "cache-control": "no-store" });
      res.flushHeaders(); // there may be nothing to say for a while
      eyes.add(res);
      lights.watch(see);
      return res.on("close", () => { if (eyes.delete(res) && !eyes.size) lights.watch(null); });
    }
    if (req.url !== "/spotify" || origin !== SPOTIFY) return res.writeHead(403).end();
    res.setHeader("access-control-allow-origin", SPOTIFY);
    if (req.method === "POST") { song(await body(req)); return res.writeHead(204).end(); }
    if (req.method !== "GET") return res.writeHead(405).end();
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
    res.write(": \n\n");
    const beat = setInterval(() => res.write(": \n\n"), 25000);
    spotify.line = res;
    lights.forget();
    res.on("close", () => {
      clearInterval(beat);
      if (spotify.line === res) { spotify.line = spotify.now = null; spotify.playing = false; light(); }
    });
  });
  server.on("close", () => clearInterval(watch));
  return server;
}

function body(req) {
  return new Promise((resolve) => {
    let b = "";
    req.setEncoding("utf8");
    req.on("data", (d) => { b += d; if (b.length > 262144) req.destroy(); });
    req.on("end", () => { try { resolve(Object(JSON.parse(b))); } catch (e) { resolve({}); } });
    req.on("close", () => resolve({}));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const E = process.env;
  const data = path.join(E.LOCALAPPDATA, "desk-lights"), at = path.join(data, "server.log");
  fs.mkdirSync(data, { recursive: true });
  try { if (fs.statSync(at).size > 2e6) fs.renameSync(at, at + ".old"); } catch (e) {}
  const log = (...parts) => { try { fs.appendFileSync(at, new Date().toISOString() + " " + parts.join(" ") + "\n"); } catch (e) {} };
  process.on("unhandledRejection", (e) => log("UNHANDLED", String((e && e.stack) || e)));
  process.on("uncaughtException", (e) => { log("UNCAUGHT", String((e && e.stack) || e)); process.exit(1); });
  const ffmpeg = [path.join(E.LOCALAPPDATA, "Microsoft", "WinGet", "Links"), ...(E.PATH || "").split(path.delimiter)]
    .map((d) => path.join(d.replace(/"/g, ""), "ffmpeg.exe")).find((f) => fs.existsSync(f));
  const kept = path.join(data, "look.json");
  let look = {};
  try { look = Object(JSON.parse(fs.readFileSync(kept, "utf8"))); } catch (e) { /* as they come */ }
  const keep = (v) => { try { fs.writeFileSync(kept, JSON.stringify(v)); } catch (e) { log("KEEP-FAIL", String(e)); } };
  const server = serve({ lights: new Lights({ log }), log, ffmpeg, look, keep });
  server.on("error", (e) => { if (e.code !== "EADDRINUSE") log("SERVER-ERROR", String(e)); process.exit(e.code === "EADDRINUSE" ? 0 : 1); });
  server.listen(PORT, "127.0.0.1", () => log("LISTEN", PORT, "pid=" + process.pid, ...(process.argv[2] ? ["after exit", process.argv[2]] : [])));
}
