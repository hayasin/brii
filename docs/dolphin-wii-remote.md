# How Dolphin implements the Wii Remote

Research notes for Brii, 22 December 2026

## The short version

Dolphin's emulated Wii Remote pretends to be the real hardware. The game sends the same commands it would send a real remote and gets the same byte-level reports back. Your input (mouse, gamepad, phone sensors) is first turned into a simulated remote state, then packed into those reports.

For Brii this means you do **not** need to implement the Wii Remote protocol. You need to feed buttons, acceleration, angular velocity and pointing into the layer above it.

## The pipeline

1. Host input is mapped to control groups: buttons, D-pad, Point, Shake, Tilt, Swing, accelerometer, gyroscope.
2. `StepDynamics` turns button-style motions (swing, tilt, shake, point) into smooth simulated movement.
3. `BuildDesiredWiimoteState` produces one snapshot: buttons, acceleration, IR camera points, MotionPlus gyro data and extension state.
4. `Update` applies that snapshot and handles extension changes and memory reads.
5. `SendDataReport` packs it in whatever report format the game asked for and sends it.

The code notes that this update runs at **200 Hz**. All of the above is in [WiimoteEmu.cpp](https://github.com/dolphin-emu/dolphin/blob/master/Source/Core/Core/HW/WiimoteEmu/WiimoteEmu.cpp).

## Where the code lives

Paths are under `Source/Core/Core/HW/`.

| File or folder | Job |
| --- | --- |
| `WiimoteEmu/WiimoteEmu.cpp` | Main emulated remote: inputs, state, reports |
| `WiimoteEmu/DesiredWiimoteState.h` | The snapshot of what the remote should report |
| `WiimoteEmu/Dynamics.cpp` | Simulated swing, tilt, shake and pointing |
| `WiimoteEmu/Camera.cpp` | IR pointer camera |
| `WiimoteEmu/MotionPlus.cpp` | Gyroscope add-on |
| `WiimoteEmu/EmuSubroutines.cpp` | Handling of commands sent by the game |
| `WiimoteEmu/Extension/` | Nunchuk, Classic Controller and others |
| `WiimoteEmu/Speaker.cpp` | The remote's speaker |
| `WiimoteCommon/` | Shared report formats and constants |
| `WiimoteReal/` | Support for physical remotes |

## The protocol underneath

A real remote talks over Bluetooth using HID reports. The game sends **output reports** to configure it and receives **input reports** back ([WiiBrew](https://wiibrew.org/wiki/Wii_Remote)).

| Report | Direction | Meaning |
| --- | --- | --- |
| `0x11` | to remote | Player LEDs |
| `0x12` | to remote | Choose the data report format |
| `0x13`, `0x1a` | to remote | Enable the IR camera |
| `0x15` | to remote | Ask for status |
| `0x16`, `0x17` | to remote | Write or read memory |
| `0x18` | to remote | Speaker audio |
| `0x20` to `0x22` | from remote | Status, memory data, acknowledgement |
| `0x30` to `0x3f` | from remote | Input data in various layouts |

For example, `0x30` is buttons only, `0x31` adds the accelerometer, `0x33` adds IR, and `0x37` carries buttons, acceleration, IR and extension bytes. Changing extension turns reporting off until the game picks a format again, and Dolphin copies this behaviour.

## How each input works

### Buttons

Buttons are bits in two bytes. Dolphin's sideways setting remaps the D-pad directions before they are reported. Note that **B** is missing from your current phone app.

### Accelerometer

See [Wii Remote acceleration in Brii](dolphin-accelerometer.md) for the implemented bridge, calibration, and Tennis test.

The remote measures acceleration on three axes, including gravity. Lying flat and still it reads +1 g on Z. Dolphin combines real or simulated motion with the remote's orientation, then converts it to the hardware's 10-bit format. With no motion source it reports gravity alone.

### Pointer (IR camera)

See [Wii Remote IR pointing in Dolphin](dolphin-ir.md) for the camera pipeline, report formats and Brii input mapping.

The remote does not know where the screen is. Its camera sees up to four infrared dots from the sensor bar and reports their positions on a 1024 by 768 grid ([WiiBrew](https://wiibrew.org/wiki/Wii_Remote)). Dolphin works out where those dots would appear from the simulated remote's position, rotation and field of view. With the sensor bar off, the camera sees nothing.

### MotionPlus

This adds three-axis rotation speed. Dolphin takes the total angular velocity and encodes it in the MotionPlus data format, which has a slow (fine) and a fast (wide) range.

### Rumble, speaker and memory

Rumble and speaker audio go from the game to the remote. Dolphin also emulates the remote's memory, including calibration values and saved Mii data.

## Real remotes versus emulated

Dolphin can also use physical Wii Remotes, either through its real-remote support or by passing a Bluetooth adapter through to the game. That path forwards traffic to real hardware, so it is less useful for a phone controller. This paragraph is from general knowledge; I did not read that code.

## What this means for Brii

### Prototype with native Dolphin first

Dolphin already accepts motion over the network through **DSU** (also called Cemuhook), a UDP protocol on port 26760 by default. It carries buttons, sticks, accelerometer and gyroscope ([protocol notes](https://www.github.com/v1993/cemuhook-protocol)). Your server could translate phone messages into DSU, with no changes to Dolphin. Others have built iPhone versions of this, such as [DolphinPhoneAssist](https://github.com/shunoni/DolphinPhoneAssist).

### The browser build is different

Brii sends the controller snapshot to the local WASM core through `SetInputState`. The emulated remote reads buttons, IR and acceleration through Dolphin's existing control overrides. The phone sends acceleration and gravity in device coordinates. The browser combines them, and the bridge converts to m/s² before Dolphin packs the report.

The [IR pointer](dolphin-ir.md) and [accelerometer](dolphin-accelerometer.md) use independent fields. Recenter changes the aim reference only. Rotation rate is available in the Swift message but is not currently connected to MotionPlus.

### CONTROL SCHEME

| Keyboard | Wii Remote |
|---|---|
| `X` | A |
| `Z` | B |
| `V` | 1 |
| `B` | 2 |
| `Enter` | + |
| `Q` | − |
| `C` | Home |
| `↑` | Up |
| `↓` | Down |
| `←` | Left |
| `→` | Right |