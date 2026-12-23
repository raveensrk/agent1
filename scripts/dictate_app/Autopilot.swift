// Autopilot - you talk, and it works on the screen like a person: real mouse,
// real keyboard, nothing in the background. off -> on -> off.
//
// The mic's sound is cut into parts at short pauses. PilotMind turns each part
// into steps while the earlier steps still run; the steps run one at a time.
// Nothing is saved: no sound, no words, in files or in the log.
// So far it does apps, windows, text, clicking and commands to run. Drawing comes later.
import AppKit
import Carbon.HIToolbox

/// Cuts the talk into parts: sound that stands out from the room, until a short pause.
final class PilotEar {
	static let pause = 280, longest = 15_000 // ms
	var onPart: ((Data) -> Void)?
	var onTalk: (() -> Void)?
	private(set) var talking = false
	private var rest = Data(), part = Data(), before: [Data] = []
	private var quiet = 0, loud = 0, room = 80.0 // room: how loud it is when nobody talks

	func hear(_ d: Data) {
		rest += d
		while rest.count >= 1280 { take(Data(rest.prefix(1280))); rest = Data(rest.dropFirst(1280)) } // 40 ms
	}

	func clear() { talking = false; rest = Data(); part = Data(); before = []; quiet = 0; loud = 0; room = 80 }

	private func take(_ c: Data) {
		let sum = c.withUnsafeBytes { p in p.bindMemory(to: Int16.self).reduce(0.0) { $0 + Double($1) * Double($1) } }
		let level = (sum / 640).squareRoot(), voice = level > max(150, room * 3)
		room = voice ? min(room * 1.002, 2000) : max(20, room * 0.95 + level * 0.05)
		if voice {
			quiet = 0; loud += 1
			if !talking { talking = true; loud = 1; part = before.reduce(Data(), +); onTalk?() }
		} else { quiet += 40 }
		if talking { part += c }
		before = (before + [c]).suffix(5)
		guard talking, quiet >= PilotEar.pause || part.count >= PilotEar.longest * 32 else { return }
		talking = false
		let p = part, enough = loud >= 5 // a click or a cough is shorter than 0.2 s
		part = Data()
		onPart?(enough ? p : Data())
	}
}

final class Autopilot {
	enum Look { case waiting, doing, done, failed, dropped, yours }

	final class Job {
		let part: Int, call: PilotCall
		var title: String, window: CGWindowID?
		var look = Look.waiting, note = "", approved = false
		var back: (() throws -> Void)? // takes the step back
		var typing: PilotTyping?, thing: PilotThing?
		init(_ part: Int, _ call: PilotCall, _ title: String, _ window: CGWindowID?) {
			self.part = part; self.call = call; self.title = title; self.window = window
		}
	}

	private(set) var on = false
	private(set) var jobs: [Job] = []
	var onChange: (() -> Void)?
	var onOff: ((String, Bool) -> Void)? // why, and whether the user ended it
	private(set) var heard = "", note = "", question: String?, paused = false, thinking = false, waiting = false
	var useMic = true // off in tests

	let mind = PilotMind(), ear = PilotEar(), flags = PilotFlags()
	private(set) lazy var hands = PilotHands(flags)
	let marks = PilotMarks()
	private let voice = LiveVoice(), touch = PilotTouch(), esc = DoubleEsc()
	private let work = DispatchQueue(label: "autopilot.hands"), brain = DispatchQueue(label: "autopilot.mind")
	private var inbox: [(sound: Data?, words: String?, going: Int)] = [] // going: the rest of a request, of this chain
	private var chain = 0, links = 0 // a stop or an undo starts a new chain, so an old rest is dropped
	var command: PilotCommand?, noItem: String? // on the hands' queue
	private var past: [(part: Int, heard: String, did: String)] = [] // parts that gave no step
	private var part = 0, run = 0, busy = false
	private var active = Date(), clock: Timer?, awake: NSObjectProtocol?

