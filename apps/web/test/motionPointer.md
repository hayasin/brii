# Virtual IR check

Run `node --test test/motionPointer.test.mjs` from apps/web. Synthetic tests assume the raw Swift quaternion maps device vectors into the common reference frame. The page rotates local +Y by inverse(neutral) × current. In the neutral frame +X points right and +Z points up. A forward ray intersects a 16:9 plane with a 60° horizontal field of view at 1×. The top left is (0, 0). Outside hits hide the cursor and clamp the readout. Parallel and backward rays show dashes.

## Physical iPhone checks still required

1. Connect to the relay, open Motion Debug and tap Start Motion on the phone. Verify the cube and pointer update together. The first sample sets neutral.
2. Hold the phone flat, display up, top edge toward the monitor. Press Recenter. Confirm (0.500, 0.500). Turn slightly and recenter again to verify the new reference.
3. Looking down, turn clockwise. X should increase. Turn left and confirm X decreases. Lift the top edge and confirm Y decreases. Lower it and confirm Y increases. Combine right and up, then roll around the pointing axis and check that aim stays steady.
4. At 1× turn past 30° horizontally or about 18° vertically. Confirm Outside screen and cursor recovery on return. Increase sensitivity and verify the same movement travels farther.
5. Check stationary jitter and yaw drift over several minutes. Recenter after restarting Core Motion. If movement is reversed, verify quaternion direction against measured gravity before changing signs. With the phone flat gravity should be near (0, 0, -1), and rotating device gravity by the current attitude should keep it near world down as the phone tilts.
