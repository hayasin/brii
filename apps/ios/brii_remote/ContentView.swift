import SwiftUI
import Foundation
import CoreMotion
import Combine

// MARK: - Controller protocol

enum RemoteButton: String {
    case up, down, left, right, a, b, one, two, home

    // A sideways Wii Remote has its top pointing left. SwiftUI already
    // keeps the arrows upright in either landscape orientation.
    func remoteButton(sideways: Bool) -> RemoteButton {
        guard sideways else { return self }
        switch self {
        case .up: return .right
        case .right: return .down
        case .down: return .left
        case .left: return .up
        default: return self
        }
    }
}

struct ControllerMessage: Encodable {
    let type: String
    let buttons: [String]
    let stickX: Double
    let stickY: Double
}

struct MotionVector: Encodable {
    let x: Double
    let y: Double
    let z: Double
}

struct MotionQuaternion: Encodable {
    let x: Double
    let y: Double
    let z: Double
    let w: Double
}

struct MotionMessage: Encodable {
    let type: String
    let timestamp: Double
    let acceleration: MotionVector
    let gravity: MotionVector
    let rotationRate: MotionVector
    let orientation: MotionQuaternion
}

// MARK: - Connection and input state

@MainActor
final class ControllerSession: ObservableObject {
    enum Phase {
        case pairing, connecting, connected
    }

    @Published private(set) var phase: Phase = .pairing
    @Published private(set) var player: Int?
    @Published private(set) var connectionError: String?
    @Published private(set) var motionEnabled = false

    // Physical iPhone: use your Mac's LAN address.
    // Simulator: ws://127.0.0.1:8081/ws
    private let serverURL = "ws://10.0.0.192:8081/ws"

    private var socket: URLSessionWebSocketTask?
    private var attempt = UUID()
    private var receiveTask: Task<Void, Never>?
    private var timeoutTask: Task<Void, Never>?

    private var pressedButtons: Set<RemoteButton> = []
    private var stickX: Double = 0
    private var stickY: Double = 0
    private let motionManager = CMMotionManager()

