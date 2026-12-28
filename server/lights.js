// Runs lights.exe (lights/) on one thing after another: the window of a player, or the
// cover of what Spotify is playing. It puts the lights back when its input closes, so it also does when this
// process goes away. The next one starts only after that: it would take the last
// one's colours for the keyboard's own.
import { spawn, execFile } from "node:child_process";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const EXE = fileURLToPath(new URL("lights.exe", import.meta.url));

// A clip as lights.exe takes it (lights/src/music.rs): so many pictures of this size,
// four bytes to a pixel: red, green, blue and one that is not used.
export function clip(w, h, fps, data) {
  const n = Math.floor(data.length / (w * h * 4));
  if (!n) return null;
  const head = Buffer.alloc(16);
  [w, h, n, Math.round(fps * 1000)].forEach((v, i) => head.writeUInt32LE(v, i * 4));
  return Buffer.concat([head, data.subarray(0, n * w * h * 4)]);
}

// The tempo of a song as lights.exe takes it: between so many beats a minute, or
// wherever it likes.
export function pace(range) {
  const ok = Array.isArray(range) && range.length === 2 && range.every((v) => v >= 40 && v <= 240) && range[0] < range[1];
  const word = Buffer.alloc(16);
  if (ok) range.forEach((v, i) => word.writeUInt32LE(Math.round(v * 1000), 4 + i * 4));
  return word;
}

// How bright, 0 to 100, and what of them, as lights.exe takes it (lights/src/look.rs).
export function look({ level, keys, strip, beat }) {
  const word = Buffer.alloc(16);
  [0, level, (keys ? 1 : 0) + (strip ? 2 : 0) + (beat ? 4 : 0), 1].forEach((v, i) => word.writeUInt32LE(v, i * 4));
  return word;
}

// The beats of a song that plays on another device: when it began by this clock, and when
// each beat falls after that, in milliseconds. null when it plays here.
export function score(s, now = Date.now()) {
  const beats = s && Array.isArray(s.beats) ? s.beats.filter((v) => v >= 0 && v < 36e5).slice(0, 20000) : [];
  const word = Buffer.alloc(16 + beats.length * 4);
  if (!s || !Number.isFinite(s.start)) { word.writeUInt32LE(3, 12); return word.subarray(0, 16); }
  [0, beats.length, Math.min(36e6, Math.max(0, Math.round(now - s.start))), 2, ...beats.map(Math.round)].forEach((v, i) => word.writeUInt32LE(v, i * 4));
  return word;
}

// The film of a song. It is seven seconds or so, upright.
export function film(ffmpeg, url) {
  return new Promise((resolve, reject) => {
    execFile(ffmpeg, ["-v", "error", "-i", url, "-t", "12", "-an", "-vf", "fps=30,scale=72:128:flags=area", "-pix_fmt", "rgba", "-f", "rawvideo", "-"],
      { windowsHide: true, timeout: 20000, maxBuffer: 32e6, encoding: "buffer" }, (e, out) => (e ? reject(e) : resolve(clip(72, 128, 30, out))));
  });
}

export class Lights {
  // opts: { log, exe, before } - before: what comes ahead of the arguments, for the tests
  constructor({ log, exe = EXE, before = [] }) {
    Object.assign(this, { log, exe, before, source: "", title: "", child: null, leaving: false, picture: null, tempo: null, style: null, elsewhere: null });
  }

  get here() { return fs.existsSync(this.exe); }

  // "window" and its title, "music", or "" for neither
  want(source, title = "") {
    if (!this.here || (source === this.source && title === this.title)) return;
    [this.source, this.title] = [source, title];
    if (this.child) this.leave(); else this.start();
  }

  // How they are to look from now on, whatever they show.
  wear(style) {
    this.style = look(style);
    if (this.child && !this.leaving) this.child.stdin.write(this.style);
  }

  leave() {
    if (this.leaving) return;
    this.leaving = true;
    const k = this.child;
    k.stdin.end();
    setTimeout(() => { if (this.child === k) k.kill(); }, 8000).unref();
  }

  start() {
    if (!this.source) return;
    const music = this.source === "music";
    const k = this.child = spawn(this.exe, [...this.before, ...(music ? ["-", "music"] : [this.title])], {
      windowsHide: true, stdio: ["pipe", "ignore", "pipe"],
      env: this.style ? { ...process.env, LIGHTS_LOOK: this.style.readUInt32LE(4) + " " + this.style.readUInt32LE(8) } : process.env,
    });
    const gone = () => {
      if (this.child !== k) return;
      this.child = null;
      const next = this.leaving;
      this.leaving = false;
      if (next) this.start();
    };
    k.stdin.on("error", () => {});
    k.stderr.on("data", (d) => this.log("LIGHTS", String(d).trim()));
    k.on("error", (e) => { this.log("LIGHTS-FAIL", String(e)); gone(); });
    k.on("exit", gone);
    if (music) for (const w of [this.tempo, this.elsewhere && score(this.elsewhere), this.picture]) if (w) k.stdin.write(w);
  }

  show(picture) {
    this.picture = picture;
    if (this.source !== "music") return;
    if (!this.child) this.start();   // it had nothing to light up the last time
    else if (!this.leaving) this.child.stdin.write(picture);
  }

  // Spotify is new here, so the last song says nothing about this one.
  forget() { this.picture = this.tempo = this.elsewhere = null; }

  play(there) {
    this.elsewhere = there;
    if (this.source === "music" && this.child && !this.leaving) this.child.stdin.write(score(there));
  }

  beat(range) {
    this.tempo = pace(range);
    if (this.source === "music" && this.child && !this.leaving) this.child.stdin.write(this.tempo);
  }
}
