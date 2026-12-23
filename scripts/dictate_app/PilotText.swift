// PilotText - Autopilot writes and edits text: it finds the text field that has
// the keyboard, puts the cursor or a selection there with the mouse, and types.
// It reads the field again after every step, so it knows what really happened.
// Never in a terminal, a password field, a password manager or a sign-in page.
import AppKit
import Carbon.HIToolbox

/// The text field that has the keyboard. Ranges count UTF-16, as macOS does.
struct PilotField {
	let e: AXUIElement, pid: pid_t, oneLine: Bool, text: NSString
	let sel: NSRange // the cursor, or what is selected
	let seen: NSRange // the part on screen
}

/// Text on its way in, so a pause can go on and a "no wait" can take it back.
final class PilotTyping {
	let e: AXUIElement, pid: pid_t, window: CGWindowID?, start: Int, old: String, new: [Character], before: NSString
	var done = 0, now: NSString?
	init(_ f: PilotField, _ window: CGWindowID?, _ r: NSRange, _ new: String) {
		e = f.e; pid = f.pid; self.window = window; start = r.location; old = f.text.substring(with: r); self.new = Array(new); before = f.text
	}
	var end: Int { start + String(new.prefix(done)).utf16.count }
	/// What the field holds when nobody else touched it.
	var expected: String {
		done == 0 ? before as String : before.replacingCharacters(in: NSRange(location: start, length: (old as NSString).length), with: String(new.prefix(done)))
	}
}

extension PilotEyes {
	private static let terminals = ["com.apple.Terminal", "com.googlecode.iterm2", "com.mitchellh.ghostty", "net.kovidgoyal.kitty",
		"org.alacritty", "io.alacritty", "com.github.wez.wezterm", "dev.warp", "co.zeit.hyper", "org.tabby"]

	/// Why Autopilot does not type in the app in front, or nil.
	static func noTyping() -> String? {
		guard let app = NSWorkspace.shared.frontmostApplication else { return "No app is in front." }
		let name = app.localizedName ?? "This app"
		if isOffLimits(app.bundleIdentifier) { return "\(name) is off limits for me." }
		if terminals.contains(where: { app.bundleIdentifier?.hasPrefix($0) == true }) || name.lowercased() == "rex" {
			return "I don’t type in \(name) yet: terminals come later."
		}
		if front()?.title.range(of: privateTitle, options: .regularExpression) != nil { return "This looks like a sign-in or bank page. Please type there yourself." }
		if IsSecureEventInputEnabled() || focused().flatMap({ attr($0, kAXSubroleAttribute) as? String }) == "AXSecureTextField" { return "A password field is open. Please type there yourself." }
		return nil
	}

	static func focused() -> AXUIElement? {
		guard let pid = NSWorkspace.shared.frontmostApplication?.processIdentifier, pid != getpid() else { return nil }
		let app = AXUIElementCreateApplication(pid)
		AXUIElementSetMessagingTimeout(app, 1)
		return attr(app, kAXFocusedUIElementAttribute).map { $0 as! AXUIElement }
	}

	private static func range(_ e: AXUIElement, _ k: String) -> NSRange? {
		guard let v = attr(e, k), CFGetTypeID(v) == AXValueGetTypeID() else { return nil }
		var r = CFRange()
		guard AXValueGetValue(v as! AXValue, .cfRange, &r), r.location >= 0, r.length >= 0 else { return nil }
		return NSRange(location: r.location, length: r.length)
	}

	static func selection(_ e: AXUIElement) -> NSRange? { range(e, kAXSelectedTextRangeAttribute) }

	private static func writable(_ e: AXUIElement) -> Bool {
		guard let role = attr(e, kAXRoleAttribute) as? String, ["AXTextArea", "AXTextField", "AXComboBox"].contains(role),
			attr(e, kAXSubroleAttribute) as? String != "AXSecureTextField" else { return false }
		var yes: DarwinBoolean = false
		return AXUIElementIsAttributeSettable(e, kAXValueAttribute as CFString, &yes) == .success && yes.boolValue
	}