    func connect(code: String) {
        guard phase == .pairing,
              code.count == 6,
              code.allSatisfy({ "0123456789".contains($0) }) else { return }

        guard var components = URLComponents(string: serverURL) else { return }
        components.queryItems = [
            URLQueryItem(name: "role", value: "controller"),
            URLQueryItem(name: "code", value: code)
        ]
        guard let url = components.url else { return }

        connectionError = nil
        phase = .connecting
        let currentAttempt = UUID()
        attempt = currentAttempt

        let task = URLSession.shared.webSocketTask(with: url)
        socket = task
        task.resume()

        timeoutTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 8_000_000_000)
            guard !Task.isCancelled,
                  let self,
                  self.attempt == currentAttempt,
                  self.phase == .connecting else { return }
            self.endSession(error: "Couldn't reach Brii. Check the server and Wi-Fi.")
        }

        receiveMessages(task, attempt: currentAttempt)
    }

    private struct ServerEvent: Decodable {
        let type: String
        let player: Int?
        let reason: String?
    }

    private func handle(_ event: ServerEvent) {
        switch event.type {
        case "paired":
            guard phase == .connecting, let slot = event.player, (1...4).contains(slot) else {
                endSession(error: "Invalid player assignment.")
                return
            }
            timeoutTask?.cancel()
            player = slot
            phase = .connected
            sendState()
            startMotion()
        case "error":
            switch event.reason {
            case "invalid-code":
                endSession(error: "Invalid code. Check the code on your console.")
            case "session-full":
                endSession(error: "No player slots available on this console.")
            default:
                endSession(error: "Couldn't pair with this console.")
            }
        case "session-closed":
            endSession(error: "Console disconnected. Enter a new code to reconnect.")
        default:
            break
        }
    }

    private func receiveMessages(
        _ task: URLSessionWebSocketTask,
        attempt currentAttempt: UUID
    ) {
        receiveTask?.cancel()
        receiveTask = Task { [weak self] in
            do {
                while !Task.isCancelled {
                    let frame = try await task.receive()
                    guard let self, self.attempt == currentAttempt else { return }
                    guard case .string(let text) = frame,
                          let event = try? JSONDecoder().decode(ServerEvent.self, from: Data(text.utf8)) else {
                        self.endSession(error: "Unexpected response from Brii.")
                        return
                    }
                    self.handle(event)
                }
            } catch {
                guard !Task.isCancelled,
                      let self,
                      self.attempt == currentAttempt else { return }
                self.endSession(error: "Connection lost. Please connect again.")
            }
        }
    }

    func disconnect() {
        endSession(error: nil)
    }

    private func endSession(error: String?) {
        let oldSocket = socket
        let wasConnected = phase == .connected

        attempt = UUID()
        timeoutTask?.cancel()
        timeoutTask = nil

        stopMotion()
        pressedButtons.removeAll()
        stickX = 0
        stickY = 0
        socket = nil
        player = nil
        phase = .pairing
        connectionError = error

        if wasConnected, let oldSocket,
           let neutral = try? JSONEncoder().encode(
               ControllerMessage(type: "input", buttons: [], stickX: 0, stickY: 0)
           ) {
            // Best-effort neutral state before closing. The relay should still
            // notify the browser if the controller disconnects unexpectedly.
            oldSocket.send(.string(String(decoding: neutral, as: UTF8.self))) { _ in
                oldSocket.cancel(with: .normalClosure, reason: nil)
            }
        } else {
            oldSocket?.cancel(with: .normalClosure, reason: nil)
        }

        receiveTask?.cancel()
        receiveTask = nil
    }

    func send(_ button: RemoteButton, _ isDown: Bool) {
        guard phase == .connected else { return }

        if isDown {
            pressedButtons.insert(button)
        } else {
            pressedButtons.remove(button)
        }

        sendState()
    }

    func moveStick(_ x: CGFloat, _ y: CGFloat) {
        guard phase == .connected else { return }

        stickX = Double(x)
        stickY = Double(y)
        sendState()
    }

    private func sendState() {
        guard phase == .connected, let socket else { return }

        let message = ControllerMessage(
            type: "input",
            buttons: pressedButtons.map(\.rawValue).sorted(),
            stickX: stickX,
            stickY: stickY
        )

        do {
            let data = try JSONEncoder().encode(message)
            socket.send(.string(String(decoding: data, as: UTF8.self))) { error in
                if let error { print("Send failed:", error) }
            }
        } catch {
            print("Encoding input failed:", error)
        }
    }

    func recenterIR() {
        guard phase == .connected, motionEnabled, let socket else { return }
        socket.send(.string(#"{"type":"recenter-ir"}"#)) { error in
            if let error { print("IR recenter failed:", error) }
        }
    }

    func toggleMotion() {
        if motionEnabled {
            stopMotion()
        } else {
            startMotion()
        }
    }

    private func startMotion() {
        guard phase == .connected, let socket,
              motionManager.isDeviceMotionAvailable else { return }

        motionManager.stopDeviceMotionUpdates()
        motionManager.deviceMotionUpdateInterval = 1.0 / 30.0

        motionManager.startDeviceMotionUpdates(
            using: .xArbitraryZVertical,
            to: .main
        ) { motion, error in
            if let error {
                print("Motion error:", error)
                return
            }

            guard let motion else { return }
            let q = motion.attitude.quaternion

            let message = MotionMessage(
                type: "motion",
                timestamp: motion.timestamp,
                acceleration: MotionVector(
                    x: motion.userAcceleration.x,
                    y: motion.userAcceleration.y,
                    z: motion.userAcceleration.z
                ),
                gravity: MotionVector(
                    x: motion.gravity.x,
                    y: motion.gravity.y,
                    z: motion.gravity.z
                ),
                rotationRate: MotionVector(
                    x: motion.rotationRate.x,
                    y: motion.rotationRate.y,
                    z: motion.rotationRate.z
                ),
                orientation: MotionQuaternion(
                    x: q.x, y: q.y, z: q.z, w: q.w
                )
            )

            do {
                let data = try JSONEncoder().encode(message)
                socket.send(.string(String(decoding: data, as: UTF8.self))) { error in
                    if let error { print("Motion send failed:", error) }
                }
            } catch {
                print("Encoding motion failed:", error)
            }
        }

        motionEnabled = true
    }

    private func stopMotion() {
        motionManager.stopDeviceMotionUpdates()
        motionEnabled = false
    }
}

