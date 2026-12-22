/// One macOS desktop, or one full-screen app, and what is open on it.
public struct Space {
    public let display: Int?   // counted from the left; nil: every display
    public let fullScreen: Bool
    public let now: Bool       // it is the one showing on its display
    public let apps: [String]  // one entry per window, front first

    public init(display: Int?, fullScreen: Bool, now: Bool, apps: [String]) {
        self.display = display
        self.fullScreen = fullScreen
        self.now = now
        self.apps = apps
    }

    /// "display 1: desktop (now): Notes, Rex x2"
    public var line: String {
        var names: [String] = []
        for app in apps where !names.contains(app) { names.append(app) }
        let open = names.map { name in
            let count = apps.filter { $0 == name }.count
            return count > 1 ? "\(name) x\(count)" : name
        }
        return "\(display.map { "display \($0)" } ?? "all displays"): \(fullScreen ? "full screen" : "desktop")"
            + "\(now ? " (now)" : ""): \(open.isEmpty ? "no windows" : open.joined(separator: ", "))"
    }
}
