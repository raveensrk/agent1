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
        print("  event \(what)")
        return
    }
    guard let event else { throw PilotError("cannot create the \(what) event") }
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

func click(_ point: CGPoint, mods: Set<String> = [], count: Int = 1, right: Bool = false) throws {
    let button: CGMouseButton = right ? .right : .left
    try withMods(mods) {
        try mouse(.mouseMoved, "move", point, mods: mods)
        sleepMs(60)
        for n in 1...max(1, count) {
            try mouse(right ? .rightMouseDown : .leftMouseDown, "down", point, mods: mods, button: button, clicks: Int64(n))
            sleepMs(40)
            try mouse(right ? .rightMouseUp : .leftMouseUp, "up", point, mods: mods, button: button, clicks: Int64(n))
            sleepMs(60)
        }
    }
}

/// A real drag: down, a run of dragged events, up. A jump from start to end
/// with nothing between is ignored by canvas apps.
func drag(from: CGPoint, to: CGPoint, mods: Set<String> = [], steps: Int = 20, stepMs: Int = 20, holdMs: Int = 200) throws {
    try withMods(mods) {
        try mouse(.mouseMoved, "move", from, mods: mods)
        sleepMs(150)
        try mouse(.leftMouseDown, "down", from, mods: mods)
        sleepMs(holdMs)
        let count = max(1, steps)
        for n in 1...count {
            let t = Double(n) / Double(count)
            let point = CGPoint(x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t)
            if dryRun && n != count { continue }
            try mouse(.leftMouseDragged, dryRun ? "drag (\(count) steps) to" : "drag", point, mods: mods)
            sleepMs(stepMs)
        }
        sleepMs(holdMs)
        try mouse(.leftMouseUp, "up", to, mods: mods)
    }
}

func pressKey(_ chord: Chord) throws {
    guard let code = keyCodes[chord.key] else { throw PilotError("unknown key '\(chord.key)'") }
    let label = (chord.mods.sorted() + [chord.key]).joined(separator: "+")
    for down in [true, false] {
        let event = dryRun ? nil : CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down)
        event?.flags = eventFlags(chord.mods)
        try post(event, "key \(label) \(down ? "down" : "up")")
        sleepMs(25)
    }
}

func typeText(_ text: String) throws {
    if dryRun {
        print("  event type \(text.count) characters")
        return
    }
    for ch in text {
        if ch == "\n" {
            try pressKey(Chord(key: "return", mods: []))
            continue
        }
        let units = Array(String(ch).utf16)
        for down in [true, false] {
            guard let event = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: down) else {
                throw PilotError("cannot create the key event")
            }
            event.flags = []
            event.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
            event.post(tap: .cghidEventTap)
        }
        sleepMs(8)
    }
}
