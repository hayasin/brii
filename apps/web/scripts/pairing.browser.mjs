// Run with Go, Vite and emulator servers on 8081, 5173 and 8080.
// node scripts/pairing.browser.mjs /path/to/game.wbfs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { once } from "node:events";

const port = Number(process.env.PAIRING_PORT ?? 8081);
const disc = resolve(process.argv[2]);
const profile = await mkdtemp(join(tmpdir(), "brii-pairing-"));
const chrome = spawn(process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
  "--headless=new", "--no-first-run", "--mute-audio", "--remote-debugging-pipe",
  "--disable-background-timer-throttling", "--user-data-dir=" + profile, "about:blank",
], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
const pending = new Map();
let buffer = "", sequence = 0;
chrome.stdio[4].setEncoding("utf8").on("data", chunk => {
  const frames = (buffer + chunk).split("\0");
  buffer = frames.pop();
  for (const frame of frames) {
    const message = JSON.parse(frame);
    pending.get(message.id)?.(message);
  }
});
function command(method, params = {}, sessionId) {
  const id = ++sequence;
  return new Promise((done, fail) => {
    const timeout = setTimeout(() => fail(Error(method)), 15000);
    pending.set(id, message => {
      clearTimeout(timeout);
      pending.delete(id);
      if (message.error) fail(Error(message.error.message));
      else done(message.result);
    });
    chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
  });
}