	/// The field with the keyboard, when Autopilot may read and type there.
	static func field() -> PilotField? {
		guard noTyping() == nil, let e = focused(), writable(e), let sel = selection(e) else { return nil }
		let label = [kAXDescriptionAttribute, kAXTitleAttribute].compactMap { attr(e, $0) as? String }.joined(separator: " ")
		guard !label.lowercased().contains("terminal") else { return nil } // a terminal inside an editor
		let text = attr(e, kAXValueAttribute) as? String ?? ""
		let all = NSRange(location: 0, length: (text as NSString).length)
		guard NSMaxRange(sel) <= all.length else { return nil }
		var pid: pid_t = 0
		AXUIElementGetPid(e, &pid)
		let oneLine = attr(e, kAXRoleAttribute) as? String != "AXTextArea"
		var seen = oneLine ? all : range(e, kAXVisibleCharacterRangeAttribute).map { NSIntersectionRange($0, all) } ?? NSRange()
		if seen.length == 0, all.length > 0 { seen = shows(e, text as NSString) }
		return PilotField(e: e, pid: pid, oneLine: oneLine, text: text as NSString, sel: sel, seen: seen)
	}

	/// Safari does not tell which part shows: look for the first and the last character inside the field.
	private static func shows(_ e: AXUIElement, _ text: NSString) -> NSRange {
		guard let box = frame(e) else { return NSRange() }
		func first(_ so: (CGRect) -> Bool) -> Int { // rows only go down, so halving works
			var a = 0, b = text.length
			while a < b {
				let m = (a + b) / 2
				guard let r = bounds(e, NSRange(location: m, length: 1)) else { return -1 }
				if so(r) { b = m } else { a = m + 1 }
			}
			return a
		}
		let a = first { $0.midY > box.minY }, b = first { $0.midY > box.maxY }
		return a < 0 || b < a ? NSRange() : NSRange(location: a, length: b - a)
	}

	/// The field's text for the model: only what shows, and not more than 1500 characters around the cursor.
	static func fieldText() -> String {
		guard let f = field() else { return "Text field: none has the keyboard" }
		var r = f.seen
		if r.length > 1500 { r = NSIntersectionRange(r, NSRange(location: max(r.location, min(f.sel.location - 1000, NSMaxRange(r) - 1500)), length: 1500)) }
		r = f.text.length == 0 ? r : f.text.rangeOfComposedCharacterSequences(for: r)
		var s = "Text field with the keyboard\(f.oneLine ? ", one line" : ""):\n<text>\(f.text.substring(with: r))</text>\n"
		if f.sel.length > 0 { s += "Selected: \"\(f.text.substring(with: f.text.rangeOfComposedCharacterSequences(for: f.sel)).prefix(200))\"" }
		else if f.sel.location == f.text.length { s += "Cursor: at the end" }
		else {
			let a = max(0, f.sel.location - 20)
			s += "Cursor: after \"\(f.text.substring(with: f.text.rangeOfComposedCharacterSequences(for: NSRange(location: a, length: f.sel.location - a))))\""
		}
		return s
	}

	/// The biggest text area in the window in front: where a person would click to write.
	static func textArea() -> (AXUIElement, CGRect)? {
		guard let w = front(), let root = element(w) else { return nil }
		var line = [(root, w.frame)], best: (AXUIElement, CGRect)?, n = 0
		let end = Date().addingTimeInterval(1)
		while n < line.count, n < 600, Date() < end {
			let (e, box) = line[n]
			n += 1
			let shows = (frame(e) ?? box).intersection(box)
			guard !shows.isNull, shows.width > 40, shows.height > 14 else { continue }
			if attr(e, kAXRoleAttribute) as? String == "AXTextArea", writable(e) {
				if shows.width * shows.height > (best.map { $0.1.width * $0.1.height } ?? 0) { best = (e, shows) }
				continue
			}
			line += (attr(e, kAXChildrenAttribute) as? [AXUIElement] ?? []).map { ($0, shows) }
		}
		return best
	}

