// The iPhone Simulator and the Android emulator. Each is driven by its own
// command-line tool first (simctl, adb); the mouse is used only for what
// simctl cannot do, which is touching the screen.
import AppKit
import CoreGraphics
import Foundation
import ImageIO
import PilotCore
import UniformTypeIdentifiers

/// Runs a program and returns what it printed. Fails with its stderr.
@discardableResult
func shell(_ tool: String, _ arguments: [String]) throws -> Data {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: tool)
    process.arguments = arguments
    let out = Pipe()
    let err = Pipe()
    process.standardOutput = out
    process.standardError = err
    do { try process.run() } catch { throw PilotError("cannot run \(tool): \(error.localizedDescription)") }
    let data = out.fileHandleForReading.readDataToEndOfFile()
    let complaint = String(data: err.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
    process.waitUntilExit()
    if process.terminationStatus != 0 {
        let name = ([(tool as NSString).lastPathComponent] + arguments.prefix(3)).joined(separator: " ")
        throw PilotError("\(name) failed: \(complaint.trimmingCharacters(in: .whitespacesAndNewlines))")
    }
    return data
}

func simctl(_ arguments: [String]) throws -> Data { try shell("/usr/bin/xcrun", ["simctl"] + arguments) }

// MARK: iPhone Simulator

struct Phone {
    let name: String
    let width: Double    // device points
    let height: Double
    let shown: CGRect    // where the Simulator window draws the screen, in Mac screen points
}

/// The size, in device points, of the booted simulator's screen.
func bootedPhoneSize() throws -> (name: String, width: Double, height: Double) {
    guard let booted = try JSONSerialization.jsonObject(with: try simctl(["list", "devices", "booted", "-j"])) as? [String: Any],
          let runtimes = booted["devices"] as? [String: [[String: Any]]],
          let device = runtimes.values.joined().first,
          let type = device["deviceTypeIdentifier"] as? String else {
        throw PilotError("no simulator is booted; start one with 'pilot ios boot \"iPhone 17 Pro\"'")
    }
    guard let types = try JSONSerialization.jsonObject(with: try simctl(["list", "devicetypes", "-j"])) as? [String: Any],
          let list = types["devicetypes"] as? [[String: Any]],
          let bundle = list.first(where: { $0["identifier"] as? String == type })?["bundlePath"] as? String,
          let plist = NSDictionary(contentsOfFile: bundle + "/Contents/Resources/profile.plist"),
          let width = plist["mainScreenWidth"] as? Double, let height = plist["mainScreenHeight"] as? Double,
          let scale = plist["mainScreenScale"] as? Double, scale > 0 else {
        throw PilotError("cannot read the screen size of the booted simulator")
    }
    return (device["name"] as? String ?? "simulator", width / scale, height / scale)
}

func bootedPhone() throws -> Phone {
    var size = try bootedPhoneSize()
    let window = try frontWindow(try axApp("Simulator"), "Simulator")
    // The screen is the biggest group in the window.
    let groups = children(window).filter { role($0) == "AXGroup" }.compactMap(frame)
    guard let shown = groups.max(by: { $0.width * $0.height < $1.width * $1.height }), shown.width > 50 else {
        throw PilotError("cannot find the screen inside the Simulator window")
    }
    if (shown.width > shown.height) != (size.width > size.height) { swap(&size.width, &size.height) }   // turned on its side
    return Phone(name: size.name, width: size.width, height: size.height, shown: shown)
}

func onMac(_ phone: Phone, _ x: Double, _ y: Double) throws -> CGPoint {
    guard x >= 0, y >= 0, x <= phone.width, y <= phone.height else {
        throw PilotError("\(show(x)),\(show(y)) is off the \(show(phone.width))x\(show(phone.height)) screen of \(phone.name)")
    }
    let (mx, my) = mapDevicePoint(x: x, y: y, deviceWidth: phone.width, deviceHeight: phone.height,
                                  shownX: phone.shown.minX, shownY: phone.shown.minY,
                                  shownWidth: phone.shown.width, shownHeight: phone.shown.height)
    return CGPoint(x: mx, y: my)
}