// MARK: - Root navigation

private let accent = Color(red: 0.22, green: 0.78, blue: 0.86)
private let surface = Color(red: 0.065, green: 0.09, blue: 0.12)

struct ContentView: View {
    @StateObject private var session = ControllerSession()
    @State private var code = ""
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        ZStack {
            surface.ignoresSafeArea()

            if session.phase == .connected {
                ControllerScreen(session: session)
            } else {
                PairingScreen(code: $code, session: session)
            }
        }
        .preferredColorScheme(.dark)
        .onChange(of: scenePhase) { _, next in
            if next == .background {
                session.disconnect()
            }
        }
        .onDisappear {
            session.disconnect()
        }
    }
}

// MARK: - Screen 1: Connect

struct PairingScreen: View {
    @Binding var code: String
    @ObservedObject var session: ControllerSession
    @FocusState private var editingCode: Bool

    private var connecting: Bool {
        session.phase == .connecting
    }

    var body: some View {
        GeometryReader { geo in
            ScrollView {
                VStack(spacing: 28) {
                    VStack(spacing: 12) {
                        Text("brii.")
                            .font(.system(size: 64, weight: .heavy, design: .rounded))
                            .tracking(-4)
                            .foregroundStyle(accent)

                        Text("Connect to your console")
                            .font(.title3.weight(.semibold))
                            .foregroundStyle(.white)

                        Text("Enter a six-digit session code.")
                            .font(.subheadline)
                            .foregroundStyle(.white.opacity(0.65))
                            .multilineTextAlignment(.center)
                    }

                    VStack(alignment: .leading, spacing: 10) {
                        Text("Session code")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(.white.opacity(0.72))

                        TextField(
                            "",
                            text: $code,
                            prompt: Text("000000")
                                .foregroundStyle(.white.opacity(0.23))
                        )
                        .font(.system(size: 40, weight: .semibold, design: .monospaced))
                        .keyboardType(.numberPad)
                        .textContentType(.oneTimeCode)
                        .multilineTextAlignment(.center)
                        .foregroundStyle(.white)
                        .padding(.vertical, 18)
                        .frame(maxWidth: .infinity)
                        .background(.white.opacity(0.055), in: RoundedRectangle(cornerRadius: 18))
                        .overlay(
                            RoundedRectangle(cornerRadius: 18)
                                .strokeBorder(editingCode ? accent : .white.opacity(0.14), lineWidth: 1.5)
                        )
                        .focused($editingCode)
                        .disabled(connecting)
                        .onChange(of: code) { _, value in
                            let digits = value.filter { "0123456789".contains($0) }
                            code = String(digits.prefix(6))
                        }

                        if let error = session.connectionError {
                            Text(error)
                                .font(.footnote)
                                .foregroundStyle(.red)
                                .accessibilityLabel("Connection error: \(error)")
                        }
                    }

                    Button {
                        editingCode = false
                        session.connect(code: code)
                    } label: {
                        HStack(spacing: 9) {
                            if connecting {
                                ProgressView()
                                    .tint(surface)
                            }

                            Text(connecting ? "Connecting…" : "Connect")
                                .font(.headline)

                            if !connecting {
                                Image(systemName: "arrow.right")
                                    .font(.subheadline.weight(.semibold))
                            }
                        }
                        .foregroundStyle(surface)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 17)
                        .background(
                            code.count == 6 ? accent : .white.opacity(0.22),
                            in: RoundedRectangle(cornerRadius: 16)
                        )
                    }
                    .buttonStyle(.plain)
                    .disabled(connecting || code.count != 6)

                    if connecting {
                        Button("Cancel") { session.disconnect() }
                            .font(.subheadline)
                            .foregroundStyle(.white.opacity(0.7))
                    }

                    Text("Open Controllers on your Brii console to find the code.")
                        .font(.footnote)
                        .foregroundStyle(.white.opacity(0.48))
                        .multilineTextAlignment(.center)
                }
                .frame(maxWidth: 360)
                .padding(.horizontal, 24)
                .padding(.vertical, 24)
                .frame(maxWidth: .infinity)
                .frame(minHeight: geo.size.height)
            }
            .scrollIndicators(.hidden)
            .scrollDismissesKeyboard(.interactively)
        }
    }
}

