// Commander - takes a spoken command from words to result.
// idle -> listening -> countdown -> working -> done, with questions between.
import AppKit
import Network

final class Commander {
	enum State: String { case idle, listening, countdown, working, stopping, question, permission, done, failed }
	private enum Pending { case ask, permission(id: String, input: [String: Any]) }

	private(set) var state = State.idle { didSet { if state != oldValue { onState?(state, detail) } } }
	var onState: ((State, String) -> Void)?
	private var detail = "" // what the panel says, for onState
	private var said = "" // the command being run
	private var pending: Pending? // a question waiting for its answer
	private var redraw: (() -> Void)? // shows that question again
	private var waiting: [() -> Void] = [] // permission questions behind the one on show
	private var timer: Timer?
	private var began = Date()
	private let agent = Agent(), panel = Panel(), esc = EscTap(), net = NWPathMonitor()

	init() {
		net.start(queue: .global())
		esc.onPress = { [weak self] in self?.cancel() }
		agent.onStep = { [weak self] s in self?.step(s) }
		agent.onPermission = { [weak self] id, why, what, input in self?.permission(id, why, what, input) }
		agent.onResult = { [weak self] text, failed in self?.result(text, failed) }
		agent.onExit = { [weak self] in
			guard let self, [.working, .stopping, .permission].contains(self.state) || self.pending != nil else { return }
			self.pending = nil; self.waiting = []
			self.fail("The agent closed by itself. Please say it again.")
		}
	}

	/// The F15 key may start a recording now.
	var ready: Bool { state != .working && state != .stopping && state != .countdown && state != .listening }

	func listening() {
		agent.start()
		go(.listening)
		panel.show("● Listening", Panel.red, text: pending == nil ? "Speak your command" : "Speak your answer",
			footer: "F15 when done · Esc cancels")
	}

	func transcribing() { panel.show("● Listening", Panel.red, text: "Working out the words", footer: "Esc cancels") }

	/// Recording was cancelled: go back to the open question, if there is one.
	func dropped() {
		if pending != nil { redraw?() } else { go(.idle); panel.hide() }
	}

	/// The words, or nil when none came back.
	func heard(_ text: String?) {
		guard let text else {
			let why = net.currentPath.status == .satisfied ? "I did not catch any words." : "No internet, command not run."
			if pending != nil { sound("Basso"); redraw?() } else { fail(why) }
			return
		}
		detail = text
		go(.countdown)
		var left = 3
		panel.show("Starting in \(left)", Panel.amber, text: "“\(text)”", footer: "Esc cancels", bar: 3)
		every(1) { [weak self] in
			left -= 1
			if left > 0 { self?.panel.set(status: "Starting in \(left)") } else { self?.launch(text) }
		}
	}

	func cancel() {
		switch state {
		case .countdown:
			if pending != nil { redraw?() } else { sound("Funk"); go(.idle); panel.hide() }
		case .working, .permission:
			if case .permission(let id, _) = pending { agent.answer(id, allow: nil) }
			pending = nil; waiting = []
			agent.interrupt()
			go(.stopping)
			panel.show("Stopping", Panel.amber, said: said, text: "Stopping the job")
			// The session answers a stop at once. If it does not, close it.
			after(3) { [weak self] in self?.agent.stop(); self?.stopped() }
		case .question:
			pending = nil; sound("Funk"); go(.idle); panel.hide()
		default: break
		}
	}

	/// Close the session; the next command starts one with the new settings.
	func reset() { agent.stop() }

	// MARK: Running

	private func launch(_ text: String) {
		switch pending {
		case .permission(let id, let input):
			let yes = Commander.isYes(text)
			reply(id, yes ? input : nil, "The user answered: \(text)")
		case .ask:
			pending = nil
			start("My answer: \(text)")
		case nil:
			said = text
			start(text)
		}
	}

	private func start(_ message: String) {
		guard net.currentPath.status == .satisfied else { return fail("No internet, command not run.") }
		guard agent.send(message) else { return fail("Claude Code did not start. See ~/Library/Logs/dictate.log.") }
		began = Date()
		working("Thinking")
	}

	private func working(_ text: String) {
		detail = text
		go(.working)
		panel.show("◐ Working · \(seconds) s", Panel.blue, said: said, text: text, footer: "Esc stops it")
		panel.avoidFrontWindow()
		every(1) { [weak self] in
			guard let self else { return }
			self.panel.set(status: "◐ Working · \(self.seconds) s")
			self.panel.avoidFrontWindow()
		}
	}

	private var seconds: Int { Int(Date().timeIntervalSince(began)) }

	private func step(_ s: String) { if state == .working { working(s) } }

	private func permission(_ id: String, _ why: String, _ what: String, _ input: [String: Any]) {
		if case .permission = pending {
			waiting.append { [weak self] in self?.permission(id, why, what, input) }
			return
		}
		guard state == .working else { agent.answer(id, allow: nil); return }
		pending = .permission(id: id, input: input)
		redraw = { [weak self] in
			self?.question(.permission, "Run this? \(why)", code: what, yes: "Run it", no: "Don’t run") { yes in
				self?.reply(id, yes ? input : nil)
			}
		}
		sound("Ping"); redraw?()
	}

	private func reply(_ id: String, _ input: [String: Any]?, _ message: String = "The user said no.") {
		pending = nil
		agent.answer(id, allow: input, message: message)
		working(input == nil ? "Not running that" : "Running it")
		if !waiting.isEmpty { waiting.removeFirst()() }
	}

