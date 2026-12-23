// PilotEyes - what Autopilot knows about the screen: the windows that show now,
// with their app, title and place, and the text being written. No picture. Hidden and minimized windows are
// not listed, password managers never, and a sign-in or bank title is left out.
import AppKit
import ApplicationServices

/// A window on screen. Frames count from the top left, as macOS events do.
struct PilotWindow {
	let id: CGWindowID, pid: pid_t, app: String, title: String, frame: CGRect
}

enum PilotEyes {
	private static let offLimits = ["com.bitwarden", "com.1password", "com.agilebits", "com.apple.Passwords",
		"com.apple.keychainaccess", "com.lastpass", "org.keepassxc", "com.dashlane"]
	static let privateTitle = #"(?i)bank|sign.?in|log.?in|password|passcode|\botp\b"#

	static func isOffLimits(_ bundle: String?) -> Bool { offLimits.contains { bundle?.hasPrefix($0) == true } }

	private static func shown() -> [[String: Any]] {
		CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
	}

	/// The normal windows on screen, front to back, Dictate's own left out.
	static func windows() -> [PilotWindow] {
		shown().compactMap { w in
			guard w[kCGWindowLayer as String] as? Int == 0, w[kCGWindowAlpha as String] as? Double != 0,
				let pid = w[kCGWindowOwnerPID as String] as? pid_t, pid != getpid(),
				let id = w[kCGWindowNumber as String] as? CGWindowID,
				let dict = w[kCGWindowBounds as String] as? NSDictionary, let b = CGRect(dictionaryRepresentation: dict),
				b.width > 60, b.height > 60 else { return nil }
			return PilotWindow(id: id, pid: pid, app: w[kCGWindowOwnerName as String] as? String ?? "?",
				title: w[kCGWindowName as String] as? String ?? "", frame: b)
		}
	}

	static func window(_ id: CGWindowID) -> PilotWindow? { windows().first { $0.id == id } }

	/// The window that has the keyboard.
	static func front() -> PilotWindow? {
		let pid = NSWorkspace.shared.frontmostApplication?.processIdentifier
		return whole().first { $0.pid == pid }
	}

	/// Without the sheets: a box that hangs on its app's window, which macOS lists as a window of its own.
	static func whole() -> [PilotWindow] {
		let all = windows()
		return all.enumerated().filter { n, w in
			!w.title.isEmpty || !all.dropFirst(n + 1).contains { $0.pid == w.pid } || element(w) != nil
		}.map(\.element)
	}

	/// Spotlight fades out and leaves a clear window behind for a moment: that is not open.
	static var spotlightOpen: Bool {
		shown().contains {
			let b = ($0[kCGWindowBounds as String] as? NSDictionary).flatMap { CGRect(dictionaryRepresentation: $0) }
			return $0[kCGWindowOwnerName as String] as? String == "Spotlight" && ($0[kCGWindowAlpha as String] as? Double ?? 0) > 0.5 && (b?.width ?? 0) > 300 && (b?.height ?? 0) > 40
		}
	}

	/// A menu is open: a click now would go to it.
	static var menuOpen: Bool { shown().contains { $0[kCGWindowLayer as String] as? Int == Int(CGWindowLevelForKey(.popUpMenuWindow)) } }

	/// Where the open menu of this app is.
	static func menuFrame(_ pid: pid_t) -> CGRect? {
		shown().first { $0[kCGWindowLayer as String] as? Int == Int(CGWindowLevelForKey(.popUpMenuWindow)) && $0[kCGWindowOwnerPID as String] as? pid_t == pid }
			.flatMap { ($0[kCGWindowBounds as String] as? NSDictionary).flatMap { CGRect(dictionaryRepresentation: $0) } }
	}

