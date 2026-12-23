// PilotClick - Autopilot clicks through apps and pages: buttons, links, rows and
// menus by their names, scrolling, web addresses, and commands typed in a new
// terminal tab. What a click may do is decided here, by its name, never by the
// model: Send, Buy and Submit stay yours, deleting asks, a change waits.
import AppKit
import Carbon.HIToolbox

/// Something to click in the front window.
struct PilotThing {
	let e: AXUIElement, role: String, name: String, frame: CGRect, inPage: Bool, window: CGWindowID
	var label: String { "\(PilotThing.kinds[role] ?? "item") \"\(name)\"" }
	static let kinds = ["AXButton": "button", "AXLink": "link", "AXCheckBox": "checkbox", "AXRadioButton": "tab or choice", "AXPopUpButton": "popup",
		"AXMenuButton": "popup", "AXTextField": "field", "AXTextArea": "text area", "AXComboBox": "field", "AXMenuItem": "menu item",
		"AXDisclosureTriangle": "arrow", "AXRow": "row", "AXCell": "row", "AXImage": "icon"]
}

/// Who presses it, and when.
enum PilotRisk { case now, wait, ask, yours
	private static func has(_ s: String, _ words: String) -> Bool { s.range(of: "(?i)\\b(\(words))\\b", options: .regularExpression) != nil }
	private static let yourWords = "send|submit|buy|pay|purchase|order|checkout|check out|post|publish|tweet|transfer|donate|subscribe|book|reserve|confirm|sign ?in|sign ?up|log ?in|register|accept|agree|authorize|approve|share|call|invite|apply|bid|withdraw"
	private static let askWords = "delete|remove|erase|trash|bin|discard|clear|reset|uninstall|install|replace|overwrite|don.t save|sign ?out|log ?out|empty|unsubscribe|format|quit|shut ?down|restart|merge|revert|cancel (subscription|order|booking)|leave|block|archive"
	private static let paying = "checkout|check out|payment|pay|billing|cart"

	static func of(_ name: String, role: String, inPage: Bool, title: String) -> PilotRisk {
		let button = !["AXLink", "AXRow", "AXCell", "AXImage", "AXTextField", "AXTextArea", "AXComboBox"].contains(role)
		if button, inPage, has(title, paying) { return .yours }
		// A row or a long link is content that may hold any word; a short one is a button in disguise.
		if button || role == "AXLink" && name.split(separator: " ").count <= 4 {
			if has(name, yourWords) { return .yours }
			if has(name, askWords) { return .ask }
		}
		if !button || ["AXRadioButton", "AXPopUpButton", "AXMenuButton", "AXDisclosureTriangle"].contains(role) { return .now }
		return has(name, "back|forward|next|previous|search|find|show|open|more|menu|reload|refresh|home|sidebar|zoom|play|pause|details|expand|collapse|new tab") ? .now : .wait
	}
}

/// A command that stands in a tab Autopilot opened, not run yet.
struct PilotCommand {
	let e: AXUIElement, pid: pid_t, text: String
	/// Only commands that just show something. All others are run by the user's own Return.
	static func harmless(_ s: String) -> Bool {
		guard s.range(of: #"[;&|<>$`\\(){}\n!]|--output|--ext-diff|--textconv"#, options: .regularExpression) == nil else { return false }
		let w = s.split(separator: " ").map(String.init)
		if w.first == "git" { return w.count > 1 && ["status", "log", "diff", "show"].contains(w[1]) }
		return ["ls", "pwd", "date", "cal", "whoami", "uptime", "df", "du", "cat", "head", "tail", "wc", "echo", "which", "sw_vers"].contains(w.first ?? "")
	}
}

extension PilotEyes {
	/// Why Autopilot leaves the app in front alone, or nil.
	static func noTouch() -> String? {
		guard let app = NSWorkspace.shared.frontmostApplication else { return "No app is in front." }
		if isOffLimits(app.bundleIdentifier) { return "\(app.localizedName ?? "This app") is off limits for me." }
		if front()?.title.range(of: privateTitle, options: .regularExpression) != nil { return "This looks like a sign-in or bank page. Please do that yourself." }
		return nil
	}

