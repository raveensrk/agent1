// PilotPanel - Autopilot's box: what it heard, the steps, a question with its
// buttons, and a line to type a command. It moves out of the mouse's way.
import AppKit

final class PilotPanel: NSObject, NSTextFieldDelegate {
	private let size = NSSize(width: 360, height: 300), pad: CGFloat = 16
	private let window: NSPanel, view = DragView()
	private let status = NSTextField(labelWithString: ""), sub = NSTextField(labelWithString: "Hears you, reads names and text on the screen")
	private let text = NSTextField(wrappingLabelWithString: ""), field = NSTextField(), foot = NSTextField(labelWithString: "")
	private let close = PanelButton(), no = PanelButton(), yes = PanelButton()
	private let pilot: Autopilot

	init(_ p: Autopilot) {
		pilot = p
		window = KeyPanel(contentRect: NSRect(origin: .zero, size: size), styleMask: [.borderless, .nonactivatingPanel],
			backing: .buffered, defer: false)
		super.init()
		window.isOpaque = false; window.backgroundColor = .clear; window.hasShadow = true
		window.level = .statusBar; window.isReleasedWhenClosed = false; window.hidesOnDeactivate = false
		window.becomesKeyOnlyIfNeeded = true; window.isMovableByWindowBackground = true
		window.appearance = NSAppearance(named: .darkAqua)
		window.collectionBehavior = [.canJoinAllSpaces, .ignoresCycle, .fullScreenAuxiliary]
		view.frame = NSRect(origin: .zero, size: size)
		view.wantsLayer = true
		view.layer?.backgroundColor = NSColor(hex: 0x1b1f27).cgColor
		view.layer?.borderColor = NSColor(hex: 0x363d49).cgColor
		view.layer?.borderWidth = 1; view.layer?.cornerRadius = 14; view.layer?.masksToBounds = true
		window.contentView = view
		let w = size.width - 2 * pad, top = size.height

		status.font = .systemFont(ofSize: 13, weight: .semibold); status.lineBreakMode = .byTruncatingTail
		status.frame = NSRect(x: pad, y: top - 34, width: w - 38, height: 18)
		sub.font = .systemFont(ofSize: 12); sub.textColor = Panel.grey
		sub.frame = NSRect(x: pad, y: top - 53, width: w - 38, height: 16)
		style(close, NSRect(x: size.width - pad - 30, y: top - 47, width: 30, height: 30), 0x303744)
		close.image = NSImage(systemSymbolName: "xmark", accessibilityDescription: nil); close.imagePosition = .imageOnly
		close.contentTintColor = .white; close.setAccessibilityLabel("End Autopilot"); close.toolTip = "End"
		text.frame = NSRect(x: pad, y: 78, width: w, height: top - 78 - 62); text.isSelectable = false
		text.maximumNumberOfLines = 0
		style(no, NSRect(x: pad, y: 78, width: w / 2 - 5, height: 32), 0x303744, "No")
		style(yes, NSRect(x: pad + w / 2 + 5, y: 78, width: w / 2 - 5, height: 32), 0xa83232, "Yes")
		field.frame = NSRect(x: pad, y: 38, width: w, height: 28)
		field.placeholderString = "Type a command, or just talk"
		field.font = .systemFont(ofSize: 14); field.bezelStyle = .roundedBezel; field.delegate = self
		field.setAccessibilityLabel("Command for Autopilot")
		foot.font = .systemFont(ofSize: 11); foot.textColor = Panel.grey
		foot.frame = NSRect(x: pad, y: 12, width: w, height: 16)
		[status, sub, close, text, no, yes, field, foot].forEach { view.addSubview($0) }

		close.run = { [weak self] in p.on ? p.end("the panel", byUser: true) : self?.hide() }
		no.run = { p.answer(false) }; yes.run = { p.answer(true) }
		p.hands.onTarget = { [weak self] at in DispatchQueue.main.sync { self?.makeWay(at) } }
	}

