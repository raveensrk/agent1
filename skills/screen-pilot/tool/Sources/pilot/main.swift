// pilot: drive the Mac's screen from the terminal - windows, menus, clicks,
// drags, keys, screenshots - with every position in screen points.
// Usage lives in the help text below; run `pilot help`.
import AppKit
import ApplicationServices
import CoreGraphics
import Foundation
import PilotCore

struct Args {
    var pos: [String] = []
    var opt: [String: String] = [:]
    var flag: Set<String> = []

    func text(_ index: Int, _ name: String) throws -> String {
        guard index < pos.count else { throw PilotError("missing \(name)") }
        return pos[index]
    }

    func number(_ index: Int, _ name: String) throws -> Double {
        let raw = try text(index, name)
        guard let value = Double(raw) else { throw PilotError("\(name) must be a number, got '\(raw)'") }
        return value
    }

    func point(_ index: Int) throws -> CGPoint {
        CGPoint(x: try number(index, "X"), y: try number(index + 1, "Y"))
    }

    func whole(_ key: String, _ fallback: Int) throws -> Int {
        guard let raw = opt[key] else { return fallback }
        guard let value = Int(raw), value >= 0 else { throw PilotError("--\(key) must be a whole number, got '\(raw)'") }
        return value
    }

    func app() throws -> String {
        guard let name = opt["app"] else { throw PilotError("--el needs --app APP") }
        return name
    }

    func lines() throws -> Int {
        guard ["up", "down", "left", "right"].contains(try text(0, "up, down, left or right")) else { throw PilotError("scroll wants up, down, left or right, got '\(pos[0])'") }
        guard pos.count > 1 else { return 5 }
        guard let n = Int(pos[1]), n > 0 else { throw PilotError("LINES must be a whole number above 0, got '\(pos[1])'") }
        return n
    }

    func mods() throws -> Set<String> { try parseMods(opt["mod"] ?? "") }
}

struct Cmd {
    let name: String
    let usage: String
    let summary: String
    let example: String
    var values: Set<String> = []
    var flags: Set<String> = []
    var subs: [Cmd] = []      // a command with subcommands never runs on its own
    let run: (Args) throws -> Void
}

/// A command with subcommands was called without one: its help has been
/// printed, and the exit code is 1.
struct BareCall: Error {}

let shortOptions = ["-o": "--out", "-h": "--help"]

func parse(_ tokens: [String], for cmd: Cmd, _ path: String) throws -> Args {
    var args = Args()
    var index = 0
    var literal = false
    while index < tokens.count {
        let token = shortOptions[tokens[index]] ?? tokens[index]
        index += 1
        if literal || !token.hasPrefix("--") {
            args.pos.append(literal ? tokens[index - 1] : token)
        } else if token == "--" {
            literal = true
        } else {
            let name = String(token.dropFirst(2))
            if cmd.values.contains(name) {
                guard index < tokens.count else { throw PilotError("--\(name) needs a value") }
                args.opt[name] = tokens[index]
                index += 1
            } else if cmd.flags.contains(name) {
                args.flag.insert(name)
            } else {
                throw PilotError("'\(path)' has no option --\(name), see 'pilot \(path) --help'")
            }
        }
    }
    return args
}

// MARK: commands

func activate(_ name: String) throws {
    let app = try runningApp(name)
    if dryRun || app.isActive { return }
    app.activate()
    for _ in 0..<40 where !app.isActive { usleep(25_000) }
    usleep(120_000)
}

/// The element a command points at with --el QUERY --app APP.
func target(_ args: Args) throws -> Found {
    let query = args.opt["el"]!
    let name = try args.app()
    let window = try frontWindow(try axApp(name), name)
    guard let found = find(query, in: window) else {
        throw PilotError("no element '\(query)' in the front window of \(name), see 'pilot tree \(name)'")
    }
    return found
}

func centre(_ found: Found) throws -> CGPoint {
    guard let rect = frame(found.element) else { throw PilotError("the element \(describe(found)) has no position") }
    return CGPoint(x: rect.midX, y: rect.midY)
}

func checkPixel(_ point: CGPoint, _ expect: String, tolerance: Int) throws -> (RGB, Bool) {
    let want = try parseHex(expect)
    let seen = try pixel(at: point)
    return (seen, seen.distance(want) <= tolerance)
}