	private static let wanted = [kAXRoleAttribute, kAXSubroleAttribute, kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute,
		kAXPositionAttribute, kAXSizeAttribute, kAXChildrenAttribute, kAXEnabledAttribute, kAXPlaceholderValueAttribute, kAXHelpAttribute]

	/// What can be clicked and shows now, top to bottom as the app tells it.
	static func things() -> [PilotThing] {
		for _ in 0..<4 { // a browser fills its page in only after the first question
			let (all, empty) = look()
			if !empty { return all }
			usleep(250_000)
		}
		return look().0
	}

	private static func look() -> ([PilotThing], Bool) {
		guard noTouch() == nil, let w = front(), let window = element(w) else { return ([], false) }
		var out: [PilotThing] = [], nodes = 0, near = "", empty = Autopilot.isBrowser()
		let end = Date().addingTimeInterval(0.9), sheet = (attr(window, kAXChildrenAttribute) as? [AXUIElement] ?? []).first { attr($0, kAXRoleAttribute) as? String == "AXSheet" }

		/// Returns the words inside.
		func walk(_ e: AXUIElement, _ box: CGRect, _ page: Bool, _ row: Bool, _ depth: Int) -> String {
			nodes += 1
			guard nodes < 4000, out.count < 100, depth < 60, Date() < end else { return "" }
			var got: CFArray?
			guard AXUIElementCopyMultipleAttributeValues(e, wanted as CFArray, [], &got) == .success, let v = got as? [AnyObject], v.count == wanted.count else { return "" }
			func s(_ n: Int) -> String { (v[n] as? String ?? "").components(separatedBy: .whitespacesAndNewlines).filter { !$0.isEmpty }.joined(separator: " ") }
			var at = CGPoint.zero, size = CGSize.zero
			if CFGetTypeID(v[5]) == AXValueGetTypeID() { AXValueGetValue(v[5] as! AXValue, .cgPoint, &at) }
			if CFGetTypeID(v[6]) == AXValueGetTypeID() { AXValueGetValue(v[6] as! AXValue, .cgSize, &size) }
			let role = s(0), sub = s(1), frame = CGRect(origin: at, size: size), sized = size.width > 0 && size.height > 0
			var box = box
			if role == "AXMenu" { box = display(of: frame) }
			let shows = frame.intersection(box)
			if sized, shows.isNull || shows.width < 4 || shows.height < 4 { return "" }
			if sized, ["AXScrollArea", "AXWebArea"].contains(role) { box = shows }
			if ["AXMenuBar", "AXScrollBar"].contains(role) || ["AXCloseButton", "AXMinimizeButton", "AXFullScreenButton", "AXZoomButton", "AXSecureTextField"].contains(sub) { return "" }
			if role == "AXStaticText" { near = String((s(4).isEmpty ? s(2) + s(3) : s(4)).prefix(80)); return near }
			let kids = v[7] as? [AXUIElement] ?? []
			if role == "AXWebArea" { empty = kids.isEmpty }
			let page = page || role == "AXWebArea", isRow = role == "AXRow" || role == "AXCell" && !row
			func inside() -> String { kids.map { walk($0, box, page, row || isRow, depth + 1) }.filter { !$0.isEmpty }.joined(separator: " ") }
			let own = [2, 3, 9, 10].map(s).first { !$0.isEmpty } ?? ""
			if role == "AXImage", row || page { return "" }
			guard PilotThing.kinds[role] != nil, role != "AXCell" || isRow else { let t = inside(); return t.isEmpty && role != "AXWindow" ? String(own.prefix(80)) : t }
			if role == "AXTextArea", own.lowercased().contains("terminal") { return "" }
			let before = out.count
			var name = own
			if isRow {
				let t = inside()
				if out.count > before { return t } // its own buttons are listed
				if !t.isEmpty { name = t }
			} else if name.isEmpty || role == "AXLink", !role.hasPrefix("AXText") { let t = inside(); if !t.isEmpty { name = t } }
			if name.isEmpty { name = role.hasPrefix("AXText") ? near.isEmpty ? "no name" : "next to: \(near)" : role == "AXPopUpButton" ? s(4) : "" }
			if role == "AXCheckBox" || role == "AXRadioButton", let on = v[4] as? Int { name += on == 1 ? " (on)" : role == "AXCheckBox" ? " (off)" : "" }
			guard sized, !name.isEmpty, (v[8] as? Bool) != false, !out.contains(where: { $0.name.hasPrefix(name.prefix(60)) && $0.frame.insetBy(dx: -2, dy: -2).contains(shows) }) else { return own }
			out.append(PilotThing(e: e, role: role, name: String(name.prefix(60)), frame: shows, inPage: page, window: w.id))
			return name
		}
		if let open = openMenu(w.pid) { // then only its items can be clicked
			_ = walk(open, .infinite, false, false, 0)
			return (out, false)
		}
		_ = walk(sheet ?? window, display(of: w.frame).intersection(w.frame.insetBy(dx: sheet == nil ? 0 : -400, dy: sheet == nil ? 0 : -400)), false, false, 0)
		return (out, empty)
	}