	private func result(_ raw: String, _ failed: Bool) {
		if state == .stopping { return stopped() }
		guard state == .working else { return }
		let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
		if failed { return fail(text.isEmpty ? "The agent stopped with an error." : text) }
		if let r = text.range(of: "FAIL:") , r.lowerBound == text.startIndex {
			return fail(text[r.upperBound...].trimmingCharacters(in: .whitespaces))
		}
		if let line = text.split(separator: "\n").last, line.hasPrefix("ASK:") {
			let part = line.dropFirst(4).split(separator: "|").map { $0.trimmingCharacters(in: .whitespaces) }
			pending = .ask
			let yes = part.count > 1 ? part[1] : "Yes", no = part.count > 2 ? part[2] : "No"
			redraw = { [weak self] in
				self?.question(.question, part.first ?? "Go on?", code: nil, yes: yes, no: no) { ok in
					self?.pending = nil
					self?.start("My answer: \(ok ? yes : no)")
				}
			}
			sound("Ping"); redraw?()
			return
		}
		detail = text
		go(.done)
		sound("Glass")
		var left = 8
		panel.show("✓ Done · \(seconds) s", Panel.green, said: said, text: text.isEmpty ? "Done." : text,
			footer: "Closes in \(left) s · click to keep it") { [weak self] in
			guard let self else { return }
			if self.timer == nil { self.close(); return }
			self.stopTimer()
			self.panel.set(footer: "Click to close")
		}
		every(1) { [weak self] in
			left -= 1
			if left > 0 { self?.panel.set(footer: "Closes in \(left) s · click to keep it") } else { self?.close() }
		}
	}

	private func question(_ s: State, _ text: String, code: String?, yes: String, no: String,
		_ done: @escaping (Bool) -> Void) {
		detail = text
		go(s)
		panel.show("? Needs your answer", Panel.violet, text: text, code: code, buttons: [
			.init(title: no, danger: false) { done(false) }, .init(title: yes, danger: true) { done(true) }])
	}

	private func stopped() {
		detail = "Stopped"
		go(.done)
		sound("Funk")
		panel.show("Stopped", Panel.amber, said: said, text: "Stopped. Steps already done stay done.",
			footer: "Click to close") { [weak self] in self?.close() }
		after(8) { [weak self] in self?.close() }
	}

	private func fail(_ why: String) {
		detail = why
		go(.failed)
		sound("Basso")
		panel.show("✕ Not done", Panel.red, text: why, footer: "Click to close") { [weak self] in self?.close() }
	}

	private func close() { go(.idle); panel.hide() }

	// MARK: Small parts

	private func go(_ s: State) {
		stopTimer()
		esc.set(on: [.countdown, .working, .question, .permission].contains(s))
		state = s
		if s != .listening { log("command: \(s.rawValue)") }
	}

	private func stopTimer() { timer?.invalidate(); timer = nil }

	private func every(_ s: TimeInterval, _ f: @escaping () -> Void) {
		stopTimer()
		timer = Timer.scheduledTimer(withTimeInterval: s, repeats: true) { _ in f() }
	}

	private func after(_ s: TimeInterval, _ f: @escaping () -> Void) {
		stopTimer()
		timer = Timer.scheduledTimer(withTimeInterval: s, repeats: false) { _ in f() }
	}

	/// Only a plain yes runs a command. Anything else is a no.
	static func isYes(_ s: String) -> Bool {
		let t = s.lowercased().filter { $0.isLetter || $0 == " " }.trimmingCharacters(in: .whitespaces)
		return ["yes", "yeah", "yep", "yes please", "yes run it", "run it", "ok", "okay", "sure", "do it", "go ahead",
			"allow", "allow it", "aama", "seri"].contains(t)
	}
}

/// Watches for Esc while a command is active. A hotkey cannot tell who pressed
/// the key; this can, so an Esc that screen-pilot sends still reaches its app.
final class EscTap {
	var onPress: (() -> Void)?
	private var tap: CFMachPort?

	func set(on: Bool) {
		if on, tap == nil { make() }
		if let tap { CGEvent.tapEnable(tap: tap, enable: on) }
	}

	private func make() {
		let me = Unmanaged.passUnretained(self).toOpaque()
		tap = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .defaultTap,
			eventsOfInterest: 1 << CGEventType.keyDown.rawValue, callback: { _, type, event, info in
				let pass = Unmanaged.passUnretained(event)
				guard let info else { return pass }
				let me = Unmanaged<EscTap>.fromOpaque(info).takeUnretainedValue()
				if type == .tapDisabledByTimeout, let t = me.tap { CGEvent.tapEnable(tap: t, enable: true) }
				guard type == .keyDown, event.getIntegerValueField(.keyboardEventKeycode) == 53,
					event.getIntegerValueField(.eventSourceUnixProcessID) == 0, // 0: a real keyboard
					controller.state == .idle else { return pass } // dictating: Esc is its hotkey
				DispatchQueue.main.async { me.onPress?() }
				return nil
			}, userInfo: me)
		guard let tap else { log("esc: no Accessibility permission, Esc cannot stop a command"); return }
		CFRunLoopAddSource(CFRunLoopGetMain(), CFMachPortCreateRunLoopSource(nil, tap, 0), .commonModes)
	}
}
