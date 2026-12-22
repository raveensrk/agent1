// The macOS desktops (Spaces) on every display, hidden ones too, and the
// apps with an open window on each. Reads names only: no picture, and
// nothing moves. macOS has no public call for this, so it asks SkyLight, a
// private framework; when a call is gone, the error says what to do instead.
import AppKit
import CoreGraphics
import PilotCore

private typealias Connection = @convention(c) () -> Int32
private typealias DisplaySpaces = @convention(c) (Int32) -> Unmanaged<CFArray>?
private typealias WindowSpaces = @convention(c) (Int32, Int32, CFArray) -> Unmanaged<CFArray>?
private typealias OrderedIn = @convention(c) (Int32, UInt32, UnsafeMutablePointer<UInt8>) -> Int32

func spaces() throws -> [Space] {
    let sky = dlopen("/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight", RTLD_LAZY)
    func call<T>(_ name: String, _ type: T.Type) throws -> T {
        guard let sky, let symbol = dlsym(sky, name) else {
            throw PilotError("this macOS does not list its desktops (\(name)); open Mission Control and look")
        }
        return unsafeBitCast(symbol, to: type)
    }
    let me = try call("SLSMainConnectionID", Connection.self)()
    let spacesOf = try call("SLSCopySpacesForWindows", WindowSpaces.self)
    let orderedIn = try call("SLSWindowIsOrderedIn", OrderedIn.self)
    guard let list = try call("SLSCopyManagedDisplaySpaces", DisplaySpaces.self)(me)?.takeRetainedValue() as? [[String: Any]],
          let windows = CGWindowListCopyWindowInfo([.optionAll, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else {
        throw PilotError("cannot list the desktops; open Mission Control and look")
    }

    var apps: [Int: [String]] = [:]
    for window in windows where (window[kCGWindowLayer as String] as? Int) == 0 {
        guard let id = window[kCGWindowNumber as String] as? Int,
              let owner = window[kCGWindowOwnerName as String] as? String else { continue }
        // Closed, minimised and hidden windows stay in the list, not ordered in.
        var open: UInt8 = 0
        guard orderedIn(me, UInt32(id), &open) == 0, open != 0 else { continue }
        // 7: spaces of every kind, the hidden ones too.
        for space in spacesOf(me, 7, [id] as CFArray)?.takeRetainedValue() as? [Int] ?? [] {
            apps[space, default: []].append(owner)
        }
    }

    var numbers: [String: Int] = [:]
    for (n, d) in displays().enumerated() {
        guard let uuid = CGDisplayCreateUUIDFromDisplayID(d.id)?.takeRetainedValue() else { continue }
        numbers[CFUUIDCreateString(nil, uuid) as String] = n + 1
    }
    return list.flatMap { display -> [Space] in
        // "Main" stands for all displays when they share their desktops.
        let number = numbers[display["Display Identifier"] as? String ?? ""]
        let now = (display["Current Space"] as? [String: Any])?["ManagedSpaceID"] as? Int
        return (display["Spaces"] as? [[String: Any]] ?? []).compactMap { space in
            guard let id = space["ManagedSpaceID"] as? Int else { return nil }
            return Space(display: number, fullScreen: (space["type"] as? Int) == 4, now: id == now, apps: apps[id] ?? [])
        }
    }.sorted { ($0.display ?? 0) < ($1.display ?? 0) }
}
