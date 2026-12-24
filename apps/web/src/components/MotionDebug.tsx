import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

import { projectPointer, screenAspect } from "./motionPointer";
import "./MotionDebug.css";

import type { ConsoleSession } from "../useConsoleSession";

export default function MotionDebug({ session }: { session: ConsoleSession }) {
  const containerRef = useRef<HTMLDivElement>(null);

  const [current, setCurrent] = useState<THREE.Quaternion | null>(null);
  const [reference, setReference] = useState<THREE.Quaternion | null>(null);
  const [sensitivity, setSensitivity] = useState(1);
  const pointer = reference && current && projectPointer(reference, current, sensitivity);
  const [player, setPlayer] = useState(1);
  const feed = session.feeds[player - 1];

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();

    scene.background = new THREE.Color("#14191f");

    const camera = new THREE.PerspectiveCamera(
      45, 1, 0.1, 100
    );

    camera.position.set(3, 2, 4);
    camera.lookAt(0, 0, 0);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
    });

    renderer.setSize(400, 400);
    container.appendChild(renderer.domElement);

    const geometry = new THREE.BoxGeometry(1, 1, 1);

    const materials = [
      "#ef4444",
      "#991b1b",
      "#22c55e",
      "#166534",
      "#3b82f6",
      "#1e40af",
    ].map(
      (color) => new THREE.MeshBasicMaterial({ color })
    );

    const cube = new THREE.Mesh(geometry, materials);
    scene.add(cube);

    renderer.render(scene, camera);

    const controller = new AbortController();

    function reset() {
      cube.quaternion.identity();
      renderer.render(scene, camera);
      setCurrent(null);
      setReference(null);
    }
    feed.subscribe(controller.signal, buttons => {
      if (!buttons) reset();
    }, (attitude, _, calibration) => {
      if (!attitude) return reset();
      cube.quaternion.copy(attitude);
      setCurrent(attitude);
      setReference(calibration);
      renderer.render(scene, camera);
    }, setReference);

    return () => {
      controller.abort();
      geometry.dispose();
      materials.forEach((material) => material.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [feed]);

  return (
    <main className="motion-debug">
      <h1>Virtual IR pointer</h1>
      <p>{session.code ?? session.error ?? "Connecting…"}</p>
      <label>Inspect player{" "}
        <select value={player} onChange={event => setPlayer(Number(event.target.value))}>
          {session.feeds.map((_, i) => (
            <option key={i} value={i + 1}>P{i + 1} · {session.players.includes(i + 1) ? "Connected" : "Empty"}</option>
          ))}
        </select>
      </label>
      <p>Hold the phone screen up, aim its top edge at the center of the monitor and press Recenter.</p>
      <div className="motion-panels">
        <div ref={containerRef} aria-label="Orientation cube" />
        <section>
          <div className="motion-screen" style={{ aspectRatio: screenAspect }}>
            {pointer?.inside && (
              <span style={{ left: pointer.x * 100 + "%", top: pointer.y * 100 + "%" }} />
            )}
          </div>
          <div className="motion-row">
            <strong>{session.error ? "Disconnected" : !current ? "Waiting for motion" :
              pointer?.inside ? "On screen" : "Outside screen"}</strong>
            <code>X {pointer?.x.toFixed(3) ?? "—"} · Y {pointer?.y.toFixed(3) ?? "—"}</code>
          </div>
          <div className="motion-row">
            <button disabled={!current} onClick={feed.recenter}>Recenter</button>
            <label>Sensitivity {sensitivity.toFixed(1)}×
              <input type="range" min="0.2" max="3" step="0.1" value={sensitivity}
                onChange={event => setSensitivity(event.target.valueAsNumber)} />
            </label>
          </div>
        </section>
      </div>
    </main>
  );
}