	/// The popup or right-click menu that is open: apps do not list it, but it is found on the screen.
	private static func openMenu(_ pid: pid_t) -> AXUIElement? {
		guard let r = menuFrame(pid) else { return nil }
		var hit: AXUIElement?
		AXUIElementCopyElementAtPosition(AXUIElementCreateApplication(pid), Float(r.midX), Float(r.minY + min(20, r.height / 2)), &hit)
		for _ in 0..<4 {
			guard let h = hit else { return nil }
			if attr(h, kAXRoleAttribute) as? String == "AXMenu" { return h }
			hit = attr(h, kAXParentAttribute).map { $0 as! AXUIElement }
		}
		return nil
	}

	/// The element at this point is this one, or inside it.
	static func reaches(_ e: AXUIElement, _ p: CGPoint, _ pid: pid_t) -> Bool {
		var hit: AXUIElement?
		guard AXUIElementCopyElementAtPosition(AXUIElementCreateApplication(pid), Float(p.x), Float(p.y), &hit) == .success, var h = hit else { return false }
		let want = frame(e) ?? .null
		for _ in 0..<12 {
			if CFEqual(h, e) { return true }
			if let f = frame(h), f.width * f.height > want.width * want.height * 1.5 { return false } // something bigger lies there
			guard let up = attr(h, kAXParentAttribute) else { return false }
			h = up as! AXUIElement
		}
		return false
	}
}

extension Autopilot {
	private static let browsers = ["com.apple.Safari", "com.google.Chrome", "org.mozilla.firefox", "company.thebrowser.Browser", "com.brave.Browser",
		"com.microsoft.edgemac", "com.vivaldi.Vivaldi", "com.operasoftware.Opera", "app.zen-browser.zen", "com.kagi.kagimacOS"]

	static func isBrowser() -> Bool { browsers.contains(NSWorkspace.shared.frontmostApplication?.bundleIdentifier ?? "") }

	// MARK: Clicking

