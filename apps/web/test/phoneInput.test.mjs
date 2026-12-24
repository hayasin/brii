import assert from "node:assert/strict";
import test from "node:test";
import { createPlayerFeeds, listenForPhoneInput, parsePhoneInput } from "../src/phoneInput.ts";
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
  const feeds = createPlayerFeeds();
  listenForPhoneInput(controller.signal, feeds, () => {});
  feeds[0].subscribe(
    controller.signal,
    (...args) => pad.push(args),
    (q, a) => { motion.push(q); samples.push(a); },
    () => { recenters++; },
  );
  const send = message => socket.dispatchEvent(new MessageEvent("message", {
    data: JSON.stringify({ player: 1, ...message }),
  }));
  pad.length = motion.length = samples.length = 0;
  send({ type: "session-created", code: "012345" });
  send({ type: "controller-connected" });
  const frame = { type: "motion", orientation: { x: 0, y: 0, z: 0, w: 2 } };
  send({ type: "input", buttons: ["a"], stickX: 0.75, stickY: -0.25 });
  send(frame);
  assert.equal(motion[0].w, 1);
  t.mock.timers.tick(501);
  assert.equal(motion.at(-1), null);
  assert.deepEqual(pad, [[new Set(), 0, 0], [new Set(["A"]), 0.75, -0.25]]);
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
  send({ type: "controller-connected" });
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

test("session loss releases held controls and cancels motion before retry", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const previous = globalThis.WebSocket;
  const sockets = [];
  globalThis.window = { location: { href: "http://localhost:5173/" }, setTimeout, clearTimeout };
  globalThis.WebSocket = class extends EventTarget {
    constructor(url) {
      super();
      assert.equal(url.href, "ws://localhost:8081/ws?role=console");
      sockets.push(this);
    }
    close() { this.dispatchEvent(new Event("close")); }
  };
  const controller = new AbortController();
  t.after(() => {
    controller.abort();
    globalThis.WebSocket = previous;
    delete globalThis.window;
  });
  const states = [], inputs = [], samples = [];
  const feeds = createPlayerFeeds();
  listenForPhoneInput(controller.signal, feeds, state => states.push(state));
  feeds[0].subscribe(controller.signal, (...args) => inputs.push(args),
    (...args) => samples.push(args), () => {});
  samples.length = 0;
  const send = message => sockets[0].dispatchEvent(new MessageEvent("message", {
    data: JSON.stringify(message),
  }));
  send({ type: "session-created", code: "001234" });
  send({ type: "controller-connected", player: 1 });
  assert.equal(states.at(-1).code, "001234");
  assert.deepEqual(states.at(-1).players, [1]);
  send({ type: "input", player: 1, buttons: ["a"], stickX: 1 });
  send({ type: "motion", player: 1, orientation: { x: 0, y: 0, z: 0, w: 1 } });
  sockets[0].close();
  assert.deepEqual(inputs.at(-1), [null, 0, 0]);
  assert.equal(states.at(-1).code, null);
  assert.deepEqual(states.at(-1).players, []);
  assert.equal(states.at(-1).connection, "disconnected");
  t.mock.timers.tick(2000);
  assert.equal(samples.length, 1);
  assert.equal(sockets.length, 2);
  controller.abort();
  t.mock.timers.tick(10000);
  assert.equal(sockets.length, 2);
});

test("four phones have independent pad, calibration, timestamps and expiry", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  globalThis.window = { setTimeout, clearTimeout };
  t.after(() => { delete globalThis.window; });
  const feeds = createPlayerFeeds();
  const snapshot = feed => {
    const result = {};
    const listener = new AbortController();
    feed.subscribe(listener.signal,
      (buttons, x) => Object.assign(result, { buttons, x }),
      (q, accel, reference) => Object.assign(result, { q, accel, reference }),
      () => {});
    listener.abort();
    return result;
  };
  const swing = (x, timestamp) => ({
    type: "motion", timestamp, orientation: { x, y: 0, z: 0, w: 1 },
    acceleration: { x, y: 0, z: 0 }, gravity: { x: 0, y: 0, z: -1 },
  });
  feeds.forEach((feed, i) => {
    feed.receive({ type: "input", buttons: [["a","b","one","two"][i]], stickX: i / 4 });
    feed.receive(swing(0, 50 - i));
    feed.receive(swing(i + 1, 51 - i));
  });
  feeds[1].receive({ type: "recenter-ir" });
  feeds.forEach((feed, i) => {
    const state = snapshot(feed);
    assert.deepEqual(state.buttons, new Set([["A","B","X","Y"][i]]));
    assert.equal(state.x, i / 4);
    assert.equal(state.accel.x, i + 1);
    assert.equal(state.reference === state.q, i === 1);
  });
  t.mock.timers.tick(160);
  feeds[2].receive(swing(5, 60));
  feeds[1].disconnect();
  assert.equal(snapshot(feeds[1]).buttons, null);
  assert.equal(snapshot(feeds[1]).reference, null);
  feeds[1].receive(swing(6, 1));
  t.mock.timers.tick(50);
  assert.deepEqual(feeds.map(feed => snapshot(feed).accel?.x), [undefined, 6, 5, undefined]);
  t.mock.timers.tick(300);
  assert.deepEqual(feeds.map(feed => !!snapshot(feed).q), [false, true, true, false]);
  feeds.forEach(feed => feed.disconnect());
});