	/// Where these characters are on the screen.
	static func bounds(_ e: AXUIElement, _ r: NSRange) -> CGRect? {
		var c = CFRange(location: r.location, length: r.length), out: CFTypeRef?, b = CGRect.zero
		guard let v = AXValueCreate(.cfRange, &c), AXUIElementCopyParameterizedAttributeValue(e,
			kAXBoundsForRangeParameterizedAttribute as CFString, v, &out) == .success, let out,
			AXValueGetValue(out as! AXValue, .cgRect, &b), b.height > 2 else { return nil }
		return b
	}
}

extension Autopilot {
	/// Apps where Return is only a new line. Elsewhere Return may send, so Shift goes with it.
	private static let plainReturn = ["com.apple.TextEdit", "com.apple.Notes", "com.apple.iWork.Pages", "com.microsoft.Word", "com.apple.mail"]

	// MARK: The steps

	func newDocument(_ name: String, _ j: Job) throws {
		try open(name, j)
		j.back = nil
		if let why = PilotEyes.noTyping() { throw PilotHalt.failed(why) }
		func look() -> String { let w = PilotEyes.front(); return "\(w?.id ?? 0) \(w?.title ?? "") \(PilotEyes.windows().count) \(PilotEyes.field()?.text ?? "-")" }
		let was = look()
		try hands.press(kVK_ANSI_N, .maskCommand, show: "⌘ N") // Notes keeps a note that is still empty
		guard try hands.wait(5, { look() != was || PilotEyes.field().map { !$0.oneLine && $0.text.length == 0 } == true }) else { throw PilotHalt.failed("⌘ N made nothing new in \(name).") }
		try hands.rest(0.4)
	}

	func write(_ j: Job) throws {
		if try goOn(j) { return }
		let text = PilotMind.typed(j.call.args["text"] as? String ?? ""), at = j.call.args["at"] as? String ?? "cursor"
		guard !text.isEmpty else { throw PilotHalt.failed("There was nothing to type.") }
		var (f, clicked) = try field(long: text.contains("\n") || text.count > 80)
		if f.oneLine, text.contains("\n") { throw PilotHalt.failed("This field takes only one line.") }
		if at == "end" || at == "start" || clicked, f.text.length > 0 {
			let goal = at == "start" ? 0 : f.text.length
			if f.sel != NSRange(location: goal, length: 0) {
				try hands.press(at == "start" ? kVK_UpArrow : kVK_DownArrow, .maskCommand, show: at == "start" ? "⌘ ↑" : "⌘ ↓")
				guard try hands.wait(1, { PilotEyes.selection(f.e) == NSRange(location: goal, length: 0) }) else {
					throw PilotHalt.failed("I could not get to the \(at == "start" ? "start" : "end") of the text.")
				}
				f = try field(long: false).0
			}
		}
		if f.sel.length > 0 { try waitForNoWait(f, f.sel) } // typing goes over what is selected
		try put(text, f, f.sel, j)
	}

	func edit(_ j: Job) throws {
		if try goOn(j) { return }
		let old = PilotMind.typed(j.call.args["old"] as? String ?? ""), new = PilotMind.typed(j.call.args["new"] as? String ?? "")
		let f = try field(long: false).0
		if f.oneLine, new.contains("\n") { throw PilotHalt.failed("This field takes only one line.") }
		let found = try Autopilot.find(old, f)
		let (r, text) = Autopilot.trim(f.text, found, new)
		if r.length == 0, text.isEmpty { return }
		let title = Autopilot.change(f.text.substring(with: r), text)
		DispatchQueue.main.sync { j.title = title; onChange?() }
		try select(r, f.e)
		if r.length > 0 { try waitForNoWait(f, r) }
		try put(text, f, r, j)
	}

	// MARK: Finding the words