let commands: [Cmd] = [
    Cmd(name: "screens", usage: "", summary: "List the displays, left to right, in screen points.",
        example: "pilot screens") { _ in
        for (n, d) in displays().enumerated() {
            say("\(n + 1) \(show(d.frame)) usable \(show(d.usable))\(d.isMain ? " main" : "")",
                ["display": n + 1, "frame": fields(d.frame), "usable": fields(d.usable), "main": d.isMain])
        }
    },
    Cmd(name: "windows", usage: "[APP]", summary: "List the windows on screen: app, title, frame, display.",
        example: "pilot windows Freeform") { args in
        let filter = args.pos.first?.lowercased()
        guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else {
            throw PilotError("cannot list the windows")
        }
        var shown = 0
        for window in list {
            guard (window[kCGWindowLayer as String] as? Int) == 0,
                  let owner = window[kCGWindowOwnerName as String] as? String,
                  let bounds = window[kCGWindowBounds as String] as? [String: Any],
                  let rect = CGRect(dictionaryRepresentation: bounds as CFDictionary) else { continue }
            if let filter, !owner.lowercased().contains(filter) { continue }
            let title = window[kCGWindowName as String] as? String ?? ""
            let on = displayIndex(of: CGPoint(x: rect.midX, y: rect.midY)).map { "display \($0)" } ?? "off screen"
            say("\(owner) | \(title) | \(show(rect)) | \(on)", ["app": owner, "title": title, "frame": fields(rect), "on": on])
            shown += 1
        }
        if shown == 0, let name = args.pos.first { throw PilotError("no window of '\(name)' is on screen") }
    },
    Cmd(name: "spaces", usage: "", summary: "List every desktop (Space) on every display, hidden ones too, with the apps open on it.",
        example: "pilot spaces") { _ in
        for space in try spaces() { say(space.line, ["display": space.display ?? 0, "now": space.now, "fullScreen": space.fullScreen, "apps": space.apps]) }
    },
    Cmd(name: "activate", usage: "APP", summary: "Bring an app to the front.",
        example: "pilot activate Freeform") { args in
        let name = try args.text(0, "APP")
        try activate(name)
        if !dryRun { try point(at: windowFrame(name), "Show \(name)") }
        say("\(dryRun ? "  " : "")activate \(name)", ["app": name])
    },
    Cmd(name: "place", usage: "APP [--screen other|left|right|main|N] [--frame X,Y,W,H] [--keep-size]",
        summary: "Bring an app to the front on a display (default: the one without this terminal) and fill it; print where it ended up.",
        example: "pilot place Freeform", values: ["screen", "frame"], flags: ["keep-size"]) { args in
        let name = try args.text(0, "APP")
        let screen = try display(named: args.opt["screen"] ?? "other")
        var want = screen.usable
        if let raw = args.opt["frame"] {
            let n = try parseNumbers(raw, count: 4, name: "--frame")
            want = CGRect(x: n[0], y: n[1], width: n[2], height: n[3])
        }
        if dryRun {
            say("  place \(name) at \(show(want))")
            return
        }
        try activate(name)
        let window = try frontWindow(try axApp(name), name)
        // A window that must keep its size (a simulator) is only moved, to
        // the top left of the display's usable area.
        if args.flag.contains("keep-size"), args.opt["frame"] == nil, let now = frame(window) {
            want = CGRect(origin: CGPoint(x: screen.usable.minX + 20, y: screen.usable.minY + 20), size: now.size)
        }
        try showMove(frame(window), want, "Move \(name)")
        setFrame(window, want)
        try rest(300)
        guard let got = frame(window) else { throw PilotError("cannot read the window of \(name) back") }
        let on = displayIndex(of: CGPoint(x: got.midX, y: got.midY))
        say("place \(name) \(show(got)) display \(on.map(String.init) ?? "?")", ["app": name, "frame": fields(got), "display": on ?? 0])
        if !screen.frame.contains(CGPoint(x: got.midX, y: got.midY)) {
            throw PilotError("the window of \(name) is at \(show(got)), not on the display asked for (\(show(screen.frame)))")
        }
    },
    Cmd(name: "grid", usage: "PRESET APP... [--screen other|left|right|main|N]",
        summary: "Tile apps on a display in a preset grid, no gaps, never over the Dock: halves, stack, thirds, quad, main-side. If an app cannot shrink to its cell, put every window back, stop, and print presets that fit.",
        example: "pilot grid quad Notes TextEdit Calculator Finder --screen left", values: ["screen"]) { args in
        let preset = try args.text(0, "PRESET")
        let screen = try display(named: args.opt["screen"] ?? "other")
        let cells = try gridFrames(preset, in: screen.usable)
        let apps = Array(args.pos.dropFirst())
        guard apps.count == cells.count else {
            throw PilotError("grid \(preset) takes \(cells.count) apps, got \(apps.count)")
        }
        if dryRun {
            for (name, want) in zip(apps, cells) { say("  place \(name) at \(show(want))") }
            return
        }
        // Save every frame first, so a layout that does not fit leaves the
        // screen as it was.
        var windows: [AXUIElement] = []
        var before: [CGRect] = []
        for name in apps {
            let window = try frontWindow(try axApp(name), name)
            guard let now = frame(window) else { throw PilotError("cannot read the window of \(name)") }
            windows.append(window)
            before.append(now)
        }
        var complete = false
        defer {
            if !complete {
                for (window, old) in zip(windows, before) { setFrame(window, old) }
            }
        }
        // macOS does not tell an app's minimum size; ask for 1x1 and read it.
        var mins: [CGSize] = []
        for (i, name) in apps.enumerated() {
            try activate(name)
            try showMove(before[i], cells[i], "Move \(name)")
            setFrame(windows[i], CGRect(origin: cells[i].origin, size: CGSize(width: 1, height: 1)))
            try rest(200)
            mins.append(frame(windows[i])?.size ?? cells[i].size)
            setFrame(windows[i], cells[i])
            try rest(300)
        }
        let tooBig = Set(apps.indices.filter { !fits([mins[$0]], [cells[$0]]) })
        if !tooBig.isEmpty {
            func q(_ name: String) -> String { name.contains(" ") ? "\"\(name)\"" : name }
            var lines = tooBig.sorted().map { i in
                "\(apps[i]) needs \(Int(mins[i].width))x\(Int(mins[i].height)), its \(preset) cell is \(Int(cells[i].width))x\(Int(cells[i].height))"
            }
            let tries = gridSuggestions(except: preset, mins: mins, mustKeep: tooBig, in: screen.usable)
            lines += tries.map { name, order in
                "  try: pilot grid \(name) \(order.map { q(apps[$0]) }.joined(separator: " "))\(args.opt["screen"].map { " --screen \($0)" } ?? "")"
            }
            if tries.isEmpty { lines.append("  no other preset fits these apps") }
            throw PilotError(lines.joined(separator: "\n"))
        }
        let got = try zip(apps, windows).map { name, window in
            guard let actual = frame(window) else {
                throw PilotError("cannot read the window of \(name) back")
            }
            return actual
        }
        if let i = gridMismatch(got, cells) {
            throw PilotError("grid \(preset) did not fit: \(apps[i]) is at \(show(got[i])), expected \(show(cells[i])); restoring prior frames")
        }
        complete = true
        for (name, actual) in zip(apps, got) { say("place \(name) \(show(actual))", ["app": name, "frame": fields(actual)]) }
    },
    Cmd(name: "tree", usage: "APP [--find TEXT] [--depth N]",
        summary: "Print the elements of an app's front window: id, role, label, frame.",
        example: "pilot tree Freeform --find Share", values: ["find", "depth"]) { args in
        let name = try args.text(0, "APP")
        let window = try frontWindow(try axApp(name), name)
        let needle = args.opt["find"]
        let filter = needle.map { ElementQuery($0, indexed: false) }
        var shown = 0
        walk(window, maxDepth: try args.whole("depth", 40)) { found, _ in
            if let filter, filter.match(id: found.id, role: role(found.element), label: label(found.element)) == .none {
                return true
            }
            say(describe(found), fields(found))
            shown += 1
            return true
        }
        if shown == 0 { throw PilotError("no element\(needle.map { " '\($0)'" } ?? "") in the front window of \(name)") }
    },
    Cmd(name: "inspect", usage: "--el QUERY --app APP",
        summary: "Print every attribute of one element, which of them can be set, and its actions.",
        example: "pilot inspect --el AXLayoutItem:Triangle --app Freeform", values: ["el", "app"]) { args in
        guard args.opt["el"] != nil else { throw PilotError("missing --el QUERY") }
        let found = try target(args)
        say(describe(found), fields(found))
        var names: CFArray?
        AXUIElementCopyAttributeNames(found.element, &names)
        for name in (names as? [String] ?? []).sorted() {
            var settable: DarwinBoolean = false
            AXUIElementIsAttributeSettable(found.element, name as CFString, &settable)
            var value = "\(attribute(found.element, name).map { String(describing: $0) } ?? "nil")"
            if let rect = frame(found.element), name == kAXPositionAttribute { value = show(rect.origin) }
            if let rect = frame(found.element), name == kAXSizeAttribute { value = "\(show(rect.width))x\(show(rect.height))" }
            if value.count > 70 { value = String(value.prefix(70)) + "..." }
            say("  \(name)\(settable.boolValue ? " (settable)" : "") = \(value.replacingOccurrences(of: "\n", with: " "))",
                ["attribute": name, "settable": settable.boolValue, "value": value])
        }
        var actions: CFArray?
        AXUIElementCopyActionNames(found.element, &actions)
        say("  actions: \((actions as? [String] ?? []).joined(separator: ", "))", ["actions": actions as? [String] ?? []])
    },
    Cmd(name: "set", usage: "--el QUERY --app APP [--frame X,Y,W,H] [--pos X,Y] [--size W,H] [--selected yes|no]",
        summary: "Move, size or select an element directly, where the app allows it, and print what it reads back.",
        example: "pilot set --el AXLayoutItem:Triangle --app Freeform --frame 870,400,360,150",
        values: ["el", "app", "frame", "pos", "size", "selected"]) { args in
        guard let query = args.opt["el"] else { throw PilotError("missing --el QUERY") }
        if dryRun {
            say("  set '\(query)' \(["frame", "pos", "size", "selected"].compactMap { key in args.opt[key].map { "\(key) \($0)" } }.joined(separator: " "))")
            return
        }
        if let name = args.opt["app"] { try activate(name) }
        let found = try target(args)
        var origin: CGPoint?
        var size: CGSize?
        if let raw = args.opt["frame"] {
            let n = try parseNumbers(raw, count: 4, name: "--frame")
            origin = CGPoint(x: n[0], y: n[1])
            size = CGSize(width: n[2], height: n[3])
        }
        if let raw = args.opt["pos"] {
            let n = try parseNumbers(raw, count: 2, name: "--pos")
            origin = CGPoint(x: n[0], y: n[1])
        }
        if let raw = args.opt["size"] {
            let n = try parseNumbers(raw, count: 2, name: "--size")
            size = CGSize(width: n[0], height: n[1])
        }
        let selected = try args.opt["selected"].map { raw -> Bool in
            guard raw == "yes" || raw == "no" else { throw PilotError("--selected wants yes or no, got '\(raw)'") }
            return raw == "yes"
        }
        if origin == nil && size == nil && selected == nil { throw PilotError("nothing to set: give --frame, --pos, --size or --selected") }
        if let now = frame(found.element) {
            let what = String(label(found.element).prefix(30))
            if origin == nil && size == nil { try point(at: now, "Select \(what)") } else {
                try showMove(now, CGRect(origin: origin ?? now.origin, size: size ?? now.size), "Move \(what)")
            }
        }
        func put(_ name: String, _ value: CFTypeRef) throws {
            let status = AXUIElementSetAttributeValue(found.element, name as CFString, value)
            if status != .success { throw PilotError("\(role(found.element)) \"\(label(found.element))\" does not let \(name) be set (error \(status.rawValue)); use drag or click instead") }
        }
        func near(_ a: CGFloat, _ b: CGFloat) -> Bool { abs(a - b) <= 1 }
        func isSelected() -> Bool? { attribute(found.element, kAXSelectedAttribute) as? Bool }
        func select() throws {
            if isSelected() == false {
                try put(kAXSelectedAttribute, true as CFBoolean)
                usleep(100_000)
            }
        }
        if let selected {
            try put(kAXSelectedAttribute, selected as CFBoolean)
            usleep(60_000)
        }
        if var origin {
            func moved() -> Bool { frame(found.element).map { near($0.origin.x, origin.x) && near($0.origin.y, origin.y) } ?? false }
            let value = AXValueCreate(.cgPoint, &origin)!
            try put(kAXPositionAttribute, value)
            usleep(60_000)
            // Some apps (Freeform) say yes and move nothing unless the item
            // is selected: select it and try once more.
            if !moved() {
                try select()
                try put(kAXPositionAttribute, value)
                usleep(60_000)
            }
        }
        if var size {
            func sized() -> Bool { frame(found.element).map { near($0.width, size.width) && near($0.height, size.height) } ?? false }
            if let value = AXValueCreate(.cgSize, &size) { _ = AXUIElementSetAttributeValue(found.element, kAXSizeAttribute as CFString, value) }
            usleep(60_000)
            // A layout item that ignores its size is resized by its handles:
            // move the handle at the lower right corner to the new corner.
            if !sized() {
                try select()
                let handles = attribute(found.element, kAXHandlesAttribute) as? [AXUIElement] ?? []
                if let now = frame(found.element),
                   let handle = handles.min(by: { a, b in
                       func gap(_ h: AXUIElement) -> CGFloat { frame(h).map { hypot($0.midX - now.maxX, $0.midY - now.maxY) } ?? .infinity }
                       return gap(a) < gap(b)
                   }), let grip = frame(handle) {
                    var corner = CGPoint(x: now.minX + size.width - grip.width / 2, y: now.minY + size.height - grip.height / 2)
                    if let value = AXValueCreate(.cgPoint, &corner) {
                        _ = AXUIElementSetAttributeValue(handle, kAXPositionAttribute as CFString, value)
                    }
                    usleep(80_000)
                }
            }
        }
        guard let got = frame(found.element) else { throw PilotError("cannot read the element back") }
        let nowSelected = isSelected()
        say("set \(role(found.element)) \"\(label(found.element))\" \(show(got))\(nowSelected.map { $0 ? " selected" : " not selected" } ?? "")",
            ["role": role(found.element), "label": label(found.element), "frame": fields(got)])
        if let origin, abs(got.origin.x - origin.x) > 1 || abs(got.origin.y - origin.y) > 1 {
            throw PilotError("asked for position \(show(origin)), the element is at \(show(got.origin))")
        }
        if let size, abs(got.width - size.width) > 1 || abs(got.height - size.height) > 1 {
            throw PilotError("asked for size \(show(size.width))x\(show(size.height)), the element is \(show(got.width))x\(show(got.height))")
        }
        if let selected, let nowSelected, selected != nowSelected {
            throw PilotError("asked for selected \(selected ? "yes" : "no"), the element says \(nowSelected ? "yes" : "no")")
        }
    },
    Cmd(name: "act", usage: "--el QUERY --app APP [--action NAME]",
        summary: "Do an element's action without the mouse: AXPress unless --action names another. `inspect` lists them.",
        example: "pilot act --el AXButton:\"Go Back\" --app Freeform", values: ["el", "app", "action"]) { args in
        guard let query = args.opt["el"] else { throw PilotError("missing --el QUERY") }
        let want = args.opt["action"] ?? "AXPress"
        if dryRun {
            say("  act \(want) on '\(query)'")
            return
        }
        if let name = args.opt["app"] { try activate(name) }
        let found = try target(args)
        var names: CFArray?
        AXUIElementCopyActionNames(found.element, &names)
        let all = names as? [String] ?? []
        guard let action = all.first(where: { $0 == want }) ?? all.first(where: { $0.lowercased().contains(want.lowercased()) }) else {
            throw PilotError("\(describe(found)) has no action '\(want)'; see 'pilot inspect'")
        }
        try point(at: frame(found.element), (action == "AXPress" ? "Press " : action.replacingOccurrences(of: "AX", with: "") + " ") + label(found.element))
        let status = AXUIElementPerformAction(found.element, action as CFString)
        if status != .success { throw PilotError("the action '\(want)' failed on \(describe(found)) (error \(status.rawValue))") }
        say("act \(want) on \(role(found.element)) \"\(label(found.element))\"", ["action": action, "role": role(found.element), "label": label(found.element)])
    },
    Cmd(name: "menu", usage: "APP \"A>B>C\" [--list]",
        summary: "Press a menu item by its path, or list what a menu holds.",
        example: "pilot menu Freeform \"Insert>Shape>Triangle\"", flags: ["list"]) { args in
        let name = try args.text(0, "APP")
        let app = try axApp(name)
        if args.flag.contains("list") {
            let path = args.pos.count > 1 ? try parseMenuPath(args.pos[1]) : []
            for item in menuChildren(try menuItem(app, path)) {
                guard let title = text(item, kAXTitleAttribute) else { continue }
                let enabled = attribute(item, kAXEnabledAttribute) as? Bool ?? true
                say(enabled ? title : "\(title) (off)", ["title": title, "enabled": enabled])
            }
            return
        }
        let path = try parseMenuPath(try args.text(1, "the menu path"))
        let item = try menuItem(app, path)
        let joined = path.joined(separator: ">")
        if attribute(item, kAXEnabledAttribute) as? Bool == false { throw PilotError("the menu item '\(joined)' is switched off") }
        if dryRun {
            say("  menu \(joined)")
            return
        }
        try activate(name)
        try point(at: (try? menuItem(app, [path[0]])).flatMap(frame), path.joined(separator: "  ›  "))
        let status = AXUIElementPerformAction(item, kAXPressAction as CFString)
        if status != .success { throw PilotError("the menu item '\(joined)' did not press (error \(status.rawValue))") }
        say("menu \(joined)", ["app": name, "path": path])
    },
    Cmd(name: "click", usage: "X Y | --el QUERY --app APP  [--mod KEYS] [--count N] [--right]",
        summary: "Click a screen point, or the middle of an element.",
        example: "pilot click 951 666 --mod shift", values: ["el", "app", "mod", "count"], flags: ["right"]) { args in
        var note = ""
        var point = CGPoint.zero
        if let query = args.opt["el"], dryRun {
            say("  click the middle of '\(query)'")
            return
        } else if args.opt["el"] != nil {
            let found = try target(args)
            point = try centre(found)
            note = " on \(role(found.element)) \"\(label(found.element))\""
        } else {
            point = try args.point(0)
        }
        try click(point, mods: try args.mods(), count: try args.whole("count", 1), right: args.flag.contains("right"))
        say("click \(show(point))\(note)", ["point": fields(point)])
    },
    Cmd(name: "drag", usage: "X1 Y1 X2 Y2 [--mod KEYS] [--steps N] [--step-ms N] [--hold-ms N]",
        summary: "Press at one point, move to another, let go. --mod option pinches in the iPhone Simulator.",
        example: "pilot drag 1118 656 1268 706", values: ["mod", "steps", "step-ms", "hold-ms"]) { args in
        let from = try args.point(0)
        let to = try args.point(2)
        try drag(from: from, to: to, mods: try args.mods(), steps: try args.whole("steps", 20),
                 stepMs: try args.whole("step-ms", 20), holdMs: try args.whole("hold-ms", 200))
        say("drag \(show(from)) to \(show(to))", ["from": fields(from), "to": fields(to)])
    },
    Cmd(name: "scroll", usage: "up|down|left|right [LINES] [--at X,Y | --el QUERY --app APP]",
        summary: "Scroll what is under the mouse, or first move the mouse to a point or an element. A line is 40 points; the default is 5.",
        example: "pilot scroll down 10 --at 900,500", values: ["at", "el", "app"]) { args in
        let direction = try args.text(0, "up, down, left or right"), lines = try args.lines()
        var at: CGPoint?
        if let raw = args.opt["at"] {
            let n = try parseNumbers(raw, count: 2, name: "--at")
            at = CGPoint(x: n[0], y: n[1])
        } else if args.opt["el"] != nil, !dryRun {
            at = try centre(try target(args))
        }
        try scroll(direction, lines: lines, at: at)
        say("scroll \(direction) \(lines) lines", ["direction": direction, "lines": lines])
    },
    Cmd(name: "key", usage: "CHORD", summary: "Press a key, with modifiers joined by +.",
        example: "pilot key cmd+shift+z") { args in
        let chord = try parseChord(try args.text(0, "CHORD"))
        try pressKey(chord)
        say("key \((chord.mods.sorted() + [chord.key]).joined(separator: "+"))")
    },
    Cmd(name: "type", usage: "TEXT [--allow-secure]",
        summary: "Type text into whatever has the keyboard. Refuses a password field unless --allow-secure.",
        example: "pilot type \"hello world\"", flags: ["allow-secure"]) { args in
        let words = try args.text(0, "TEXT")
        if focusIsSecure() && !args.flag.contains("allow-secure") {
            throw PilotError("the keyboard is in a password field; ask the user, then repeat with --allow-secure")
        }
        try typeText(words, secret: focusIsSecure())
        say("type \(words.count) characters", ["characters": words.count])
    },
    Cmd(name: "pixel", usage: "X Y [--expect RRGGBB] [--tol N]",
        summary: "Print the colour at a screen point; with --expect, fail when it differs.",
        example: "pilot pixel 1050 650 --expect 2f6bee", values: ["expect", "tol"]) { args in
        let point = try args.point(0)
        guard let expect = args.opt["expect"] else {
            let seen = try pixel(at: point)
            say("pixel \(show(point)) \(seen.hex)", ["point": fields(point), "colour": seen.hex])
            return
        }
        let tolerance = try args.whole("tol", 24)
        if dryRun {
            say("  check pixel \(show(point)) is \(try parseHex(expect).hex) within \(tolerance)")
            return
        }
        let (seen, same) = try checkPixel(point, expect, tolerance: tolerance)
        if !same {
            throw PilotError("pixel \(show(point)) is \(seen.hex), expected \(try parseHex(expect).hex) (off by \(seen.distance(try parseHex(expect))), allowed \(tolerance))")
        }
        say("pixel \(show(point)) \(seen.hex) ok", ["point": fields(point), "colour": seen.hex])
    },
    Cmd(name: "shot", usage: "[APP [--el QUERY] | --rect X,Y,W,H] [--full] --out FILE",
        summary: "Save a window, element or screen rectangle as PNG at one pixel per screen point; --full keeps every pixel of the display.",
        example: "pilot shot Freeform --out ~/tmp/board.png", values: ["rect", "out", "el"], flags: ["full"]) { args in
        guard let out = args.opt["out"] else { throw PilotError("missing --out FILE") }
        var rect = CGRect.zero
        if let query = args.opt["el"] {
            guard args.opt["rect"] == nil else { throw PilotError("choose --el or --rect") }
            let name = try args.text(0, "APP")
            let window = try frontWindow(try axApp(name), name)
            guard try runningApp(name).isActive, let bounds = frame(window),
                  let found = find(query, in: window), let area = frame(found.element),
                  bounds.contains(area), area.width >= 1, area.height >= 1 else {
                throw PilotError("need a visible element inside the window for --el")
            }
            rect = area
        } else if let raw = args.opt["rect"] {
            let n = try parseNumbers(raw, count: 4, name: "--rect")
            rect = CGRect(x: n[0], y: n[1], width: n[2], height: n[3])
        } else {
            let name = try args.text(0, "APP or --rect")
            guard let found = frame(try frontWindow(try axApp(name), name)) else { throw PilotError("cannot read the window of \(name)") }
            rect = found
        }
        try saveShot(rect, to: out, full: args.flag.contains("full"))
        say("shot \(out) \(show(rect))", ["file": out, "frame": fields(rect)])
    },
    Cmd(name: "wait", usage: "MS | --pixel X,Y,RRGGBB | --el QUERY --app APP [--gone]  [--timeout MS] [--tol N]",
        summary: "Wait a fixed time, or until a pixel has a colour, or until an element is there (or gone).",
        example: "pilot wait --el AXButton:Done --app Photos --timeout 3000",
        values: ["pixel", "el", "app", "timeout", "tol"], flags: ["gone"]) { args in
        let limit = try args.whole("timeout", 3000)
        if dryRun {
            say("  wait \(args.pos.first.map { "\($0) ms" } ?? args.opt["pixel"].map { "for pixel \($0)" } ?? "for '\(args.opt["el"] ?? "")'\(args.flag.contains("gone") ? " to go" : "")")")
            return
        }
        let started = Date()
        func elapsed() -> Int { Int(Date().timeIntervalSince(started) * 1000) }
        if let raw = args.opt["pixel"] {
            let parts = raw.split(separator: ",").map(String.init)
            guard parts.count == 3, let x = Double(parts[0]), let y = Double(parts[1]) else {
                throw PilotError("--pixel wants X,Y,RRGGBB, got '\(raw)'")
            }
            let point = CGPoint(x: x, y: y)
            var seen = try checkPixel(point, parts[2], tolerance: try args.whole("tol", 24))
            while !seen.1 && elapsed() < limit {
                try rest(50)
                seen = try checkPixel(point, parts[2], tolerance: try args.whole("tol", 24))
            }
            if !seen.1 { throw PilotError("pixel \(show(point)) is still \(seen.0.hex) after \(limit) ms, expected \(parts[2])") }
            say("wait pixel \(show(point)) \(seen.0.hex) after \(elapsed()) ms")
        } else if let query = args.opt["el"] {
            let name = try args.app()
            let gone = args.flag.contains("gone")
            func present() throws -> Bool { find(query, in: try frontWindow(try axApp(name), name)) != nil }
            var there = try present()
            while there == gone && elapsed() < limit {
                try rest(50)
                there = try present()
            }
            if there == gone { throw PilotError("the element '\(query)' is \(gone ? "still there" : "not there") after \(limit) ms") }
            say("wait el '\(query)' \(gone ? "gone" : "there") after \(elapsed()) ms")
        } else {
            let ms = Int(try args.number(0, "MS"))
            try rest(ms)
            say("wait \(ms) ms")
        }
    },
    Cmd(name: "run", usage: "FILE|- [--from LINE] [--settle MS] [-- TEXT ...]",
        summary: "Run one command per line, from a file or (-) from standard input. Checks every line before the first one runs, and stops at the first failure. type-param 1 types the first TEXT argument.",
        example: "pilot run ~/tmp/house.steps", values: ["settle", "from"]) { args in
        try runSteps(args)
    },
    Cmd(name: "done", usage: "", summary: "Say that the job is over: take the yellow edge away now, not after 30 seconds.",
        example: "pilot done") { _ in
        if !dryRun { Watch.done() }
        say("done")
    },
    Cmd(name: "resume", usage: "", summary: "Allow pilot to work again after the user pressed Esc twice. Only after the user said yes.",
        example: "pilot resume") { _ in
        guard FileManager.default.fileExists(atPath: stopFile) else { return say("nothing was stopped") }
        if !dryRun {
            try FileManager.default.removeItem(atPath: stopFile)
            Watch.done()   // the one that still says "Stopped by you"
        }
        say("pilot may work again")
    },
    Cmd(name: "ios", usage: "COMMAND [ARGS]", summary: "The iPhone Simulator: boot, screen, launch, tap, swipe, zoom, shot. Positions are device points.",
        example: "pilot ios tap 372 84", subs: iosCommands) { _ in },
    Cmd(name: "android", usage: "COMMAND [ARGS]", summary: "The Android emulator, through adb: tree, tap, swipe, text, key, shot. Positions are device pixels.",
        example: "pilot android tap --el Settings", subs: androidCommands) { _ in },
]

