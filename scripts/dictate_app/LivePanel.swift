// LivePanel - the floating box of a Gemini Live session: what Gemini sees, the
// talk as text, a line to type a question, voice on or off, and End. Drag it
// anywhere. Gemini never sees it. The words are gone when it closes.
import AppKit

/// Takes the keyboard for typing without bringing Dictate to the front.
private final class KeyPanel: NSPanel {
	override var canBecomeKey: Bool { true }
}

private final class DragView: NSView {
	var click: (() -> Void)?
	override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
	override var mouseDownCanMoveWindow: Bool { true }
	override func mouseUp(with event: NSEvent) { click?() }
}

final class LivePanel: NSObject, NSTextFieldDelegate {
	private enum Who { case user, gemini, app }
	private let size = NSSize(width: 360, height: 300), pad: CGFloat = 16
	private let window: NSPanel, view = DragView()
	private let status = NSTextField(labelWithString: ""), sees = NSTextField(labelWithString: "")
	private let talk = NSTextView(), scroll = NSScrollView(), field = NSTextField(), foot = NSTextField(labelWithString: "")
	private let voice = PanelButton(), close = PanelButton()
	private var who: Who? // whose words the last paragraph holds; nil starts a new one
	private var hidden = false // the shared window is off screen: the status keeps saying so
	private let outline = LiveOutline()

	override init() {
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

		status.font = .systemFont(ofSize: 13, weight: .semibold)
		status.frame = NSRect(x: pad, y: top - 34, width: w - 72, height: 18)
		sees.font = .systemFont(ofSize: 12); sees.textColor = Panel.grey; sees.lineBreakMode = .byTruncatingMiddle
		sees.frame = NSRect(x: pad, y: top - 53, width: w - 72, height: 16)
		for (n, b) in [voice, close].enumerated() {
			b.frame = NSRect(x: size.width - pad - 64 + CGFloat(n) * 34, y: top - 47, width: 30, height: 30)
			b.isBordered = false; b.imagePosition = .imageOnly; b.wantsLayer = true
			b.layer?.cornerRadius = 8; b.layer?.backgroundColor = NSColor(hex: 0x303744).cgColor
			b.contentTintColor = .white; b.target = b; b.action = #selector(PanelButton.pressed)
		}
		close.image = NSImage(systemSymbolName: "xmark", accessibilityDescription: nil)
		close.setAccessibilityLabel("End Gemini Live"); close.toolTip = "End"

		talk.isEditable = false; talk.drawsBackground = false; talk.textContainerInset = NSSize(width: 0, height: 4)
		talk.textContainer?.lineFragmentPadding = 0
		talk.isVerticallyResizable = true; talk.autoresizingMask = .width
		scroll.frame = NSRect(x: pad, y: 78, width: w, height: top - 78 - 62)
		talk.frame = NSRect(origin: .zero, size: scroll.frame.size)
		scroll.documentView = talk; scroll.drawsBackground = false; scroll.hasVerticalScroller = true
		scroll.scrollerStyle = .overlay

		field.frame = NSRect(x: pad, y: 38, width: w, height: 28)
		field.placeholderString = "Type a question, or just talk"
		field.font = .systemFont(ofSize: 14); field.bezelStyle = .roundedBezel; field.delegate = self
		field.setAccessibilityLabel("Question for Gemini")
		foot.font = .systemFont(ofSize: 12); foot.textColor = Panel.grey
		foot.frame = NSRect(x: pad, y: 12, width: w, height: 16)
		[status, sees, voice, close, scroll, field, foot].forEach { view.addSubview($0) }

		voice.run = { [weak self] in live.voice.on.toggle(); self?.drawVoice() }
		close.run = { [weak self] in live.state == .idle ? self?.hide() : live.end("the panel", byUser: true) }
	}

	// MARK: What the session tells

	func state(_ s: Live.State, _ why: String) {
		switch s {
		case .connecting:
			talk.string = ""; who = nil; field.stringValue = ""
			view.click = nil; hidden = false
			set("◌ Connecting", Panel.amber)
			foot.stringValue = "Esc twice ends"
			drawVoice(); shows(live.target)
			[voice, scroll, field].forEach { $0.isHidden = false }
			place()
			window.orderFrontRegardless()
		case .live: set("● Listening", Panel.blue)
		case .idle:
			outline.hide()
			if live.endedByUser { return hide() }
			// It ended or did not start by itself: say why, until a click.
			set("✕ Gemini Live is off", Panel.red)
			sees.stringValue = "No picture and no sound is sent"
			[voice, field].forEach { $0.isHidden = true }
			if !window.isVisible { talk.string = ""; place() }
			add(.app, why.prefix(1).uppercased() + why.dropFirst() + ".")
			foot.stringValue = "Click to close"
			view.click = { [weak self] in self?.hide() }
			window.orderFrontRegardless()
		}
	}