async function openConsole() {
  const { targetId } = await command("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await command("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params) => command(method, params, sessionId);
  async function js(expression) {
    const result = await send("Runtime.evaluate", { expression, userGesture: true, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description);
    return result.result.value;
  }
  async function until(expression) {
    for (let i = 0; i < 100; i++) {
      const value = await js(expression);
      if (value) return value;
      await wait(75);
    }
    throw Error(expression + " timed out: " + await js("document.body.innerText"));
  }
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    window.consoles = [];
    window.WebSocket = class extends WebSocket {
      constructor(...args) {
        if (String(args[0]).includes("role=console")) {
          const url = new URL(args[0]);
          if (url.port !== "8081") throw Error("Wrong console port");
          url.port = "${port}";
          args[0] = url;
        }
        super(...args);
        if (this.url.includes("role=console")) consoles.push(this);
      }
    };
    window.find = selector => document.querySelector(selector);
  ` });
  await send("Page.navigate", { url: "http://localhost:5173/" });
  await until("!!document.querySelector('.controllers .tile-button')");
  await js("find('.controllers .tile-button').click()");
  const code = await until("find('.controllers-session-code')?.textContent.match(/[0-9 ]{7}/)?.[0].replace(' ', '')");
  assert.match(code, /^\d{6}$/);
  assert.equal(await js("consoles.length"), 1);
  return { code, js, until, send };
}

const phones = [];
async function pair(code, expected) {
  const phone = new WebSocket("ws://localhost:" + port + "/ws?role=controller&code=" + code);
  phones.push(phone);
  const [event] = await once(phone, "message", { signal: AbortSignal.timeout(4000) });
  assert.deepEqual(JSON.parse(event.data), expected);
  return phone;
}

try {
  const b = await openConsole();
  const a = await openConsole();
  assert.notEqual(a.code, b.code);
  const unused = ["000000", "000001", "000002"].find(code => code !== a.code && code !== b.code);
  await pair(unused, { type: "error", reason: "invalid-code" });
  const paired = { type: "paired", player: 1 };
  const phone = await pair(a.code, paired);
  const connected = "!!find('.controllers-player-card--connected')";
  await a.until(connected);
  assert.equal(await b.js(connected), false);
  const second = await pair(a.code, { type: "paired", player: 2 });
  const third = await pair(a.code, { type: "paired", player: 3 });
  const fourth = await pair(a.code, { type: "paired", player: 4 });
  await a.until("document.querySelectorAll('.controllers-player-card--connected').length === 4");
  await pair(a.code, { type: "error", reason: "session-full" });
  second.close();
  await a.until("!!find('[aria-label=\"Player 2: Empty\"]')");
  await a.until("!!find('[aria-label=\"Player 4: Connected\"]')");
  const replacement = await pair(a.code, { type: "paired", player: 2 });
  third.close();
  await a.until("!!find('[aria-label=\"Player 3: Empty\"]')");
  const other = await pair(b.code, paired);
  await b.until(connected);
  console.log("Two sessions, rejection and pairing passed");
  await a.js("find('.controllers-back').click()");
  await a.until("!!find('.library .tile-button')");
  await a.js("find('.library .tile-button').click()");
  await a.until("!!find('.brii-library-link:enabled')");
  // CDP can select a file but cannot operate the native directory picker.
  await a.js(`
    const input = document.createElement('input');
    input.type = 'file';
    input.hidden = true;
    document.body.append(input);
    window.showDirectoryPicker = async () => {
      const folder = await navigator.storage.getDirectory();
      const file = input.files[0];
      folder.values = async function* () {
        yield { kind: 'file', name: file.name, getFile: async () => file };
      };
      return folder;
    };
  `);
  phone.send(JSON.stringify({ type: "input", buttons: ["a"], stickX: 0.5 }));
  // Observe actual host calls while leaving the emulator implementation intact.
  await a.js(`import('/emulator/src/core-host.js?import').then(({ EmulatorHost }) => {
    const remote = EmulatorHost.prototype.setRemoteInput;
    window.extraPads = {};
    EmulatorHost.prototype.setRemoteInput = function(index, state) {
      extraPads[index] = state;
      return remote.call(this, index, state);
    };
    const original = EmulatorHost.prototype.setInputState;
    EmulatorHost.prototype.setInputState = function(state) {
      window.remoteMasks = async () => (await this.adapter.request("remotePollMasks")).masks;
      window.pad = state;
      return original.call(this, state);
    };
  })`);
  const { root } = await a.send("DOM.getDocument");
  const { nodeId } = await a.send("DOM.querySelector", { nodeId: root.nodeId, selector: "input[type=file]" });
  await a.send("DOM.setFileInputFiles", { nodeId, files: [disc] });
  await a.js("find('.brii-library-link').click()");
  await a.until("!!find('.brii-game-play:enabled')");
  await a.js("find('.brii-game-play').click()");
  await a.until("!!find('.phone-icon.connected')");
  await a.until("!!find('[aria-label=\"Controller 4: connected\"]') && !!find('[aria-label=\"Controller 3: disconnected\"]')");
  await a.js("find('.play-button').click()");
  await a.until("!!find('.game-header .keyboard-hints')");
  await a.until("window.pad?.mask === 1 && pad.stickX === 176");
  replacement.send(JSON.stringify({ type: "input", buttons: ["b"], player: 1 }));
  fourth.send(JSON.stringify({ type: "input", buttons: ["up"] }));
  other.send(JSON.stringify({ type: "input", buttons: ["b"] }));
  async function expectMasks(expected) {
    let masks;
    for (let n = 0; n < 160; n++) {
      masks = await a.js("remoteMasks()");
      if (masks.every((mask, i) => expected[i] == null || mask === expected[i])) return;
      await wait(100);
    }
    assert.deepEqual(masks, expected);
  }
  await expectMasks([1, 2, null, 256]);
  const liveThird = await pair(a.code, { type: "paired", player: 3 });
  liveThird.send(JSON.stringify({ type: "input", buttons: ["one"] }));
  await expectMasks([1, 2, 4, 256]);
  liveThird.close();
  await a.until("!!find('[aria-label=\"Controller 3: disconnected\"]')");
  await expectMasks([1, 2, -1, 256]);
  console.log("Dolphin polled four independent remotes and detached P3");
  assert.equal(await a.js("pad.mask"), 1);
  const motion = (z, device = phone) => device.send(JSON.stringify({ type: "motion", orientation: { x: 0, y: 0, z, w: 1 },
    acceleration: { x: 2, y: 0, z: 0 }, gravity: { x: 0, y: 0, z: -1 } }));
  motion(0);
  motion(0.1);
  await a.until("pad.pointer?.x < 0.45 && pad.acceleration?.x === 2");
  motion(0, replacement);
  motion(-0.1, replacement);
  await a.until("extraPads[1].pointer?.x > 0.55 && extraPads[1].acceleration?.x === 2");
  replacement.send(JSON.stringify({ type: "recenter-ir" }));
  await a.until("extraPads[1].pointer?.x === 0.5 && pad.pointer?.x < 0.45");
  phone.send(JSON.stringify({ type: "recenter-ir" }));
  await a.until("pad.pointer?.x === 0.5");
  phone.send(JSON.stringify({ type: "input", buttons: [] }));
  await a.until("pad.mask === 0");
  await a.send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyX", key: "x" });
  await a.until("pad.mask === 1");
  await a.send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyX", key: "x" });
  await a.until("pad.mask === 0");
  replacement.send(JSON.stringify({ type: "input", buttons: [] }));
  await expectMasks([0, 0, null, 256]);
  console.log("Game start, held button, stick, isolation, motion and recenter passed");
  await a.js("find('.back-button').click()");
  await a.until("!!find('.brii-library-nav button')");
  await a.js("find('.brii-library-nav button').click()");
  await a.until("!!find('.controllers .tile-button')");
  await a.js("find('.controllers .tile-button').click()");
  await a.until(connected);
  assert.equal(await a.js("find('.controllers-session-code').textContent.replace(' ', '')"), a.code);
  assert.equal(await a.js("consoles.length"), 1);
  phone.close();
  await a.until("!!find('[aria-label=\"Player 1: Empty\"]')");
  assert.equal(await a.js("document.querySelectorAll('.controllers-player-card--connected').length"), 2);
  replacement.close();
  fourth.close();
  await a.until("!" + connected);
  assert.equal(await b.js(connected), true);
  const closed = once(other, "message", { signal: AbortSignal.timeout(4000) });
  await b.js("consoles[0].close()");
  assert.equal(JSON.parse((await closed)[0].data).type, "session-closed");
  await b.until("!" + connected);
  await b.until("consoles.length === 2 && !!find('.controllers-session-code:not(.controllers-session-code--pending)')");
  console.log("Home, disconnect and reconnect passed");
} finally {
  for (const phone of phones) phone.close();
  const exited = once(chrome, "exit");
  chrome.kill();
  await exited;
  await rm(profile, { recursive: true, force: true, maxRetries: 3 });
}
