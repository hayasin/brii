import SwiftUI

enum RemoteButton: String {
    case up, down, left, right, a, one, two, home
}

struct ContentView: View {
    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()

            GeometryReader { geo in
                Group {
                    if geo.size.width > geo.size.height {
                        landscape
                    } else {
                        portrait
                    }
                }
                .frame(width: geo.size.width, height: geo.size.height)
                .overlay(alignment: .topLeading) { home }
            }
            .padding()
        }
    }

    private var portrait: some View {
        VStack(spacing: 0) {
            dpad
            Spacer()
            actions
            Spacer()
            stick
        }
    }

    private var landscape: some View {
        HStack(spacing: 0) {
            dpad
            Spacer()
            VStack(spacing: 20) {
                // One row here so the stick fits underneath
                HStack(spacing: 20) {
                    glow("1", .orange, size: 68, button: .one)
                    glow("A", .teal, size: 108, button: .a)
                    glow("2", .purple, size: 68, button: .two)
                }
                stick
            }
        }
    }

    private var home: some View {
        PadButton(button: .home, send: send) { pressed in
            Image(systemName: "house.fill")
                .font(.footnote)
                .foregroundStyle(.white)
                .frame(width: 44, height: 44)
                .background(Circle().fill(.white.opacity(pressed ? 0.25 : 0.06)))
                .overlay(Circle().stroke(.white.opacity(0.2)))
        }
    }

    private var stick: some View {
        Joystick { x, y in
            // Replace with your network code later
            print("stick \(x) \(y)")
        }
    }

    private var actions: some View {
        VStack(spacing: 16) {
            glow("A", .teal, size: 108, button: .a)
            HStack(spacing: 32) {
                glow("1", .orange, size: 68, button: .one)
                glow("2", .purple, size: 68, button: .two)
            }
        }
    }

    private var dpad: some View {
        ZStack {
            Circle()
                .stroke(.white.opacity(0.12))
                .frame(width: 216, height: 216)

            arrow(.up, "chevron.up").offset(y: -66)
            arrow(.down, "chevron.down").offset(y: 66)
            arrow(.left, "chevron.left").offset(x: -66)
            arrow(.right, "chevron.right").offset(x: 66)
        }
    }

    private func arrow(_ button: RemoteButton, _ icon: String) -> some View {
        PadButton(button: button, send: send) { pressed in
            Image(systemName: icon)
                .font(.title2.bold())
                .foregroundStyle(pressed ? .black : .white)
                .frame(width: 64, height: 64)
                .background(
                    RoundedRectangle(cornerRadius: 20)
                        .fill(.white.opacity(pressed ? 0.9 : 0.1))
                )
        }
    }

    private func glow(_ title: String, _ color: Color, size: CGFloat,
                      button: RemoteButton) -> some View {
        PadButton(button: button, send: send) { pressed in
            Text(title)
                .font(.system(size: size * 0.34, weight: .heavy, design: .rounded))
                .foregroundStyle(.black.opacity(0.7))
                .frame(width: size, height: size)
                .background(Circle().fill(color.gradient))
                .shadow(color: color.opacity(pressed ? 0.9 : 0.35),
                        radius: pressed ? 28 : 12)
        }
    }

    // Replace with your network code later
    private func send(_ button: RemoteButton, _ isDown: Bool) {
        print("\(button.rawValue) \(isDown ? "down" : "up")")
    }
}

struct PadButton<Label: View>: View {
    let button: RemoteButton
    let send: (RemoteButton, Bool) -> Void
    @ViewBuilder let label: (Bool) -> Label

    @GestureState private var pressed = false

    var body: some View {
        label(pressed)
            .scaleEffect(pressed ? 0.93 : 1)
            .gesture(
                DragGesture(minimumDistance: 0)
                    .updating($pressed) { _, state, _ in state = true }
            )
            .onChange(of: pressed) { _, isDown in send(button, isDown) }
            .onDisappear { if pressed { send(button, false) } }
            .sensoryFeedback(.impact, trigger: pressed) { _, isDown in isDown }
    }
}

struct Joystick: View {
    // x and y run from -1 to 1. Up is positive y.
    let onMove: (CGFloat, CGFloat) -> Void

    @GestureState private var offset = CGSize.zero
    private let radius: CGFloat = 55

    var body: some View {
        ZStack {
            Circle()
                .stroke(.white.opacity(0.15))
                .frame(width: 170, height: 170)

            Circle()
                .fill(.white.opacity(0.9))
                .frame(width: 70, height: 70)
                .offset(offset)
        }
        .contentShape(Circle())
        .gesture(
            DragGesture(minimumDistance: 0)
                .updating($offset) { value, state, _ in
                    let dx = value.location.x - 85
                    let dy = value.location.y - 85
                    let scale = min(1, radius / max(hypot(dx, dy), 1))
                    state = CGSize(width: dx * scale, height: dy * scale)
                }
        )
        .onChange(of: offset) { _, new in
            onMove(new.width / radius, -new.height / radius)
        }
        .onDisappear { onMove(0, 0) }
    }
}

#Preview {
    ContentView()
}
