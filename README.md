
# brii.

**Wii games in your browser. Your iPhone is the controller.**

Brii is an experimental browser-based console built on a WebAssembly port of Dolphin. Play compatible Wii games directly in your browser using your iPhone as a motion controller.

I built Brii as a personal project to explore emulation, real-time networking, hardware acceleration, and motion-based game controls.

> Brii is currently an early-stage prototype. Compatibility and performance vary across games and devices.

## Features

- **Browser-based emulation** — Run Dolphin's C++ emulation core directly in the browser using WebAssembly.
- **WebGPU rendering** — Experimental hardware-accelerated graphics and real-time audio.
- **Motion controls** — Turn your iPhone into a virtual Wii Remote using Core Motion.
- **IR pointing** — Navigate in-game menus by physically pointing your iPhone.
- **Multiplayer support** — Infrastructure for up to four independent virtual Wii Remotes.
- **Controller pairing** — Connect your phone using a six-digit session code.
- **Persistent game library** — Browse locally stored games without uploading or duplicating game files.
- **Keyboard support** — Play without connecting a phone.

## Architecture

```mermaid
flowchart LR
    A["iPhone - SwiftUI & Core Motion"] <-->|WebSocket| B["Go Server"]
    B <-->|WebSocket| C["React Frontend"]
    C --> D["Dolphin WASM Core"]
    E["Local Game Files"] --> D
    D --> F["WebGPU & Audio"]
```

Brii Remote captures button inputs, device orientation, and accelerometer data at a target sampling rate of 30 Hz.

Inputs are transmitted through a concurrent Go WebSocket server, which manages isolated multiplayer sessions and dynamic player assignment.

The browser translates incoming controller data into emulated Wii Remote inputs, including accelerometer readings, calibrated infrared coordinates, and digital button states.

Emulation takes place entirely on the user's computer. The backend is responsible for controller communication, not game execution.

## Tech Stack

| Component | Technology |
| --- | --- |
| Frontend | React, TypeScript, Vite |
| Emulation | Dolphin, C++, WebAssembly, Emscripten |
| Rendering | WebGPU |
| Audio | Web Audio API |
| Backend | Go, Gorilla WebSocket |
| iOS Controller | SwiftUI, Core Motion |
| Local Storage | File System Access API, IndexedDB |
| Deployment | Vercel, Render |

## Getting Started

### Prerequisites

- Git
- Node.js and npm
- Go
- Google Chrome or a compatible Chromium browser
- Xcode and an iPhone for motion controls
- A lawfully obtained, compatible game image
- Brii's custom Wii Remote-enabled WASM core

### 1. Clone the repository

```bash
git clone --recurse-submodules https://github.com/hayasin/brii.git
cd brii
```

If you have already cloned the repository:

```bash
git submodule update --init --recursive
```

### 2. Start the emulator

From the repository root:

```bash
cd emulator
npm start
```

The emulator service runs on port `8080`.

**Note:** Brii requires a custom Wii Remote-enabled WASM build. The original wasm-dolphin prebuilt core does not include all of Brii's controller functionality. The custom build and fresh-install workflow are still being documented.

### 3. Start the Go server

In a separate terminal, from the repository root:

```bash
cd server
go mod download
go run .
```

The WebSocket server runs on port `8081`.

Verify that the server is running:

```bash
curl http://localhost:8081/health
```

### 4. Start the frontend

In a separate terminal, from the repository root:

```bash
cd apps/web
npm ci
npm run dev
```

Open:

http://localhost:5173

### 5. Set up Brii Remote

1. Open the iOS project located in `apps/ios` using Xcode.
2. Select your signing team.
3. Connect your iPhone and select it as the run destination.
4. Configure the WebSocket endpoint to match your browser's relay server.
5. Build and run the application.

For local development, use your computer's LAN IP address:

```text
ws://YOUR_MAC_IP:8081/ws
```

For the hosted relay, configure both clients to use:

```text
wss://brii-server.onrender.com/ws
```

### 6. Start playing

1. Open Brii in your browser.
2. Navigate to **Controllers**.
3. Enter the six-digit pairing code in Brii Remote.
4. Open **Game Library**.
5. Link a folder containing your compatible game files.
6. Select a game and start playing.

## Repository Structure

```text
brii/
├── apps/
│   ├── web/          # React frontend
│   └── ios/          # SwiftUI motion controller
├── emulator/         # Modified wasm-dolphin submodule
├── server/           # Go WebSocket backend
├── protocol/         # Controller communication protocol
├── benchmarks/       # Performance benchmarks
└── docs/             # Architecture and documentation
```

## Roadmap

- [x] Browser-based Wii emulation
- [x] WebGPU rendering
- [x] Real-time audio
- [x] Keyboard input
- [x] Native iPhone controller
- [x] Accelerometer-based motion controls
- [x] Infrared pointing
- [x] Session-based controller pairing
- [x] Four-player controller infrastructure
- [x] Persistent local game library
- [ ] Reproducible WASM builds
- [ ] Improved game compatibility
- [ ] Further performance optimizations
- [ ] Remote multiplayer and gameplay streaming

## Known Limitations

Brii is an experimental project, not a replacement for native Dolphin.

- Some games experience graphical issues or reduced performance.
- WebGPU compatibility varies across browsers and hardware.
- Nunchuk and MotionPlus compatibility is incomplete.
- Brii Remote currently requires installation through Xcode.
- The custom emulator build workflow is still under development.

## Contributing

Contributions, feedback, and suggestions are welcome.

Areas of particular interest include:

- Emulator performance
- WebGPU rendering
- Motion control accuracy
- Game compatibility
- Multiplayer networking

Feel free to open an issue or submit a pull request.

## Credits

Brii builds upon the work of several existing projects:

- [Dolphin](https://github.com/dolphin-emu/dolphin) — GameCube and Wii emulation.
- [wasm-dolphin](https://github.com/dougchansan/wasm-dolphin) — WebAssembly port of Dolphin.
- [Brii's wasm-dolphin fork](https://github.com/hayasin/wasm-dolphin) — Emulator integration used by Brii.
- [GameTDB](https://www.gametdb.com/) — Game cover artwork and metadata.

## Licensing & Disclaimer

The Dolphin-derived emulator code is subject to GPLv2+ licensing terms. Refer to the emulator submodule for its license and upstream notices. A standalone license for the top-level Brii repository has not yet been added.

Brii does not distribute copyrighted game files. Users must provide their own lawfully obtained game images.

Brii is an independent personal project and is not affiliated with, endorsed by, or sponsored by Nintendo or the Dolphin Emulator project.
