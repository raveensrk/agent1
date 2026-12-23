// PilotHands - Autopilot's mouse and keyboard. Real events only, one at a time,
// slow enough to follow. Everything here runs on Autopilot's own queue and
// stops at once when the user touches the mouse or keyboard, or says stop.
import AppKit
import Carbon.HIToolbox

enum PilotHalt: Error { case touched, stopped, failed(String), yours(String) } // yours: the user does the last press

/// What the queue that acts and the main queue tell each other.
final class PilotFlags {
	private let lock = NSLock()
	private var _stop = false, _touched = Date.distantPast, _answer: Bool?
	private func with<T>(_ f: () -> T) -> T { lock.lock(); defer { lock.unlock() }; return f() }
	var stop: Bool { get { with { _stop } } set { with { _stop = newValue } } }
	var touched: Date { get { with { _touched } } set { with { _touched = newValue } } } // by the user, last
	var answer: Bool? { get { with { _answer } } set { with { _answer = newValue } } } // to the open question
}

final class PilotHands {
	static let still: TimeInterval = 2 // the user lets go this long before Autopilot goes on
	let flags: PilotFlags
	var onPath: ((CGPoint, CGPoint, CGPoint) -> Void)? // from, bend, to
	var onArrive: ((CGPoint) -> Void)?
	var onKey: ((String) -> Void)?
	var onTarget: ((CGPoint) -> Void)? // before the mouse goes there

	init(_ f: PilotFlags) { flags = f }

	func check() throws {
		if flags.stop { throw PilotHalt.stopped }
		if Date().timeIntervalSince(flags.touched) < PilotHands.still { throw PilotHalt.touched }
	}

	func rest(_ s: TimeInterval) throws {
		let end = Date().addingTimeInterval(s)
		repeat { try check(); usleep(10_000) } while Date() < end
	}

	/// Wait until it is so; false when the time is over.
	func wait(_ s: TimeInterval, every: TimeInterval = 0.08, _ so: () -> Bool) throws -> Bool {
		let end = Date().addingTimeInterval(s)
		while !so() {
			if Date() > end { return false }
			try rest(every)
		}
		return true
	}

	private func mouse(_ t: CGEventType, _ p: CGPoint, _ mods: CGEventFlags = [], count: Int64 = 1) {
		let e = CGEvent(mouseEventSource: nil, mouseType: t, mouseCursorPosition: p, mouseButton: .left)
		if t != .mouseMoved { e?.setIntegerValueField(.mouseEventClickState, value: count) }
		e?.flags = mods
		e?.post(tap: .cghidEventTap)
	}

	/// A soft start, a soft end and a slight bend, like a hand.
	func glide(to: CGPoint, dragging: Bool = false) throws {
		try check()
		onTarget?(to)
		let from = CGEvent(source: nil)?.location ?? to, far = hypot(to.x - from.x, to.y - from.y)
		let bend = CGPoint(x: (from.x + to.x) / 2 - (to.y - from.y) * 0.08, y: (from.y + to.y) / 2 + (to.x - from.x) * 0.08)
		onPath?(from, bend, to)
		let began = Date(), long = min(0.5, 0.15 + far / 4000)
		var q = 0.0
		while q < 1 { // by the clock, so a busy Mac does not slow the hand
			try check()
			q = min(1, Date().timeIntervalSince(began) / long)
			let t = q * q * (3 - 2 * q), u = 1 - t
			mouse(dragging ? .leftMouseDragged : .mouseMoved, CGPoint(
				x: u * u * from.x + 2 * u * t * bend.x + t * t * to.x, y: u * u * from.y + 2 * u * t * bend.y + t * t * to.y))
			usleep(10_000)
		}
		onArrive?(to)
	}

	func click(_ p: CGPoint, _ mods: CGEventFlags = [], double: Bool = false) throws {
		try glide(to: p)
		try rest(0.06)
		mouse(.leftMouseDown, p, mods); usleep(50_000); mouse(.leftMouseUp, p, mods)
		if double { usleep(80_000); mouse(.leftMouseDown, p, mods, count: 2); usleep(50_000); mouse(.leftMouseUp, p, mods, count: 2) }
		if !mods.isEmpty { letGo() }
	}

	/// The button always comes up again, also when the user takes over halfway.
	func drag(_ a: CGPoint, _ b: CGPoint) throws {
		try glide(to: a)
		try rest(0.1) // pressed sooner, the window does not notice
		mouse(.leftMouseDown, a)
		defer { mouse(.leftMouseUp, CGEvent(source: nil)?.location ?? b) }
		usleep(80_000)
		try glide(to: b, dragging: true)
		usleep(120_000)
	}

