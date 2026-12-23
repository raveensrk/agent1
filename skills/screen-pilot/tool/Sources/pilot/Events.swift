// Mouse and keyboard events, posted through CoreGraphics.
import CoreGraphics
import Foundation
import PilotCore

/// Set by --dry-run: every event is printed and none is posted.
var dryRun = false

func sleepMs(_ ms: Int) {
    if ms > 0 && !dryRun { usleep(useconds_t(ms * 1000)) }
}

func show(_ value: Double) -> String {
    value == value.rounded() ? String(Int(value)) : String(format: "%.1f", value)
}

func show(_ point: CGPoint) -> String { "\(show(point.x)),\(show(point.y))" }

func show(_ rect: CGRect) -> String {
    "\(show(rect.origin.x)),\(show(rect.origin.y)) \(show(rect.width))x\(show(rect.height))"
}

func eventFlags(_ mods: Set<String>) -> CGEventFlags {
    var flags = CGEventFlags()
    if mods.contains("cmd") { flags.insert(.maskCommand) }
    if mods.contains("shift") { flags.insert(.maskShift) }
    if mods.contains("option") { flags.insert(.maskAlternate) }
    if mods.contains("control") { flags.insert(.maskControl) }
    return flags
}

func post(_ event: CGEvent?, _ what: String) throws {
    if dryRun {
        say("  event \(what)")
        return
    }
    guard let event else { throw PilotError("cannot create the \(what) event") }
    event.setIntegerValueField(.eventSourceUserData, value: eventTag)
    event.post(tap: .cghidEventTap)
}

func mouse(_ type: CGEventType, _ name: String, _ point: CGPoint, mods: Set<String> = [],
           button: CGMouseButton = .left, clicks: Int64 = 1) throws {
    let event = dryRun ? nil : CGEvent(mouseEventSource: nil, mouseType: type,
                                       mouseCursorPosition: point, mouseButton: button)
    event?.flags = eventFlags(mods)
    event?.setIntegerValueField(.mouseEventClickState, value: clicks)
    try post(event, "\(name) \(show(point))")
}

func modifierKey(_ mod: String, down: Bool, held: Set<String>) throws {
    guard let code = modifierKeyCodes[mod] else { return }
    let event = dryRun ? nil : CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down)
    event?.flags = eventFlags(held)
    try post(event, "\(mod) \(down ? "down" : "up")")
}

/// Holds the modifier keys down around `body`, and lets them go again even
/// when `body` fails. The iPhone Simulator needs the real key events, not
/// only the flag on the mouse event, to show its second finger.
func withMods(_ mods: Set<String>, _ body: () throws -> Void) throws {
    let order = mods.sorted()
    var held = Set<String>()
    defer {
        for mod in order.reversed() where held.contains(mod) {
            held.remove(mod)
            try? modifierKey(mod, down: false, held: held)
        }
    }
    for mod in order {
        held.insert(mod)
        try modifierKey(mod, down: true, held: held)
    }
    if !mods.isEmpty { sleepMs(150) }
    try body()
    if !mods.isEmpty { sleepMs(100) }
}

/// Tells the helper that a button or a key is down, so it can let go if this
/// command is killed. Without that, macOS keeps Shift down for every app.
func held(_ body: () throws -> Void) throws {
    if !dryRun { Watch.send("hold", ["on": true]) }
    defer { if !dryRun { Watch.send("hold", ["on": false]) } }
    try body()
}

/// Moves the mouse to `to` so that the eye can follow. It ends exactly there.
func glide(to: CGPoint) throws {
    if !dryRun {
        // Starts again from where the mouse is when the person has moved it.
        while let from = CGEvent(source: nil)?.location {
            let way = Glide(from: from, to: to), seconds = Watch.pace.glide(way.distance)
            if seconds == 0 { break }
            Watch.send("path", ["from": numbers(from), "to": numbers(to), "seconds": seconds])
            let began = Date()
            var q = 0.0
            var waits = Watch.waits
            while q < 1 {
                try Watch.check()
                if Watch.waits != waits { waits = -1; break }
                q = min(1, Date().timeIntervalSince(began) / seconds)
                if q < 1 { try mouse(.mouseMoved, "move", way.point(q)) }
                usleep(8_000)
            }
            if waits >= 0 { break }
        }
    }
    try mouse(.mouseMoved, "move", to)
}

func click(_ point: CGPoint, mods: Set<String> = [], count: Int = 1, right: Bool = false) throws {
    let button: CGMouseButton = right ? .right : .left
    if !dryRun { try glide(to: point) }
    try rest(60)
    try held {
        try withMods(mods) {
            try mouse(.mouseMoved, "move", point, mods: mods)
            sleepMs(20)
            for n in 1...max(1, count) {
                Watch.send("ring", ["at": numbers(point)])
                try mouse(right ? .rightMouseDown : .leftMouseDown, "down", point, mods: mods, button: button, clicks: Int64(n))
                sleepMs(40)
                try mouse(right ? .rightMouseUp : .leftMouseUp, "up", point, mods: mods, button: button, clicks: Int64(n))
                sleepMs(60)
            }
        }
    }
}