	/// The words in the part on screen. "First words … last words" means all from the first to the last.
	static func find(_ old: String, _ f: PilotField) throws -> NSRange {
		func all(_ s: String, _ how: NSString.CompareOptions, _ area: NSRange) -> [NSRange] {
			var hits: [NSRange] = [], from = area.location
			while !s.isEmpty, from < NSMaxRange(area) {
				let r = f.text.range(of: s, options: how, range: NSRange(location: from, length: NSMaxRange(area) - from))
				if r.location == NSNotFound { break }
				hits.append(r); from = NSMaxRange(r)
			}
			return hits
		}
		func pick(_ s: String, _ area: NSRange) throws -> NSRange? {
			for how in [[], .caseInsensitive] as [NSString.CompareOptions] {
				var hits = all(s, how, area)
				if hits.count > 1 { // "art" is not meant in "party"
					let whole = hits.filter { r in
						let a = r.location > 0 ? f.text.substring(with: NSRange(location: r.location - 1, length: 1)) : " "
						let b = NSMaxRange(r) < f.text.length ? f.text.substring(with: NSRange(location: NSMaxRange(r), length: 1)) : " "
						return a.first?.isLetter != true && b.first?.isLetter != true
					}
					if !whole.isEmpty { hits = whole }
				}
				if hits.count > 1 { throw PilotHalt.failed("“\(s.prefix(30))” is there \(hits.count) times. Say it with the words around it.") }
				if let r = hits.first { return r }
			}
			return nil
		}
		guard !old.isEmpty else { throw PilotHalt.failed("I don’t know which words to change.") }
		if let r = try pick(old, f.seen) { return r }
		let ends = old.replacingOccurrences(of: "...", with: "…").components(separatedBy: "…").map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
		if ends.count == 2, !ends[0].isEmpty, !ends[1].isEmpty, let a = try pick(ends[0], f.seen) {
			let left = NSRange(location: NSMaxRange(a), length: NSMaxRange(f.seen) - NSMaxRange(a))
			if let b = try pick(ends[1], left) { return NSUnionRange(a, b) }
		}
		throw PilotHalt.failed("I don’t see “\(old.prefix(40))” in this text.")
	}

	/// Only the words that differ, so little is selected and typed.
	static func trim(_ text: NSString, _ r: NSRange, _ new: String) -> (NSRange, String) {
		let a = Array(text.substring(with: r)), b = Array(new)
		var head = 0, tail = 0
		while head < min(a.count, b.count), a[head] == b[head] { head += 1 }
		while head > 0, !(a[head - 1].isWhitespace), head < a.count || head < b.count { head -= 1 }
		while tail < min(a.count, b.count) - head, a[a.count - 1 - tail] == b[b.count - 1 - tail] { tail += 1 }
		while tail > 0, !(a[a.count - tail].isWhitespace) { tail -= 1 }
		let from = String(a.prefix(head)).utf16.count, to = String(a.suffix(tail)).utf16.count
		return (NSRange(location: r.location + from, length: r.length - from - to), String(b[head..<(b.count - tail)]))
	}

	// MARK: The cursor

	/// The field with the keyboard. When none has it, a click in the biggest text area; true then.
	private func field(long: Bool) throws -> (PilotField, Bool) {
		if let why = PilotEyes.noTyping() { throw PilotHalt.failed(why) }
		if let pid = NSWorkspace.shared.frontmostApplication?.processIdentifier, PilotEyes.focused() == nil { // apps built on Chrome tell nothing until asked
			AXUIElementSetAttributeValue(AXUIElementCreateApplication(pid), "AXManualAccessibility" as CFString, kCFBooleanTrue)
		}
		var f: PilotField?
		_ = try hands.wait(0.8) { f = PilotEyes.field(); return f != nil }
		if let f, !(f.oneLine && long) { return (f, false) }
		if let (e, r) = PilotEyes.textArea() {
			let p = CGPoint(x: r.minX + min(30, r.width / 2), y: r.midY)
			if PilotEyes.top(at: p) == PilotEyes.front()?.id {
				box(r)
				try hands.click(p)
				if try hands.wait(1.5, { f = PilotEyes.field(); return f.map { CFEqual($0.e, e) } == true }), let f { return (f, true) }
			}
		}
		if let f { return (f, false) }
		throw PilotHalt.failed("No text field has the keyboard. Click where I should type.")
	}

