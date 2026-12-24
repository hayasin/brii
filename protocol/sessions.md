# Brii WebSocket sessions (Phase 1)

Use JSON text frames on port 8081. Each console owns one in-memory session. Codes are six-digit strings, including leading zeros. A code stays valid until the console disconnects or the server restarts.

| Connection or event | Server response |
| --- | --- |
| Open `/ws?role=console` | Console receives `{"type":"session-created","code":"482619"}` |
| Open `/ws?role=controller&code=482619` | Controller receives `{"type":"paired","player":1}` and console receives `{"type":"controller-connected","player":1}` |
| Controller disconnects | Console receives `{"type":"controller-disconnected","player":1}` and slot 1 becomes available |
| Console disconnects | Server removes the session, sends `{"type":"session-closed"}` to its controller and closes the socket |
| Pairing or role rejected | Server sends `{"type":"error","reason":"invalid-code"}` and closes the socket |

Other error reasons are `session-full`, `invalid-role` and `session-unavailable`. Only slot 1 of four is enabled. Reconnect with the same code after a controller disconnects. A new console connection gets a fresh session.

The server forwards controller messages of type `input`, `motion`, `recenter-ir`, `ir`, `button` and `joystick` only to the paired console. It sets `player` to 1 and preserves the other fields. It ignores unknown types, malformed JSON, binary frames and console data. The message limit is 1 MiB. Clients should answer WebSocket pings automatically. The server pings every 20 seconds and allows 60 seconds for a pong.

## Browser walkthrough

Run `cd server && go run .` from the repository root. Start the web app and open DevTools on `http://localhost:5173`, the allowed browser origin. The existing app uses a separate legacy connection. Filter the log for the labels below.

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

Only A should log the input, with player 1. Run `pair()` again with A's code to see `session-full`. Enter a malformed code to see `invalid-code`. Run `phone.close()`, wait for A's disconnect event, then run `phone = pair()` with A's code. After pairing, run `screenA.close()` and check for `session-closed`. A's old code should now fail. Close B with `screenB.close()`.

## Temporary local-development compatibility

Plain `/ws` without a role or code still broadcasts among roleless clients only. The current browser and iPhone prototype use this path. Their code entry does not enforce pairing yet. Use a trusted development network. The server listens on all interfaces and has no TLS or pairing rate limit.