/// A real drag: down, a run of dragged events, up. A jump from start to end
/// with nothing between is ignored by canvas apps. The button comes up again
/// also when the person stops it halfway.
func drag(from: CGPoint, to: CGPoint, mods: Set<String> = [], steps: Int = 20, stepMs: Int = 20, holdMs: Int = 200) throws {
    if !dryRun { try glide(to: from) }
    do { try dragHeld(from: from, to: to, mods: mods, steps: steps, stepMs: stepMs, holdMs: holdMs) }
    catch is HandsOn { try Watch.brokenOff() }
}

private func dragHeld(from: CGPoint, to: CGPoint, mods: Set<String>, steps: Int, stepMs: Int, holdMs: Int) throws {
    try held {
        try withMods(mods) {
            try mouse(.mouseMoved, "move", from, mods: mods)
            try rest(150)
            try mouse(.leftMouseDown, "down", from, mods: mods)
            var at = from, up = false
            defer { if !up { try? mouse(.leftMouseUp, "up", at, mods: mods) } }
            func pause(_ ms: Int) throws {
                let end = Date().addingTimeInterval(Double(ms) / 1000)
                repeat {
                    try Watch.check(resumable: false)
                    sleepMs(min(10, max(0, Int(end.timeIntervalSinceNow * 1000))))
                } while !dryRun && Date() < end
            }
            Watch.send("drag", ["from": numbers(from), "to": numbers(from)])
            try pause(holdMs)
            let count = max(1, steps)
            for n in 1...count {
                let t = Double(n) / Double(count)
                at = CGPoint(x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t)
                if dryRun && n != count { continue }
                try mouse(.leftMouseDragged, dryRun ? "drag (\(count) steps) to" : "drag", at, mods: mods)
                Watch.send("drag", ["from": numbers(from), "to": numbers(at)])
                try pause(stepMs)
            }
            try pause(holdMs)
            up = true
            try mouse(.leftMouseUp, "up", to, mods: mods)
            Watch.send("ring", ["at": numbers(to)])
        }
    }
}

let scrollLine = 40

/// Small turns of the wheel, so the eye can follow. A line is 40 points.
func scroll(_ direction: String, lines: Int, at: CGPoint?) throws {
    if dryRun {
        say("  event scroll \(direction) \(lines) lines\(at.map { " at \(show($0))" } ?? "")")
        return
    }
    if let at { try glide(to: at) }
    Watch.send("scroll", ["at": numbers(CGEvent(source: nil)?.location ?? .zero), "label": direction])
    try rest(Watch.pace.hold / 2)
    var left = lines * scrollLine
    let step = max(20, left / (Watch.pace.quick ? 15 : 30))
    while left > 0 {
        try Watch.check()
        let turn = Int32(min(step, left)) * (direction == "down" || direction == "right" ? -1 : 1)
        let across = direction == "left" || direction == "right"
        try post(CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 2, wheel1: across ? 0 : turn, wheel2: across ? turn : 0, wheel3: 0), "scroll")
        left -= step
        usleep(16_000)
    }
    try rest(250)   // the page glides to its place
}

func pressKey(_ chord: Chord) throws {
    guard let code = keyCodes[chord.key] else { throw PilotError("unknown key '\(chord.key)'") }
    let label = (chord.mods.sorted() + [chord.key]).joined(separator: "+")
    try rest(0)
    if !dryRun { Watch.send("key", ["label": chord.shown]) }
    try held {
        for down in [true, false] {
            let event = dryRun ? nil : CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down)
            event?.flags = eventFlags(chord.mods)
            try post(event, "key \(label) \(down ? "down" : "up")")
            sleepMs(25)
        }
    }
}

/// `secret`: the marks show dots in place of the letters.
func typeText(_ text: String, secret: Bool = false) throws {
    if dryRun {
        say("  event type \(text.count) characters")
        return
    }
    let pace = Watch.pace.letter(of: text.count)
    for (n, ch) in text.enumerated() {
        do { try Watch.check() } catch let error as PilotError { throw PilotError("typed \(n) of \(text.count) characters: \(error)") }
        if ch == "\n" {
            try pressKey(Chord(key: "return", mods: []))
            continue
        }
        Watch.send("key", ["label": secret ? "•" : ch == " " ? "space" : String(ch)])
        let units = Array(String(ch).utf16)
        for down in [true, false] {
            let event = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: down)
            event?.flags = []
            event?.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
            try post(event, "key")
        }
        sleepMs(pace)
    }
}