/// Rewrites the PNG at `path` at `width` x `height` pixels.
func rescale(_ path: String, width: Int, height: Int) throws {
    let url = URL(fileURLWithPath: path)
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
        throw PilotError("cannot read \(path)")
    }
    let context = try redraw(image, width: width, height: height)
    guard let scaled = context.makeImage(),
          let out = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil) else {
        throw PilotError("cannot write \(path)")
    }
    CGImageDestinationAddImage(out, scaled, nil)
    guard CGImageDestinationFinalize(out) else { throw PilotError("cannot write \(path)") }
}

let iosCommands: [Cmd] = [
    Cmd(name: "boot", usage: "[DEVICE]", summary: "Boot a simulator (default: the one already booted), open its window, wait until it is ready.",
        example: "pilot ios boot \"iPhone 17 Pro\"") { args in
        if dryRun {
            print("  ios boot \(args.pos.first ?? "")")
            return
        }
        if let device = args.pos.first {
            _ = try? simctl(["boot", device])   // fails when already booted, which is fine
            try shell("/usr/bin/open", ["-a", "Simulator"])
            try simctl(["bootstatus", device])
        } else {
            try shell("/usr/bin/open", ["-a", "Simulator"])
        }
        for _ in 0..<60 where (try? bootedPhone()) == nil { usleep(100_000) }
        let phone = try bootedPhone()
        print("ios boot \(phone.name) \(show(phone.width))x\(show(phone.height)) shown at \(show(phone.shown))")
    },
    Cmd(name: "screen", usage: "", summary: "Print the booted simulator's screen size in device points, and where the Mac shows it.",
        example: "pilot ios screen") { _ in
        let phone = try bootedPhone()
        print("ios screen \(phone.name) \(show(phone.width))x\(show(phone.height)) shown at \(show(phone.shown))")
    },
    Cmd(name: "launch", usage: "BUNDLE_ID", summary: "Start an app in the booted simulator.",
        example: "pilot ios launch com.apple.mobileslideshow") { args in
        let bundle = try args.text(0, "BUNDLE_ID")
        if dryRun {
            print("  ios launch \(bundle)")
            return
        }
        try simctl(["launch", "booted", bundle])
        print("ios launch \(bundle)")
    },
    Cmd(name: "tap", usage: "X Y [--count N]", summary: "Tap a point given in device points.",
        example: "pilot ios tap 372 84", values: ["count"]) { args in
        let phone = try bootedPhone()
        let point = try onMac(phone, try args.number(0, "X"), try args.number(1, "Y"))
        try activate("Simulator")
        try click(point, count: try args.whole("count", 1))
        print("ios tap \(args.pos[0]),\(args.pos[1]) (Mac \(show(point)))")
    },
    Cmd(name: "swipe", usage: "X1 Y1 X2 Y2 [--steps N] [--step-ms N] [--hold-ms N]", summary: "Put a finger down at one device point, move to another, lift.",
        example: "pilot ios swipe 40 410 390 410", values: ["steps", "step-ms", "hold-ms"]) { args in
        let phone = try bootedPhone()
        let from = try onMac(phone, try args.number(0, "X1"), try args.number(1, "Y1"))
        let to = try onMac(phone, try args.number(2, "X2"), try args.number(3, "Y2"))
        try activate("Simulator")
        try drag(from: from, to: to, steps: try args.whole("steps", 20), stepMs: try args.whole("step-ms", 20), holdMs: try args.whole("hold-ms", 200))
        print("ios swipe \(args.pos[0]),\(args.pos[1]) to \(args.pos[2]),\(args.pos[3])")
    },
    Cmd(name: "zoom", usage: "in|out [--by POINTS]", summary: "Pinch with two fingers around the middle of the screen: in spreads them, out closes them.",
        example: "pilot ios zoom in", values: ["by"]) { args in
        let way = try args.text(0, "in or out")
        guard way == "in" || way == "out" else { throw PilotError("zoom wants in or out, got '\(way)'") }
        let phone = try bootedPhone()
        let by = Double(try args.whole("by", 120))
        // Holding Option makes the Simulator mirror the pointer through the
        // middle of the screen: that mirror is the second finger.
        let near = CGPoint(x: phone.shown.midX + 25, y: phone.shown.midY + 25)
        let far = CGPoint(x: phone.shown.midX + 25 + by, y: phone.shown.midY + 25 + by)
        try activate("Simulator")
        try drag(from: way == "in" ? near : far, to: way == "in" ? far : near, mods: ["option"], steps: 25, stepMs: 30)
        print("ios zoom \(way)")
    },
    Cmd(name: "shot", usage: "--out FILE", summary: "Save the simulator's screen as a PNG with one pixel per device point.",
        example: "pilot ios shot --out ~/tmp/phone.png", values: ["out"]) { args in
        guard let out = args.opt["out"] else { throw PilotError("missing --out FILE") }
        let path = (out as NSString).expandingTildeInPath
        let size = try bootedPhoneSize()
        try simctl(["io", "booted", "screenshot", path])
        try rescale(path, width: Int(size.width), height: Int(size.height))
        print("ios shot \(out) \(show(size.width))x\(show(size.height))")
    },
]

