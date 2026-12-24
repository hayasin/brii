import { useEffect, useRef, useState } from "react";
import { listenForPhoneInput } from "../phoneInput";
import "./EmulatorView.css";

interface EmulatorViewProps {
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
  file,
  onExit,
}: EmulatorViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cleanup = useRef<() => void>(() => {});

  const [started, setStarted] = useState(false);
  const [error, setError] = useState("");
  const [connectedPhones, setConnectedPhones] = useState(0);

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

      function syncInput() {
        const pressed = mergePressedSets(keyboard, phone);

        host.setInputState(
          inputStateFromPressed(pressed, {
            stickX: toPadByte(phoneStickX),
            stickY: toPadByte(phoneStickY),
          }),
        );
      }

      function releaseInput() {
        keyboard.clear();
        phone.clear();

        phoneStickX = 0;
        phoneStickY = 0;

        syncInput();
      }

      // Phone controller

      listenForPhoneInput(
        signal,
        (buttons, stickX = 0, stickY = 0) => {
          phone = buttons ?? new Set<string>();

          phoneStickX = buttons === null ? 0 : stickX;
          phoneStickY = buttons === null ? 0 : stickY;

          setConnectedPhones(buttons === null ? 0 : 1);

          syncInput();
        },
      );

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
          ← Home
        </button>

        <div className="game-logo">brii.</div>

        <div className="phone-status">
          <span>{connectedPhones}/4</span>

          {Array.from({ length: 4 }, (_, i) => (
            <div
              key={i}
              className={`phone-icon ${
                i < connectedPhones ? "connected" : ""
              }`}
              aria-label={`Controller ${i + 1}: ${
                i < connectedPhones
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
        <span>{file.name.replace(/\.wbfs$/i, "")}</span>

        <div className="keyboard-hints">
          <kbd>X</kbd> A
          <kbd>Z</kbd> B
        </div>
      </footer>
    </div>
  );
}