// MARK: - Screen 2: Controller

struct ControllerScreen: View {
    @ObservedObject var session: ControllerSession

    var body: some View {
        VStack(spacing: 16) {
            header

            GeometryReader { geo in
                if geo.size.width > geo.size.height {
                    HStack(spacing: 16) {
                        dpad(sideways: true)
                        Spacer(minLength: 8)
                        actions
                        Spacer(minLength: 8)
                        stick
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else {
                    VStack(spacing: 12) {
                        dpad(sideways: false)
                        Spacer(minLength: 8)
                        actions
                        Spacer(minLength: 8)
                        stick
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }

            HStack(spacing: 6) {
                Circle()
                    .fill(.green)
                    .frame(width: 7, height: 7)

                if let player = session.player {
                    VStack(spacing: 4) {
                        Text("P\(player)")
                            .font(.caption.bold())
                        HStack(spacing: 3) {
                            ForEach(1...4, id: \.self) { slot in
                                Circle()
                                    .fill(slot == player ? accent : Color.white.opacity(0.25))
                                    .frame(width: 5, height: 5)
                            }
                        }
                    }
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("Connected as Player \(player)")
                }

                Spacer(minLength: 0)

                Button(action: session.recenterIR) {
                    Label("Recenter IR", systemImage: "scope")
                        .font(.caption.weight(.semibold))
                        .padding(.horizontal, 10)
                        .frame(minHeight: 44)
                        .background(accent.opacity(0.12), in: Capsule())
                }
                .buttonStyle(.plain)
                .foregroundStyle(accent)
                .disabled(!session.motionEnabled)
                .opacity(session.motionEnabled ? 1 : 0.4)
                .accessibilityHint("Use the current phone direction as the center of the screen.")

                Spacer(minLength: 0)

                Button {
                    session.toggleMotion()
                } label: {
                    Label(
                        session.motionEnabled ? "Motion on" : "Motion off",
                        systemImage: "gyroscope"
                    )
                    .font(.caption.weight(.medium))
                    .foregroundStyle(session.motionEnabled ? accent : .white.opacity(0.55))
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 22)
        .padding(.vertical, 12)
    }

    private var header: some View {
        HStack(spacing: 12) {
            Button {
                session.disconnect()
            } label: {
                Image(systemName: "chevron.left")
                    .font(.system(size: 16, weight: .semibold))
                    .frame(width: 42, height: 42)
                    .background(.white.opacity(0.07), in: RoundedRectangle(cornerRadius: 13))
            }
            .buttonStyle(.plain)
            .foregroundStyle(.white)
            .accessibilityLabel("Disconnect and return to pairing")

            Spacer()

            Text("brii.")
                .font(.system(size: 32, weight: .heavy, design: .rounded))
                .tracking(-2)
                .foregroundStyle(accent)

            Spacer()

            PadButton(button: .home, send: session.send) { pressed in
                Image(systemName: "house.fill")
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(.white)
                    .frame(width: 42, height: 42)
                    .background(
                        .white.opacity(pressed ? 0.22 : 0.07),
                        in: RoundedRectangle(cornerRadius: 13)
                    )
            }
            .accessibilityLabel("Wii Home button")
        }
    }

    private var stick: some View {
        Joystick(onMove: session.moveStick)
            .accessibilityLabel("Analog stick")
    }

    private var actions: some View {
        VStack(spacing: 16) {
            HStack(alignment: .center, spacing: 20) {
                glow("A", accent, size: 100, button: .a)
                glow("B", Color(red: 0.96, green: 0.52, blue: 0.64),
                     size: 86, button: .b)
            }

            HStack(spacing: 28) {
                glow("1", .orange, size: 60, button: .one)
                glow("2", Color(red: 0.67, green: 0.57, blue: 0.94),
                     size: 60, button: .two)
            }
        }
    }

    private func dpad(sideways: Bool) -> some View {
        ZStack {
            Circle()
                .fill(.white.opacity(0.035))
                .overlay(Circle().strokeBorder(.white.opacity(0.10)))
                .frame(width: 198, height: 198)

            arrow(.up, "chevron.up", sideways: sideways).offset(y: -59)
            arrow(.down, "chevron.down", sideways: sideways).offset(y: 59)
            arrow(.left, "chevron.left", sideways: sideways).offset(x: -59)
            arrow(.right, "chevron.right", sideways: sideways).offset(x: 59)

            Circle()
                .fill(.white.opacity(0.12))
                .frame(width: 9, height: 9)
                .allowsHitTesting(false)
        }
        .frame(width: 198, height: 198)
    }

    private func arrow(_ button: RemoteButton, _ icon: String, sideways: Bool) -> some View {
        PadButton(button: button.remoteButton(sideways: sideways), send: session.send) { pressed in
            Image(systemName: icon)
                .font(.title2.bold())
                .foregroundStyle(pressed ? surface : .white)
                .frame(width: 58, height: 58)
                .background(
                    RoundedRectangle(cornerRadius: 16)
                        .fill(pressed ? accent : .white.opacity(0.095))
                )
        }
        .accessibilityLabel(button.rawValue)
    }

    private func glow(
        _ title: String,
        _ color: Color,
        size: CGFloat,
        button: RemoteButton
    ) -> some View {
        PadButton(button: button, send: session.send) { pressed in
            Text(title)
                .font(.system(size: size * 0.34, weight: .heavy, design: .rounded))
                .foregroundStyle(surface)
                .frame(width: size, height: size)
                .background(Circle().fill(color.gradient))
                .shadow(color: color.opacity(pressed ? 0.65 : 0.19), radius: pressed ? 20 : 8)
        }
        .accessibilityLabel("Button \(title)")
    }
}

// MARK: - Reusable controller controls

struct PadButton<Label: View>: View {
    let button: RemoteButton
    let send: @MainActor (RemoteButton, Bool) -> Void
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
            .onDisappear {
                if pressed { send(button, false) }
            }
            .sensoryFeedback(.impact, trigger: pressed) { _, isDown in isDown }
    }
}

struct Joystick: View {
    let onMove: @MainActor (CGFloat, CGFloat) -> Void
    @GestureState private var offset = CGSize.zero

    private let diameter: CGFloat = 154
    private let radius: CGFloat = 48

    var body: some View {
        ZStack {
            Circle()
                .fill(.white.opacity(0.035))
                .overlay(Circle().strokeBorder(.white.opacity(0.14)))
                .frame(width: diameter, height: diameter)

            Circle()
                .fill(.white.opacity(0.9))
                .frame(width: 62, height: 62)
                .offset(offset)
        }
        .frame(width: diameter, height: diameter)
        .contentShape(Circle())
        .gesture(
            DragGesture(minimumDistance: 0)
                .updating($offset) { value, state, _ in
                    let dx = value.location.x - diameter / 2
                    let dy = value.location.y - diameter / 2
                    let scale = min(1, radius / max(hypot(dx, dy), 1))
                    state = CGSize(width: dx * scale, height: dy * scale)
                }
        )
        .onChange(of: offset) { _, new in
            onMove(new.width / radius, -new.height / radius)
        }
        .onDisappear {
            onMove(0, 0)
        }
    }
}

#Preview {
    ContentView()
}
