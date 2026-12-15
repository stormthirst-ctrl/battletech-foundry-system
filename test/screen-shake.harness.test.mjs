import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

const calls = { sequences: [], emitted: [], sounds: [] };
let socketHandler = null;
let settings = {};
let sequencerOn = true;
const tickers = new Set();

globalThis.game = {
  modules: { get: id => (id === "sequencer" ? { active: sequencerOn } : undefined) },
  settings: { get: (_, key) => settings[key] },
  socket: { emit: (name, data) => calls.emitted.push({ name, data }), on: (_, fn) => { socketHandler = fn; } },
  user: { isGM: true }
};
globalThis.foundry = { audio: { AudioHelper: { play: data => calls.sounds.push(data) } } };
globalThis.Sequence = class {
  constructor(opts) { this.record = { opts }; calls.sequences.push(this.record); }
  canvasPan() { return this; }
  shake(options) { this.record.shake = options; return this; }
  locally() { this.record.local = true; return this; }
  play() { this.record.played = true; }
};
const stage = { position: { x: 100, y: 50, set(x, y) { this.x = x; this.y = y; } }, rotation: 0 };
globalThis.canvas = { scene: { id: "scene1" }, stage, app: { ticker: { add: f => tickers.add(f), remove: f => tickers.delete(f) } } };
let now = 0;
globalThis.performance = { now: () => now };

const shake = await import("../module/screen-shake.js");
shake.registerShakeSocket();

beforeEach(() => {
  calls.sequences.length = 0; calls.emitted.length = 0; calls.sounds.length = 0;
  settings = { screenShake: true, explosionVolume: 0.8 };
  sequencerOn = true; tickers.clear(); now = 0;
  stage.position.set(100, 50); stage.rotation = 0;
});

test("uses Sequencer locally when it is active", () => {
  shake.shakeScreen({ duration: 900, strength: 28 });
  assert.equal(calls.sequences.length, 1);
  const seq = calls.sequences[0];
  assert.equal(seq.local, true);
  assert.equal(seq.played, true);
  assert.equal(seq.shake.strength, 28);
  assert.equal(seq.opts.moduleName, "battletech-foundry-system");
});

test("falls back to a built-in shake and puts the view back afterwards", () => {
  sequencerOn = false;
  shake.shakeScreen({ duration: 500, strength: 20 });
  assert.equal(calls.sequences.length, 0);
  assert.equal(tickers.size, 1);
  const [tick] = tickers;
  now = 100; tick();
  assert.ok(stage.position.x !== 100 || stage.position.y !== 50, "view moved");
  stage.position.set(stage.position.x + 30, stage.position.y); // the player pans mid-shake
  now = 600; tick();
  assert.equal(tickers.size, 0);
  assert.ok(Math.abs(stage.position.x - 130) < 1e-9, `x ${stage.position.x}`);
  assert.ok(Math.abs(stage.position.y - 50) < 1e-9);
  assert.ok(Math.abs(stage.rotation) < 1e-9);
});

test("screen shake setting turns it off", () => {
  settings.screenShake = false;
  shake.shakeScreen();
  sequencerOn = false; shake.shakeScreen();
  assert.equal(calls.sequences.length + tickers.size, 0);
});

test("earthquake reaches every player on the scene, with the rumble", () => {
  const options = shake.earthquake({ duration: 3000, strength: 40 });
  assert.equal(calls.emitted.length, 1);
  assert.equal(calls.emitted[0].name, "system.battletech-foundry-system");
  assert.equal(calls.emitted[0].data.sceneId, "scene1");
  assert.equal(options.strength, 40);
  assert.equal(calls.sequences.length, 1); // the GM's own view
  assert.equal(calls.sounds.at(-1).src, shake.EARTHQUAKE_SOUND);
  socketHandler(calls.emitted[0].data); // another player receives it
  assert.equal(calls.sequences.length, 2);
  socketHandler({ ...calls.emitted[0].data, sceneId: "elsewhere" });
  assert.equal(calls.sequences.length, 2, "players on other scenes don't shake");
  shake.earthquake({ sound: false });
  assert.equal(calls.sounds.length, 2);
});

test("shake maths", () => {
  assert.equal(shake.destructionShakeStrength(20), 12);
  assert.equal(shake.destructionShakeStrength(100), 28);
  assert.equal(shake.destructionShakeStrength(undefined), 18);
  const opts = { duration: 1000, strength: 20, fadeInDuration: 200, fadeOutDuration: 200 };
  assert.deepEqual(shake.shakeOffset(1000, opts), { x: 0, y: 0, rotation: 0 });
  for (let t = 0; t < 1000; t += 7) {
    const o = shake.shakeOffset(t, opts);
    assert.ok(Math.abs(o.x) <= 20 && Math.abs(o.y) <= 20);
  }
  assert.ok(Math.abs(shake.shakeOffset(2, opts).x) < 1);
  const clamped = shake.earthquakeOptions({ strength: 500, duration: 10, fadeInDuration: 9999 });
  assert.equal(clamped.strength, 60);
  assert.equal(clamped.duration, 500);
  assert.equal(clamped.fadeInDuration, 250);
  assert.ok(existsSync(new URL("../assets/sounds/earthquake.ogg", import.meta.url)));
});
