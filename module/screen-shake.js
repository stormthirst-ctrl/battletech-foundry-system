// Screen shake and earthquakes.
//
// shakeScreen() shakes this player's view. It uses Sequencer's canvas shake when
// Sequencer is active (played locally, because every client runs it itself) and
// a built-in shake otherwise. earthquake() is for the GM: it tells every
// connected player to shake and play the rumble.

const SYSTEM_ID = "battletech-foundry-system";
const SOCKET = `system.${SYSTEM_ID}`;
export const EARTHQUAKE_SOUND = `systems/${SYSTEM_ID}/assets/sounds/earthquake.ogg`;

/** Shake strength in pixels for a destroyed 'Mech: heavier 'Mechs hit harder. */
export function destructionShakeStrength(tonnage) {
  const tons = Math.max(20, Math.min(100, Number(tonnage) || 50));
  return Math.round(8 + tons / 5);
}

/**
 * Offset of the built-in shake at `elapsed` ms. Fades in, holds, then fades out,
 * with a seeded wobble so it isn't a regular back-and-forth.
 */
export function shakeOffset(elapsed, { duration, strength, frequency = 25, fadeInDuration = 0, fadeOutDuration = 125, rotation = true }) {
  if (elapsed < 0 || elapsed >= duration) return { x: 0, y: 0, rotation: 0 };
  let weight = 1;
  if (fadeInDuration > 0) weight = Math.min(weight, elapsed / fadeInDuration);
  if (fadeOutDuration > 0) weight = Math.min(weight, (duration - elapsed) / fadeOutDuration);
  const step = elapsed / frequency;
  const wobble = (a, b) => Math.sin(step * a + b) * 0.6 + Math.sin(step * a * 2.3 + b * 1.7) * 0.4;
  return {
    x: strength * weight * wobble(1.9, 0.3),
    y: strength * weight * wobble(1.5, 2.1),
    rotation: rotation ? (strength / 1000) * weight * wobble(1.1, 4.2) : 0
  };
}

function sequencerActive() {
  return Boolean(game.modules.get("sequencer")?.active && globalThis.Sequence);
}

let activeShake = null;
function builtInShake(options) {
  const stage = canvas?.stage;
  if (!stage || !canvas.app?.ticker) return;
  if (activeShake) activeShake.stop();
  const start = performance.now();
  const base = { x: stage.position.x, y: stage.position.y, rotation: stage.rotation };
  let last = { x: 0, y: 0, rotation: 0 };
  const tick = () => {
    // Keep any pan or resize Foundry made in the meantime: undo only our own offset.
    base.x = stage.position.x - last.x;
    base.y = stage.position.y - last.y;
    base.rotation = stage.rotation - last.rotation;
    last = shakeOffset(performance.now() - start, options);
    stage.position.set(base.x + last.x, base.y + last.y);
    stage.rotation = base.rotation + last.rotation;
    if (performance.now() - start >= options.duration) stop();
  };
  const stop = () => {
    canvas.app.ticker.remove(tick);
    stage.position.set(stage.position.x - last.x, stage.position.y - last.y);
    stage.rotation -= last.rotation;
    last = { x: 0, y: 0, rotation: 0 };
    if (activeShake?.stop === stop) activeShake = null;
  };
  activeShake = { stop };
  canvas.app.ticker.add(tick);
}

/** Shake this player's view. Options follow Sequencer's .shake(). */
export function shakeScreen({ duration = 800, strength = 20, frequency = 25, fadeInDuration = 0, fadeOutDuration = 300, rotation = true } = {}) {
  if (!game.settings.get(SYSTEM_ID, "screenShake")) return;
  const options = { duration, strength, frequency, fadeInDuration, fadeOutDuration, rotation };
  if (sequencerActive()) {
    try {
      new Sequence({ moduleName: SYSTEM_ID }).canvasPan().shake(options).locally().play();
      return;
    } catch (error) {
      console.warn("BMFS | Sequencer shake failed, using the built-in shake", error);
    }
  }
  builtInShake(options);
}

function playSound(src, volume) {
  if (!volume) return;
  const helper = foundry.audio?.AudioHelper ?? globalThis.AudioHelper;
  helper?.play({ src, volume, loop: false, autoplay: true, channel: "environment" }, false);
}

export const EARTHQUAKE_DEFAULTS = { duration: 6000, strength: 25, frequency: 40, fadeInDuration: 900, fadeOutDuration: 2200, rotation: true, sound: true };

export function earthquakeOptions(options = {}) {
  const merged = { ...EARTHQUAKE_DEFAULTS, ...options };
  merged.duration = Math.max(500, Number(merged.duration) || EARTHQUAKE_DEFAULTS.duration);
  merged.strength = Math.max(1, Math.min(60, Number(merged.strength) || EARTHQUAKE_DEFAULTS.strength));
  merged.fadeInDuration = Math.min(merged.fadeInDuration, merged.duration / 2);
  merged.fadeOutDuration = Math.min(merged.fadeOutDuration, merged.duration / 2);
  return merged;
}

function playEarthquakeHere(options, sceneId) {
  if (sceneId && canvas?.scene?.id !== sceneId) return;
  const { sound, ...shake } = options;
  shakeScreen(shake);
  if (sound) playSound(EARTHQUAKE_SOUND, game.settings.get(SYSTEM_ID, "explosionVolume"));
}

/**
 * Shake every player looking at the current scene, with the rumble.
 *   game.bmfs.earthquake()                          // a 6 second quake
 *   game.bmfs.earthquake({ duration: 3000, strength: 40 })
 *   game.bmfs.earthquake({ sound: false })
 */
export function earthquake(options = {}) {
  const settings = earthquakeOptions(options);
  const sceneId = canvas?.scene?.id ?? null;
  game.socket.emit(SOCKET, { action: "earthquake", options: settings, sceneId });
  playEarthquakeHere(settings, sceneId);
  return settings;
}

/** GM dialog: pick how strong and how long, then shake everyone. */
export async function earthquakeDialog() {
  if (!game.user.isGM) return ui.notifications.warn("Only the GM can start an earthquake.");
  const d = EARTHQUAKE_DEFAULTS;
  const content = `
    <div class="form-group"><label>Strength</label>
      <select name="strength">
        <option value="10">Tremor</option>
        <option value="${d.strength}" selected>Earthquake</option>
        <option value="45">Cataclysm</option>
      </select></div>
    <div class="form-group"><label>Seconds</label>
      <input type="number" name="seconds" value="${d.duration / 1000}" min="1" max="30" step="0.5"></div>
    <div class="form-group"><label>Rumble sound</label>
      <input type="checkbox" name="sound" checked></div>`;
  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: "Earthquake" },
    content,
    buttons: [{
      action: "shake", label: "Shake", icon: "fa-solid fa-house-crack", default: true,
      callback: (event, button) => {
        const form = button.form.elements;
        return { strength: Number(form.strength.value), duration: Number(form.seconds.value) * 1000, sound: form.sound.checked };
      }
    }, { action: "cancel", label: "Cancel" }],
    rejectClose: false
  });
  if (result && typeof result === "object") earthquake(result);
}

export function registerScreenShake() {
  game.settings.register(SYSTEM_ID, "screenShake", {
    name: "Screen shake",
    hint: "Shake your view when a 'Mech is destroyed and during earthquakes. Turn it off if it bothers you.",
    scope: "client",
    config: true,
    type: Boolean,
    default: true
  });
}

export function registerShakeSocket() {
  game.socket.on(SOCKET, message => {
    if (message?.action === "earthquake") playEarthquakeHere(earthquakeOptions(message.options), message.sceneId);
  });
}