	func draw() {
		if !window.isVisible { place(0); window.orderFrontRegardless() }
		let doing = pilot.jobs.contains { $0.look == .doing }
		if let q = pilot.question { set("? " + (q.split(separator: "?").first.map { $0 + "?" } ?? ""), Panel.amber) }
		else if pilot.paused { set("◐ Paused, you have the mouse", Panel.grey) }
		else if pilot.waiting { set("◔ About to do it", Panel.amber) }
		else if doing { set("● Working", PilotMarks.orange) }
		else if pilot.thinking { set("◌ Thinking", PilotMarks.orange) }
		else { set("● Listening", Panel.blue) }

		let all = NSMutableAttributedString()
		func line(_ s: String, _ c: NSColor, _ size: CGFloat = 14) {
			let p = NSMutableParagraphStyle(); p.paragraphSpacing = 5; p.lineBreakMode = .byWordWrapping
			all.append(NSAttributedString(string: (all.length == 0 ? "" : "\n") + s,
				attributes: [.font: NSFont.systemFont(ofSize: size), .foregroundColor: c, .paragraphStyle: p]))
		}
		if !pilot.heard.isEmpty { line(String(pilot.heard.prefix(90)), Panel.grey, 13) }
		let dim = NSColor(hex: 0x7d8794), white = NSColor(hex: 0xe6edf3)
		for j in pilot.jobs.suffix(pilot.question == nil ? 4 : 1) {
			let t = String(j.title.prefix(44))
			switch j.look {
			case .waiting: line("○ " + t, dim)
			case .doing: line("▸ " + t, PilotMarks.orange)
			case .done: line("✓ " + t + (j.note.isEmpty ? "" : ", " + j.note), Panel.green)
			case .failed: line("✕ " + t, Panel.red)
			case .yours: line("☞ " + t, Panel.amber)
			case .dropped: line("– " + t + ", not done", dim)
			}
		}
		if let q = pilot.question { line((q.split(separator: "?", maxSplits: 1).last.map(String.init) ?? "").trimmingCharacters(in: .whitespaces) + " Say yes or no, or click.", white) }
		else if pilot.paused { line("Goes on 2 seconds after you let go.", white) }
		else if pilot.waiting { line("Say “no wait” to stop this step.", white) }
		else if !pilot.note.isEmpty { line(String(pilot.note.prefix(160)), white) }
		if pilot.thinking, doing { line("◌ Thinking about your next words…", dim) }
		if all.length == 0 { line("Say what to do, for example “open Notes and put it on the left”.", white) }
		text.attributedStringValue = all
		[no, yes].forEach { $0.isHidden = pilot.question == nil }
		field.isHidden = false
		foot.stringValue = "“Stop” ends the job. F15 or Esc twice ends Autopilot"
		view.click = nil
	}

	/// It ended. By itself: say why, until a click.
	func off(_ why: String, byUser: Bool) {
		guard !byUser else { return hide() }
		if !window.isVisible { place(0) }
		set("✕ Autopilot is off", Panel.red)
		text.attributedStringValue = NSAttributedString(string: why.prefix(1).uppercased() + why.dropFirst() + ".",
			attributes: [.font: NSFont.systemFont(ofSize: 14), .foregroundColor: Panel.amber])
		[no, yes, field].forEach { $0.isHidden = true }
		foot.stringValue = "Click to close"
		view.click = { [weak self] in self?.hide() }
		window.orderFrontRegardless()
	}

	private func hide() { window.orderOut(nil); field.stringValue = "" }

	/// Return sends the line and gives the keyboard back to the app in front.
	func control(_ c: NSControl, textView: NSTextView, doCommandBy sel: Selector) -> Bool {
		if sel == #selector(NSResponder.insertNewline(_:)) {
			let s = field.stringValue
			field.stringValue = ""
			window.orderOut(nil); window.orderFrontRegardless()
			pilot.say(s)
			return true
		}
		return sel == #selector(NSResponder.cancelOperation(_:))
	}

	private func set(_ s: String, _ c: NSColor) { status.stringValue = s; status.textColor = c }

	private func style(_ b: PanelButton, _ f: NSRect, _ back: Int, _ title: String = "") {
		b.frame = f; b.isBordered = false; b.wantsLayer = true
		b.layer?.cornerRadius = 8; b.layer?.backgroundColor = NSColor(hex: back).cgColor
		b.attributedTitle = NSAttributedString(string: title, attributes: [
			.foregroundColor: NSColor.white, .font: NSFont.systemFont(ofSize: 14, weight: .semibold)])
		b.target = b; b.action = #selector(PanelButton.pressed)
	}

	/// Corners of the display with the keyboard: bottom right is home, then the others.
	private func place(_ n: Int) {
		guard let v = (window.isVisible ? window.screen : NSScreen.main)?.visibleFrame.insetBy(dx: 12, dy: 12) else { return }
		window.setFrameOrigin([NSPoint(x: v.maxX - size.width, y: v.minY), NSPoint(x: v.minX, y: v.minY),
			NSPoint(x: v.maxX - size.width, y: v.maxY - size.height), NSPoint(x: v.minX, y: v.maxY - size.height)][n])
	}

	/// The mouse is about to go to a spot under the panel (counted from the top left).
	private func makeWay(_ p: CGPoint) {
		guard let top = NSScreen.screens.first?.frame.height else { return }
		let at = NSPoint(x: p.x, y: top - p.y)
		for n in 0..<4 where window.isVisible && window.frame.insetBy(dx: -8, dy: -8).contains(at) { place(n) }
	}
}
