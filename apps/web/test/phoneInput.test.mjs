import assert from "node:assert/strict";
import test from "node:test";
import { listenForPhoneInput, parsePhoneInput } from "../src/phoneInput.ts";
import {
  inputStateFromPressed,
  mergePressedSets,
  resolveKeyboardButton,
} from "../../../emulator/src/input.js";

function snapshot(...buttons) {
  return parsePhoneInput(JSON.stringify({ type: "input", buttons }));
}

test("each Swift button matches the keyboard's Wii Remote binding", () => {
  const keys = {
    a: "KeyX", b: "KeyZ", one: "KeyV", two: "KeyB", home: "KeyC",
    up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight",
  };
  for (const [button, code] of Object.entries(keys)) {
    assert.deepEqual(snapshot(button), new Set([resolveKeyboardButton(code)]));
  }
});

test("phone snapshots can release buttons while the keyboard still holds A", () => {
  const keyboard = new Set(["A"]);
  const mask = (phone) => inputStateFromPressed(mergePressedSets(keyboard, phone)).mask;
  assert.equal(mask(snapshot("a", "b")), 3);
  assert.equal(mask(snapshot("b")), 3);
  assert.equal(mask(snapshot()), 1);
  keyboard.clear();
  assert.equal(mask(snapshot("a", "b")), 3);
  assert.equal(mask(snapshot()), 0);
});

test("unrelated or malformed messages are ignored and disconnects are distinct", () => {
  for (const data of ["bad json", "null", "{}", '{"type":"input","buttons":[42]}']) {
    assert.equal(parsePhoneInput(data), undefined);
  }
  assert.deepEqual(snapshot("one", "unknown", "one"), new Set(["X"]));
  assert.equal(parsePhoneInput('{"type":"controller-disconnected"}'), null);
});

test("motion expires independently of the pad and disconnect cancels pending motion", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const previous = globalThis.WebSocket;
  let socket;
  globalThis.window = { location: { href: "http://localhost:5173/" }, setTimeout, clearTimeout };
  globalThis.WebSocket = class extends EventTarget {
    constructor() {
      super();
      socket = this;
    }
    close() {}
  };
  const controller = new AbortController();
  t.after(() => {
    controller.abort();
    globalThis.WebSocket = previous;
    delete globalThis.window;
  });
  const pad = [];
  const motion = [];
  const samples = [];
  let recenters = 0;
  listenForPhoneInput(
    controller.signal,
    (...args) => pad.push(args),
    (q, a) => { motion.push(q); samples.push(a); },
    () => { recenters++; },
  );
  const send = message => socket.dispatchEvent(new MessageEvent("message", {
    data: JSON.stringify(message),
  }));
  const frame = { type: "motion", orientation: { x: 0, y: 0, z: 0, w: 2 } };
  send({ type: "input", buttons: ["a"], stickX: 0.75, stickY: -0.25 });
  send(frame);
  assert.equal(motion[0].w, 1);
  t.mock.timers.tick(501);
  assert.equal(motion.at(-1), null);
  assert.deepEqual(pad, [[new Set(["A"]), 0.75, -0.25]]);
  send(frame);
  send({ type: "motion", orientation: { x: 0, y: 0, z: 0, w: 0 } });
  assert.equal(motion.at(-1), null);
  send(frame);
  send({ type: "controller-disconnected" });
  assert.deepEqual(pad.at(-1), [null, 0, 0]);
  t.mock.timers.tick(501);
  assert.equal(motion.length, 5);
  const swing = { ...frame, timestamp: 10, acceleration: { x: 2, y: 0, z: 0 },
    gravity: { x: 0, y: 0, z: -1 } };
  send(swing);
  assert.deepEqual(samples.at(-1), { x: 2, y: 0, z: 1 });
  t.mock.timers.tick(150);
  const padCount = pad.length;
  const sampleCount = samples.length;
  send({ type: "recenter-ir" });
  assert.equal(recenters, 1);
  assert.equal(pad.length, padCount);
  assert.equal(samples.length, sampleCount);
  send({ ...swing, timestamp: 9 });
  t.mock.timers.tick(51);
  assert.equal(samples.at(-1), null);
  assert.equal(motion.at(-1).w, 1);
  controller.abort();
  send({ type: "recenter-ir" });
  assert.equal(recenters, 1);
  send(frame);
  t.mock.timers.tick(501);
  assert.equal(motion.length, 7);
});
