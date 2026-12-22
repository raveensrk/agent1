// LiveOutline - the thin blue glow around what Gemini sees: one window, which
// it follows, or the edges of every display. It sits right above that window,
// so a window on top covers the outline too. Clicks pass through it.
import AppKit

final class LiveOutline {
	private let blue = NSColor(hex: 0x4da3ff), line: CGFloat = 2, room: CGFloat = 16 // room for the glow
	private var windows: [NSWindow] = []
	private var target: LiveTarget?
	private var timer: Timer?
	private var last = CGRect.null
	private var moved = Date.distantPast

	func show(_ t: LiveTarget) {
		if t == target { return }
		hide()
		target = t
		switch t {
		case .displays:
			for s in NSScreen.screens {
				let w = make(level: .screenSaver)
				draw(w, s.frame, s.frame.insetBy(dx: line / 2, dy: line / 2), radius: 0)
				w.orderFrontRegardless()
			}
		case .window:
			_ = make(level: .normal)
			follow()
		}
	}

	func hide() {
		timer?.invalidate(); timer = nil
		windows.forEach { $0.orderOut(nil) }
		windows = []; target = nil; last = .null
	}

	/// 60 looks a second while the window moves, 10 when it rests.
	private func follow() {
		guard case .window(let id) = target, let w = windows.first else { return }
		if let box = LiveScreen.frame(id) {
			if box != last {
				last = box; moved = Date()
				draw(w, box.insetBy(dx: -room, dy: -room), box.insetBy(dx: -line / 2, dy: -line / 2), radius: 17)
			}
			w.order(.above, relativeTo: Int(id))
		} else if !last.isNull { // minimized, or on another desktop
			last = .null
			w.orderOut(nil)
		}
		let t = Timer(timeInterval: Date().timeIntervalSince(moved) < 1 ? 1 / 60 : 0.1, repeats: false) { [weak self] _ in
			self?.follow()
		}
		RunLoop.main.add(t, forMode: .common)
		timer = t
	}

	private func make(level: NSWindow.Level) -> NSWindow {
		let w = NSWindow(contentRect: .zero, styleMask: .borderless, backing: .buffered, defer: false)
		w.isOpaque = false; w.backgroundColor = .clear; w.hasShadow = false
		w.ignoresMouseEvents = true; w.level = level; w.isReleasedWhenClosed = false
		w.animationBehavior = .none
		w.collectionBehavior = [.canJoinAllSpaces, .ignoresCycle, .fullScreenAuxiliary]
		let view = NSView(); view.wantsLayer = true
		let ring = CAShapeLayer()
		ring.fillColor = nil; ring.strokeColor = blue.cgColor; ring.lineWidth = line
		ring.shadowColor = blue.cgColor; ring.shadowRadius = 6; ring.shadowOffset = .zero; ring.shadowOpacity = 1
		view.layer?.addSublayer(ring)
		w.contentView = view
		windows.append(w)
		return w
	}

	private func draw(_ w: NSWindow, _ frame: CGRect, _ ring: CGRect, radius: CGFloat) {
		w.setFrame(frame, display: false)
		guard let layer = w.contentView?.layer?.sublayers?.first as? CAShapeLayer else { return }
		CATransaction.begin(); CATransaction.setDisableActions(true)
		layer.frame = CGRect(origin: .zero, size: frame.size)
		layer.path = CGPath(roundedRect: ring.offsetBy(dx: -frame.minX, dy: -frame.minY),
			cornerWidth: radius, cornerHeight: radius, transform: nil)
		CATransaction.commit()
	}
}
