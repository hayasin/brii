import { useEffect, useRef, useState } from "react";
import type { ConsoleSession } from "../useConsoleSession";
import type { AccelerationG } from "../phoneAcceleration";
import type { Quaternion } from "three";
import { projectPointer } from "./motionPointer";
import "./EmulatorView.css";

interface EmulatorViewProps {
  session: ConsoleSession;
  file: File;
  onExit: () => void;
}

async function getWiiCoreId() {
  if (new URLSearchParams(window.location.search).get("coreid")) return;

  const response = await fetch("/emulator/build/mac-coreid", {
    cache: "no-store",
  });

  const id = response.ok ? (await response.text()).trim() : "";

  if (!/^[a-f0-9]{64}$/.test(id)) {
    throw new Error(
      "Wii core unavailable. Check the emulator server and run npm run build:mac in emulator.",
    );
  }

  return id;
}

function toPadByte(value: number) {
  if (!Number.isFinite(value)) return 128;

  const clamped = Math.max(-1, Math.min(1, value));

  return Math.round(128 + clamped * 96);
}

export default function EmulatorView({
  session,
  file,
  onExit,
}: EmulatorViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cleanup = useRef<() => void>(() => {});

  const pointerStatus = useRef<HTMLSpanElement>(null);
  const testIR = useRef(() => {});
  const [ready, setReady] = useState(false);
  const recenter = useRef(() => {});
  const sensitivity = useRef(1);
  const [gain, setGain] = useState(1);
  const [tracking, setTracking] = useState(false);
  const [started, setStarted] = useState(false);
  const [error, setError] = useState("");
  // P1 shares its pad with the keyboard. Other remotes stay independent.
  const playerOne = session.feeds[0];
  const connectedPhones = session.players.length;

  useEffect(() => () => cleanup.current(), []);

  async function loadGame() {
    const canvas = canvasRef.current;

    if (!canvas || started) return;

    setStarted(true);

    const listeners = new AbortController();
    const { signal } = listeners;

    cleanup.current = () => listeners.abort();

    try {
      const path = "/emulator/src/core-host.js";
      const inputPath = "/emulator/src/input.js";
      const audioPath = "/emulator/src/audio.js";

      const [
        { EmulatorHost },
        { resolveKeyboardButton, inputStateFromPressed, mergePressedSets },
        { AudioController },
        defaultCoreId,
      ] = await Promise.all([
        import(/* @vite-ignore */ path),
        import(/* @vite-ignore */ inputPath),
        import(/* @vite-ignore */ audioPath),
        getWiiCoreId(),
      ]);

      if (signal.aborted) return;

      const host = new EmulatorHost({
        canvas,
        defaultVideo: "wgpu",
        defaultCoreId,
        onStatus: console.log,
      });

      const audio = new AudioController();

      cleanup.current = () => {
        listeners.abort();
        host.setAudioMuted(true);
        void audio.setMuted(true);
        host.pause();
      };

      await host.init();

      if (signal.aborted) return;

      await host.mountFile(file);

      if (signal.aborted) return;

      if (
        host.mode !== "dolphin" ||
        !host.upstreamCoreBuild.candidate ||
        host.adapter.coreUrl !== host.upstreamCoreBuild.coreUrl
      ) {
        throw new Error(
          "Could not load the selected Wii core. Check the emulator server and reload.",
        );
      }

      // Keyboard and phone input state

      const keyboard = new Set<string>();
      let phone = new Set<string>();

      let phoneStickX = 0;
      let phoneStickY = 0;

      let reference: Quaternion | null = null;
      let current: Quaternion | null = null;
      let acceleration: AccelerationG | null = null;

      let testX: number | undefined;
      let testTimer: number | undefined;
      let nextReadout = 0;

      function syncInput() {
        const hit = reference && current && projectPointer(reference, current, sensitivity.current);
        const pointer = testX !== undefined
          ? { x: testX, y: 0.5, visible: true }
          : hit?.inside ? { x: hit.x, y: hit.y, visible: true } : null;
        const pressed = mergePressedSets(keyboard, phone);

        host.setInputState(
          inputStateFromPressed(pressed, {
            pointer,
            acceleration,
            stickX: toPadByte(phoneStickX),
            stickY: toPadByte(phoneStickY),
          }),
        );

        // Show the actual input sent to the host without rendering React on every sample.
        const now = performance.now();
        if (pointerStatus.current && (now >= nextReadout || !current)) {
          const label = testX !== undefined ? "Test" : "IR";
          const status = pointer
            ? `${label}  X ${pointer.x.toFixed(2)}  Y ${pointer.y.toFixed(2)}`
            : current ? "IR off screen" : "Waiting for motion";
          if (pointerStatus.current.textContent !== status) pointerStatus.current.textContent = status;
          nextReadout = now + 120;
        }
      }

      testIR.current = () => {
        if (signal.aborted || testTimer !== undefined) return;
        // Exercise the same host and worker as live motion. Keep button and stick input live.
        const positions = [0.5, 0.25, 0.75, 0.5];
        function step() {
          testX = positions.shift();
          nextReadout = 0;
          syncInput();
          testTimer = testX === undefined ? undefined : window.setTimeout(step, 900);
        }
        step();
      };

      recenter.current = () => {
        reference = current;
        nextReadout = 0;
        syncInput();
      };

      function resetMotion() {
        reference = current = null;
        acceleration = null;
        setTracking(false);
      }

      function releaseInput() {
        window.clearTimeout(testTimer);
        testTimer = testX = undefined;
        resetMotion();
        keyboard.clear();
        phone.clear();

        phoneStickX = 0;
        phoneStickY = 0;

        syncInput();
      }

      // Start hidden until a valid motion sample arrives.
      syncInput();

      // Phone controller

      playerOne.subscribe(
        signal,
        (buttons, stickX = 0, stickY = 0) => {
          if (!buttons) resetMotion();
          phone = new Set(buttons);

          phoneStickX = buttons === null ? 0 : stickX;
          phoneStickY = buttons === null ? 0 : stickY;

          syncInput();
        },
        (attitude, sample, calibration) => {
          if (attitude) {
            if (!current) setTracking(true);
            current = attitude;
            reference = calibration;
          } else {
            resetMotion();
          }
          // Motion remains useful when pointing away or attitude is unavailable.
          acceleration = sample;
          syncInput();
        },
        recenter.current,
      );

      // Additional slots attach on pairing, even before the first button press.
      session.feeds.forEach((feed, index) => {
        if (index === 0) return;
        let buttons: Set<string> | null = null;
        let x = 0, y = 0;
        let pose: Quaternion | null = null;
        let origin: Quaternion | null = null;
        let accel: AccelerationG | null = null;
        function publish() {
          if (!buttons) return;
          const hit = origin && pose && projectPointer(origin, pose, sensitivity.current);
          host.setRemoteInput(index, inputStateFromPressed(buttons, {
            stickX: toPadByte(x), stickY: toPadByte(y),
            pointer: hit?.inside ? { x: hit.x, y: hit.y, visible: true } : null,
            acceleration: accel,
          }));
        }
        feed.subscribe(signal, (pressed, stickX, stickY) => {
          buttons = pressed;
          x = stickX;
          y = stickY;
          if (!pressed) {
            pose = origin = accel = null;
            host.setRemoteInput(index, null);
            return;
          }
          publish();
        }, (attitude, sample, calibration) => {
          pose = attitude;
          origin = calibration;
          accel = sample;
          publish();
        }, calibration => {
          origin = calibration;
          publish();
        });
      });

      // Keyboard controller

      function updateInput(event: KeyboardEvent) {
        const button = resolveKeyboardButton(event.code);

        if (!button) return;

        event.preventDefault();

        if (event.repeat) return;

        if (event.type === "keydown") {
          keyboard.add(button);
        } else {
          keyboard.delete(button);
        }

        syncInput();
      }

      window.addEventListener("keydown", updateInput, { signal });
      window.addEventListener("keyup", updateInput, { signal });
      window.addEventListener("blur", releaseInput, { signal });

      signal.addEventListener("abort", releaseInput, {
        once: true,
      });

      // Audio

      audio.setSource((frames: number) => host.mixAudio(frames));

      audio.setTransportBridge((config: unknown) =>
        host.configureAudioWorklet(config),
      );

      await audio.setMuted(false);

      if (signal.aborted) return;

      host.setAudioMuted(false);

      // Start emulator

      host.start();
      setReady(true);

      console.log("Renderer", host.videoBackend);
    } catch (err) {
      cleanup.current();

      setError(
        err instanceof Error
          ? err.message
          : "Failed to load the game.",
      );
    }
  }

  return (
    <div className="game-view">
      <header className="game-header">
        <button className="back-button" onClick={onExit}>
          ← Game library
        </button>

        <div className="game-logo">brii.</div>

        {ready && (
          <div className="keyboard-hints">
            <button className="back-button" onClick={() => testIR.current()}>Test IR</button>
            <span ref={pointerStatus} style={{ minWidth: "18ch", fontVariantNumeric: "tabular-nums" }}>
              Waiting for motion
            </span>
          </div>
        )}

        {tracking && (
          <div className="keyboard-hints">
            <button className="back-button" onClick={playerOne.recenter}>
              Recenter IR
            </button>
            <label>IR sensitivity {gain.toFixed(1)}×
              <input type="range" min="0.2" max="3" step="0.1"
                value={gain}
                onChange={event => {
                  sensitivity.current = event.target.valueAsNumber;
                  setGain(sensitivity.current);
                }} />
            </label>
          </div>
        )}

        <div className="phone-status">
          <span>{connectedPhones}/4</span>

          {Array.from({ length: 4 }, (_, i) => (
            <div
              key={i}
              className={`phone-icon ${
                session.players.includes(i + 1) ? "connected" : ""
              }`}
              aria-label={`Controller ${i + 1}: ${
                session.players.includes(i + 1)
                  ? "connected"
                  : "disconnected"
              }`}
            />
          ))}
        </div>
      </header>

      <main className="game-screen">
        <canvas ref={canvasRef} width={640} height={456} />

        {!started && (
          <button className="play-button" onClick={loadGame}>
            ▶ Play game
          </button>
        )}

        {error && <p className="game-error">{error}</p>}
      </main>

      <footer className="game-footer">
        <span>{file.name.replace(/\.[^.]+$/, "")}</span>

        <div className="keyboard-hints">
          <kbd>X</kbd> A
          <kbd>Z</kbd> B
        </div>
      </footer>
    </div>
  );
}
