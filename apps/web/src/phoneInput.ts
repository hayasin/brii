import { readAttitude } from "./components/motionPointer.ts";

import { phoneAcceleration, type AccelerationG } from "./phoneAcceleration.ts";

type MotionHandler = (
  attitude: ReturnType<typeof readAttitude>,
  acceleration: AccelerationG | null,
) => void;

// The Wii core reads the same digital controls as the GameCube pad.
const phoneButtons = new Map([
  ["a", "A"],
  ["b", "B"],
  ["one", "X"],
  ["two", "Y"],
  ["home", "Z"],
  ["up", "D_UP"],
  ["down", "D_DOWN"],
  ["left", "D_LEFT"],
  ["right", "D_RIGHT"],
]);

interface PhoneInputState {
  buttons: Set<string>;
  stickX: number;
  stickY: number;
}

function parseAxis(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 0;
  }

  return Math.max(-1, Math.min(1, value));
}

// null means the controller disconnected.
// undefined means the message is invalid or unrelated.
export function parsePhoneState(
  data: unknown,
  onMotion?: (attitude: ReturnType<typeof readAttitude>, acceleration: AccelerationG | null, timestamp?: number) => void,
  onRecenter?: () => void,
): PhoneInputState | null | undefined {
  if (typeof data !== "string") return;

  let message;

  try {
    message = JSON.parse(data);
  } catch {
    return;
  }

  if (message?.type === "recenter-ir") {
    onRecenter?.();
    return;
  }

  if (message?.type === "motion") {
    onMotion?.(
      readAttitude(message.orientation),
      phoneAcceleration(message.acceleration ?? message.userAcceleration, message.gravity),
      message.timestamp,
    );
    return;
  }

  if (message?.type === "controller-disconnected") {
    return null;
  }

  if (
    message?.type !== "input" ||
    !Array.isArray(message.buttons)
  ) {
    return;
  }

  const pressed = new Set<string>();

  for (const name of message.buttons) {
    if (typeof name !== "string") return;

    const button = phoneButtons.get(name);

    if (button) {
      pressed.add(button);
    }
  }

  return {
    buttons: pressed,
    stickX: parseAxis(message.stickX),
    stickY: parseAxis(message.stickY),
  };
}

// Preserve compatibility with the existing button-only parser.
export function parsePhoneInput(
  data: unknown,
): Set<string> | null | undefined {
  const state = parsePhoneState(data);

  if (state === null || state === undefined) {
    return state;
  }

  return state.buttons;
}

export function listenForPhoneInput(
  signal: AbortSignal,
  onInput: (
    buttons: Set<string> | null,
    stickX?: number,
    stickY?: number,
  ) => void,
  onMotion: MotionHandler,
  onRecenter?: () => void,
) {
  const url = new URL("/ws", window.location.href);

  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.port = "8081";

  let socket: WebSocket | undefined;
  let retry: number | undefined;

  let expiry: number | undefined;
  let accelExpiry: number | undefined;
  let lastTimestamp: number | undefined;

  function clearMotion() {
    window.clearTimeout(expiry);
    window.clearTimeout(accelExpiry);
    lastTimestamp = undefined;
  }

  function motion(attitude: Parameters<MotionHandler>[0], acceleration: AccelerationG | null,
                  timestamp?: number) {
    // Core Motion timestamps are monotonic seconds since phone boot.
    if (timestamp !== undefined) {
      if (!Number.isFinite(timestamp) || (lastTimestamp !== undefined && timestamp <= lastTimestamp)) return;
      lastTimestamp = timestamp;
    }
    window.clearTimeout(expiry);
    window.clearTimeout(accelExpiry);
    // Do not hold a swing peak for the full IR timeout when motion stops.
    if (acceleration) accelExpiry = window.setTimeout(() => onMotion(attitude, null), 200);
    expiry = window.setTimeout(() => {
      clearMotion();
      onMotion(null, null);
    }, 500);
    onMotion(attitude, acceleration);
  }

  function disconnect() {
    clearMotion();
    onInput(null, 0, 0);
  }

  function connect() {
    if (signal.aborted) return;

    socket = new WebSocket(url);

    socket.addEventListener(
      "message",
      (event) => {
        const state = parsePhoneState(event.data, motion, onRecenter);

        if (state === undefined) return;

        if (state === null) {
          disconnect();
          return;
        }

        onInput(
          state.buttons,
          state.stickX,
          state.stickY,
        );
      },
      { signal },
    );

    socket.addEventListener(
      "close",
      () => {
        disconnect();

        if (!signal.aborted) {
          retry = window.setTimeout(connect, 2000);
        }
      },
      { signal },
    );
  }

  connect();

  signal.addEventListener(
    "abort",
    () => {
      clearMotion();
      window.clearTimeout(retry);
      socket?.close();
    },
    { once: true },
  );
}