	func click(_ j: Job) throws {
		guard let t = j.thing else { throw PilotHalt.failed("I don’t know what to click.") }
		if let id = j.window, !PilotEyes.menuOpen, PilotEyes.front()?.id != id {
			guard let w = PilotEyes.window(id) else { throw PilotHalt.failed("That window is not on the screen any more.") }
			try bring(w)
		}
		if let why = PilotEyes.noTouch() { throw PilotHalt.failed(why) }
		func spot() throws -> CGPoint {
			guard let f = PilotEyes.frame(t.e), f.width > 0 else { throw PilotHalt.failed("“\(t.name)” is gone.") }
			// The part that showed, moved along when the page moved.
			let r = f.size == t.frame.size || !f.intersects(t.frame) ? f : f.intersection(t.frame)
			// A box and its label can count as one: then the box is at the left.
			let p = CGPoint(x: t.role == "AXCheckBox" || t.role == "AXRadioButton" && t.inPage ? r.minX + min(9, r.width / 2) : r.midX, y: r.midY)
			var pid: pid_t = 0
			AXUIElementGetPid(t.e, &pid)
			guard t.role == "AXMenuItem" || PilotEyes.top(at: p) == PilotEyes.front()?.id || PilotEyes.front()?.pid == PilotEyes.windows().first(where: { $0.frame.contains(p) })?.pid,
				PilotEyes.reaches(t.e, p, pid) else { throw PilotHalt.failed("Something covers “\(t.name)”.") }
			box(r)
			return p
		}
		let p = try spot(), title = PilotEyes.front()?.title ?? ""
		try allow(PilotRisk.of(t.name, role: t.role, inPage: t.inPage, title: title), t.name, p, j)
		try hands.click(try spot(), double: j.call.args["double"] as? Bool == true) // looked at again: it may have moved while waiting
		if t.inPage, t.role == "AXLink" { j.back = { [weak self] in try self?.hands.press(kVK_ANSI_LeftBracket, .maskCommand, show: "⌘ [") } }
		try hands.rest(0.3)
	}

	/// The mouse goes there; then it depends on what the click would do.
	private func allow(_ risk: PilotRisk, _ name: String, _ p: CGPoint, _ j: Job) throws {
		switch risk {
		case .now: return
		case .wait:
			try hands.glide(to: p)
			try waitForQuiet(at: CGPoint(x: p.x + 24, y: p.y))
		case .ask:
			try hands.glide(to: p)
			try ask("Click “\(name)”? It may not be easy to undo.", j)
		case .yours:
			try hands.glide(to: p)
			throw PilotHalt.yours("“\(name)” is yours to press. The mouse is on it.")
		}
	}

	/// "File > Export…" in the app in front: the menu bar, then item by item.
	func menu(_ path: String, _ j: Job) throws {
		noItem = nil
		do { try menu(path.components(separatedBy: ">").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }, j) } catch {
			// The model only guesses the names. Once it gets the real ones.
			guard let items = noItem, !j.call.heard.isEmpty, goOn("\(j.call.heard) (there is no \(path); the real items: \(items))", 4) else { throw error }
			j.note = "no such item, looking again"
		}
	}

	/// Without a job it only picks a window: nothing to ask.
	func menu(_ names: [String], _ j: Job?) throws {
		if let why = PilotEyes.noTouch() { throw PilotHalt.failed(why) }
		guard let app = NSWorkspace.shared.frontmostApplication, let bar = PilotEyes.attr(AXUIElementCreateApplication(app.processIdentifier), kAXMenuBarAttribute) else {
			throw PilotHalt.failed("This app has no menu bar.")
		}
		func plain(_ s: String) -> String { s.lowercased().filter { $0.isLetter || $0.isNumber } }
		guard names.count > 1 else { throw PilotHalt.failed("I don’t know which menu item.") }
		func kids(_ e: AXUIElement) -> [AXUIElement] { PilotEyes.attr(e, kAXChildrenAttribute) as? [AXUIElement] ?? [] }
		var list = kids(bar as! AXUIElement), at: CGPoint?
		do {
			for (n, name) in names.enumerated() {
				let named = list.map { ($0, PilotEyes.attr($0, kAXTitleAttribute) as? String ?? "") }.filter { !$0.1.isEmpty }
				func inside(_ e: AXUIElement) -> [String] { kids(e).flatMap(kids).compactMap { PilotEyes.attr($0, kAXTitleAttribute) as? String }.filter { !$0.isEmpty } }
				guard let (e, title) = named.first(where: { plain($0.1) == plain(name) }) ?? named.first(where: { plain($0.1).hasPrefix(plain(name)) }) else {
					if j != nil { noItem = String(named.map { t in let sub = n == 0 ? [] : inside(t.0); return sub.isEmpty ? t.1 : "\(t.1) > (\(sub.prefix(20).joined(separator: ", ")))" }.joined(separator: ", ").prefix(1200)) }
					throw PilotHalt.failed("There is no “\(name)” in the \(n == 0 ? "menu bar" : "“\(names[n - 1])” menu").")
				}
				guard PilotEyes.attr(e, kAXEnabledAttribute) as? Bool != false else { throw PilotHalt.failed("“\(title)” can’t be used right now.") }
				var f = CGRect.zero
				_ = try hands.wait(1) { f = PilotEyes.frame(e) ?? .zero; return f.width > 0 && f.height > 4 }
				guard f.width > 0, f.height > 4 else { throw PilotHalt.failed("I can’t see “\(title)” in the menu.") }
				let p = CGPoint(x: f.midX, y: f.midY)
				if let at, n > 1 { try hands.glide(to: CGPoint(x: p.x, y: at.y)) } // sideways first, or the submenu closes
				box(f)
				if n == names.count - 1, let j {
					let calm = ["view", "window", "go", "history", "bookmarks", "help"].contains(plain(names[0]))
					let risk = PilotRisk.of(title, role: "AXMenuItem", inPage: false, title: "")
					let closes = title.lowercased().hasPrefix("close")
					try allow(closes ? .ask : risk == .wait && calm ? .now : risk, title, p, j)
				}
				try hands.click(p)
				at = p
				if n < names.count - 1 {
					_ = try hands.wait(1.5) { PilotEyes.menuOpen }
					list = kids(e).flatMap(kids)
				}
			}
		} catch {
			if PilotEyes.menuOpen { for _ in names { PilotHands(PilotFlags()).escape() } } // no menu stays open
			throw error
		}
		try hands.rest(0.3)
	}

