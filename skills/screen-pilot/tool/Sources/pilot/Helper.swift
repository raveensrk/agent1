// The helper: a small program that a command starts and that ends by itself,
// 30 seconds after the last step or with `pilot done`. It draws the yellow edge
// and the marks, and watches for Esc twice and for the person's mouse and
// keyboard. It keeps nothing they type.
import AppKit
import Carbon.HIToolbox
import Foundation
import PilotCore

let helperName = "__helper"

final class Helper {
    private final class Client {
        let fd: Int32, source: DispatchSourceRead
        var data = Data(), holding = false
        init(fd: Int32) { self.fd = fd; source = DispatchSource.makeReadSource(fileDescriptor: fd, queue: .main) }
    }
    static let idle = 30.0, still = 2.0

    private let marks = Marks()
    private var clients: [Int32: Client] = [:]
    private var listener: DispatchSourceRead?
    private var tap: CFMachPort?
    private var esc = EscTwice()
    private var steps = 0, front = 0, touched = false
    private var lastStep = Date(), lastTouch = Date.distantPast
    private var paused = false, ending = false
    private var moved = 0.0, movedSince = 0.0   // a nudged table is not a hand: small moves add up first

    func run() -> Never {
        signal(SIGPIPE, SIG_IGN)
        try? FileManager.default.createDirectory(atPath: stateDir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        // One helper at a time: the lock is free again when this process ends, however it ends.
        let lock = open(stateDir + "/helper.lock", O_CREAT | O_RDWR | O_CLOEXEC, 0o600)
        guard lock >= 0, flock(lock, LOCK_EX | LOCK_NB) == 0 else { exit(0) }
        unlink(socketPath)
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        watchHands()
        if tap != nil { marks.show() }
        let fd = unixSocket { bind($0, $1, $2) }
        guard fd >= 0, chmod(socketPath, 0o600) == 0, listen(fd, 8) == 0 else { exit(1) }
        let source = DispatchSource.makeReadSource(fileDescriptor: fd, queue: .main)
        source.setEventHandler { [self] in accept(fd) }
        source.resume()
        listener = source
        Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [self] _ in tick() }
        NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { [self] _ in
            if !ending { marks.show(); marks.paused(paused) }
        }
        app.run()
        exit(0)
    }

    private func tick() {
        if paused, Date().timeIntervalSince(lastTouch) >= Helper.still {
            paused = false
            marks.paused(false)
            tell(["paused": false])
        }
        if clients.isEmpty, Date().timeIntervalSince(lastStep) >= Helper.idle { quit() }
    }

    private func quit() {
        unlink(socketPath)
        exit(0)
    }

    // MARK: the person

