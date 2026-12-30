import test from "node:test";
import assert from "node:assert";
import http from "node:http";
import { serve } from "../server/server.js";

const SPOTIFY = "https://xpui.app.spotify.com";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// The server with lights that only write down what they are to show.
async function make(t, silent, look) {
  const said = [], given = [], kept = [], worn = [];
  const lights = { here: true, want: (...a) => { const s = a.join(" "); if (s !== said.at(-1)) said.push(s); }, show: (c) => given.push(c.length), beat: (r) => given.push(r), play: (v) => given.push(v), forget: () => given.push("forget"), wear: (v) => { worn.push(v); }, watch: (eye) => { lights.eye = eye; } };
  const server = serve({ lights, log() {}, silent, look, keep: (v) => kept.push(v) });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const ask = (url, method, body, origin, keep) => new Promise((resolve, reject) => {
    const q = http.request({ port: server.address().port, host: "127.0.0.1", path: url, method, headers: origin ? { origin } : {} }, (r) => {
      if (keep) return resolve(q);
      let b = ""; r.on("data", (d) => { b += d; }); r.on("end", () => resolve([r.statusCode, b]));
    });
    q.on("error", (e) => (keep ? 0 : reject(e)));
    q.end(body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body));
  });
  return { port: server.address().port, lights, said, given, kept, worn, control: async (b, o) => { const [code, text] = await ask("/control", b ? "POST" : "GET", b, o); return code === 200 ? JSON.parse(text) : code; }, video: (b, o) => ask("/video", "POST", b, o), spotify: (b, o = SPOTIFY) => ask("/spotify", "POST", b, o), line: () => ask("/spotify", "GET", undefined, SPOTIFY, true), ask };
}

test("a film goes before a song, unless it is paused", async (t) => {
  const s = await make(t);
  const line = await s.line();
  await s.spotify({ playing: true });
  assert.deepStrictEqual(await s.video({ window: "film", paused: false, on: true }), [200, '{"lights":true}']);
  await s.video({ window: "film", paused: true, on: true });
  await s.video({ window: "film", paused: false, on: true });
  await s.video({ window: "film", paused: false, on: false });
  await s.video({ window: "" });
  line.destroy();
  await wait(100);
  assert.deepStrictEqual(s.said, ["music", "window film", "music", "window film", "music", ""]);
});

test("a paused film stays on when there is no song", async (t) => {
  const s = await make(t);
  await s.video({ window: "film", paused: true, on: true });
  assert.deepStrictEqual(s.said, ["window film"]);
});

test("a song that stops is given a moment", async (t) => {
  const s = await make(t);
  await s.line();
  await s.spotify({ playing: true });
  await s.spotify({ playing: false });
  await wait(300);
  assert.deepStrictEqual(s.said, ["music"]);
  await wait(1500);
  assert.deepStrictEqual(s.said, ["music", ""]);
});

test("a player that says nothing any more is gone", async (t) => {
  const s = await make(t, 300);
  await s.video({ window: "film", on: true });
  await wait(600);
  assert.deepStrictEqual(s.said, ["window film", ""]);
});

test("covers and tempos are passed on", async (t) => {
  const s = await make(t);
  await s.spotify({ cover: Buffer.alloc(128 * 128 * 4).toString("base64"), tempo: [90, 100] });
  await s.spotify({ cover: "AAAA" });
  assert.deepStrictEqual(s.given, [16 + 128 * 128 * 4, [90, 100]]);
  await s.line();
  assert.strictEqual(s.given.at(-1), "forget");
});

test("nobody else has a say", async (t) => {
  const s = await make(t);
  const page = "https://example.org";
  for (const [url, method, origin] of [["/video", "POST", page], ["/video", "POST", SPOTIFY], ["/video", "GET"], ["/spotify", "POST", page], ["/spotify", "POST"], ["/spotify", "GET", page], ["/", "GET"]]) {
    assert.strictEqual((await s.ask(url, method, method === "POST" ? { window: "x", playing: true } : undefined, origin))[0], 403, url + method + origin);
  }
  for (const b of ["5", "null", "[]", "{", ""]) { assert.strictEqual((await s.video(b))[0], 200); assert.strictEqual((await s.spotify(b))[0], 204); }
  assert.deepStrictEqual([...new Set(s.said)], [""]);
});

