# Wii Remote IR pointing in Dolphin

Dolphin accepts a cursor as input and simulates what the remote's camera would see. The game receives infrared dots and interprets them to position its own cursor. **For Brii's first integration, use Dolphin's existing Point control.** That keeps sensor-bar geometry, camera configuration and report packing in Dolphin.

This is a source trace of the Dolphin tree under `emulator/vendor/dolphin` and the local browser adapter. The proposed mapping below has not been tested in a running Wii title.

## From the phone to Point

The [motion debug projection](../apps/web/src/components/motionPointer.ts) uses a recentered quaternion and the phone's top edge to produce a normalized screen hit. Its origin is the upper left. Dolphin's [Cursor](../emulator/vendor/dolphin/Source/Core/InputCommon/ControllerEmu/ControlGroup/Cursor.cpp) computes right minus left and up minus down. Convert a visible hit once at the input boundary.

| Aim | Brii (u, v) | Dolphin IR (X, Y) |
| --- | --- | --- |
| Center | 0.5, 0.5 | 0, 0 |
| Upper left | 0, 0 | −1, +1 |
| Right edge midpoint | 1, 0.5 | +1, 0 |
| Lower right | 1, 1 | +1, −1 |

Use `X = 2u - 1` and `Y = 1 - 2v`. This maps control ranges. The game's final cursor can still differ because of camera perspective, bar placement and game calibration.

The [browser core](../emulator/core/upstream/dolphin_web_core.cpp) reads a mutex-protected button mask. [InitializeWiiRemote](../emulator/core/upstream/dolphin_web_wiimote.h) registers an input override for emulated remote 1. Today it handles buttons and the D-pad and returns `std::nullopt` for other controls. There is no phone pointer in that callback.

A future adapter could extend the input snapshot with a pointer and validity flag, keeping both axes from the same sample. Handle group `IR`, controls `X` and `Y`, alongside the existing button mappings.

- **Phone pointing inactive** — return `std::nullopt` to preserve configured Dolphin input.
- **Active and visible** — supply both signed values. Overrides run after cursor adjustment and auto-hide, so a finite X can restore visibility.
- **Active but outside, stale or disconnected** — hide the pointer. Brii clamps outside coordinates for display and returns no hit for backward rays. Preserve that distinction from a valid edge hit. Pass validity across the bridge and translate it to quiet NaN for X and zero for Y inside C++. Dolphin's `IsVisible()` checks X for NaN. Returning zero for both would aim at center.

## How Dolphin creates camera points

[WiimoteEmu.cpp](../emulator/vendor/dolphin/Source/Core/Core/HW/WiimoteEmu/WiimoteEmu.cpp) updates two motion sources. [Dynamics.cpp](../emulator/vendor/dolphin/Source/Core/Core/HW/WiimoteEmu/Dynamics.cpp) implements both.

1. **Point** — `EmulatePoint` places the virtual remote 2 m from the bar. The configured vertical offset changes sign for above versus below the TV. Target yaw is −X times half the yaw range and pitch is −Y times half the pitch range. A hidden cursor moves the remote past the bar so the LEDs fall behind the camera.
2. **IMU Point** — `EmulateIMUCursor` integrates angular velocity into a quaternion, optionally corrects drift with acceleration and limits yaw. Recenter records pitch and resets yaw. This path expects gyro rates. Enabling it while also driving Point from the same phone would apply motion twice.

`GetTotalTransformation` combines these with swing, tilt and shake. `BuildDesiredWiimoteState` selects camera points in priority order.

| Condition | Result |
| --- | --- |
| IR passthrough enabled and bound | Use up to four supplied camera objects, even if the simulated bar is off. Positive size marks a supplied object. Normalized X, Y and size scale to 1023, 767 and 15 with rounding and clamping. |
| Otherwise, sensor bar powered | Project two virtual LED clusters using the combined transform and configured field of view. |
| Otherwise | Use the empty camera state. |

Passthrough expects individual **camera observations**. A single normalized aim point lacks the pair's spacing, roll and sizes.

[CameraLogic::GetCameraPoints](../emulator/vendor/dolphin/Source/Core/Core/HW/WiimoteEmu/Camera.cpp) places the clusters 20 cm apart, rotates the view 90° around X and applies perspective. The [camera defaults](../emulator/vendor/dolphin/Source/Core/Core/HW/WiimoteEmu/Camera.h) are 42° horizontal and 31.5° vertical. Brii's 16:9 debug plane at 60° horizontal and 1× sensitivity is a separate calibration.

For each projected homogeneous point, Dolphin truncates `(1 - x/w) × 512` and `(1 - y/w) × 384`. It rejects points behind the camera or outside the 1024 × 768 grid independently. One LED can disappear before the other. Visible size decreases with depth and is limited to 1–15. Unused slots retain the invalid default position (0xffff, 0xffff).

## What reaches the game

[Output handlers](../emulator/vendor/dolphin/Source/Core/Core/HW/WiimoteEmu/EmuSubroutines.cpp) distinguish the two enable commands. In this tree `0x13` switches camera access and `0x1a` handles acknowledgment. The camera uses I²C address `0x58`. Register `0x30` must contain `0x08` for tracking. Register `0x33` selects how the camera packs its data. The game separately selects a Wii Remote input report, which determines how many bytes Dolphin reads starting at register `0x37`.

| Camera mode | Input report | Camera payload |
| --- | --- | --- |
| Basic (1) | `0x36`, `0x37` | 10 bytes, two pairs of positions |
| Extended (3) | `0x33` | 12 bytes, position and size per object |
| Full (5) | `0x3e`, `0x3f` | Two alternating 18-byte halves, including bounds and intensity |

See [report layouts](../emulator/vendor/dolphin/Source/Core/Core/HW/WiimoteCommon/DataReport.cpp) and [report IDs](../emulator/vendor/dolphin/Source/Core/Core/HW/WiimoteCommon/WiimoteConstants.h). For reports with IR, Dolphin calls `CameraLogic::Update` and reads the selected range over the emulated bus. Disabled tracking, an unknown mode or a failed camera read yields all-ones data. A buttons-only report carries no IR bytes at all.

## Verification plan

1. Check physical axis signs, recentering and drift using the [iPhone checklist](../apps/web/test/motionPointer.md).
2. When a bridge exists, replay the table above with IMU Point and passthrough disabled. Inspect the signed overrides first, then `camera_points` with the bar powered. Verify two visible dots at neutral and distinguish a valid edge hit from loss of tracking.
3. In a title that requests IR, check the selected report and tracking registers before tuning sensitivity. Compare horizontal, vertical and diagonal motion with the debug page. Test loss and recovery, including a stopped phone stream, while holding a button.