// MARK: help

func windowFrame(_ name: String) -> CGRect? { (try? frontWindow(try axApp(name), name)).flatMap(frame) }

func help(_ cmd: Cmd, under parent: String = "pilot") -> String {
    var lines = ["usage: \(parent) \(cmd.name)\(cmd.usage.isEmpty ? "" : " " + cmd.usage)", "", cmd.summary]
    if !cmd.subs.isEmpty {
        lines += ["", "commands:"]
        for sub in cmd.subs { lines.append("  \(sub.name.padding(toLength: 7, withPad: " ", startingAt: 0)) \(sub.summary)") }
    }
    lines += ["", "example: \(cmd.example)"]
    return lines.joined(separator: "\n")
}

func shortHelp() -> String {
    var lines = [
        "usage: pilot [--dry-run] [--json] COMMAND [ARGS]",
        "",
        "Drive the Mac's screen from the terminal. Positions are screen points,",
        "0,0 at the top left of the main display.",
        "",
        "commands:",
    ]
    for cmd in commands { lines.append("  \(cmd.name.padding(toLength: 9, withPad: " ", startingAt: 0)) \(cmd.summary)") }
    lines += [
        "",
        "options:",
        "  --dry-run   print the events a command would post, and post none",
        "  --json      print one JSON object: ok, command, results, and error when it failed",
        "  -h, --help  this help; after a command, that command's help",
        "",
        "example: pilot menu Freeform \"Insert>Shape>Triangle\"",
        "more: pilot help",
    ]
    return lines.joined(separator: "\n")
}