test("a remote changes how they look, and only that", async (t) => {
  const s = await make(t, undefined, { level: 40, keys: "yes", beat: false, more: 1 });
  assert.deepStrictEqual((await s.control()).look, { level: 40, white: 100, keys: true, strip: true, bar: true, beat: false });
  await s.video({ window: "film", on: true });
  assert.deepStrictEqual((await s.control({ look: { level: 700, white: -3, strip: false, keys: 0, bar: false } })).look, { level: 100, white: 0, keys: true, strip: false, bar: false, beat: false });
  assert.deepStrictEqual(s.kept, [{ level: 100, white: 0, keys: true, strip: false, bar: false, beat: false }]);
  assert.deepStrictEqual(s.worn.at(-1), s.kept[0]);
  await s.control({ look: { keys: false } });
  await s.control({ look: { keys: true } });
  assert.deepStrictEqual(s.said, ["window film", "", "window film"]);
});

test("a page on the web gets nothing from the remote's side", async (t) => {
  const s = await make(t);
  assert.strictEqual(await s.control(undefined, "https://example.org"), 403);
  assert.strictEqual(await s.control({ look: { level: 1 } }, SPOTIFY), 403);
  assert.strictEqual((await s.control()).look.level, 100);
});

test("what a remote asks of the song goes to Spotify", async (t) => {
  const s = await make(t);
  assert.strictEqual((await s.control({ spotify: { do: "next" } })).spotify, null);
  let heard = "";
  await new Promise((resolve) => http.get({ port: s.port, host: "127.0.0.1", path: "/spotify", headers: { origin: SPOTIFY } }, (r) => { r.setEncoding("utf8"); r.on("data", (d) => { heard += d; }); r.on("error", () => {}); resolve(); }));
  await s.spotify({ playing: true, now: { title: "a", artist: "b", art: "https://i.scdn.co/image/1", volume: 0.5, more: 1 } });
  assert.deepStrictEqual((await s.control()).spotify, { playing: true, lights: true, title: "a", artist: "b", art: "https://i.scdn.co/image/1", volume: 0.5, device: "" });
  await s.spotify({ score: { start: 5, beats: [1] }, now: { device: "iPhone" } });
  assert.deepStrictEqual(s.given.at(-1), { start: 5, beats: [1] });
  assert.strictEqual((await s.control()).spotify.device, "iPhone");
  await s.control({ spotify: { do: "next", volume: 7, lights: false } });
  await s.control({ spotify: { do: "format c:" } });
  await wait(50);
  assert.deepStrictEqual(heard.split("\n").filter((l) => l.startsWith("data:")), ['data: {"do":"next","volume":1,"lights":false}']);
  await s.spotify({ on: false, now: { art: "https://example.org/x.png" } });
  assert.strictEqual((await s.control()).spotify.art, "");
  assert.deepStrictEqual(s.said, ["music", ""]);
});

test("the page is told what the lights are for as long as it looks", async (t) => {
  const s = await make(t);
  const [code, page] = await s.ask("/view", "GET");
  assert.ok(code === 200 && page.includes("/view/live"));
  const looks = () => new Promise((resolve) => http.get({ port: s.port, host: "127.0.0.1", path: "/view/live" }, (r) => { r.on("error", () => {}); resolve(r); }));
  const [a, b] = [await looks(), await looks()];
  s.lights.eye(Buffer.from("now"));
  for (const r of [a, b]) assert.strictEqual(String(await new Promise((d) => r.once("data", d))), "now");
  a.destroy();
  await wait(50);
  assert.ok(s.lights.eye);
  b.destroy();
  await wait(50);
  assert.strictEqual(s.lights.eye, null);
  for (const at of ["/view", "/view/live"]) assert.strictEqual((await s.ask(at, "GET", undefined, "https://example.com"))[0], 403);
});