	/// The spot just before this character.
	private func spot(_ at: Int, _ e: AXUIElement) -> CGPoint? {
		let text = (PilotEyes.attr(e, kAXValueAttribute) as? String ?? "") as NSString
		func isBreak(_ n: Int) -> Bool { let c = text.character(at: n); return c == 10 || c == 13 || c == 0x2028 }
		var p: CGPoint?
		// The place of a line break is told differently by each app: there, take the end of the letter before it.
		if at < text.length, !isBreak(at) || at == 0 || isBreak(at - 1), let b = PilotEyes.bounds(e, text.rangeOfComposedCharacterSequence(at: at)) { p = CGPoint(x: b.minX + 1, y: b.midY) }
		else if at > 0, at <= text.length, !isBreak(at - 1), let b = PilotEyes.bounds(e, text.rangeOfComposedCharacterSequence(at: at - 1)) { p = CGPoint(x: b.maxX, y: b.midY) }
		guard let p, PilotEyes.top(at: p) == PilotEyes.front()?.id else { return nil }
		return p
	}

	/// Selects with the mouse, then the arrow keys put it right to the letter.
	private func select(_ r: NSRange, _ e: AXUIElement) throws {
		func now() -> NSRange { PilotEyes.selection(e) ?? NSRange(location: -1, length: 0) }
		func step(_ right: Bool, _ mods: CGEventFlags, _ show: String) throws {
			let was = now()
			try hands.press(right ? kVK_RightArrow : kVK_LeftArrow, mods.union([.maskNumericPad, .maskSecondaryFn]), show: show + (right ? "→" : "←"))
			_ = try hands.wait(0.3, every: 0.01) { now() != was }
		}
		func cursor() throws {
			if now() == NSRange(location: r.location, length: 0) { return }
			guard let a = spot(r.location, e) else { throw PilotHalt.failed("That place is not on the screen. Scroll to it, then say it again.") }
			try hands.click(a)
			_ = try hands.wait(0.5) { now().length == 0 && abs(now().location - r.location) < 3 }
			for _ in 0..<20 where now().location != r.location || now().length != 0 { try step(now().location < r.location, [], "") }
			guard now() == NSRange(location: r.location, length: 0) else { throw PilotHalt.failed("I could not put the cursor in the right place.") }
		}
		if now() == r { return }
		try cursor()
		// Click a little before the end, then only go right: after a click, ⇧ ← would move the other end.
		if r.length > 12, let b = spot(NSMaxRange(r) - 4, e) {
			try hands.click(b, .maskShift)
			_ = try hands.wait(0.5) { now().length > 0 }
			if now().location != r.location || now().length > r.length { try cursor() }
		}
		for _ in 0..<min(300, r.length) where now().location == r.location && now().length < r.length { try step(true, .maskShift, "⇧ ") }
		guard now() == r else {
			if now().length > 0 { try step(true, [], "") } // let go of the wrong words, so nothing is typed over them
			throw PilotHalt.failed("I could not select the right words.")
		}
	}

	// MARK: Typing

	/// Types over the range, which is selected already.
	private func put(_ text: String, _ f: PilotField, _ r: NSRange, _ j: Job) throws {
		let t = PilotTyping(f, PilotEyes.front()?.id, r, text)
		j.typing = t
		j.back = { [weak self] in try self?.takeOut(t) }
		if text.isEmpty {
			try hands.press(kVK_Delete, show: "⌫")
			_ = try hands.wait(1) { PilotEyes.selection(t.e)?.length == 0 }
			t.now = PilotEyes.field()?.text
			return
		}
		try run(t, j)
	}

	/// After a pause: true when the typing went on where it stopped.
	private func goOn(_ j: Job) throws -> Bool {
		guard let t = j.typing, t.done > 0 else { return false }
		try back(to: t, holding: t.expected)
		try select(NSRange(location: t.end, length: 0), t.e)
		try run(t, j)
		return true
	}