func longHelp() -> String {
    var lines = [shortHelp(), "", "each command:"]
    for cmd in commands {
        lines.append("  pilot \(cmd.name) \(cmd.usage)\n      \(cmd.summary)\n      e.g. \(cmd.example)")
        for sub in cmd.subs { lines.append("    pilot \(cmd.name) \(sub.name) \(sub.usage)\n        \(sub.summary)\n        e.g. \(sub.example)") }
    }
    lines += [
        "",
        "bare calls: `pilot` alone prints the short help and exits 1; an unknown",
        "command is an error.",
        "",
        "elements: --el takes an id printed by `pilot tree` (0.3.1), or text found",
        "in an element's label, with an optional role in front (AXButton:Share).",
        "",
        "steps file: one pilot command per line, without the word pilot. Blank",
        "lines and lines starting with # are skipped. Quote an argument that has",
        "spaces. Write colours without a leading #. `run -` reads the same lines",
        "from standard input. `--from 12` starts at line 12 and first brings the",
        "app of the lines before it to the front. For repeats and choices, call",
        "pilot from a shell script.",
        "",
        "watching: `place APP` brings the app to the front on the display that",
        "does not hold this terminal. `run` refuses a steps file that touches",
        "the screen before a `place`. Every action is shown in yellow, slower",
        "for the first 20 steps of a job; the edge of the screen stays yellow",
        "until 30 seconds after the last step, or until `pilot done`. On Android",
        "only the edge shows.",
        "",
        "stopping: Esc twice stops the whole job. The mouse button and the keys",
        "come up, and every later command that touches a screen refuses until",
        "`pilot resume`. When the user moves the mouse or presses a key, pilot",
        "waits until they are still for 2 seconds; after 45 seconds it gives up.",
        "F13 to F15 do not count, so dictation can go on.",
        "",
        "checking: `pixel --expect` and `wait` fail when the screen is not as",
        "expected, so a steps file stops at the first wrong step.",
        "",
        "modifiers: cmd, shift, option, control; several as shift,option.",
        "",
        "permissions: pilot uses the Accessibility and Screen Recording",
        "permissions of the terminal app that runs it.",
        "",
        "iOS: the app inside the Simulator is not readable as elements; check it",
        "with `ios shot` and `pixel`. Android: `android tree` reads the screen.",
        "",
        "environment: ANDROID_HOME, to find adb when it is not on PATH.",
        "files: reads the steps file given to `run`; writes the PNG named by",
        "`shot --out`, and in ~/.local/state/pilot the helper's socket and lock,",
        "and `stopped` after Esc twice. It keeps nothing the user types.",
        "exit: 0 on success; 1 on any failure, with `pilot: <message>` on stderr.",
    ]
    return lines.joined(separator: "\n")
}

