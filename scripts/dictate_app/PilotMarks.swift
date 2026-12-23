// PilotMarks - what Autopilot draws on the screen, so you see all it does: an
// orange edge on every display, the mouse's path, a ring where it clicks and
// the keys it presses. Clicks pass through all of it.
import AppKit

final class PilotMarks {
	static let orange = NSColor(hex: 0xff9f43)
	private struct Pane { let window: NSWindow, root: CALayer, edge: CAShapeLayer, box: CGRect } // box counts from the top left
	private var panes: [Pane] = []
	private var spots: [CALayer] = [] // the marks of the step that runs
	private var caps: CALayer?, keys: [String] = [], capsOff: Timer?
	private var at = CGPoint.zero, clock: CAShapeLayer?

	func show() {
		hide()
		let top = NSScreen.screens.first?.frame.height ?? 0
		for s in NSScreen.screens {
			let w = NSWindow(contentRect: s.frame, styleMask: .borderless, backing: .buffered, defer: false)
			w.isOpaque = false; w.backgroundColor = .clear; w.hasShadow = false
			w.ignoresMouseEvents = true; w.level = .screenSaver; w.isReleasedWhenClosed = false
			w.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenAuxiliary]
			let view = NSView(frame: NSRect(origin: .zero, size: s.frame.size)), root = CALayer(), edge = CAShapeLayer()
			view.wantsLayer = true
			root.frame = view.bounds; root.isGeometryFlipped = true; root.contentsScale = s.backingScaleFactor
			edge.frame = root.bounds; edge.path = CGPath(rect: root.bounds.insetBy(dx: 1.5, dy: 1.5), transform: nil)
			edge.fillColor = nil; edge.lineWidth = 3
			edge.shadowColor = PilotMarks.orange.cgColor; edge.shadowRadius = 8; edge.shadowOffset = .zero
			root.addSublayer(edge)
			view.layer?.addSublayer(root)
			w.contentView = view
			w.orderFrontRegardless()
			panes.append(Pane(window: w, root: root, edge: edge,
				box: CGRect(x: s.frame.minX, y: top - s.frame.maxY, width: s.frame.width, height: s.frame.height)))
		}
		paused(false)
	}

	func hide() {
		clear(); capsOff?.invalidate(); caps = nil; keys = []
		panes.forEach { $0.window.orderOut(nil) }
		panes = []
	}

	func paused(_ yes: Bool) {
		quietly {
			for p in panes {
				p.edge.strokeColor = (yes ? Panel.grey : PilotMarks.orange).cgColor
				p.edge.lineDashPattern = yes ? [10, 8] : nil
				p.edge.shadowOpacity = yes ? 0 : 1
			}
			if yes { clear() }
		}
	}

	func clear() { spots.forEach { $0.removeFromSuperlayer() }; spots = [] }

	func path(_ a: CGPoint, _ bend: CGPoint, _ b: CGPoint) {
		clear()
		for p in panes {
			let l = shape(p), way = CGMutablePath()
			way.move(to: local(a, p)); way.addQuadCurve(to: local(b, p), control: local(bend, p))
			l.path = way; l.strokeColor = PilotMarks.orange.cgColor; l.lineWidth = 3; l.lineCap = .round; l.lineDashPattern = [1, 9]
		}
	}

	func halo(_ c: CGPoint) {
		at = c
		guard let p = pane(c) else { return }
		let l = shape(p)
		l.path = CGPath(ellipseIn: around(local(c, p), 20), transform: nil)
		l.strokeColor = PilotMarks.orange.cgColor; l.fillColor = PilotMarks.orange.withAlphaComponent(0.2).cgColor; l.lineWidth = 2.5
	}

	/// The second in which "no wait" still stops it: the ring runs empty. Nil takes it away.
	func ring(_ c: CGPoint, _ left: Double?) {
		quietly {
			clock?.removeFromSuperlayer(); clock = nil
			guard let left, let p = pane(c) else { return }
			let l = CAShapeLayer(), way = CGMutablePath()
			way.addArc(center: local(c, p), radius: 13, startAngle: -.pi / 2, endAngle: -.pi / 2 + 2 * .pi * max(0.01, left), clockwise: false)
			l.frame = p.root.bounds; l.path = way; l.fillColor = nil; l.lineWidth = 5; l.lineCap = .round; l.strokeColor = Panel.amber.cgColor
			p.root.addSublayer(l)
			clock = l
		}
	}

	/// Around the button it goes for.
	func box(_ r: CGRect) {
		DispatchQueue.main.asyncAfter(deadline: .now() + 0.02) { [self] in // after the path cleared the old marks
			guard let p = pane(CGPoint(x: r.midX, y: r.midY)) else { return }
			let l = shape(p)
			l.path = CGPath(roundedRect: CGRect(origin: local(r.origin, p), size: r.size).insetBy(dx: -4, dy: -4),
				cornerWidth: 8, cornerHeight: 8, transform: nil)
			l.strokeColor = PilotMarks.orange.cgColor; l.lineWidth = 2
		}
	}

	/// The last keys, at the bottom of the display the mouse is on.
	func key(_ s: String) {
		guard let p = pane(CGEvent(source: nil)?.location ?? at) ?? panes.first else { return }
		keys = Array((keys + [s]).suffix(10))
		quietly {
			caps?.removeFromSuperlayer()
			let row = CALayer(), h: CGFloat = 40
			var x: CGFloat = 0
			for (n, k) in keys.enumerated() {
				let last = n == keys.count - 1, font = NSFont.systemFont(ofSize: 17, weight: .semibold)
				let text = NSAttributedString(string: k, attributes: [.font: font, .foregroundColor: last ? NSColor(hex: 0x1b1206) : .white])
				let size = text.size(), cap = CALayer(), t = CATextLayer()
				cap.frame = CGRect(x: x, y: 0, width: max(h, size.width + 22), height: h)
				cap.backgroundColor = (last ? PilotMarks.orange : NSColor(hex: 0x1b1f27)).cgColor
				cap.borderColor = NSColor(hex: 0x59616f).cgColor; cap.borderWidth = 1; cap.cornerRadius = 9
				t.string = text; t.contentsScale = p.root.contentsScale
				t.frame = CGRect(x: (cap.frame.width - size.width) / 2, y: (h - size.height) / 2, width: size.width + 1, height: size.height)
				cap.addSublayer(t); row.addSublayer(cap)
				x += cap.frame.width + 7
			}
			row.frame = CGRect(x: (p.box.width - x) / 2, y: p.box.height - 160, width: x, height: h)
			p.root.addSublayer(row)
			caps = row
		}
		capsOff?.invalidate()
		capsOff = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: false) { [weak self] _ in
			self?.caps?.removeFromSuperlayer(); self?.caps = nil; self?.keys = []
		}
	}

	private func shape(_ p: Pane) -> CAShapeLayer {
		let l = CAShapeLayer()
		l.frame = p.root.bounds; l.fillColor = nil
		p.root.addSublayer(l); spots.append(l)
		return l
	}

	private func pane(_ c: CGPoint) -> Pane? { panes.first { $0.box.contains(c) } }
	private func local(_ c: CGPoint, _ p: Pane) -> CGPoint { CGPoint(x: c.x - p.box.minX, y: c.y - p.box.minY) }
	private func around(_ c: CGPoint, _ r: CGFloat) -> CGRect { CGRect(x: c.x - r, y: c.y - r, width: 2 * r, height: 2 * r) }
	private func quietly(_ f: () -> Void) { CATransaction.begin(); CATransaction.setDisableActions(true); f(); CATransaction.commit() }
}
