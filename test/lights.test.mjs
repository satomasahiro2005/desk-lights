import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Lights, SEEN, clip, pace, score } from "../server/lights.js";

// Stands in for lights.exe: writes down when it starts and when it has finished
// putting the lights back, which takes a while.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lights-"));
const said = path.join(dir, "log");
const fake = path.join(dir, "fake.js");
fs.writeFileSync(fake, `const fs=require("fs"),L=${JSON.stringify(said)},w=process.argv.slice(2).join(" ");let n=0;
fs.appendFileSync(L,"start "+w+"\\n");process.stdin.on("data",d=>n+=d.length);process.stdin.on("end",()=>setTimeout(()=>{fs.appendFileSync(L,"end "+w+" "+n+"\\n");process.exit()},200));`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = () => fs.readFileSync(said, "utf8").trim().split("\n");
function make() {
  fs.writeFileSync(said, "");
  return new Lights({ exe: process.execPath, before: [fake], log() {} });
}

test("the next one starts only after the last has put the lights back", async () => {
  const l = make();
  const c = clip(2, 2, 0, Buffer.alloc(16));
  l.show(c);
  l.want("music");
  await wait(400);
  l.want("window", "film");
  await wait(700);
  l.want("");
  await wait(500);
  assert.deepStrictEqual(lines(), ["start - music", "end - music 32", "start film", "end film 0"]);
});

test("there and back before it has gone starts it again", async () => {
  const l = make();
  l.want("window", "film");
  await wait(300);
  l.want("");
  l.want("window", "film");
  await wait(700);
  l.want("");
  await wait(500);
  assert.deepStrictEqual(lines(), ["start film", "end film 0", "start film", "end film 0"]);
});

test("the tempo goes to the one that runs and to the next", async () => {
  const l = make();
  l.beat([184, 208]);
  l.want("music");
  await wait(400);
  l.beat(null);
  l.want("");
  await wait(600);
  assert.deepStrictEqual(lines(), ["start - music", "end - music 32"]);
});

test("a tempo is two numbers the tracker has room for, or none", () => {
  const of = (r) => [0, 4, 8, 12].map((i) => pace(r).readUInt32LE(i));
  assert.deepStrictEqual(of([184.2, 208]), [0, 184200, 208000, 0]);
  for (const r of [null, 7, "ab", [1, 2], [208, 184], [100, 1e9], [NaN, 100], ["x", {}], [100, 120, 140]]) assert.deepStrictEqual(of(r), [0, 0, 0, 0]);
});

test("a clip says how much there is of it", () => {
  const c = clip(2, 3, 30, Buffer.alloc(2 * 3 * 4 * 5 + 7));
  assert.deepStrictEqual([0, 4, 8, 12].map((i) => c.readUInt32LE(i)), [2, 3, 5, 30000]);
  assert.strictEqual(c.length, 16 + 120);
  assert.strictEqual(clip(2, 3, 30, Buffer.alloc(3)), null);
});

test("two titles are two windows", async () => {
  const l = make();
  l.want("window", "film");
  await wait(300);
  l.want("window", "film");
  l.want("window", "other");
  await wait(700);
  l.want("");
  await wait(500);
  assert.deepStrictEqual(lines(), ["start film", "end film 0", "start other", "end other 0"]);
});

test("how they look goes to the one that runs, and with the next from its start", async () => {
  const l = make();
  l.want("window", "film");
  await wait(300);
  l.wear({ level: 50, white: 40, keys: true, strip: false, bar: true, beat: true });
  assert.deepStrictEqual([0, 4, 8, 12].map((i) => l.style.readUInt32LE(i)), [0, 50, 13 + 40 * 256, 1]);
  l.want("");
  await wait(600);
  assert.deepStrictEqual(lines(), ["start film", "end film 16"]);
});

test("a song elsewhere is told by how far it is now", () => {
  const of = (b) => Array.from({ length: b.length / 4 }, (_, i) => b.readUInt32LE(i * 4));
  assert.deepStrictEqual(of(score({ start: 1000, beats: [30.4, 401, -1, "x", 772] }, 6000)), [0, 3, 5000, 2, 30, 401, 772]);
  assert.deepStrictEqual(of(score(null)), [0, 0, 0, 3]);
  assert.deepStrictEqual(of(score({ start: 9000, beats: null }, 6000)), [0, 0, 0, 2]);
});

test("who looks is told the newest whole one, and dark once it is gone", async () => {
  const talks = path.join(dir, "talks.js");
  fs.writeFileSync(talks, `let on=false;process.stdin.on("data",d=>{for(let i=0;i<d.length;i+=16)if(d.readUInt32LE(i+12)===4&&d.readUInt32LE(i+4)===1)on=true;
if(on){on=false;process.stdout.write(Buffer.concat([Buffer.alloc(${SEEN},1),Buffer.alloc(${SEEN},2),Buffer.alloc(5,3)]));setTimeout(()=>process.stdout.write(Buffer.alloc(${SEEN}-5,3)),200)}});process.stdin.on("end",()=>process.exit());`);
  const l = new Lights({ exe: process.execPath, before: [talks], log() {} }), seen = [];
  l.watch((b) => seen.push([b.length, b[0], b[SEEN - 1]].join()));
  l.want("window", "film");
  await wait(700);
  l.want("");
  await wait(300);
  assert.deepStrictEqual([...new Set(seen)], [0, 2, 3].map((v) => [SEEN, v, v].join()));
  assert.strictEqual(seen.at(-1), [SEEN, 0, 0].join());
});
