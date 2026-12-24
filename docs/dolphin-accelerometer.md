# Wii Remote acceleration in Brii

The phone's top edge corresponds to the remote's IR end, with the display on the button side. Keep that physical alignment when turning the phone. Display rotation and IR recentering do not rotate the accelerometer axes.

## From Core Motion to the remote

The Swift controller sends `motion.userAcceleration` as `acceleration` and sends `gravity` separately. Both vectors are in device coordinates, in g. [Apple's gravity documentation](https://developer.apple.com/documentation/coremotion/cmdevicemotion/gravity) defines the total as the sum. [phoneAcceleration.ts](../apps/web/src/phoneAcceleration.ts) adds the two vectors once and maps the result to `(x, y, -z)`.

[Dolphin's accelerometer group](../emulator/vendor/dolphin/Source/Core/InputCommon/ControllerEmu/ControlGroup/IMUAccelerometer.cpp) forms left minus right, backward minus forward and up minus down. The [Android device bindings](../emulator/vendor/dolphin/Source/Android/app/src/main/java/org/dolphinemu/dolphinemu/features/input/model/DolphinSensorEventListener.kt) label positive device accelerometer axes right, forward and up. Core Motion's apparent gravity at rest has the opposite sign to the supporting force. Combining the conventions keeps X and Y and flips Z. Check this with stationary poses before judging swing response.

| Stationary pose | Core Motion gravity (g) | Dolphin (g) | 10-bit counts before packing |
| --- | --- | --- | --- |
| Screen up | 0, 0, −1 | 0, 0, 1 | 512, 512, 616 |
| Screen down | 0, 0, 1 | 0, 0, −1 | 512, 512, 408 |
| Right edge down | 1, 0, 0 | 1, 0, 0 | 616, 512, 512 |
| Top edge up | 0, −1, 0 | 0, −1, 0 | 512, 408, 512 |

## Transport and calibration

[Gameplay](../apps/web/src/components/EmulatorView.tsx) keeps the latest acceleration independent of IR visibility and buttons. [Input transport](../emulator/src/input-transport.js) sends it with the same generation as the pad and IR state. Shared memory stores signed millionths of g. The direct and worker paths append X, Y, Z in g and a mode to `SetInputState`. Omitted data (0) preserves Dolphin bindings for other clients. Explicit null (1) requests face-up rest. Valid data (2) includes legitimate zero-g readings.

[The native bridge](../emulator/core/upstream/dolphin_web_wiimote.h) latches the vector on the X query and converts g to m/s² using Dolphin's 9.80665 constant. [GetTotalAcceleration](../emulator/vendor/dolphin/Source/Core/Core/HW/WiimoteEmu/WiimoteEmu.cpp) calls the `IMUAccelerometer` override after simulated motion. Supplying all three axes avoids adding simulated gravity or pointer pitch to the phone sample.

[Calibration](../emulator/vendor/dolphin/Source/Core/Core/HW/WiimoteEmu/WiimoteEmu.h) sets zero and one g to 0x80 and 0x9A in the high bytes. [ConvertAccelData](../emulator/vendor/dolphin/Source/Core/Core/HW/WiimoteEmu/Dynamics.cpp) rounds 512 + 104 × g and clamps to 0–1023, corresponding to about −4.923 to +4.913 g. [Dolphin's report code](../emulator/vendor/dolphin/Source/Core/Core/HW/WiimoteCommon/DataReport.cpp) packs normal accelerometer reports with 10 bits for X and 9 for Y and Z.

Missing or nonfinite components and gravity magnitudes outside 0.9–1.1 g request rest. This plausibility check applies only to gravity, never to swing magnitude. Repeated or older phone timestamps do not extend the sample lifetime. A disconnect clears the sensor immediately. A stopped stream returns to rest after 200 ms and clears IR after 500 ms.

## Reproduction

Run `node --test test/*.mjs` from `apps/web` for Core Motion vectors and timeout handling. Run `npm run test:wiimote` from `emulator` for synthetic vectors through the input transports, the C++ override and Dolphin's actual converter. Run `npm run build:mac` after native changes and reload the page without an older pinned core ID.

The bridge holds the latest sample between updates. At around 30 Hz, rapid peaks can fall between samples. This implements the base remote accelerometer only. Rotation rate and MotionPlus are separate.

## Tennis check

A local Chrome session ran Wii Sports (USA, Rev 1) on the rebuilt WebGPU core. A temporary browser test supplied synthetic controller messages to the gameplay listener at roughly 30 Hz. Buttons and IR selected a single game with a guest player. During the serve, the test held orientation and gravity fixed, released all buttons and changed only user acceleration. A first pulse tossed the ball. A second pulse about 820 ms later produced an overhead hit, a second bounce and a 15–0 score. This checks the path from the browser message handler to gameplay. Physical swing timing, axis alignment on the phone and relay latency remain unverified.