	func scroll(_ to: String) throws {
		if let why = PilotEyes.noTouch() { throw PilotHalt.failed(why) }
		guard let w = PilotEyes.front() else { throw PilotHalt.failed("There is no window to scroll.") }
		let here = CGEvent(source: nil)?.location ?? .zero, mid = CGPoint(x: w.frame.midX, y: w.frame.midY)
		if PilotEyes.top(at: here) != w.id || !w.frame.insetBy(dx: 20, dy: 80).contains(here) { try hands.glide(to: mid) }
		let far = to == "top" || to == "bottom", up = to == "up" || to == "top"
		try hands.scroll(up, w.frame.height * (far ? 60 : 0.7), show: up ? "scroll ↑" : "scroll ↓")
	}

	// MARK: Pages

	/// A web address or search words, in a new tab, so no page of the user goes away.
	func openPage(_ address: String, _ j: Job) throws {
		let a = PilotMind.plain(address)
		guard !a.isEmpty, a.range(of: #"^(?!https?:)[a-z][a-z0-9+.-]*:(?!\d)"#, options: [.regularExpression, .caseInsensitive]) == nil else {
			throw PilotHalt.failed("I open only web addresses.")
		}
		if !Autopilot.isBrowser() {
			guard let url = NSWorkspace.shared.urlForApplication(toOpen: URL(string: "https://example.com")!) else { throw PilotHalt.failed("There is no browser.") }
			try open(PilotEyes.name(url), j)
			j.back = nil
			guard Autopilot.isBrowser() else { throw PilotHalt.failed("I don’t know this browser.") }
		}
		if j.typing == nil {
			try hands.press(kVK_ANSI_T, .maskCommand, show: "⌘ T")
			try hands.rest(0.6)
		}
		try hands.press(kVK_ANSI_L, .maskCommand, show: "⌘ L")
		var f: PilotField?
		guard try hands.wait(2, { f = PilotEyes.field(); return f?.oneLine == true }), let f else { throw PilotHalt.failed("I can’t find the address bar.") }
		j.typing = PilotTyping(f, nil, NSRange(), "") // the tab is open: after a pause, no second one
		if f.text.length > 0 { try hands.press(kVK_ANSI_A, .maskCommand, show: "⌘ A") }
		try hands.type(a) { PilotEyes.focused().map { CFEqual($0, f.e) } == true }
		try hands.press(kVK_ForwardDelete, show: "⌦") // what the browser added by itself
		guard PilotEyes.focused().map({ CFEqual($0, f.e) }) == true else { throw PilotHalt.failed("The keyboard went somewhere else.") }
		try hands.press(kVK_Return, show: "return")
		try hands.rest(1.2)
	}

