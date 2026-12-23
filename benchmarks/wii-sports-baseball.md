# Wii Sports Baseball performance profile

22 December 2026 · Apple silicon Mac · Chrome 159.0.8154.113, isolated headless session

**Software rasterization was the main constraint on new images during batting.**
The emulated clock ran at 100.1% speed. Chrome received about 60 frames per second,
but only 7.08 per second contained a changed image. Of 3,614 frame observations,
3,188 repeated the previous sampled image (88.2%). The 426 image changes matched
the 426 software framebuffer encodes. The low visual rate was already present
before the browser drew the frames.

## Measurement

The Wii-enabled local core was
`5b679276da971b783049236f9fb867d05002626b3ed37ffbab1e498374017ea6`.
Wii Sports USA (RSPE01) ran in single-player Baseball with the software renderer,
640 × 456 output, dual CPU mode, WASM JIT, a WebGPU presenter and `metrics=1`.
Screen checks confirmed the first inning, pitches, a strike and a foul ball.
The test used keyboard input with the player at bat. No phone motion or deliberate
swing was available. Menus, the tutorial and the introduction were excluded.

| Window | Button changes | Seconds | Emulated speed | Presented/s | Changed/s | Estimated raster ms per encode |
|---|---:|---:|---:|---:|---:|---:|
| pitch1 | 0 | 15.07 | 100.0% | 59.92 | 6.57 | 123 |
| pitch2 | 60 | 15.05 | 99.9% | 59.87 | 7.18 | 123 |
| pitch3 | 0 | 15.04 | 100.3% | 60.16 | 6.91 | 122 |
| pitch4 | 60 | 15.05 | 100.4% | 60.16 | 7.64 | 110 |

Two further hands-off batting checks are separate from the table totals.
The 22.07 s check ended on a foul ball and produced 7.11 changed images/s.
The 30.09 s check ended on a strikeout and produced 8.48/s. During an 11.03 s
stretch with no new JIT compilations (repeat samples 33–55, zero-based), only
94 images changed (8.52/s). Estimated traversal time was 91% of that interval.
This provides a check on whether the low image rate required a compilation burst.

## Attribution

- **Software rendering.** The existing profiler timed 85,458 of 5,469,312
  triangle traversals. Scaling 792.894 ms by the 1-in-64 sampling interval
  estimates 50.75 seconds of elapsed traversal time in 60.21 seconds, or
  about 119 ms per new image. That is roughly 84% of the available time on
  one thread. It is a sampled wall-time estimate, not a CPU utilization
  measurement. Nested pixel and texture work is included. Periodic sampling,
  scheduling delays and profiling overhead can bias this estimate.
- **Presentation.** JavaScript presentation averaged about 0.84 ms per call
  across the sampled reporting intervals. The queue age and frame lag were
  zero at the collection points, with two recorded drops. Encoding averaged
  0.82 ms per new image. JavaScript time does not measure GPU completion.
- **CPU emulation.** The clock kept pace through 211.5 million JIT block
  executions. The 566 additional compilations were unevenly distributed,
  including 459 in pitch3. Even pitch4, with just 12 compilations, produced
  only 7.64 changed images/s. A five-second macOS thread sample during batting
  showed one worker in condition waits for 35/669 samples and another for
  502/669. WASM symbols were unavailable and worker V8 profiles did not return,
  so these cannot be assigned to specific Dolphin functions. CPU stalls remain
  a possible contributor to individual long frames.
- **Remote buttons.** Alternating windows used no presses or two V taps
  (Wii 1) per second. All 120 changes reached the worker. Changed-image rates
  were 6.74/s without presses and 7.41/s with presses. The remote stayed
  initialized throughout. Scene and JIT activity varied, so this checks for
  a large input-related slowdown and cannot quantify the fixed polling cost.

## Reading the measurements

[Counter samples](wii-sports-baseball.csv) contain 31 observations per main window,
about 500 ms apart. Use the final minus initial counter values within each
window and sum those deltas for pitch1 through pitch4. The extra and repeat
windows have 45 and 61 observations, respectively. Divide ticks by 729,000,000 for emulated seconds.
The JS present totals and call counts are per reporting interval. Queue age,
lag, last input age and FIFO busy age are snapshots. FIFO busy age measures a
continuous backlog observed by the consumer, not the delay of one command.
The hash samples pixels and may miss small differences. The separate framebuffer
encode counter provides a cross-check. These numbers apply to this build, scene
and profiling configuration. They do not establish the speed of other titles
or an uninstrumented, visible Chrome window.

The next measurement worth taking is a matched-scene renderer comparison
with symbols and a metrics-off control, before choosing an optimization.
