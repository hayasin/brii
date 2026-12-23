import { useRef } from "react";

interface EmulatorViewProps {
  file: File;
}

export default function EmulatorView({
  file,
}: EmulatorViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  async function loadGame() {
    if (!canvasRef.current) return;

    const path = "/emulator/src/core-host.js";

    const { EmulatorHost } = await import(
      /* @vite-ignore */ path
    );

    const host = new EmulatorHost({
      canvas: canvasRef.current,
      onStatus: console.log,
    });

    await host.init();
    await host.mountFile(file);

    host.start();
  }

  return (
    <div>
      <button onClick={loadGame}>
        Load Game
      </button>

      <canvas
        ref={canvasRef}
        width={640}
        height={456}
      />
    </div>
  );
}