// MARK: Android emulator

func adbPath() throws -> String {
    var places = (ProcessInfo.processInfo.environment["PATH"] ?? "").split(separator: ":").map { "\($0)/adb" }
    if let home = ProcessInfo.processInfo.environment["ANDROID_HOME"] { places.append("\(home)/platform-tools/adb") }
    places.append(NSHomeDirectory() + "/Library/Android/sdk/platform-tools/adb")
    guard let found = places.first(where: { FileManager.default.isExecutableFile(atPath: $0) }) else {
        throw PilotError("adb not found on PATH, in $ANDROID_HOME/platform-tools or in ~/Library/Android/sdk/platform-tools")
    }
    return found
}

@discardableResult
func adb(_ arguments: [String]) throws -> Data {
    let data = try shell(try adbPath(), arguments)
    return data
}

struct Node {
    let kind: String
    let label: String
    let rect: CGRect
}

/// The nodes of a `uiautomator dump`, in the order the file lists them.
func androidNodes(_ xml: String) -> [Node] {
    func value(_ name: String, in tag: Substring) -> String {
        guard let start = tag.range(of: " \(name)=\"") else { return "" }
        let rest = tag[start.upperBound...]
        return String(rest[..<(rest.firstIndex(of: "\"") ?? rest.endIndex)])
    }
    var nodes: [Node] = []
    for tag in xml.split(separator: "<") where tag.hasPrefix("node ") {
        let numbers = value("bounds", in: tag).split(whereSeparator: { "[],".contains($0) }).compactMap { Double($0) }
        guard numbers.count == 4 else { continue }
        let label = [value("text", in: tag), value("content-desc", in: tag), value("resource-id", in: tag)].first(where: { !$0.isEmpty }) ?? ""
        let kind = value("class", in: tag).split(separator: ".").last.map(String.init) ?? "?"
        nodes.append(Node(kind: kind, label: label, rect: CGRect(x: numbers[0], y: numbers[1], width: numbers[2] - numbers[0], height: numbers[3] - numbers[1])))
    }
    return nodes
}

func androidTree() throws -> [Node] {
    try adb(["shell", "uiautomator", "dump", "/sdcard/pilot_ui.xml"])
    let xml = String(data: try adb(["exec-out", "cat", "/sdcard/pilot_ui.xml"]), encoding: .utf8) ?? ""
    return androidNodes(xml)
}

