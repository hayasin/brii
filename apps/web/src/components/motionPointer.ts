import { Quaternion, Vector3 } from "three";

export const screenAspect = 16 / 9;

export function projectPointer(reference: Quaternion, current: Quaternion, sensitivity: number) {
  // Both attitudes map device axes into the same Core Motion reference frame.
  // Express the current top edge in the phone's recentered frame.
  const relative = reference.clone().invert().multiply(current);
  const direction = new Vector3(0, 1, 0).applyQuaternion(relative);

  // Core Motion right, forward, up -> Three camera right, up, back.
  const ray = new Vector3(direction.x, direction.z, -direction.y);
  if (ray.z >= -1e-6) return null; // No forward intersection.

  // At 1x the screen spans +/-30 degrees horizontally. Screen Y grows down.
  const scale = sensitivity / (-2 * ray.z * Math.tan(Math.PI / 6));
  const x = 0.5 + ray.x * scale;
  const y = 0.5 - ray.y * scale * screenAspect;
  return {
    inside: x >= 0 && x <= 1 && y >= 0 && y <= 1,
    x: Math.min(1, Math.max(0, x)),
    y: Math.min(1, Math.max(0, y)),
  };
}

export function readAttitude(value: unknown): Quaternion | null {
  if (!value || typeof value !== "object") return null;
  const { x, y, z, w } = value as Partial<Quaternion>;
  if (![x, y, z, w].every(Number.isFinite)) return null;
  const q = new Quaternion(x, y, z, w);
  const norm = q.lengthSq();
  return norm > 0 && Number.isFinite(norm) ? q.normalize() : null;
}