	func shows(_ t: LiveTarget?) {
		guard let t else { return }
		if hidden { paused(false) }
		outline.show(t)
		switch t {
		case .displays: sees.stringValue = "Sees every display"
		case .window(let id): sees.stringValue = "Sees one \(LiveScreen.appName(id) ?? "app") window"
		}
	}

	func paused(_ yes: Bool) {
		hidden = yes
		set(yes ? "◐ Window hidden" : "● Listening", yes ? Panel.amber : Panel.blue)
		foot.stringValue = yes ? "No picture is sent; the mic is still on" : "Esc twice ends"
	}

	func heard(_ s: String) { add(.user, s) }
	func said(_ s: String) { if !hidden { set("● Answering", Panel.green) }; add(.gemini, s) }
	func turn() { who = nil; if live.state == .live, !hidden { set("● Listening", Panel.blue) } }

	// MARK: Typing

	/// Return sends the line. Escape leaves it as it is; two still end the session.
	func control(_ c: NSControl, textView: NSTextView, doCommandBy sel: Selector) -> Bool {
		if sel == #selector(NSResponder.insertNewline(_:)) { send(); return true }
		return sel == #selector(NSResponder.cancelOperation(_:))
	}

	/// For tests: take the keyboard as a click in the line does, type, press Return. False when it could not.
	func type(_ s: String) -> Bool {
		window.makeKey()
		guard window.isKeyWindow, window.makeFirstResponder(field), let e = field.currentEditor() as? NSTextView else { return false }
		e.insertText(s, replacementRange: e.selectedRange())
		e.doCommand(by: #selector(NSResponder.cancelOperation(_:))) // one Esc must not lose the line
		guard field.stringValue == s else { return false }
		e.doCommand(by: #selector(NSResponder.insertNewline(_:)))
		return field.stringValue.isEmpty
	}

	private func send() {
		let s = field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
		guard !s.isEmpty else { return }
		field.stringValue = ""
		who = nil; add(.user, s); who = nil
		live.ask(s)
	}

	// MARK: Small parts

	private func hide() { outline.hide(); window.orderOut(nil); talk.string = "" }

	private func set(_ s: String, _ c: NSColor) { status.stringValue = s; status.textColor = c }

	private func drawVoice() {
		let on = live.voice.on
		voice.image = NSImage(systemSymbolName: on ? "speaker.wave.2.fill" : "speaker.slash.fill", accessibilityDescription: nil)
		voice.contentTintColor = on ? .white : Panel.amber
		voice.setAccessibilityLabel(on ? "Turn the voice off" : "Turn the voice on")
		voice.toolTip = on ? "Voice on" : "Voice off, text only"
	}

	private func add(_ w: Who, _ s: String) {
		guard let store = talk.textStorage else { return }
		let new = who != w
		who = w
		let p = NSMutableParagraphStyle(); p.paragraphSpacing = 6
		let color = [.user: Panel.grey, .gemini: NSColor(hex: 0xe6edf3), .app: Panel.amber][w]!
		let text = new ? (store.length == 0 ? "" : "\n") + s.drop { $0 == " " } : s
		store.append(NSAttributedString(string: text, attributes: [.paragraphStyle: p,
			.font: NSFont.systemFont(ofSize: w == .user ? 13 : 15), .foregroundColor: color]))
		talk.scrollToEndOfDocument(nil)
	}

	/// Beside the shared window when there is room, else in the bottom right corner of its display.
	private func place() {
		var box = CGRect.null
		if case .window(let id) = live.target { box = LiveScreen.frame(id) ?? .null }
		let screen = NSScreen.screens.max { a, b in
			func area(_ s: NSScreen) -> CGFloat { let i = s.frame.intersection(box); return i.isNull ? 0 : i.width * i.height }
			return area(a) < area(b)
		}
		guard let v = (box.isNull ? NSScreen.main : screen)?.visibleFrame.insetBy(dx: 12, dy: 12) else { return }
		var at = NSPoint(x: v.maxX - size.width, y: v.minY)
		if !box.isNull {
			let y = min(max(box.maxY - size.height, v.minY), v.maxY - size.height), gap: CGFloat = 16
			if box.maxX + gap + size.width <= v.maxX { at = NSPoint(x: box.maxX + gap, y: y) }
			else if box.minX - gap - size.width >= v.minX { at = NSPoint(x: box.minX - gap - size.width, y: y) }
		}
		window.setFrameOrigin(at)
	}
}