	/// The same field again, if it still holds what Autopilot left there.
	private func back(to t: PilotTyping, holding want: String) throws {
		if let id = t.window, PilotEyes.front()?.id != id, let w = PilotEyes.window(id) { try bring(w) }
		if PilotEyes.focused().map({ CFEqual($0, t.e) }) != true, let p = spot(min(t.end, t.start), t.e) { try hands.click(p); try hands.rest(0.2) }
		guard let f = PilotEyes.field(), CFEqual(f.e, t.e), Autopilot.same(f.text as String, want) else {
			throw PilotHalt.failed("The text changed meanwhile, so I left it as it is.")
		}
	}

	private func newLine() throws {
		let app = NSWorkspace.shared.frontmostApplication?.bundleIdentifier ?? ""
		let plain = Autopilot.plainReturn.contains { app.hasPrefix($0) }
		try hands.press(kVK_Return, plain ? [] : .maskShift, show: plain ? "return" : "⇧ return")
	}

	private func run(_ t: PilotTyping, _ j: Job) throws {
		defer { usleep(150_000); t.now = PilotEyes.attr(t.e, kAXValueAttribute) as? NSString }
		let pace = min(0.035, 5 / Double(t.new.count))
		while t.done < t.new.count {
			let c = t.new[t.done], n = t.done, pid = t.pid
			let ok = { // asking for the field is slow in a browser, so at each word and each 4 letters; the app every time
				NSWorkspace.shared.frontmostApplication?.processIdentifier == pid && (n % 4 != 0 && c != " ") || PilotEyes.focused().map { CFEqual($0, t.e) } == true && !IsSecureEventInputEnabled() }
			if c == "\n" {
				guard ok() else { throw PilotHalt.failed("The keyboard went somewhere else, so I stopped typing.") }
				try newLine()
			} else { try hands.type(String(c), pace: pace, while: ok) }
			t.done += 1
		}
		if try !hands.wait(1, { Autopilot.same(PilotEyes.attr(t.e, kAXValueAttribute) as? String ?? "", t.expected) }) {
			j.note = "the app changed some of it, please check"
		}
	}

	/// Takes typed text out again, key by key, and types back what was there.
	private func takeOut(_ t: PilotTyping) throws {
		guard let now = t.now else { throw PilotHalt.failed("I can’t take that back here. Press ⌘ Z.") }
		try back(to: t, holding: now as String)
		let after = t.before.length - t.start - (t.old as NSString).length, end = now.length - after // what follows did not change
		guard end >= t.start else { throw PilotHalt.failed("I can’t take that back here. Press ⌘ Z.") }
		try select(NSRange(location: end, length: 0), t.e)
		while let at = PilotEyes.selection(t.e)?.location, at > t.start {
			try hands.press(kVK_Delete, show: "⌫")
			guard try hands.wait(1, { (PilotEyes.selection(t.e)?.location ?? at) < at }) else { throw PilotHalt.failed("I could not delete it all.") }
		}
		for c in t.old {
			if c == "\n" { try newLine() }
			else { try hands.type(String(c), pace: 0.01) { PilotEyes.focused().map { CFEqual($0, t.e) } == true } }
		}
		guard try hands.wait(1, { Autopilot.same(PilotEyes.attr(t.e, kAXValueAttribute) as? String ?? "", t.before as String) }) else {
			throw PilotHalt.failed("It is not quite as it was before. Please check.")
		}
	}

	/// The same, though the app made quotes, dashes or a first letter nicer.
	static func same(_ a: String, _ b: String) -> Bool {
		func plain(_ s: String) -> String {
			var s = s
			for (x, y) in [("“", "\""), ("”", "\""), ("’", "'"), ("‘", "'"), ("—", "--"), ("…", "..."), ("\u{2028}", "\n"), ("\u{a0}", " ")] { s = s.replacingOccurrences(of: x, with: y) }
			return s
		}
		return a == b || plain(a).lowercased() == plain(b).lowercased()
	}
}
