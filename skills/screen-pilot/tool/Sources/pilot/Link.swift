// The side of a command that touches the screen: it talks to the helper
// (Helper.swift), which draws the marks and watches Esc and the person's hands.
// No helper, no touch: a command that nobody could stop does not run.
import AppKit
import Foundation
import PilotCore

let stateDir = NSHomeDirectory() + "/.local/state/pilot"
let socketPath = stateDir + "/helper.sock"
/// There while the person has stopped the job; `pilot resume` removes it.
let stopFile = stateDir + "/stopped"
/// Marks the events pilot posts, so the helper can tell them from the person's.
let eventTag: Int64 = 0x5049_4c4f

struct Stopped: Error, CustomStringConvertible {
    let description = "the user pressed Esc twice and stopped this job. Ask them before you go on; after their yes, run 'pilot resume'"
}

/// The person took over in a step that cannot go on afterwards, such as a drag.
struct HandsOn: Error {}
private struct HelperGone: Error {}

private var interrupted: sig_atomic_t = 0

func unixSocket(_ use: (Int32, UnsafePointer<sockaddr>, socklen_t) -> Int32) -> Int32 {
    let fd = socket(AF_UNIX, SOCK_STREAM, 0)
    var address = sockaddr_un()
    address.sun_family = sa_family_t(AF_UNIX)
    withUnsafeMutableBytes(of: &address.sun_path) { space in
        for (n, byte) in socketPath.utf8.prefix(space.count - 1).enumerated() { space[n] = byte }
    }
    let status = withUnsafePointer(to: &address) {
        $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { use(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) }
    }
    if status == 0 { return fd }
    close(fd)
    return -1
}

/// Whole lines of JSON out of what has arrived so far.
func takeMessages(_ data: inout Data) -> [[String: Any]] {
    var out: [[String: Any]] = []
    while let end = data.firstIndex(of: 10) {
        if let one = try? JSONSerialization.jsonObject(with: data[data.startIndex..<end]) as? [String: Any] { out.append(one) }
        data = Data(data[data.index(after: end)...])
    }
    return out
}

func sendMessage(_ fd: Int32, _ message: [String: Any]) -> Bool {
    guard var data = try? JSONSerialization.data(withJSONObject: message) else { return false }
    data.append(10)
    return data.withUnsafeBytes { raw in
        var sent = 0
        while sent < raw.count {
            let n = write(fd, raw.baseAddress! + sent, raw.count - sent)
            if n < 0, errno == EAGAIN || errno == EINTR { usleep(1000); continue }
            if n <= 0 { return false }
            sent += n
        }
        return true
    }
}

func frontApp() -> Int { Int(NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0) }

/// The app and the window that have the keyboard now.
private func scene() -> String {
    var asked: AnyObject?
    let app = AXUIElementCreateSystemWide()
    AXUIElementSetMessagingTimeout(app, 1)
    guard AXUIElementCopyAttributeValue(app, kAXFocusedApplicationAttribute as CFString, &asked) == .success, let asked else { return "" }
    var pid: pid_t = 0
    let front = asked as! AXUIElement
    AXUIElementGetPid(front, &pid)
    let window = attribute(front, kAXFocusedWindowAttribute).flatMap { frame($0 as! AXUIElement) }
    return "\(pid) \(window.map(show) ?? "")"
}

enum Watch {
    private static var fd: Int32 = -1
    private static var incoming = Data()
    private static var paused = false
    private(set) static var waits = 0   // how often the person had the mouse
    private static var last: [String: Any] = [:]   // the helper's answer to `step`
    private(set) static var pace = Pace(step: 1)

    /// Before every step that touches a screen. `blind`: the step names no app,
    /// so it lands on whatever is in front.
    static func begin(blind: Bool) throws {
        if dryRun { return }
        if FileManager.default.fileExists(atPath: stopFile) { throw Stopped() }
        if fd < 0 { try connect() }
        do { try askStep() } catch is HelperGone {   // it was just closing
            try connect()
            do { try askStep() } catch is HelperGone { throw PilotError("the helper that watches Esc does not start") }
        }
        pace = Pace(step: last["step"] as? Int ?? 1)
        try waitWhilePaused()
        let was = last["front"] as? Int ?? 0
        if blind, last["touched"] as? Bool == true, was != 0, was != frontApp() {
            let now = NSWorkspace.shared.frontmostApplication?.localizedName ?? "another app"
            throw PilotError("the user has been working, and \(now) is in front now, so nothing was done. Bring your app back with 'pilot activate APP', look again, then repeat")
        }
    }

    private static func askStep() throws {
        last = [:]
        send("step")
        let end = Date().addingTimeInterval(3)
        while last["step"] == nil {
            try pump(starting: true)
            if Date() > end { throw PilotError("the helper that watches Esc does not answer; run 'pilot done' and try again") }
            usleep(1000)
        }
    }

    /// After a step: the marks fade, and the helper remembers what is in front.
    static func end() { if fd >= 0 { send("end", ["front": frontApp()]) } }

    /// Between two small moves. Stops the step when the person said so, and
    /// waits while they use the mouse or the keyboard.
    static func check(resumable: Bool = true) throws {
        guard fd >= 0 else { return }
        try pump()
        guard paused else { return }
        if !resumable { throw HandsOn() }
        let before = scene()
        waits += 1
        try waitWhilePaused()
        if scene() != before { throw PilotError("the user changed what is in front in the middle of this step; look again before you repeat it") }
    }

