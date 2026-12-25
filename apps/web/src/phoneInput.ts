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

  return parseMessage(message, onMotion, onRecenter);
}

function parseMessage(
  message: Record<string, unknown> | null,
  onMotion?: Parameters<typeof parsePhoneState>[1],
  onRecenter?: () => void,
): PhoneInputState | null | undefined {
  if (message?.type === "recenter-ir") {
    onRecenter?.();
    return;
  }

  if (message?.type === "motion") {
    onMotion?.(
      readAttitude(message.orientation),
      phoneAcceleration(message.acceleration ?? message.userAcceleration, message.gravity),
      message.timestamp as number | undefined,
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

export interface SessionStatus {
  code: string | null;
  players: number[];
  error: string | null;
  connection: "connecting" | "connected" | "disconnected";
}

type Attitude = ReturnType<typeof readAttitude>;
type Listener = {
  input: (buttons: Set<string> | null, stickX: number, stickY: number) => void;
  motion: (attitude: Attitude, acceleration: AccelerationG | null, reference: Attitude) => void;
  recenter: (reference: Attitude) => void;
};

// One independent clock, calibration and cached input per physical phone.
export function createPlayerFeed() {
  const listeners = new Set<Listener>();
  let pad: PhoneInputState | null = null;
  let current: Attitude = null;
  let reference: Attitude = null;
  let sample: AccelerationG | null = null;

  function onMotion(attitude: Attitude, acceleration: AccelerationG | null) {
    current = attitude;
    reference = attitude ? reference ?? attitude : null;
    sample = acceleration;
    for (const listener of listeners) listener.motion(current, sample, reference);
  }

  function recenter() {
    reference = current;
    for (const listener of listeners) listener.recenter(reference);
  }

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
    current = reference = sample = pad = null;
    for (const listener of listeners) listener.input(null, 0, 0);
  }

  return {
    connect() {
      pad = { buttons: new Set(), stickX: 0, stickY: 0 };
      for (const listener of listeners) listener.input(pad.buttons, 0, 0);
    },
    disconnect,
    recenter,
    receive(message: Record<string, unknown>) {
      const state = parseMessage(message, motion, recenter);
      if (!state) return;
      pad = state;
      for (const listener of listeners) listener.input(state.buttons, state.stickX, state.stickY);
    },
    subscribe(signal: AbortSignal, input: Listener["input"], motion: Listener["motion"],
              recentered: Listener["recenter"]) {
      if (signal.aborted) return;
      const listener = { input, motion, recenter: recentered };
      listeners.add(listener);
      signal.addEventListener("abort", () => listeners.delete(listener), { once: true });
      input(pad?.buttons ?? null, pad?.stickX ?? 0, pad?.stickY ?? 0);
      motion(current, sample, reference);
    },
  };
}

export function createPlayerFeeds() {
  return Array.from({ length: 4 }, createPlayerFeed);
}

export function listenForPhoneInput(
  signal: AbortSignal,
  feeds: ReturnType<typeof createPlayerFeeds>,
  onStatus: (status: SessionStatus) => void,
) {
  const endpoint = import.meta.env?.VITE_WS_URL?.trim() ||
    (import.meta.env?.PROD ? "wss://brii-server.onrender.com/ws" : "");
  const url = new URL(endpoint || "/ws", window.location.href);
  if (!endpoint) {
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    url.port = "8081";
  }
  url.searchParams.set("role", "console");

  let socket: WebSocket | undefined;
  let handshake: number | undefined;
  let retry: number | undefined;

  function connect() {
    if (signal.aborted) return;

    const players = new Set<number>();
    let code: string | null = null;
    let error = "Console disconnected";
    socket = new WebSocket(url);
    handshake = window.setTimeout(() => {
      error = "Console session timed out";
      socket?.close();
    }, 8000);

    socket.addEventListener(
      "message",
      (event) => {
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }
        switch (message?.type) {
          case "session-created":
            window.clearTimeout(handshake);
            code = message.code;
            onStatus({ code, players: [], error: null, connection: "connected" });
            return;
          case "error":
            error = "Session unavailable";
            return;
        }
        const player = message?.player;
        if (!code || !Number.isInteger(player) || player < 1 || player > feeds.length) return;
        const feed = feeds[player - 1];
        if (message.type === "controller-connected") {
          if (!players.has(player)) feed.connect();
          players.add(player);
        } else if (message.type === "controller-disconnected") {
          players.delete(player);
          feed.disconnect();
        } else {
          if (players.has(player)) feed.receive(message);
          return;
        }
        onStatus({ code, players: [...players].sort(), error: null, connection: "connected" });
      },
      { signal },
    );

    socket.addEventListener(
      "close",
      () => {
        window.clearTimeout(handshake);
        for (const feed of feeds) feed.disconnect();
        onStatus({ code: null, players: [], error, connection: "disconnected" });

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
      for (const feed of feeds) feed.disconnect();
      window.clearTimeout(handshake);
      window.clearTimeout(retry);
      socket?.close();
    },
    { once: true },
  );
}
