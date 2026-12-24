import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

import { projectPointer, screenAspect } from "./motionPointer";
import "./MotionDebug.css";

export default function MotionDebug() {
  const containerRef = useRef<HTMLDivElement>(null);

  const [current, setCurrent] = useState<THREE.Quaternion | null>(null);
  const [reference, setReference] = useState<THREE.Quaternion | null>(null);
  const [sensitivity, setSensitivity] = useState(1);
  const pointer = reference && current && projectPointer(reference, current, sensitivity);
  const [closed, setClosed] = useState(false);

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

    const socket = new WebSocket(
      "ws://localhost:8081/ws"
    );

    socket.onclose = () => {
      setClosed(true);
      setCurrent(null);
    };
    socket.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);

        if (message.type !== "motion") return;

        const { x, y, z, w } = message.orientation;

        if (![x, y, z, w].every(Number.isFinite)) return;

        const attitude = new THREE.Quaternion(x, y, z, w);
        if (!(attitude.lengthSq() > 0) || !Number.isFinite(attitude.lengthSq())) return;
        attitude.normalize();
        cube.quaternion.copy(attitude);
        setCurrent(attitude);
        setReference(previous => previous ?? attitude);

        renderer.render(scene, camera);
      } catch (error) {
        console.error(error);
      }
    };

    return () => {
      socket.onmessage = null;
      socket.onclose = null;
      socket.close();
      geometry.dispose();
      materials.forEach((material) => material.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return (
    <main className="motion-debug">
      <h1>Virtual IR pointer</h1>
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
            <strong>{closed ? "Disconnected" : !current ? "Waiting for motion" :
              pointer?.inside ? "On screen" : "Outside screen"}</strong>
            <code>X {pointer?.x.toFixed(3) ?? "—"} · Y {pointer?.y.toFixed(3) ?? "—"}</code>
          </div>
          <div className="motion-row">
            <button disabled={!current} onClick={() => setReference(current)}>Recenter</button>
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