    /// After a step broken off by the person: was it the first of two Escs?
    static func brokenOff() throws -> Never {
        let end = Date().addingTimeInterval(EscTwice.within + 0.1)
        while Date() < end {
            try pump()
            usleep(10_000)
        }
        throw PilotError("the user took the mouse in the middle of this step, so it is only half done; look again before you repeat it")
    }

    private static func waitWhilePaused() throws {
        let end = Date().addingTimeInterval(45)
        while paused {
            if Date() > end { throw PilotError("the user is using the mouse or the keyboard; ask them before you go on") }
            usleep(30_000)
            try pump()
        }
    }

    static func send(_ what: String, _ more: [String: Any] = [:]) {
        guard fd >= 0 else { return }
        _ = sendMessage(fd, more.merging(["do": what]) { a, _ in a })
    }

    private static func pump(starting: Bool = false) throws {
        if interrupted != 0 { throw PilotError("interrupted") }
        var bytes = [UInt8](repeating: 0, count: 4096)
        while true {
            let n = read(fd, &bytes, bytes.count)
            if n > 0 { incoming.append(contentsOf: bytes[..<n]); continue }
            if n < 0, errno == EAGAIN || errno == EINTR { break }
            for message in takeMessages(&incoming) where message["stop"] != nil { throw Stopped() }
            close(fd)
            fd = -1
            if starting { throw HelperGone() }
            throw PilotError("the helper that watches Esc has ended, so this step stopped; look again before you repeat it")
        }
        for message in takeMessages(&incoming) {
            if message["stop"] != nil { throw Stopped() }
            if let on = message["paused"] as? Bool { paused = on }
            if let why = message["error"] as? String { throw PilotError(why) }
            if message["step"] != nil { last = message }
        }
    }

    private static func connect() throws {
        paused = false
        incoming = Data()
        signal(SIGPIPE, SIG_IGN)
        for name in [SIGINT, SIGTERM, SIGHUP] { signal(name) { _ in interrupted = 1 } }   // so keys and buttons come up again
        func open_() -> Int32 { unixSocket { Darwin.connect($0, $1, $2) } }
        fd = open_()
        if fd < 0 {
            // Asked again every second: an old helper that is closing keeps a new one out.
            for _ in 0..<5 where fd < 0 && interrupted == 0 {
                try startHelper()
                for _ in 0..<50 where fd < 0 && interrupted == 0 { usleep(20_000); fd = open_() }
            }
        }
        guard fd >= 0 else { throw PilotError("cannot start the helper that watches Esc") }
        _ = fcntl(fd, F_SETFL, O_NONBLOCK)
    }

    /// In its own session, so Ctrl-C in the terminal ends the command and not the helper.
    private static func startHelper() throws {
        var attributes: posix_spawnattr_t?
        posix_spawnattr_init(&attributes)
        posix_spawnattr_setflags(&attributes, Int16(POSIX_SPAWN_SETSID))
        var files: posix_spawn_file_actions_t?
        posix_spawn_file_actions_init(&files)
        for n: Int32 in 0...2 { posix_spawn_file_actions_addopen(&files, n, "/dev/null", O_RDWR, 0) }
        let path = Bundle.main.executablePath ?? CommandLine.arguments[0]
        var arguments: [UnsafeMutablePointer<CChar>?] = [strdup(path), strdup(helperName), nil]
        var pid: pid_t = 0
        let status = posix_spawn(&pid, path, &files, &attributes, &arguments, environ)
        if status != 0 { throw PilotError("cannot start the helper that watches Esc (error \(status))") }
    }

    /// `pilot done` and `pilot resume`: end the helper now.
    static func done() {
        signal(SIGPIPE, SIG_IGN)
        let fd = unixSocket { Darwin.connect($0, $1, $2) }
        guard fd >= 0 else { return }
        _ = sendMessage(fd, ["do": "done"])
        close(fd)
    }
}

/// Waits, and still hears Esc and the person's hands.
func rest(_ ms: Int) throws {
    if dryRun { return }
    let end = Date().addingTimeInterval(Double(ms) / 1000)
    repeat {
        try Watch.check()
        usleep(useconds_t(max(0, min(10_000, end.timeIntervalSinceNow * 1_000_000))))
    } while Date() < end
}

// MARK: marks

func numbers(_ p: CGPoint) -> [Double] { [p.x, p.y] }
func numbers(_ r: CGRect) -> [Double] { [r.minX, r.minY, r.width, r.height] }

/// A step without the mouse: a box around its target and a label, then the step.
func point(at rect: CGRect?, _ label: String) throws {
    if dryRun { return }
    Watch.send("box", ["rect": rect.map(numbers) ?? [], "label": String(label.prefix(60))])
    try rest(Watch.pace.hold)
}

/// A window or a shape that moves: an outline from the old place to the new one.
func showMove(_ from: CGRect?, _ to: CGRect, _ label: String) throws {
    guard let from, !dryRun else { return }
    Watch.send("move", ["from": numbers(from), "rect": numbers(to), "label": String(label.prefix(60)), "seconds": Double(Watch.pace.hold) / 1000])
    try rest(Watch.pace.hold)
}