	func press(_ code: Int, _ mods: CGEventFlags = [], show: String) throws {
		try check()
		onKey?(show)
		for down in [true, false] {
			let e = CGEvent(keyboardEventSource: nil, virtualKey: CGKeyCode(code), keyDown: down)
			e?.flags = mods
			e?.post(tap: .cghidEventTap)
			usleep(30_000)
		}
		if !mods.isEmpty { letGo() }
	}

	/// Else macOS thinks Shift or ⌘ is still down, and your next click would select.
	func letGo() {
		let e = CGEvent(source: nil)
		e?.type = .flagsChanged; e?.flags = []
		e?.post(tap: .cghidEventTap)
	}

	/// Closes a menu, also when the user has the mouse or said stop.
	func escape() {
		for down in [true, false] { CGEvent(keyboardEventSource: nil, virtualKey: CGKeyCode(kVK_Escape), keyDown: down)?.post(tap: .cghidEventTap); usleep(40_000) }
	}

	/// Small turns of the wheel, so the eye can follow.
	func scroll(_ up: Bool, _ far: CGFloat, show: String) throws {
		onKey?(show)
		let step = max(40, far / 25)
		var left = far
		while left > 0 {
			try check()
			CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 1, wheel1: Int32(up ? min(step, left) : -min(step, left)), wheel2: 0, wheel3: 0)?.post(tap: .cghidEventTap)
			left -= step
			usleep(16_000)
		}
		try rest(0.4)
	}

	/// Types only while `ok` says the keys land in the right place.
	func type(_ s: String, pace: Double = 0.035, while ok: () -> Bool) throws {
		for c in s {
			try check()
			guard ok() else { throw PilotHalt.failed("The keyboard went somewhere else, so I stopped typing.") }
			onKey?(c == " " ? "space" : String(c))
			let u = Array(String(c).utf16)
			for down in [true, false] {
				let e = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: down)
				e?.flags = []
				e?.keyboardSetUnicodeString(stringLength: u.count, unicodeString: u)
				e?.post(tap: .cghidEventTap)
			}
			usleep(UInt32(pace * 1_000_000))
		}
	}
}

/// Tells when the user moves the mouse or presses a key. Events that a program
/// made carry its process ID, so Autopilot does not see its own.
final class PilotTouch {
	var onTouch: (() -> Void)?
	private var tap: CFMachPort?
	private var moved = 0.0, since = 0.0 // a nudged table is not a hand: small moves add up first

	func set(on: Bool) {
		if on, tap == nil { make() }
		if let tap { CGEvent.tapEnable(tap: tap, enable: on) }
	}

	private func make() {
		let kinds: [CGEventType] = [.mouseMoved, .leftMouseDown, .rightMouseDown, .otherMouseDown, .leftMouseDragged,
			.rightMouseDragged, .scrollWheel, .keyDown]
		tap = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly,
			eventsOfInterest: kinds.reduce(0) { $0 | 1 << $1.rawValue }, callback: { _, type, event, info in
				let pass = Unmanaged.passUnretained(event)
				guard let info else { return pass }
				let me = Unmanaged<PilotTouch>.fromOpaque(info).takeUnretainedValue()
				if type == .tapDisabledByTimeout, let t = me.tap { CGEvent.tapEnable(tap: t, enable: true); return pass }
				guard event.getIntegerValueField(.eventSourceUnixProcessID) != Int64(getpid()) else { return pass }
				if type == .keyDown { // F15 and Esc are for Autopilot itself
					let key = Int(event.getIntegerValueField(.keyboardEventKeycode))
					if [kVK_F13, kVK_F14, kVK_F15, kVK_Escape].contains(key) { return pass }
				}
				if type == .mouseMoved {
					let now = ProcessInfo.processInfo.systemUptime
					if now - me.since > 0.5 { me.since = now; me.moved = 0 }
					me.moved += hypot(event.getDoubleValueField(.mouseEventDeltaX), event.getDoubleValueField(.mouseEventDeltaY))
					if me.moved < 6 { return pass }
				}
				me.onTouch?()
				return pass
			}, userInfo: Unmanaged.passUnretained(self).toOpaque())
		guard let tap else { log("autopilot: no Accessibility permission, cannot see your hand on the mouse"); return }
		CFRunLoopAddSource(CFRunLoopGetMain(), CFMachPortCreateRunLoopSource(nil, tap, 0), .commonModes)
	}
}