let androidCommands: [Cmd] = [
    Cmd(name: "tree", usage: "[--find TEXT]", summary: "Print what is on the Android screen: kind, label, frame in device pixels.",
        example: "pilot android tree --find Settings", values: ["find"]) { args in
        let needle = args.opt["find"]?.lowercased()
        var shown = 0
        for node in try androidTree() where needle == nil || node.label.lowercased().contains(needle!) || node.kind.lowercased().contains(needle!) {
            print("\(node.kind) \"\(node.label)\" \(show(node.rect))")
            shown += 1
        }
        if shown == 0 { throw PilotError("nothing\(needle.map { " matching '\($0)'" } ?? "") on the Android screen") }
    },
    Cmd(name: "tap", usage: "X Y | --el TEXT", summary: "Tap a point in device pixels, or the middle of the first thing whose label holds TEXT.",
        example: "pilot android tap --el Settings", values: ["el"]) { args in
        var x = 0.0
        var y = 0.0
        var note = ""
        if let query = args.opt["el"] {
            if dryRun {
                print("  android tap the middle of '\(query)'")
                return
            }
            let nodes = try androidTree()
            let want = query.lowercased()
            guard let node = nodes.first(where: { $0.label.lowercased() == want }) ?? nodes.first(where: { $0.label.lowercased().contains(want) }) else {
                throw PilotError("nothing labelled '\(query)' on the Android screen, see 'pilot android tree'")
            }
            x = Double(node.rect.midX)
            y = Double(node.rect.midY)
            note = " on \(node.kind) \"\(node.label)\""
        } else {
            x = try args.number(0, "X")
            y = try args.number(1, "Y")
        }
        if dryRun {
            print("  android tap \(show(x)),\(show(y))")
            return
        }
        try adb(["shell", "input", "tap", show(x.rounded()), show(y.rounded())])
        print("android tap \(show(x)),\(show(y))\(note)")
    },
    Cmd(name: "swipe", usage: "X1 Y1 X2 Y2 [--ms N]", summary: "Swipe between two points in device pixels.",
        example: "pilot android swipe 540 1600 540 600 --ms 300", values: ["ms"]) { args in
        let numbers = try (0..<4).map { show(try args.number($0, "X1 Y1 X2 Y2").rounded()) }
        if dryRun {
            print("  android swipe \(numbers.joined(separator: " "))")
            return
        }
        try adb(["shell", "input", "swipe"] + numbers + [String(try args.whole("ms", 300))])
        print("android swipe \(numbers[0]),\(numbers[1]) to \(numbers[2]),\(numbers[3])")
    },
    Cmd(name: "text", usage: "TEXT", summary: "Type text into the field that has the keyboard.",
        example: "pilot android text hello") { args in
        let words = try args.text(0, "TEXT")
        if dryRun {
            print("  android text \(words.count) characters")
            return
        }
        try adb(["shell", "input", "text", words.replacingOccurrences(of: " ", with: "%s")])
        print("android text \(words.count) characters")
    },
    Cmd(name: "key", usage: "NAME", summary: "Press a key by its Android name: HOME, BACK, ENTER, APP_SWITCH ...",
        example: "pilot android key BACK") { args in
        let name = try args.text(0, "NAME").uppercased()
        if dryRun {
            print("  android key \(name)")
            return
        }
        try adb(["shell", "input", "keyevent", name.hasPrefix("KEYCODE_") ? name : "KEYCODE_\(name)"])
        print("android key \(name)")
    },
    Cmd(name: "shot", usage: "--out FILE", summary: "Save the Android screen as a PNG, in device pixels.",
        example: "pilot android shot --out ~/tmp/android.png", values: ["out"]) { args in
        guard let out = args.opt["out"] else { throw PilotError("missing --out FILE") }
        let data = try adb(["exec-out", "screencap", "-p"])
        guard data.count > 8 else { throw PilotError("the Android screenshot came back empty") }
        try data.write(to: URL(fileURLWithPath: (out as NSString).expandingTildeInPath))
        print("android shot \(out)")
    },
]
