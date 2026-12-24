import assert from "node:assert/strict";
import test from "node:test";
import { Quaternion, Vector3 } from "three";
import { projectPointer } from "../src/components/motionPointer.ts";

const right = new Vector3(1, 0, 0);
const forward = new Vector3(0, 1, 0);
const up = new Vector3(0, 0, 1);
const rotate = (axis, degrees) => new Quaternion().setFromAxisAngle(axis, degrees * Math.PI / 180);
const neutral = rotate(up, 67).multiply(rotate(right, -12));
const pose = delta => neutral.clone().multiply(delta);
const aim = (delta, gain = 1) => projectPointer(neutral, pose(delta), gain);

function check(point, x, y) {
  assert.ok(point.inside);
  assert.ok(Math.abs(point.x - x) < 1e-10);
  assert.ok(Math.abs(point.y - y) < 1e-10);
}

test("recenter captures a new pose and roll preserves aim", () => {
  const next = pose(rotate(up, 15));
  assert.ok(projectPointer(neutral, next, 1).x < 0.5);
  check(projectPointer(next, next, 1), 0.5, 0.5);
  check(aim(rotate(forward, 90)), 0.5, 0.5);
});

test("clockwise turns move right and sensitivity scales displacement", () => {
  const offset = Math.tan(Math.PI / 18) * Math.sqrt(3) / 2;
  check(aim(rotate(up, -10)), 0.5 + offset, 0.5);
  check(aim(rotate(up, 10), 2), 0.5 - 2 * offset, 0.5);
});

test("lifting the top edge decreases screen Y", () => {
  const offset = Math.tan(Math.PI / 18) * Math.sqrt(3) / 2 * 16 / 9;
  check(aim(rotate(right, 10)), 0.5, 0.5 - offset);
  check(aim(rotate(right, -10)), 0.5, 0.5 + offset);
});

test("diagonal ray reaches the upper right quadrant", () => {
  const target = new Vector3(0.2, 1, 0.1).normalize();
  check(aim(new Quaternion().setFromUnitVectors(forward, target)),
    0.5 + 0.1 * Math.sqrt(3), 0.5 - 0.05 * Math.sqrt(3) * 16 / 9);
});

test("outside coordinates clamp and sideways or backward rays have no hit", () => {
  const outside = aim(rotate(up, -45));
  assert.equal(outside.inside, false);
  assert.equal(outside.x, 1);
  assert.equal(aim(rotate(right, 25)).inside, false);
  assert.equal(aim(rotate(up, 90)), null);
  assert.equal(aim(rotate(up, 180)), null);
});