// MARK: entry

/// Commands that touch a screen: they show marks, and Esc twice stops them.
let touching: Set<String> = ["activate", "place", "grid", "set", "act", "menu", "click", "drag", "scroll", "key", "type",
                             "ios boot", "ios launch", "ios tap", "ios swipe", "ios zoom",
                             "android tap", "android swipe", "android text", "android key"]

func dispatch(_ tokens: [String]) throws {
    guard let name = tokens.first else { return }
    guard let (cmd, path, rest) = try resolve(tokens) else {
        let cmd = commands.first { $0.name == name }!
        print(help(cmd))
        if tokens.count == 1 { throw BareCall() }
        return
    }
    let parent = path.contains(" ") ? "pilot \(name)" : "pilot"
    if rest.prefix(while: { $0 != "--" }).contains(where: { $0 == "-h" || $0 == "--help" }) {
        print(help(cmd, under: parent))
        return
    }
    let args = try check(cmd, path, rest)
    let touches = touching.contains(path) && !args.flag.contains("list")
    if touches { try Watch.begin(blind: ["click", "drag", "scroll", "key", "type"].contains(path) && args.opt["el"] == nil) }
    defer { if touches { Watch.end() } }
    try cmd.run(args)
}

var tokens = Array(CommandLine.arguments.dropFirst())
if tokens == [helperName] { Helper().run() }
while let first = tokens.first, ["--dry-run", "-n", "--json"].contains(first) {
    if first == "--json" { asJSON = true } else { dryRun = true }
    tokens.removeFirst()
}
setvbuf(stdout, nil, _IOLBF, 0)
switch tokens.first {
case nil:
    print(shortHelp())
    exit(1)
case "-h", "--help":
    print(shortHelp())
case "help":
    print(longHelp())
default:
    do {
        try dispatch(tokens)
        finish(tokens[0], nil)
    } catch is BareCall {
        exit(1)
    } catch {
        finish(tokens[0], error)
        FileHandle.standardError.write("pilot: \(error)\n".data(using: .utf8)!)
        exit(1)
    }
}
