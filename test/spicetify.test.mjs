import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../spicetify/lights.js", import.meta.url), "utf8");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const track = (n) => ({ uri: "spotify:track:" + n, metadata: { image_url: "spotify:image:" + n } });

// The extension in a Spotify that is only what it touches.
async function make(t, state, early) {
  const said = [], timers = [], done = [];
  let update, buttons = 0;
  let line;
  class EventSource {
    static OPEN = 1; static CLOSED = 2;
    addEventListener(k, f) { this.ask = (v) => f({ data: JSON.stringify(v) }); }
    constructor() { line = this; this.readyState = 0; setTimeout(() => this.open(), 5); }
    open() { this.readyState = 1; this.onopen(); }
    close() { this.readyState = 2; }
  }
  const Spicetify = {
    Player: { data: null, origin: {}, isPlaying() { throw new Error("the first one never works"); }, addEventListener() {} },
    Playbar: { Button: class { constructor() { buttons++; } element = { setAttribute() {} }; } }, LocalStorage: { get: () => null, set() {} },
    Platform: { ConnectAPI: { getState: () => ({ activeDevice: state.device || { isLocal: true, name: "PC" } }) }, PlaybackAPI: { _volume: 0.5, async setVolume(v) { this._volume = v; } }, PlayerAPI: { skipToNext: async () => done.push("next"), skipToPrevious: async () => done.push("previous"), pause: async () => { done.push("pause"); state.isPaused = true; }, resume: async () => { done.push("resume"); state.isPaused = false; }, _state: state, _events: { addListener: (k, f) => { update = f; } } } },
    getAudioData: async () => ({ beats: Array(40).fill({ duration: 0.5 }) }),
    GraphQL: { Definitions: { canvas: 1 }, Request: async () => ({ data: { trackUnion: { canvas: null } } }) },
  };
  const whole = { Player: Spicetify.Player, GraphQL: Spicetify.GraphQL };
  if (early) Object.assign(Spicetify, { Player: { ...whole.Player, origin: undefined }, GraphQL: {} });
  const g = { Spicetify, EventSource, console, URL, btoa, setTimeout,
    setInterval: (f, ms) => { timers.push(setInterval(f, ms / 20)); },
    fetch: async (at, q) => { said.push(JSON.parse(q.body)); },
    Image: class { set src(v) { if (!/broken/.test(v)) setTimeout(() => this.onload(), 1); else setTimeout(() => this.onerror(new Error("no picture")), 1); } },
    OffscreenCanvas: class { getContext() { return { fillRect() {}, drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(16) }) }; } } };
  g.window = g;
  g.document = { bar: null, querySelector() { return this.bar; } };
  t.after(() => { timers.forEach(clearInterval); g.document.bar = {}; Object.assign(Spicetify, whole); });
  vm.runInNewContext(code, g);
  await wait(60);
  return { done, ask: (v) => line.ask(v), said, Spicetify, update: () => update(), buttons: () => buttons, show: () => { g.document.bar = {}; }, reopen: () => line.open(), kinds: () => said.map((s) => Object.keys(s).join("+")).filter((k) => k !== "now" && k !== "on") };
}

test("a song that is on from the start is told, before there is a window", async (t) => {
  const s = await make(t, { item: track("a"), isPaused: false });
  assert.deepStrictEqual(s.kinds().sort(), ["playing+cover", "tempo"]);
  assert.strictEqual(s.said.find((x) => x.cover).playing, true);
  assert.strictEqual(s.buttons(), 0);
  s.show();
  await wait(250);
  assert.strictEqual(s.buttons(), 1);
});

test("a change is seen without being told, once", async (t) => {
  const state = { item: track("a"), isPaused: false };
  const s = await make(t, state);
  s.said.length = 0;
  state.item = track("b");
  await wait(200);
  assert.deepStrictEqual(s.kinds().sort(), ["playing+cover", "tempo"]);
  s.said.length = 0;
  state.isPaused = true;
  s.update();
  await wait(100);
  assert.deepStrictEqual(s.said, [{ playing: false }]);
});

test("a server that comes back is told again", async (t) => {
  const s = await make(t, { item: track("a"), isPaused: false });
  s.said.length = 0;
  s.reopen();
  await wait(60);
  assert.deepStrictEqual(s.kinds().sort(), ["playing+cover", "tempo"]);
});

test("the tempo and the film come once Spicetify is ready", async (t) => {
  const s = await make(t, { item: track("a"), isPaused: false }, true);
  assert.deepStrictEqual(s.said.filter((x) => "tempo" in x), [{ tempo: null }]);
  assert.ok(s.kinds().includes("playing+cover"));
  s.said.length = 0;
  s.Spicetify.Player = { origin: {} };
  s.Spicetify.GraphQL = { Definitions: { canvas: 1 }, Request: async () => ({ data: { trackUnion: { canvas: { url: "film" } } } }) };
  await wait(300);
  assert.deepStrictEqual(s.kinds().sort(), ["film", "tempo"]);
  assert.strictEqual(Math.round(s.said.find((x) => x.tempo).tempo[0]), 113);
});

test("without a picture there is still a cover", async (t) => {
  const s = await make(t, { item: track("broken"), isPaused: false });
  assert.ok(s.kinds().includes("playing+cover"));
});

test("a remote is told what is on, and is done what it asks", async (t) => {
  const s = await make(t, { item: { ...track("a"), name: "Song", artists: [{ name: "One" }, { name: "Two" }] }, isPaused: false });
  assert.deepStrictEqual(s.said.filter((x) => x.now), [{ now: { title: "Song", artist: "One, Two", art: "https://i.scdn.co/image/a", volume: 0.5, device: "" } }]);
  assert.deepStrictEqual(s.said.filter((x) => "on" in x), [{ on: true }]);
  s.said.length = 0;
  s.ask({ do: "toggle" }); await wait(20);
  s.ask({ do: "toggle" }); await wait(20);
  s.ask({ do: "next" }); s.ask({ do: "previous" }); s.ask({ volume: 0.2, lights: false });
  await wait(80);
  assert.deepStrictEqual(s.done, ["pause", "resume", "next", "previous"]);
  assert.deepStrictEqual(s.said.filter((x) => "playing" in x), [{ playing: false }, { playing: true }]);
  assert.strictEqual(s.said.find((x) => x.now).now.volume, 0.2);
  assert.deepStrictEqual(s.said.filter((x) => "on" in x), [{ on: false }]);
});

test("a song on another device comes with its beats and where it is", async (t) => {
  const state = { item: track("a"), isPaused: false, timestamp: 1000000, positionAsOfTimestamp: 4000 };
  const s = await make(t, state);
  assert.ok(!s.said.some((x) => "score" in x));
  s.said.length = 0;
  state.device = { isLocal: false, name: "iPhone" };
  await wait(80);
  const [one, ...more] = s.said.filter((x) => "score" in x);
  assert.strictEqual(more.length, 0);
  assert.strictEqual(one.score.start, 996000);
  assert.strictEqual(one.score.beats.length, 40);
  assert.strictEqual(s.said.find((x) => x.now).now.device, "iPhone");
  s.said.length = 0;
  state.positionAsOfTimestamp = 90000;
  await wait(80);
  assert.deepStrictEqual(s.said.map((x) => x.score && x.score.start), [910000]);
  s.said.length = 0;
  state.device = null;
  await wait(80);
  assert.ok(s.said.some((x) => x.score === null));
});
