import { useEffect, useRef, useState } from "react";
import "./EmulatorView.css";

interface EmulatorViewProps {
  file: File;
  onExit: () => void;
  connectedPhones?: number;
}

async function getWiiCoreId() {
  if (new URLSearchParams(window.location.search).get("coreid")) return;

  // The bundled core predates Wii Remote input. Follow the same build as npm run play.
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

export default function EmulatorView({
  file,
  onExit,
  connectedPhones = 0,
}: EmulatorViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cleanup = useRef<() => void>(() => {});
  const [started, setStarted] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => () => cleanup.current(), []);

  async function loadGame() {
    const canvas = canvasRef.current;

    if (!canvas || started) return;
    setStarted(true);

    try {
      const path = "/emulator/src/core-host.js";
      const inputPath = "/emulator/src/input.js";
      const audioPath = "/emulator/src/audio.js";
      const [
        { EmulatorHost },
        { resolveKeyboardButton, inputStateFromPressed },
        { AudioController },
        defaultCoreId,
      ] = await Promise.all([
        import(/* @vite-ignore */ path),
        import(/* @vite-ignore */ inputPath),
        import(/* @vite-ignore */ audioPath),
        getWiiCoreId(),
      ]);

      const host = new EmulatorHost({
        canvas,
        defaultVideo: "wgpu",
        defaultCoreId,
        onStatus: console.log,
      });
      const listeners = new AbortController();
      cleanup.current = () => {
        listeners.abort();
        host.setAudioMuted(true);
        void audio.setMuted(true);
        host.pause();
      };

      await host.init();
      if (listeners.signal.aborted) return;
      await host.mountFile(file);
      if (listeners.signal.aborted) return;
      if (
        host.mode !== "dolphin" ||
        !host.upstreamCoreBuild.candidate ||
        host.adapter.coreUrl !== host.upstreamCoreBuild.coreUrl
      ) {
        throw new Error(
          "Could not load the selected Wii core. Check the emulator server and reload.",
        );
      }

      const pressed = new Set<string>();
      function updateInput(event: KeyboardEvent) {
        const button = resolveKeyboardButton(event.code);
        if (!button) return;
        event.preventDefault();
        if (event.repeat) return;

        if (event.type === "keydown") pressed.add(button);
        else pressed.delete(button);
        host.setInputState(inputStateFromPressed(pressed));
      }

      const { signal } = listeners;
      window.addEventListener("keydown", updateInput, { signal });
      window.addEventListener("keyup", updateInput, { signal });
      window.addEventListener(
        "blur",
        () => {
          pressed.clear();
          host.setInputState(inputStateFromPressed(pressed));
        },
        { signal },
      );

      const audio = new AudioController();

      audio.setSource((frames: number) => host.mixAudio(frames));

      audio.setTransportBridge((config: unknown) =>
        host.configureAudioWorklet(config),
      );

      await audio.setMuted(false);
      host.setAudioMuted(false);

      host.start();
      console.log("Renderer", host.videoBackend);
    } catch (err) {
      cleanup.current();
      setError(err instanceof Error ? err.message : "Failed to load the game.");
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
              className={`phone-icon ${i < connectedPhones ? "connected" : ""}`}
              aria-label={`Controller ${i + 1}: ${
                i < connectedPhones ? "connected" : "disconnected"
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
          <kbd>X</kbd> A<kbd>Z</kbd> B
        </div>
      </footer>
    </div>
  );
}
