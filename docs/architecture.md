### KEY COMPONENTS
-IOS App: Captures motion and button inputs.
-Go server: Manages sessions and relays controller inputs.
-Web app: Displays the console interface and manages gameplay.
-Dolphin emulator: Executes games inside the browser.

### HOW THEY COMMUNICATE
iPhone --> <-- WebSocket --> Go Server <-- Web Socket --> Browser --> <-- JS/WASM interface --> Dolphin --> Graphics and Audio


### DATA STRUCTS
Ex:
1. Phone Data to Browser:
{
  "controllerId": 1,
  "orientation": [0, 0, 0, 1],
  "acceleration": [0.1, 0.5, 0.2],
  "buttons": ["A"],
  "sequence": 1024
}


### KEY QUESTIONS
What remains unknown?
- Can Dolphin run compatible Wii games at acceptable frame rates?
- How do we inject motion data into the emulated Wii Remote?
- What is the acceptable end-to-end latency?
- How should controller calibration work?


### Emulator Key Methods
Method	Purpose
init()	Initialize the host
mountFile(file)	Load a game
start()	Run the emulator
pause()	Pause emulation
reset()	Reset the game
setInputState()	Send controller input
saveState()	Save game state
loadState()	Restore game state
mixAudio()	Retrieve audio
applyVideoBackend()	Configure the renderer before loading