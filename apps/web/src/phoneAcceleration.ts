export interface AccelerationG {
  x: number;
  y: number;
  z: number;
}

function isVector(value: unknown): value is AccelerationG {
  if (!value || typeof value !== "object") return false;
  const { x, y, z } = value as Partial<AccelerationG>;
  return [x, y, z].every(Number.isFinite);
}

// The Swift "acceleration" field is userAcceleration, in g, in device axes.
// With the phone's top edge at the IR end and display at the button face,
// Core Motion's apparent gravity maps to Dolphin's left/back/up convention.
export function phoneAcceleration(user: unknown, gravity: unknown): AccelerationG | null {
  if (!isVector(user) || !isVector(gravity)) return null;
  const magnitude = Math.hypot(gravity.x, gravity.y, gravity.z);
  if (magnitude < 0.9 || magnitude > 1.1) return null;
  const sample = {
    x: user.x + gravity.x,
    y: user.y + gravity.y,
    z: -(user.z + gravity.z),
  };
  return isVector(sample) ? sample : null;
}