	// MARK: Terminal

	/// Types a command in a new tab, and leaves it there. It never runs it by itself.
	func typeCommand(_ raw: String, _ j: Job) throws {
		let text = PilotMind.typed(raw).trimmingCharacters(in: .whitespacesAndNewlines)
		guard !text.isEmpty, !text.contains("\n") else { throw PilotHalt.failed("I type only one line in a terminal.") }
		if command != nil, j.typing != nil { throw PilotHalt.failed("I stopped in the middle of the command. Please look at it.") }
		let name = PilotEyes.app(named: "Rex") != nil ? "Rex" : "Terminal"
		try open(name, j)
		j.back = nil
		func words(_ e: AXUIElement) -> String { (PilotEyes.attr(e, kAXValueAttribute) as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }
		func tabs() -> Int { PilotEyes.things().filter { $0.role == "AXRadioButton" }.count }
		let was = PilotEyes.focused(), wasTabs = tabs()
		try hands.press(kVK_ANSI_T, .maskCommand, show: "⌘ T")
		var tab: AXUIElement?, last = "", since = Date()
		// There is one tab more, or another terminal has the keyboard (Rex can use one for all tabs). Then its first lines come to rest.
		let fresh = try hands.wait(6) {
			guard let e = PilotEyes.focused(), PilotEyes.attr(e, kAXRoleAttribute) as? String == "AXTextArea",
				tabs() > wasTabs || was.map({ !CFEqual($0, e) }) ?? true else { return false }
			let now = words(e)
			if now != last || tab.map({ !CFEqual($0, e) }) ?? true { last = now; tab = e; since = Date() }
			return !now.isEmpty && Date().timeIntervalSince(since) > 0.5
		}
		guard fresh, let tab, let pid = NSWorkspace.shared.frontmostApplication?.processIdentifier else {
			throw PilotHalt.failed("I am not sure that \(name) opened a new tab, so I typed nothing.")
		}
		let ok = { NSWorkspace.shared.frontmostApplication?.processIdentifier == pid && PilotEyes.focused().map { CFEqual($0, tab) } == true && !IsSecureEventInputEnabled() }
		command = PilotCommand(e: tab, pid: pid, text: text)
		j.typing = PilotTyping(PilotField(e: tab, pid: pid, oneLine: true, text: "", sel: NSRange(), seen: NSRange()), nil, NSRange(), "")
		j.back = { [weak self] in
			guard ok() else { throw PilotHalt.failed("Another place has the keyboard, so I left the command there.") }
			try self?.hands.press(kVK_ANSI_U, .maskControl, show: "⌃ U")
			self?.command = nil
		}
		do { try hands.type(text, pace: min(0.035, 5 / Double(text.count)), while: ok) } catch { if case PilotHalt.touched = error {} else { command = nil }; throw error }
		j.note = PilotCommand.harmless(text) ? "say “run it” or press Return" : "press Return yourself to run it"
	}

	/// Only after the user's own words "run it", in the tab Autopilot opened, with the command as it was typed.
	func runIt() throws {
		guard let c = command else { throw PilotHalt.failed("There is no command of mine to run.") }
		guard PilotCommand.harmless(c.text) else { throw PilotHalt.yours("This one is yours: press Return to run it.") }
		func squeezed(_ s: String) -> String { s.filter { !$0.isWhitespace } }
		guard NSWorkspace.shared.frontmostApplication?.processIdentifier == c.pid, PilotEyes.focused().map({ CFEqual($0, c.e) }) == true,
			squeezed(PilotEyes.attr(c.e, kAXValueAttribute) as? String ?? "").hasSuffix(squeezed(c.text)) else {
			throw PilotHalt.failed("The command is not there as I typed it. Please press Return yourself.")
		}
		command = nil
		try hands.press(kVK_Return, show: "return")
	}

	static func saysRunIt(_ s: String) -> Bool { s.lowercased().split { !$0.isLetter }.map(String.init) == ["run", "it"] }
}