	/// The displays, left to right.
	static func displays() -> [CGRect] {
		var ids = [CGDirectDisplayID](repeating: 0, count: 8), n: UInt32 = 0
		CGGetActiveDisplayList(8, &ids, &n)
		return ids.prefix(Int(n)).map(CGDisplayBounds).sorted { $0.minX < $1.minX }
	}

	static func display(of r: CGRect) -> CGRect {
		func area(_ d: CGRect) -> CGFloat { let i = d.intersection(r); return i.isNull ? 0 : i.width * i.height }
		return displays().max { area($0) < area($1) } ?? r
	}

	/// The list for the model, and the windows its numbers stand for.
	static func scene() -> (text: String, windows: [PilotWindow], things: [PilotThing]) {
		let front = front()?.id, displays = displays(), things = things()
		let list = Array(whole().filter { !isOffLimits(NSRunningApplication(processIdentifier: $0.pid)?.bundleIdentifier) }.prefix(20))
		let lines = list.enumerated().map { n, w in
			let hide = w.title.range(of: privateTitle, options: .regularExpression) != nil
			let d = displays.firstIndex(of: display(of: w.frame)) ?? 0
			return "\(n): \(w.app) \"\(hide ? "private" : String(w.title.prefix(60)))\""
				+ (displays.count > 1 ? " display \(d + 1)" : "") + (w.id == front ? " (in front)" : "")
		}
		return ("Displays, left to right: \(displays.count)\nWindows:\n" + (lines.isEmpty ? "none" : lines.joined(separator: "\n")) + "\n" + fieldText() + "\n" + (things.isEmpty ? "" : "To click in the window in front:\n" + things.enumerated().map { "\(100 + $0): \($1.label)" }.joined(separator: "\n")), list, things)
	}

	// MARK: Accessibility

	static func attr(_ e: AXUIElement, _ k: String) -> CFTypeRef? {
		var r: CFTypeRef?
		return AXUIElementCopyAttributeValue(e, k as CFString, &r) == .success ? r : nil
	}

	static func frame(_ e: AXUIElement) -> CGRect? {
		guard let p = attr(e, kAXPositionAttribute), let s = attr(e, kAXSizeAttribute) else { return nil }
		var at = CGPoint.zero, size = CGSize.zero
		AXValueGetValue(p as! AXValue, .cgPoint, &at); AXValueGetValue(s as! AXValue, .cgSize, &size)
		return CGRect(origin: at, size: size)
	}

	/// The same window as accessibility sees it.
	static func element(_ w: PilotWindow) -> AXUIElement? {
		let app = AXUIElementCreateApplication(w.pid)
		AXUIElementSetMessagingTimeout(app, 1)
		let same = (attr(app, kAXWindowsAttribute) as? [AXUIElement] ?? []).filter {
			guard let f = frame($0) else { return false }
			return abs(f.minX - w.frame.minX) < 3 && abs(f.minY - w.frame.minY) < 3 && abs(f.width - w.frame.width) < 3
		}
		return same.first { attr($0, kAXTitleAttribute) as? String == w.title } ?? same.first
	}

	/// The middle of a title bar button: kAXCloseButtonAttribute or kAXMinimizeButtonAttribute.
	static func button(_ w: PilotWindow, _ which: String) -> CGRect? {
		element(w).flatMap { attr($0, which) }.flatMap { frame($0 as! AXUIElement) }
	}

	/// Whether its size can change at all.
	static func resizes(_ w: PilotWindow) -> Bool {
		var yes: DarwinBoolean = true
		guard let e = element(w), AXUIElementIsAttributeSettable(e, kAXSizeAttribute as CFString, &yes) == .success else { return true }
		return yes.boolValue
	}

	/// The app window a click at this point would reach.
	static func top(at p: CGPoint) -> CGWindowID? { windows().first { $0.frame.contains(p) }?.id }

	/// No other window within 7 points: close to its edge, a click would go to that one.
	private static func clear(_ p: CGPoint, _ w: PilotWindow) -> Bool {
		let near = CGRect(x: p.x - 7, y: p.y - 7, width: 14, height: 14)
		return windows().first { $0.frame.intersects(near) }?.id == w.id
	}