	init() {
		ear.onTalk = { [weak self] in self?.active = Date() }
		ear.onPart = { [weak self] in self?.heardPart($0) }
		voice.onMic = { [weak self] in if self?.useMic == true { self?.ear.hear($0) } }
		esc.onDouble = { [weak self] in self?.end("Esc twice", byUser: true) }
		touch.onTouch = { [weak self] in
			guard let self, self.on else { return }
			self.flags.touched = Date()
		}
		hands.onPath = { [marks] a, b, c in DispatchQueue.main.async { marks.path(a, b, c) } }
		hands.onArrive = { [marks] p in DispatchQueue.main.async { marks.halo(p) } }
		hands.onKey = { [marks] k in DispatchQueue.main.async { marks.key(k) } }
		NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.screensDidSleepNotification,
			object: nil, queue: .main) { [weak self] _ in self?.end("the display went to sleep") }
	}

	// MARK: On and off

	func toggle() { on ? end("the hotkey", byUser: true) : start() }

	func start() {
		guard !on else { return }
		guard AXIsProcessTrusted() else { return refuse("Autopilot needs the Accessibility permission") }
		mind.key = geminiKey()
		guard !mind.key.isEmpty else { return refuse("no GEMINI_API_KEY in \(keyFile)") }
		if useMic { do { try voice.start() } catch { return refuse("the mic: \(error.localizedDescription)") } }
		on = true; run += 1
		jobs = []; past = []; inbox = []; heard = ""; note = ""; question = nil; paused = false; thinking = false
		chain += 1; links = 0; work.async { self.command = nil }
		flags.stop = false; flags.touched = .distantPast; flags.answer = nil
		active = Date(); ear.clear()
		touch.set(on: true); esc.set(on: true)
		marks.show()
		hands.letGo() // a key may still count as down after a crash
		awake = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .latencyCritical], reason: "Autopilot") // else macOS makes short pauses long
		clock = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in
			guard let self, !self.busy, !self.thinking, Date().timeIntervalSince(self.active) > 300 else { return }
			self.end("5 quiet minutes")
		}
		sound("Tink")
		log("autopilot: on")
		onChange?()
	}

	func end(_ why: String, byUser: Bool = false) {
		guard on else { return }
		on = false; run += 1
		if busy { flags.stop = true }
		hands.letGo()
		clock?.invalidate(); clock = nil
		voice.stop(); ear.clear()
		touch.set(on: false); esc.set(on: false)
		marks.hide()
		if let awake { ProcessInfo.processInfo.endActivity(awake) }
		awake = nil
		inbox = []; question = nil
		sound("Funk")
		log("autopilot: off, \(why), \(mind.asked) requests, \(mind.tokensIn) tokens in, \(mind.tokensOut) out")
		onOff?(why, byUser)
	}

	private func refuse(_ why: String) { log("autopilot: not started: \(why)"); sound("Basso"); onOff?(why, false) }

	// MARK: From talk to steps

	/// A typed command, or one from a test.
	func say(_ s: String) {
		let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
		guard on, !t.isEmpty else { return }
		active = Date()
		inbox.append((nil, String(t.prefix(500)), 0)); next()
	}

	private func heardPart(_ d: Data) {
		active = Date()
		if on, !d.isEmpty { inbox.append((d, nil, 0)) }
		next()
	}

	/// One request at a time, so each knows what the one before it did. Parts that wait together go together.
	private func next() {
		inbox.removeAll { $0.going != 0 && $0.going != chain }
		guard on, !thinking, let first = inbox.first else { return }
		var sound = first.sound, taken = 1
		if sound != nil { while taken < inbox.count, let more = inbox[taken].sound { sound! += more; taken += 1 } }
		inbox.removeFirst(taken)
		thinking = true; onChange?()
		let id = run, steps = story(), question = self.question
		brain.async { [self] in
			var calls: [PilotCall] = [], wrong: String?, windows: [PilotWindow] = [], things: [PilotThing] = []
			if sound.map(someoneSpeaks) ?? true {
				let scene = PilotEyes.scene()
				windows = scene.windows; things = scene.things
				do {
					calls = try mind.think(sound: sound, words: first.words, scene: scene.text, steps: steps, question: question, going: first.going != 0)
				} catch PilotHalt.failed(let s) { wrong = s } catch { wrong = error.localizedDescription }
			}
			DispatchQueue.main.async {
				guard id == self.run else { return } // ended meanwhile
				self.thinking = false
				if let wrong { self.note = wrong; log("autopilot: \(wrong)") }
				if first.going == 0 || first.going == self.chain { self.take(calls, windows, things, typed: first.words, going: first.going != 0) }
				self.next()
				self.onChange?()
			}
		}
	}

	/// The local voice detector: noise costs nothing.
	private func someoneSpeaks(_ d: Data) -> Bool {
		let path = NSTemporaryDirectory() + "dictate-part-\(UUID().uuidString).wav"
		defer { try? FileManager.default.removeItem(atPath: path) }
		let s = d.withUnsafeBytes { raw in
			(0..<d.count / 2).map { Int16(littleEndian: raw.loadUnaligned(fromByteOffset: $0 * 2, as: Int16.self)) }
		}
		guard (try? wav(s).write(to: URL(fileURLWithPath: path))) != nil else { return true }
		return hasSpeech(path)
	}

	/// What the model is told of the last parts.
	private func story() -> [String] {
		var all = past.map { ($0.part, "'\($0.heard)' -> \($0.did)") }
		for j in jobs {
			let open = j.look == .waiting || j.look == .doing, text = j.call.args["text"] as? String // its words are not in the field yet
			all.append((j.part, "'\(j.call.heard)' -> \(open && text != nil ? "Type “\(PilotMind.plain(text!))”" : j.title) [\(["waiting", "doing now", "done", "failed", "taken back", "left for them to press"][[.waiting, .doing, .done, .failed, .dropped, .yours].firstIndex(of: j.look)!])]"))
		}
		return all.enumerated().sorted { ($0.element.0, $0.offset) < ($1.element.0, $1.offset) }.suffix(6).map(\.element.1)
	}

	private func take(_ calls: [PilotCall], _ windows: [PilotWindow], _ things: [PilotThing], typed: String?, going: Bool) {
		guard !calls.isEmpty else { return }
		if !going, calls.contains(where: { $0.name != "wait" }) { links = 0 }
		part += 1
		heard = typed ?? calls.first { !$0.heard.isEmpty }?.heard ?? ""
		note = ""
		let steps = ["open_app", "show_window", "place_window", "close_window", "quit_app", "new_document", "write_text", "edit_text", "click", "menu", "scroll",
			"open_page", "terminal_command", "run_it", "then_do"]
		for (n, c) in calls.enumerated() {
			switch c.name {
			case "stop":
				stopJob()
				past.append((part, heard, "stop"))
			case "undo":
				takeBack(instead: calls.dropFirst(n + 1).first?.name)
				past.append((part, heard, "undo"))
			case "answer":
				guard question != nil, !going else { continue } // going: the model's words, not yours
				let yes = c.args["yes"] as? Bool == true
				if yes, !Autopilot.isYes(heard) { note = "Say yes or no, or click."; continue }
				answer(yes)
				past.append((part, heard, "answered \(yes ? "yes" : "no")"))
			case "not_yet":
				let what = PilotMind.plain(c.args["what"] as? String ?? heard)
				note = "I can’t do this yet: \(what.prefix(80))"
				past.append((part, heard, "cannot be done yet"))
			case let n where steps.contains(n):
				if question != nil { answer(false) } // you moved on
				let raw = (c.args["window"]).map { "\($0)" } ?? "", w = Int(raw).flatMap { windows.indices.contains($0) ? windows[$0] : nil }
				if Int(raw) != nil, w == nil { note = "I lost that window. Please say it again."; continue }
				if c.name == "run_it", going || !Autopilot.saysRunIt(heard) { note = "Say exactly “run it”, or press Return yourself."; continue }
				let j = Job(part, c, Autopilot.title(c, w), w?.id)
				if c.name == "click" {
					guard let k = Int("\(c.args["target"] ?? "")"), things.indices.contains(k - 100) else { note = "I lost that button. Please say it again."; continue }
					j.thing = things[k - 100]; j.title = (c.args["double"] as? Bool == true ? "Open" : "Click") + " “\(Autopilot.short(things[k - 100].name))”"
					j.window = things[k - 100].window
				}
				jobs.append(j)
			default: past.append((part, heard, "wait"))
			}
		}
		if jobs.count > 40 { jobs.removeFirst(jobs.count - 40) }
		if past.count > 10 { past.removeFirst(past.count - 10) }
		pump()
	}

	private static func title(_ c: PilotCall, _ w: PilotWindow?) -> String {
		let name = PilotMind.plain(c.args["name"] as? String ?? ""), win = w?.app ?? PilotMind.plain(c.args["window"] as? String ?? "")
		func arg(_ k: String) -> String { c.args[k] as? String ?? "" }
		switch c.name {
		case "open_app": return "Open \(name)"
		case "show_window": return "Show \(win)"
		case "close_window": return "Close the \(win) window"
		case "quit_app": return "Quit \(name)"
		case "new_document": return "New document in \(name)"
		case "write_text": return "Type “\(short(arg("text")))”"
		case "menu": return "Menu \(short(arg("path")))"
		case "scroll": return "Scroll \(["top": "to the top", "bottom": "to the end"][arg("to")] ?? arg("to"))"
		case "open_page": return "Go to \(short(arg("address")))"
		case "terminal_command": return "Type the command \(short(arg("command")))"
		case "run_it": return "Run it"
		case "then_do": return "Then: \(short(arg("rest")))"
		case "edit_text": return change(arg("old"), arg("new"))
		default:
			let to = ["left_half": "Put \(win) on the left", "right_half": "Put \(win) on the right", "full": "Make \(win) fill the screen",
				"next_display": "Move \(win) to the other display", "minimized": "Minimize \(win)"]
			return to[c.args["to"] as? String ?? ""] ?? "Move \(win)"
		}
	}

	private static func short(_ s: String) -> String {
		let s = PilotMind.plain(s)
		return s.count > 34 ? s.prefix(33) + "…" : s
	}

	static func change(_ old: String, _ new: String) -> String {
		old.isEmpty ? "Add “\(short(new))”" : new.isEmpty ? "Delete “\(short(old))”" : "Change “\(short(old))” to “\(short(new))”"
	}

	/// Only a clear yes counts, whatever the model says: it starts with a yes and holds no "no".
	static func isYes(_ s: String) -> Bool {
		let words = s.lowercased().split { !$0.isLetter && $0 != "'" && $0 != "’" }.map(String.init)
		let yes: Set = ["yes", "yeah", "yep", "ok", "okay", "sure", "aama", "aam", "seri", "ஆமா", "ஆமாம்", "சரி"]
		let no: Set = ["no", "not", "don't", "don’t", "dont", "wait", "stop", "never", "but", "vendam", "illa", "வேண்டாம்", "இல்ல", "இல்லை"]
		return words.count <= 6 && words.first.map(yes.contains) == true && no.isDisjoint(with: words)
	}

	// MARK: Running the steps

	func answer(_ yes: Bool) { guard question != nil else { return }; question = nil; flags.answer = yes; onChange?() }

	/// "Stop": what runs ends now, and what waits is dropped. Autopilot stays on.
	func stopJob() {
		chain += 1
		jobs.filter { $0.look == .waiting }.forEach { $0.look = .dropped }
		if busy { flags.stop = true }
		question = nil
		note = "Stopped. Steps already done stay done."
	}

	/// "No wait": the newest step that has not finished is dropped, else the newest done one is taken back.
	/// "No, on the left": the same kind of step comes instead, so nothing has to move back first.
	private func takeBack(instead: String?) {
		chain += 1
		if let last = jobs.last(where: { $0.look == .waiting || $0.look == .doing }) {
			let text = last.call.name == "write_text" // dictated on and on: all that is not done yet
			for j in jobs where j.part == last.part || text && j.call.name == "write_text" {
				if j.look == .waiting { j.look = .dropped } else if j.look == .doing {
					flags.stop = true; question = nil
					if ["write_text", "edit_text", "terminal_command"].contains(j.call.name) { // half typed: out again
						addBack("Take back: \(j.title)") { try j.back?() }
					}
				}
			}
			return
		}
		guard let done = jobs.last(where: { $0.look == .done && $0.call.name != "then_do" }) else { return }
		if done.call.name == instead, instead != "write_text" { done.look = .dropped; return }
		guard let back = done.back else { note = "“\(done.title)” can’t be taken back here."; return }
		done.look = .dropped
		addBack("Take back: \(done.title)", back)
	}

	private func addBack(_ title: String, _ back: @escaping () throws -> Void) {
		let j = Job(part, PilotCall(name: "back", args: [:], heard: heard), title, nil)
		j.back = back
		jobs.append(j)
	}

	private func pump() {
		guard on, !busy, let j = jobs.first(where: { $0.look == .waiting }) else { return }
		busy = true; j.look = .doing; active = Date()
		flags.stop = false; flags.answer = nil
		onChange?()
		let id = run
		work.async { [self] in
			var look = Look.done, note = ""
			loop: while true {
				do { try perform(j); break } catch PilotHalt.touched {
					DispatchQueue.main.async { if id == self.run { self.pause(true) } }
					while !flags.stop, Date().timeIntervalSince(flags.touched) < PilotHands.still { usleep(50_000) }
					DispatchQueue.main.async { if id == self.run { self.pause(false) } }
				} catch PilotHalt.failed(let s) { look = .failed; note = s; break loop } catch PilotHalt.yours(let s) { look = .yours; note = s; break loop } catch { look = .dropped; break loop }
			}
			DispatchQueue.main.async {
				self.busy = false; self.flags.stop = false
				self.question = nil; self.active = Date()
				j.look = look; if !note.isEmpty { j.note = note }
				guard id == self.run else { return }
				self.marks.clear()
				if look == .failed || look == .yours { // the rest of that sentence counted on it
					self.jobs.filter { $0.part == j.part && $0.look == .waiting }.forEach { $0.look = .dropped }
					self.note = note; self.chain += 1
				}
				self.pump(); self.onChange?()
			}
		}
	}

	private func pause(_ yes: Bool) { paused = yes; marks.paused(yes); onChange?() }

	/// Before words are changed: a ring on them, until you have been silent for a second.
	func waitForNoWait(_ f: PilotField, _ r: NSRange) throws {
		try waitForQuiet(at: PilotEyes.bounds(f.e, r).map { CGPoint(x: $0.maxX + 24, y: $0.midY) } ?? CGEvent(source: nil)?.location ?? .zero)
		guard PilotEyes.field().map({ CFEqual($0.e, f.e) && $0.sel == r }) == true else { throw PilotHalt.failed("The selection changed, so I did not type.") }
	}

	func waitForQuiet(at: CGPoint) throws {
		let began = Date()
		var calm = began
		DispatchQueue.main.async { self.waiting = true; self.onChange?() }
		defer { DispatchQueue.main.async { self.waiting = false; self.marks.ring(at, nil); self.onChange?() } }
		while Date().timeIntervalSince(calm) < 1 {
			try hands.check()
			let left = 1 - Date().timeIntervalSince(calm)
			if DispatchQueue.main.sync(execute: { marks.ring(at, left); return ear.talking || thinking || !inbox.isEmpty }) { calm = Date() }
			if Date().timeIntervalSince(began) > 20 { throw PilotHalt.failed("There was talk all the time, so I did not change it.") }
			usleep(40_000)
		}
	}

	/// Waits for your yes. Your mouse may move meanwhile: you may want to click it.
	func ask(_ q: String, _ j: Job) throws {
		if j.approved { return }
		flags.answer = nil
		DispatchQueue.main.async { self.question = q; sound("Ping"); self.onChange?() }
		while flags.answer == nil { if flags.stop { throw PilotHalt.stopped }; usleep(50_000) }
		guard flags.answer == true else { throw PilotHalt.stopped }
		j.approved = true
	}

	// MARK: The steps, on the hands' queue

	private func perform(_ j: Job) throws {
		try hands.check()
		for _ in 0..<3 where PilotEyes.spotlightOpen { try hands.press(kVK_Escape, show: "esc"); try hands.rest(0.4) } // left from a broken off step
		switch j.call.name {
		case "back": try j.back?()
		case "open_app": try open(j.call.args["name"] as? String ?? "", j)
		case "show_window":
			let was = PilotEyes.front()
			try bring(try window(j))
			if let was { j.back = { [weak self] in try self?.bring(was) } }
		case "place_window": try place(try window(j), j.call.args["to"] as? String ?? "", j)
		case "close_window": try close(try window(j), j)
		case "quit_app": try quit(j.call.args["name"] as? String ?? "", j)
		case "new_document": try newDocument(j.call.args["name"] as? String ?? "", j)
		case "write_text": try write(j)
		case "click": try click(j)
		case "menu": try menu(PilotMind.plain(j.call.args["path"] as? String ?? ""), j)
		case "scroll": try scroll(j.call.args["to"] as? String ?? "down")
		case "open_page": try openPage(j.call.args["address"] as? String ?? "", j)
		case "terminal_command": try typeCommand(j.call.args["command"] as? String ?? "", j)
		case "run_it": try runIt()
		case "then_do":
			try hands.rest(0.5) // what the last step opened comes in
			let rest = PilotMind.plain(j.call.args["rest"] as? String ?? "")
			if !goOn(rest, 1) { throw PilotHalt.failed("That took too many steps, so I stopped.") }
		case "edit_text": try edit(j)
		default: throw PilotHalt.failed("I don’t know that step.")
		}
	}

	/// Looks again and goes on with the rest of the request; at most 8 times for one request.
	func goOn(_ rest: String, _ cost: Int) -> Bool {
		DispatchQueue.main.sync {
			links += cost
			guard links <= 8, !rest.isEmpty else { return false }
			inbox.append((nil, String(rest.prefix(2000)), chain)); next()
			return true
		}
	}

	private func app(_ name: String) throws -> URL {
		let name = PilotMind.plain(name)
		guard let url = PilotEyes.app(named: name) else { throw PilotHalt.failed("There is no app called “\(name)”.") }
		if PilotEyes.isOffLimits(Bundle(url: url)?.bundleIdentifier) {
			throw PilotHalt.failed("\(PilotEyes.name(url)) is off limits for me. Please open it yourself.")
		}
		return url
	}

	private func window(_ j: Job) throws -> PilotWindow {
		if let id = j.window {
			guard let w = PilotEyes.window(id) else { throw PilotHalt.failed("That window is not on the screen any more.") }
			return w
		}
		let url = try app(j.call.args["window"] as? String ?? "")
		var found: PilotWindow?
		_ = try hands.wait(6) {
			let pid = PilotEyes.running(url)?.processIdentifier
			found = PilotEyes.whole().first { $0.pid == pid }
			return found != nil
		}
		guard let found else { throw PilotHalt.failed("\(PilotEyes.name(url)) has no window on the screen.") }
		return found
	}

	func open(_ name: String, _ j: Job) throws {
		let url = try app(name), was = PilotEyes.front()
		func isFront() -> Bool {
			guard let r = PilotEyes.running(url) else { return false }
			return NSWorkspace.shared.frontmostApplication?.processIdentifier == r.processIdentifier
				&& PilotEyes.windows().contains { $0.pid == r.processIdentifier }
		}
		if isFront() { return }
		if let was { j.back = { [weak self] in try self?.bring(was) } }
		if let pid = PilotEyes.running(url)?.processIdentifier, let w = PilotEyes.whole().first(where: { $0.pid == pid }),
			PilotEyes.grip(w) != nil { return try bring(w) }
		if let icon = PilotEyes.dockIcon(url) {
			for _ in 0..<2 {
				box(icon)
				try hands.click(CGPoint(x: icon.midX, y: icon.midY))
				if try hands.wait(8, { isFront() || PilotEyes.menuOpen }), !PilotEyes.menuOpen { return }
				guard PilotEyes.menuOpen else { break }
				try hands.press(kVK_Escape, show: "esc") // the Dock took the click for a long press
				try hands.rest(0.3)
			}
			throw PilotHalt.failed("I clicked \(PilotEyes.name(url)) in the Dock, but no window came.")
		}
		try hands.press(kVK_Space, .maskCommand, show: "⌘ space")
		guard try hands.wait(2, { PilotEyes.spotlightOpen }) else { throw PilotHalt.failed("Spotlight did not open.") }
		try hands.rest(0.25)
		try hands.press(kVK_ANSI_A, .maskCommand, show: "⌘ A")
		try hands.type(PilotEyes.name(url)) { PilotEyes.spotlightOpen }
		try hands.rest(0.7) // the results come in
		try hands.press(kVK_Return, show: "return")
		guard try hands.wait(8, isFront) else {
			throw PilotHalt.failed("\(PilotEyes.name(url)) did not come up from Spotlight.")
		}
	}

	func bring(_ old: PilotWindow) throws {
		for _ in 0..<3 {
			guard let w = PilotEyes.window(old.id) else { throw PilotHalt.failed("That window is not on the screen any more.") }
			if PilotEyes.front()?.id == w.id { return }
			if PilotEyes.grip(w) == nil, PilotEyes.front()?.pid == w.pid, !w.title.isEmpty { // behind another window of its app
				try menu(["Window", w.title], nil)
				if try hands.wait(1, { PilotEyes.front()?.id == old.id }) { return }
			}
			if let p = PilotEyes.grip(w) { try hands.click(p) }
			else if let url = NSRunningApplication(processIdentifier: w.pid)?.bundleURL, let icon = PilotEyes.dockIcon(url) {
				box(icon); try hands.click(CGPoint(x: icon.midX, y: icon.midY))
			} else { break }
			if try hands.wait(1, { PilotEyes.front()?.id == old.id }) { return }
		}
		throw PilotHalt.failed("I can’t reach the \(old.app) window, something covers it.")
	}

	private func place(_ old: PilotWindow, _ to: String, _ j: Job) throws {
		try bring(old)
		guard let w = PilotEyes.window(old.id) else { throw PilotHalt.failed("That window is not on the screen any more.") }
		if to == "minimized" {
			guard let b = PilotEyes.button(w, kAXMinimizeButtonAttribute), b.width > 0 else { throw PilotHalt.failed("\(w.app) has no minimize button.") }
			box(b)
			try hands.click(CGPoint(x: b.midX, y: b.midY))
			guard try hands.wait(3, { PilotEyes.window(w.id) == nil }) else { throw PilotHalt.failed("\(w.app) did not minimize.") }
			j.back = { [weak self] in try self?.open(w.app, j) }
			return
		}
		j.back = { [weak self] in try self?.fit(w.id, w.frame) }
		if to == "next_display" {
			let all = PilotEyes.displays(), here = PilotEyes.display(of: w.frame)
			guard all.count > 1, let n = all.firstIndex(of: here) else { throw PilotHalt.failed("There is only one display.") }
			let there = all[(n + 1) % all.count]
			// The same place on the other display, with the title bar on it.
			let x = there.minX + min(max(0, w.frame.minX - here.minX), max(0, there.width - w.frame.width))
			let y = there.minY + min(max(30, w.frame.minY - here.minY), max(30, there.height - w.frame.height))
			try move(w, CGPoint(x: x, y: y))
			guard try hands.wait(2, { PilotEyes.window(w.id).map { PilotEyes.display(of: $0.frame) == there } == true }) else {
				throw PilotHalt.failed("\(w.app) did not move to the other display.")
			}
			return
		}
		let area = usable(PilotEyes.display(of: w.frame)), half = area.width / 2
		let goal = switch to {
		case "left_half": CGRect(x: area.minX, y: area.minY, width: half, height: area.height)
		case "right_half": CGRect(x: area.midX, y: area.minY, width: half, height: area.height)
		default: area
		}
		func there(_ slack: CGFloat) -> Bool {
			guard let f = PilotEyes.window(w.id)?.frame else { return false }
			return abs(f.minX - goal.minX) < slack && abs(f.maxX - goal.maxX) < slack && abs(f.minY - goal.minY) < slack
		}
		if there(24) { return }
		if to == "full" { // the Mac's own key; a window that does not know it is dragged. The arrow keys could switch desktops.
			try hands.press(kVK_ANSI_F, [.maskControl, .maskSecondaryFn], show: "fn ⌃ F")
			if try hands.wait(1.2, { there(24) }) { return }
		}
		try fit(w.id, goal)
		if there(60) { return }
		// A window has a smallest size: then the side that counts goes to its edge.
		guard let f = PilotEyes.window(w.id)?.frame else { return }
		if to == "right_half", abs(f.maxX - goal.maxX) > 24 { try fit(w.id, CGRect(origin: CGPoint(x: goal.maxX - f.width, y: goal.minY), size: f.size)) }
		guard let g = PilotEyes.window(w.id)?.frame, abs(to == "right_half" ? g.maxX - goal.maxX : g.minX - goal.minX) < 60 else {
			throw PilotHalt.failed("\(w.app) does not take that size.")
		}
		j.note = PilotEyes.resizes(w) ? "it does not get smaller" : "it keeps its size"
	}

	/// By hand: the title bar to its place, then the bottom right corner.
	private func fit(_ id: CGWindowID, _ goal: CGRect) throws {
		guard var w = PilotEyes.window(id) else { throw PilotHalt.failed("That window is not on the screen any more.") }
		try bring(w)
		if hypot(w.frame.minX - goal.minX, w.frame.minY - goal.minY) > 4 { try move(w, goal.origin); try hands.rest(0.3) }
		w = PilotEyes.window(id) ?? w
		guard PilotEyes.resizes(w), abs(w.frame.width - goal.width) > 6 || abs(w.frame.height - goal.height) > 6 else { return }
		let a = CGPoint(x: w.frame.maxX - 2, y: w.frame.maxY - 2)
		try hands.drag(a, CGPoint(x: a.x + goal.width - w.frame.width, y: a.y + goal.height - w.frame.height))
		try hands.rest(0.3)
	}

	private func move(_ w: PilotWindow, _ to: CGPoint) throws {
		guard let g = PilotEyes.grip(w) else { throw PilotHalt.failed("I found no free spot on the \(w.app) title bar.") }
		try hands.drag(g, CGPoint(x: g.x + to.x - w.frame.minX, y: g.y + to.y - w.frame.minY))
	}

	private func close(_ old: PilotWindow, _ j: Job) throws {
		try bring(old)
		guard let w = PilotEyes.window(old.id), let b = PilotEyes.button(w, kAXCloseButtonAttribute), b.width > 0 else {
			throw PilotHalt.failed("\(old.app) has no close button.")
		}
		let p = CGPoint(x: b.midX, y: b.midY)
		box(b)
		try hands.glide(to: p)
		// Always: apps say "nothing unsaved" with unsaved work in the window.
		try ask("Close the \(w.app) window? I can’t tell if everything is saved.", j)
		guard PilotEyes.front()?.id == w.id else { try bring(w); return try close(w, j) } // something came in front meanwhile
		try hands.click(p)
		guard try hands.wait(2, { PilotEyes.window(w.id) == nil }) else {
			throw PilotHalt.failed("\(w.app) is still open. It may be asking you something.")
		}
	}

	private func quit(_ name: String, _ j: Job) throws {
		let url = try app(name), shown = PilotEyes.name(url)
		guard let r = PilotEyes.running(url) else { throw PilotHalt.failed("\(shown) is not open.") }
		try ask("Quit \(shown)? Unsaved work could be lost.", j)
		func isFront() -> Bool { NSWorkspace.shared.frontmostApplication?.processIdentifier == r.processIdentifier }
		if !isFront() {
			if let w = PilotEyes.whole().first(where: { $0.pid == r.processIdentifier }) { try bring(w) }
			else if let icon = PilotEyes.dockIcon(url) { box(icon); try hands.click(CGPoint(x: icon.midX, y: icon.midY)) }
			guard try hands.wait(3, isFront) else { throw PilotHalt.failed("\(shown) did not come to the front, so I did not quit it.") }
		}
		try hands.press(kVK_ANSI_Q, .maskCommand, show: "⌘ Q")
		guard try hands.wait(4, { r.isTerminated }) else { throw PilotHalt.failed("\(shown) is still open. It may be asking you something.") }
	}

	func box(_ r: CGRect) { DispatchQueue.main.async { self.marks.box(r) } }

	/// A display without the menu bar and the Dock, counted from the top left.
	private func usable(_ d: CGRect) -> CGRect {
		DispatchQueue.main.sync {
			let top = NSScreen.screens.first?.frame.height ?? 0
			for s in NSScreen.screens where abs(s.frame.minX - d.minX) < 1 && abs(top - s.frame.maxY - d.minY) < 1 {
				let v = s.visibleFrame
				return CGRect(x: v.minX, y: top - v.maxY, width: v.width, height: v.height)
			}
			return d
		}
	}
}

/// The key for Google's own Gemini service, also for Gemini Live.
func geminiKey() -> String {
	run("/bin/bash", ["-c", """
		for f in "$@"; do [ -f "$f" ] && . "$f" >/dev/null 2>&1; done; printf %s "$GEMINI_API_KEY"
		""", "_", home + "/dot_local/config/api_key.sh", keyFile])
}
