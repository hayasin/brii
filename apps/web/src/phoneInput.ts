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
): PhoneInputState | null | undefined {
  if (typeof data !== "string") return;

  let message;

  try {
    message = JSON.parse(data);
  } catch {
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
) {
  const url = new URL("/ws", window.location.href);

  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.port = "8081";

  let socket: WebSocket | undefined;
  let retry: number | undefined;

  function connect() {
    if (signal.aborted) return;

    socket = new WebSocket(url);

    socket.addEventListener(
      "message",
      (event) => {
        const state = parsePhoneState(event.data);

        if (state === undefined) return;

        if (state === null) {
          onInput(null, 0, 0);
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
        onInput(null, 0, 0);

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
      window.clearTimeout(retry);
      socket?.close();
    },
    { once: true },
  );
}