	/// An empty spot in the window's title bar that nothing covers.
	static func grip(_ w: PilotWindow) -> CGPoint? {
		let all = displays(), app = AXUIElementCreateApplication(w.pid)
		for y in [8.0, 14, 5, 22] {
			for part in [0.5, 0.35, 0.65, 0.25, 0.8, 0.9, 0.15] {
				let p = CGPoint(x: w.frame.minX + w.frame.width * part, y: w.frame.minY + y)
				guard all.contains(where: { $0.insetBy(dx: 2, dy: 2).contains(p) }), clear(p, w) else { continue }
				var e: AXUIElement?
				AXUIElementCopyElementAtPosition(app, Float(p.x), Float(p.y), &e)
				let role = e.flatMap { attr($0, kAXRoleAttribute) as? String } ?? ""
				if ["AXWindow", "AXToolbar", "AXStaticText", "AXGroup", "AXSplitGroup", ""].contains(role) { return p }
			}
		}
		return nil
	}

	// MARK: Apps

	/// The app's icon in the Dock, when the Dock shows.
	static func dockIcon(_ url: URL) -> CGRect? {
		guard let dock = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.dock").first else { return nil }
		let lists = attr(AXUIElementCreateApplication(dock.processIdentifier), kAXChildrenAttribute) as? [AXUIElement] ?? []
		for item in lists.flatMap({ attr($0, kAXChildrenAttribute) as? [AXUIElement] ?? [] }) {
			guard let u = attr(item, kAXURLAttribute) as? URL, same(u, url),
				let f = frame(item), displays().contains(where: { $0.contains(CGPoint(x: f.midX, y: f.midY)) }) else { continue }
			return f
		}
		return nil
	}

	static func running(_ url: URL) -> NSRunningApplication? {
		NSWorkspace.shared.runningApplications.first { $0.activationPolicy == .regular && $0.bundleURL.map { same($0, url) } == true }
	}

	/// The same app, though macOS keeps Safari under two paths.
	private static func same(_ a: URL, _ b: URL) -> Bool {
		a.lastPathComponent == b.lastPathComponent && Bundle(url: a)?.bundleIdentifier == Bundle(url: b)?.bundleIdentifier
	}

	/// The app with this spoken name: the same name first, then one that starts with it, then one that holds it.
	static func app(named name: String) -> URL? {
		func plain(_ s: String) -> String { s.lowercased().filter { $0.isLetter || $0.isNumber } }
		let want = plain(name), fm = FileManager.default
		guard !want.isEmpty else { return nil }
		var all = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular }.compactMap(\.bundleURL)
		for root in ["/Applications", "/System/Applications", NSHomeDirectory() + "/Applications", "/System/Library/CoreServices/Finder.app"] {
			if root.hasSuffix(".app") { all.append(URL(fileURLWithPath: root)); continue }
			let walk = fm.enumerator(at: URL(fileURLWithPath: root), includingPropertiesForKeys: nil, options: [.skipsPackageDescendants]) // Safari is marked hidden
			while let u = walk?.nextObject() as? URL {
				if u.pathExtension == "app" { if !u.lastPathComponent.hasPrefix(".") { all.append(u) } } else if walk!.level > 2 { walk!.skipDescendants() }
			}
		}
		let named = all.map { ($0, plain(self.name($0))) }
		for fits in [{ $0 == want }, { $0.hasPrefix(want) }, { $0.contains(want) || (want.contains($0) && $0.count > 3) }] as [(String) -> Bool] {
			if let hit = named.filter({ fits($0.1) }).min(by: { $0.1.count < $1.1.count }) { return hit.0 }
		}
		return nil
	}

	static func name(_ url: URL) -> String { url.deletingPathExtension().lastPathComponent }
}
