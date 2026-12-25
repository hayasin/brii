# Brii WebSocket sessions

Use JSON text frames over WebSocket. The public endpoint is `wss://brii-server.onrender.com/ws`. The Go process listens on port 8081. Each console owns one in-memory session. Codes are six-digit strings, including leading zeros. A code stays valid until the console disconnects or the server restarts.

| Connection or event | Server response |
| --- | --- |
| Open `/ws?role=console` | Console receives `{"type":"session-created","code":"482619"}` |
| Open `/ws?role=controller&code=482619` | Controller receives `{"type":"paired","player":1}` and console receives `{"type":"controller-connected","player":1}` |
| Controller disconnects | Console receives `{"type":"controller-disconnected","player":1}` and slot 1 becomes available |
| Console disconnects | Server removes the session, sends `{"type":"session-closed"}` to its controller and closes the socket |
| Pairing or role rejected | Server sends `{"type":"error","reason":"invalid-code"}` and closes the socket |

Other error reasons are `session-full`, `invalid-role` and `session-unavailable`. Each console accepts four phones using the same code. The server assigns the lowest free slot from 1 through 4. Active players keep their numbers when another phone disconnects. The fifth phone receives `session-full`. Reconnect with the same code after a controller disconnects. A new console connection gets a fresh session.

The server forwards controller messages of type `input`, `motion`, `recenter-ir`, `ir`, `button` and `joystick` only to the paired console. It sets `player` to the assigned slot and preserves the other fields. It ignores unknown types, malformed JSON, binary frames and console data. The message limit is 1 MiB. Clients should answer WebSocket pings automatically. The server pings every 20 seconds and allows 60 seconds for a pong.

## Browser input

Each player has independent buttons, stick axes, motion timestamps, acceleration expiry and IR calibration. Open `http://localhost:5173/?motion-debug` and pair with that tab’s code to inspect each player’s pointer using the selector. Switching players keeps each phone’s calibration.

With the multiplayer Mac WASM build, players 1 through 4 map to Dolphin Wii Remote channels 0 through 3. The keyboard shares P1. P1 stays available when its phone disconnects. Additional remotes attach when paired and detach on disconnect. Each remote has its own buttons, pointer and acceleration. Games may require players to join from a game-specific menu.

Build the local candidate with `npm run build:mac` in `emulator`. With the emulator server, Go server and Vite running, run `node scripts/pairing.browser.mjs "/path/to/game.wbfs"` in `apps/web` using Chrome and a Wii game. The test checks button masks sampled by Dolphin, including live attachment and removal, and checks P1 and P2 motion at the browser host.

## Browser walkthrough

Run `cd server && go run .` from the repository root. Start the web app and open DevTools on `http://localhost:5173`, the allowed browser origin. Brii creates one session per tab. Open Controllers and enter the displayed code on the iPhone. The phone and browser must reach the same Go server. Set `VITE_WS_URL=wss://brii-server.onrender.com/ws` before building the web app to match the iOS default. Without an override, production uses Render and development uses port 8081 on the browser host. Set `FRONTEND_ORIGIN=https://brii-brown.vercel.app` on Render without a trailing slash. The server also accepts localhost on port 5173 and native clients without an Origin header. Home and gameplay keep the same session. After a server disconnect the browser retries automatically and the phone needs the new code.

The snippets below create two additional independent test sessions. Filter the log for their labels.

```js
function connect(label, query) {
  const socket = new WebSocket("ws://localhost:8081/ws?" + query)
  socket.onmessage = e => console.log(label, JSON.parse(e.data))
  socket.onclose = () => console.log(label, "closed")
  return socket
}
const screenA = connect("A", "role=console")
const screenB = connect("B", "role=console")
```

Copy A's code into the prompt. On a separate device replace localhost in the WebSocket URL with the server's LAN IP.

```js
const pair = () => connect("phone", "role=controller&code=" + prompt("Code"))
let phone = pair()
```

Wait for `paired` and `controller-connected`, then run

```js
phone.send(JSON.stringify({type:"input", buttons:["a"], stickX:0.5, player:4}))
```

Only A should log the input, with player 1. Run `const extras = [pair(), pair(), pair()]` using A’s code for each prompt. Wait for P2 through P4, then run `pair()` again with A’s code to see `session-full`. Enter a malformed code to see `invalid-code`. Run `phone.close()`, wait for A's disconnect event, then run `phone = pair()` with A's code. After pairing, run `screenA.close()` and check for `session-closed`. A's old code should now fail. Close B with `screenB.close()`.

## Temporary local-development compatibility

Plain `/ws` without a role or code still broadcasts among roleless clients only. The browser and iPhone now use explicit roles. Only older clients need this path. Use a trusted development network. The server listens on all interfaces and has no TLS or pairing rate limit.
