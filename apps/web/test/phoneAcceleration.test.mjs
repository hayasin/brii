import assert from "node:assert/strict";
import test from "node:test";
import { parsePhoneState } from "../src/phoneInput.ts";

const flat = [0, 0, -1];
const vector = ([x, y, z]) => ({ x, y, z });
function sample(user, gravity = flat) {
  let result;
  parsePhoneState(JSON.stringify({
    type: "motion", acceleration: vector(user), gravity: vector(gravity),
  }), (attitude, acceleration) => {
    assert.equal(attitude, null);
    result = acceleration;
  });
  return result && [result.x, result.y, result.z].map(n => n || 0);
}

test("face up, face down, right edge down, nose up and free fall", () => {
  const rest = [0, 0, 0];
  assert.deepEqual(sample(rest), [0, 0, 1]);
  assert.deepEqual(sample(rest, [0, 0, 1]), [0, 0, -1]);
  assert.deepEqual(sample(rest, [1, 0, 0]), [1, 0, 0]);
  assert.deepEqual(sample(rest, [0, -1, 0]), [0, -1, 0]);
  assert.deepEqual(sample([0, 0, 1]), rest);
});

test("a reversal preserves both swing lobes and adds gravity just once", () => {
  const pulse = [[0, 0, 0], [-0.5, 0.25, 0], [-2, 1, -0.5], [2, -1, 0.5], [0, 0, 0]];
  assert.deepEqual(pulse.map(a => sample(a)), [
    [0, 0, 1], [-0.5, 0.25, 1], [-2, 1, 1.5], [2, -1, 0.5], [0, 0, 1],
  ]);
  assert.equal(sample([NaN, 1, 1]), null);
  assert.equal(sample([1, 2, 3], [0, 0, 0]), null);
});
