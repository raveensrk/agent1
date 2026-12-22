// Panel - the small dark box that shows a spoken command's progress.
// It never takes the keyboard. Clicks pass through it unless it has a button
// or can be closed, so it cannot block an app that is being driven.
import AppKit

extension NSColor {
	convenience init(hex: Int) {
		self.init(srgbRed: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255,
			blue: CGFloat(hex & 255) / 255, alpha: 1)
	}
}

/// Works on the first click, though the panel's app is never in front.
final class PanelButton: NSButton {
	var run: (() -> Void)?
	override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
	@objc func pressed() { run?() }
}

final class PanelView: NSView {
	var click: (() -> Void)?
	override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
	override func mouseDown(with event: NSEvent) { click?() }
}

final class Panel {
	struct Button { let title: String; let danger: Bool; let run: () -> Void }

	static let red = NSColor(hex: 0xff7b72), amber = NSColor(hex: 0xffb02e), blue = NSColor(hex: 0x5cb8ff)
	static let green = NSColor(hex: 0x4ade80), violet = NSColor(hex: 0xd2a8ff), grey = NSColor(hex: 0x9aa7b5)

	private let width: CGFloat = 360, pad: CGFloat = 18, minHeight: CGFloat = 142
	private var status = NSTextField(labelWithString: "")
	private var footer: NSTextField?
	private var corner = 0 // index into corners(); 0 is home, top right of the main display
	private let window: NSPanel = {
		let w = NSPanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
		w.isOpaque = false; w.backgroundColor = .clear; w.hasShadow = true
		w.level = .statusBar; w.isReleasedWhenClosed = false; w.hidesOnDeactivate = false
		w.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenAuxiliary]
		return w
	}()

	func show(_ title: String, _ color: NSColor, said: String? = nil, text: String, code: String? = nil,
		footer foot: String? = nil, buttons: [Button] = [], bar: TimeInterval? = nil, click: (() -> Void)? = nil) {
		let view = PanelView()
		view.click = click
		view.wantsLayer = true
		view.layer?.backgroundColor = NSColor(hex: 0x1b1f27).cgColor
		view.layer?.borderColor = NSColor(hex: 0x363d49).cgColor
		view.layer?.borderWidth = 1; view.layer?.cornerRadius = 14; view.layer?.masksToBounds = true

		status = label(title, .systemFont(ofSize: 13, weight: .semibold), color, lines: 1)
		var rows: [NSTextField] = [status]
		if let said { rows.append(label("“\(said)”", .systemFont(ofSize: 13), Panel.grey, lines: 2)) }
		rows.append(label(text, .systemFont(ofSize: 17), NSColor(hex: 0xe6edf3), lines: 14))
		if let code {
			// Never hide part of a command silently: say how much is not shown.
			let cut = code.count > 400 ? code.prefix(400) + "\n… \(code.count - 400) more characters" : code[...]
			rows.append(label(String(cut), .monospacedSystemFont(ofSize: 12, weight: .regular), Panel.amber, lines: 0))
		}
		footer = foot.map { label($0, .systemFont(ofSize: 13), Panel.grey, lines: 1) }

		let inner = width - 2 * pad
		let heights = rows.map { ceil($0.sizeThatFits(NSSize(width: inner, height: 2000)).height) }
		let bottom: CGFloat = buttons.isEmpty ? (footer == nil ? 0 : 30) : 48
		let height = max(minHeight, 16 + heights.reduce(0) { $0 + $1 + 6 } + bottom + 8)
		view.frame = NSRect(x: 0, y: 0, width: width, height: height)
		var y = height - 16
		for (r, h) in zip(rows, heights) {
			y -= h
			r.frame = NSRect(x: pad, y: y, width: inner, height: h)
			view.addSubview(r)
			y -= 6
		}
		if let footer { footer.frame = NSRect(x: pad, y: 13, width: inner, height: 18); view.addSubview(footer) }
		let bw = (inner - 14) / 2
		for (n, b) in buttons.enumerated() {
			let k = PanelButton(frame: NSRect(x: pad + CGFloat(n) * (bw + 14), y: 14, width: bw, height: 34))
			k.run = b.run; k.target = k; k.action = #selector(PanelButton.pressed)
			k.isBordered = false; k.wantsLayer = true; k.layer?.cornerRadius = 8
			k.layer?.backgroundColor = NSColor(hex: b.danger ? 0xa83232 : 0x303744).cgColor
			k.cell?.lineBreakMode = .byTruncatingTail
			k.attributedTitle = NSAttributedString(string: b.title, attributes: [
				.foregroundColor: NSColor.white, .font: NSFont.systemFont(ofSize: 15, weight: .semibold)])
			k.setAccessibilityLabel(b.title)
			view.addSubview(k)
		}
		if let bar {
			let l = CALayer()
			l.backgroundColor = Panel.amber.cgColor
			l.anchorPoint = .zero; l.frame = NSRect(x: 0, y: 0, width: 0, height: 4)
			let a = CABasicAnimation(keyPath: "bounds.size.width")
			a.fromValue = width; a.toValue = 0; a.duration = bar
			l.add(a, forKey: "bar")
			view.layer?.addSublayer(l)
		}
		window.contentView = view
		window.ignoresMouseEvents = buttons.isEmpty && click == nil
		place(height)
		window.orderFrontRegardless()
	}

	func set(status s: String) { status.stringValue = s }
	func set(footer s: String) { footer?.stringValue = s }
	func hide() { window.orderOut(nil); corner = 0 }

	/// Move to a free corner when a window of the app in front would be covered.
	/// With no free corner it stays, and clicks still pass through it.
	func avoidFrontWindow() {
		let front = Panel.frontWindows(), spots = corners(window.frame.height)
		func covers(_ r: NSRect) -> Bool { front.contains { $0.intersects(r) } }
		guard corner < spots.count, covers(spots[corner]) else { return }
		if let free = spots.firstIndex(where: { !covers($0) }) {
			corner = free
			window.setFrame(spots[free], display: true)
		}
	}

	private func place(_ h: CGFloat) {
		let spots = corners(h)
		if corner >= spots.count { corner = 0 } // a display went away
		window.setFrame(spots[corner], display: true)
		window.invalidateShadow()
	}

	private func corners(_ h: CGFloat) -> [NSRect] {
		NSScreen.screens.flatMap { s -> [NSRect] in
			let v = s.visibleFrame.insetBy(dx: 16, dy: 16)
			return [(v.maxX - width, v.maxY - h), (v.minX, v.maxY - h), (v.maxX - width, v.minY), (v.minX, v.minY)]
				.map { NSRect(x: $0.0, y: $0.1, width: width, height: h) }
		}
	}

	private static func frontWindows() -> [NSRect] {
		guard let pid = NSWorkspace.shared.frontmostApplication?.processIdentifier, pid != getpid(),
			let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
				as? [[String: Any]], let main = NSScreen.screens.first else { return [] }
		return all.compactMap { w in
			guard w[kCGWindowOwnerPID as String] as? pid_t == pid, w[kCGWindowLayer as String] as? Int == 0,
				let dict = w[kCGWindowBounds as String] as? NSDictionary,
				let b = CGRect(dictionaryRepresentation: dict) else { return nil }
			return NSRect(x: b.minX, y: main.frame.height - b.maxY, width: b.width, height: b.height)
		}
	}

	private func label(_ s: String, _ font: NSFont, _ color: NSColor, lines: Int) -> NSTextField {
		let l = lines == 1 ? NSTextField(labelWithString: s) : NSTextField(wrappingLabelWithString: s)
		l.font = font; l.textColor = color; l.isSelectable = false
		l.maximumNumberOfLines = lines
		l.cell?.truncatesLastVisibleLine = true
		return l
	}
}
