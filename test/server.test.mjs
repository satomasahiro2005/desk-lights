import test from "node:test";
import assert from "node:assert";
import http from "node:http";
import { serve } from "../server/server.js";

const SPOTIFY = "https://xpui.app.spotify.com";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// The server with lights that only write down what they are to show.
async function make(t, silent) {
  const said = [], given = [];
  const lights = { here: true, want: (...a) => { const s = a.join(" "); if (s !== said.at(-1)) said.push(s); }, show: (c) => given.push(c.length), beat: (r) => given.push(r), forget: () => given.push("forget") };
  const server = serve({ lights, log() {}, silent });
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
  return { said, given, video: (b, o) => ask("/video", "POST", b, o), spotify: (b, o = SPOTIFY) => ask("/spotify", "POST", b, o), line: () => ask("/spotify", "GET", undefined, SPOTIFY, true), ask };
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
