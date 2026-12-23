# Wii Sports Baseball on hardware WebGPU

The local Wii-enabled core already includes Dolphin's WebGPU backend. Run
`npm run play:wgpu` in `emulator/` and use the printed URL in Chrome.
The combination of `coreid` and `video=wgpu` selects the local build and
hardware renderer. The test also enabled `metrics=1`.

## First inning

In an isolated headless Chrome session on Apple silicon, WebGPU reported an
Apple Metal 3 adapter with the fallback flag false. The active video backend
was WebGPU-Real. The game was Wii Sports USA (RSPE01), with the same core
as the [software profile](wii-sports-baseball.md). The setup and tutorial
windows are excluded. The six windows below cover live batting and a field
camera transition. No phone motion input was available.

| Window | Seconds | Changed images/s | Game speed | Present intervals over 24 ms |
|---|---:|---:|---:|---:|
| game4 | 10.056 | 59.27 | 98.8% | 18 |
| game5 | 10.047 | 60.22 | 100.7% | 11 |
| game6 | 10.049 | 59.01 | 98.8% | 29 |
| game7 | 10.059 | 57.16 | 95.2% | 47 |
| game8 | 10.066 | 52.35 | 87.7% | 89 |
| game9 | 10.089 | 50.06 | 83.5% | 113 |

Across 60.37 seconds, 3,401 changed GPU samples yielded 56.34 changes/s.
The game clock averaged 94.1% of real time. There were 13,299,263 processed
graphics commands, no recorded WebGPU errors or discarded commands and no
software triangle traversals. Presentation became less even during the
last two windows. A long interval does not necessarily mean a frame was lost.

The earlier software run averaged 7.08 changes/s and 100.1% clock speed.
These are separate real gameplay runs with different pitches and JIT activity.
Hardware measures changes in 96 × 72 GPU readbacks, while software samples
framebuffer bytes. Neither counter directly measures physical monitor refresh.
Treat the comparison as directional. One GPU sample was skipped due to a busy
readback slot. Asynchronous readbacks can cross a window boundary.

## Limitations

In both sessions the matchup overlay appeared over black instead of the
expected players and stadium. The field and players were visible during batting.
One earlier session later stopped advancing at the pitching prompt with
`String: unwind` and no frame or tick progress over seven seconds. The cause
is unknown. The hardware launcher remains opt-in. To force software, change
`video=wgpu` to `video=software` and reopen the disc.

[Raw counters](wii-sports-webgpu.csv) are sampled approximately every 500 ms.
Sum the last minus first values within each window. Divide changed samples by
elapsed seconds and divide elapsed ticks by 729,000,000 for emulated seconds.