    private func watchHands() {
        let kinds: [CGEventType] = [.mouseMoved, .leftMouseDown, .rightMouseDown, .otherMouseDown, .leftMouseDragged,
                                    .rightMouseDragged, .scrollWheel, .keyDown]
        tap = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly,
                                eventsOfInterest: kinds.reduce(0) { $0 | 1 << $1.rawValue }, callback: { _, type, event, info in
            Unmanaged<Helper>.fromOpaque(info!).takeUnretainedValue().saw(type, event)
            return Unmanaged.passUnretained(event)
        }, userInfo: Unmanaged.passUnretained(self).toOpaque())
        guard let tap else { return }
        CFRunLoopAddSource(CFRunLoopGetMain(), CFMachPortCreateRunLoopSource(nil, tap, 0), .commonModes)
    }

    private func saw(_ type: CGEventType, _ event: CGEvent) {
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            if let tap { CGEvent.tapEnable(tap: tap, enable: true) }
            return
        }
        if ending || event.getIntegerValueField(.eventSourceUserData) == eventTag { return }
        if type == .keyDown {
            let key = Int(event.getIntegerValueField(.keyboardEventKeycode))
            if [kVK_F13, kVK_F14, kVK_F15].contains(key) { return }   // F14 is dictation: talking is not touching
            if event.getIntegerValueField(.keyboardEventAutorepeat) == 0,
               esc.key(isEsc: key == kVK_Escape, at: ProcessInfo.processInfo.systemUptime) { return stop() }
        }
        if type == .mouseMoved {
            let now = ProcessInfo.processInfo.systemUptime
            if now - movedSince > 0.5 { movedSince = now; moved = 0 }
            moved += hypot(event.getDoubleValueField(.mouseEventDeltaX), event.getDoubleValueField(.mouseEventDeltaY))
            if moved < 6 { return }
        }
        touched = true
        lastTouch = Date()
        if !paused {
            paused = true
            tell(["paused": true])
            marks.paused(true)
        }
    }

    private func stop() {
        ending = true
        FileManager.default.createFile(atPath: stopFile, contents: nil, attributes: [.posixPermissions: 0o600])
        tell(["stop": true])
        marks.stopped()
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.6) { [self] in quit() }
    }

    // MARK: the commands

    private func accept(_ listening: Int32) {
        let fd = Darwin.accept(listening, nil, nil)
        guard fd >= 0 else { return }
        _ = fcntl(fd, F_SETFL, O_NONBLOCK)
        let client = Client(fd: fd)
        clients[fd] = client
        client.source.setEventHandler { [self] in hear(client) }
        client.source.setCancelHandler { close(fd) }
        client.source.resume()
        if tap == nil {
            _ = sendMessage(fd, ["error": "no Accessibility permission, so nobody could stop this with Esc; allow your terminal app in System Settings > Privacy & Security > Accessibility"])
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [self] in quit() }
        }
        if ending { _ = sendMessage(fd, ["stop": true]) }
        if paused { _ = sendMessage(fd, ["paused": true]) }
    }

    private func tell(_ message: [String: Any]) { for fd in clients.keys { _ = sendMessage(fd, message) } }

    private func hear(_ client: Client) {
        var bytes = [UInt8](repeating: 0, count: 16384)
        let n = read(client.fd, &bytes, bytes.count)
        if n > 0 {
            client.data.append(contentsOf: bytes[..<n])
            for message in takeMessages(&client.data) { obey(message, client) }
        } else if n == 0 || (errno != EAGAIN && errno != EINTR) {
            clients[client.fd] = nil
            client.source.cancel()
            if client.holding { letGo() }   // the command was killed with a button or a key down
            if !ending { marks.fade() }
        }
    }

    private func letGo() {
        let source = CGEventSource(stateID: .combinedSessionState)
        source?.userData = eventTag
        if CGEventSource.buttonState(.combinedSessionState, button: .left) {
            CGEvent(mouseEventSource: source, mouseType: .leftMouseUp, mouseCursorPosition: CGEvent(source: nil)?.location ?? .zero, mouseButton: .left)?.post(tap: .cghidEventTap)
        }
        let flags = CGEvent(source: source)
        flags?.type = .flagsChanged
        flags?.flags = []
        flags?.post(tap: .cghidEventTap)
    }

    private func obey(_ m: [String: Any], _ client: Client) {
        func point(_ key: String) -> CGPoint {
            let n = m[key] as? [Double] ?? []
            return n.count == 2 ? CGPoint(x: n[0], y: n[1]) : .zero
        }
        func rect(_ key: String) -> CGRect? {
            let n = m[key] as? [Double] ?? []
            return n.count == 4 ? CGRect(x: n[0], y: n[1], width: n[2], height: n[3]) : nil
        }
        let label = m["label"] as? String ?? "", seconds = m["seconds"] as? Double ?? 0.3
        lastStep = Date()
        switch m["do"] as? String {
        case "step":
            steps += 1
            _ = sendMessage(client.fd, ["step": steps, "touched": touched, "front": front])
            touched = false
            if !ending { marks.clear() }
        case "end":
            front = m["front"] as? Int ?? 0
            if !ending { marks.fade() }
        case "done": quit()
        case "hold": client.holding = m["on"] as? Bool ?? false
        case _ where ending: break
        case "path": marks.path(Glide(from: point("from"), to: point("to")), seconds: seconds)
        case "ring": marks.ring(point("at"))
        case "drag": marks.drag(from: point("from"), to: point("to"))
        case "scroll": marks.scroll(at: point("at"), direction: label)
        case "key": marks.key(label)
        case "box": marks.box(rect("rect"), label)
        case "move": if let from = rect("from"), let to = rect("rect") { marks.move(from, to, label, seconds: seconds) }
        default: break
        }
    }
}
