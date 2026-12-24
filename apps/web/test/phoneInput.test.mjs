import assert from "node:assert/strict";
import test from "node:test";
import { parsePhoneInput } from "../src/phoneInput.ts";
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
