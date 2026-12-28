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
//   POST /spotify  { playing, cover, film, tempo }, whichever of them has changed
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Lights, clip, film } from "./lights.js";

const PORT = 8778;
const SPOTIFY = "https://xpui.app.spotify.com";

// silent: a player that says nothing for so many milliseconds is gone.
export function serve({ lights, log, ffmpeg = "", silent = 15000 }) {
  const video = { window: "", paused: false, on: true, heard: 0 };
  // Between two songs, or while skipping, it may stop for a moment.
  const spotify = { line: null, playing: false, stopped: 0, song: 0 };

  function light() {
    const now = Date.now();
    const music = spotify.line && (spotify.playing || now - spotify.stopped < 1500);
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

  function song(b) {
    log("SPOTIFY", ...Object.keys(b).map((k) => (["playing", "tempo", "trouble"].includes(k) ? k + "=" + JSON.stringify(b[k]) : k)));
    if (typeof b.cover === "string") {
      spotify.song++;
      const c = clip(128, 128, 0, Buffer.from(b.cover, "base64"));
      if (c) lights.show(c);
    }
    if (b.tempo !== undefined) lights.beat(b.tempo);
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

  const server = http.createServer(async (req, res) => {
    const { origin } = req.headers;
    // A page on the web always says where it is from when it posts, a player never does.
    if (req.url === "/video" && req.method === "POST" && !origin) {
      player(await body(req));
      return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ lights: lights.here }));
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
      if (spotify.line === res) { spotify.line = null; spotify.playing = false; light(); }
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
  const server = serve({ lights: new Lights({ log }), log, ffmpeg });
  server.on("error", (e) => { if (e.code !== "EADDRINUSE") log("SERVER-ERROR", String(e)); process.exit(e.code === "EADDRINUSE" ? 0 : 1); });
  server.listen(PORT, "127.0.0.1", () => log("LISTEN", PORT, "pid=" + process.pid, ...(process.argv[2] ? ["after exit", process.argv[2]] : [])));
}
