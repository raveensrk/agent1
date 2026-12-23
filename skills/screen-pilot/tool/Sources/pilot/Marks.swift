// What the helper draws on the screen: a yellow edge on every display, the
// mouse's path, rings, boxes, labels and keys. Every mark has a dark line under
// it, so it shows on a white window too. Clicks pass through all of it.
import AppKit
import PilotCore

final class Marks {
    static let yellow = NSColor(srgbRed: 1, green: 0.84, blue: 0.04, alpha: 1)
    static let dark = NSColor(srgbRed: 0.08, green: 0.06, blue: 0, alpha: 0.85)
    static let grey = NSColor(srgbRed: 0.6, green: 0.65, blue: 0.71, alpha: 1)
    static let level = NSWindow.Level.screenSaver

    private struct Pane { let window: NSWindow, root: CALayer, edge: CAShapeLayer, box: CGRect }   // box: 0,0 at the top left
    private var panes: [Pane] = []
    private var spots: [CALayer] = []   // the marks of the step that runs
    private var note: CALayer?          // "Paused"
    private var caps: CALayer?, keys: [String] = [], capsOff: Timer?

    func show() {
        panes.forEach { $0.window.orderOut(nil) }
        panes = []
        spots = []
        note = nil
        caps = nil
        let top = NSScreen.screens.first?.frame.height ?? 0
        for screen in NSScreen.screens {
            let window = NSWindow(contentRect: screen.frame, styleMask: .borderless, backing: .buffered, defer: false)
            window.isOpaque = false
            window.backgroundColor = .clear
            window.hasShadow = false
            window.ignoresMouseEvents = true
            window.level = Marks.level
            window.isReleasedWhenClosed = false
            window.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenAuxiliary]
            let view = NSView(frame: NSRect(origin: .zero, size: screen.frame.size)), root = CALayer(), edge = CAShapeLayer()
            view.wantsLayer = true
            root.frame = view.bounds
            root.isGeometryFlipped = true
            root.contentsScale = screen.backingScaleFactor
            edge.frame = root.bounds
            edge.path = CGPath(rect: root.bounds.insetBy(dx: 2, dy: 2), transform: nil)
            edge.fillColor = nil
            edge.lineWidth = 4
            edge.shadowColor = Marks.yellow.cgColor
            edge.shadowRadius = 10
            edge.shadowOffset = .zero
            root.addSublayer(edge)
            view.layer?.addSublayer(root)
            window.contentView = view
            window.orderFrontRegardless()
            panes.append(Pane(window: window, root: root, edge: edge,
                              box: CGRect(x: screen.frame.minX, y: top - screen.frame.maxY, width: screen.frame.width, height: screen.frame.height)))
        }
        paused(false)
    }

    func paused(_ yes: Bool) {
        quietly {
            for pane in panes {
                pane.edge.strokeColor = (yes ? Marks.grey : Marks.yellow).cgColor
                pane.edge.lineDashPattern = yes ? [14, 12] : nil
                pane.edge.shadowOpacity = yes ? 0 : 1
            }
            note?.removeFromSuperlayer()
            note = nil
            if yes { clear(); note = banner("Paused: you have the mouse") }
        }
    }

    func stopped() {
        quietly {
            clear()
            note?.removeFromSuperlayer()
            note = banner("Stopped by you")
        }
        for pane in panes { animate(pane.edge, "opacity", 1, 0, 0.3) }
    }

    func clear() {
        quietly { spots.forEach { $0.removeFromSuperlayer() } }
        spots = []
    }

    /// The marks of a finished step go softly.
    func fade() {
        let old = spots
        spots = []
        old.forEach { animate($0, "opacity", 1, 0, 0.3) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [self] in quietly { old.forEach { $0.removeFromSuperlayer() } } }
    }

    // MARK: with the mouse

    func path(_ way: Glide, seconds: Double) {
        clear()
        for pane in panes {
            let path = CGMutablePath()
            path.move(to: local(way.from, pane))
            path.addQuadCurve(to: local(way.to, pane), control: local(way.bend, pane))
            for layer in stroke(path, 3, pane, dash: [0.01, 10]) { animate(layer, "strokeEnd", 0, 1, seconds) }
        }
    }

    func ring(_ at: CGPoint) {
        guard let pane = pane(at) else { return }
        let small = CGPath(ellipseIn: around(local(at, pane), 10), transform: nil)
        let big = CGPath(ellipseIn: around(local(at, pane), 30), transform: nil)
        for layer in stroke(big, 4, pane, fill: Marks.yellow.withAlphaComponent(0.28)) {
            animate(layer, "path", small, big, 0.45)
            animate(layer, "opacity", 1, 0, 0.45)
        }
    }

    func drag(from: CGPoint, to: CGPoint) {
        quietly {
            clear()
            for pane in panes {
                let path = CGMutablePath()
                path.move(to: local(from, pane))
                path.addLine(to: local(to, pane))
                stroke(path, 4, pane)
                stroke(CGPath(ellipseIn: around(local(from, pane), 7), transform: nil), 3, pane)
                stroke(CGPath(ellipseIn: around(local(to, pane), 12), transform: nil), 2, pane, fill: Marks.yellow)
            }
        }
    }

    func scroll(at: CGPoint, direction: String) {
        guard let pane = pane(at) else { return }
        clear()
        let turn: CGFloat = ["down": 0, "left": .pi / 2, "up": .pi, "right": -.pi / 2][direction] ?? 0
        let middle = CGPoint(x: local(at, pane).x + (local(at, pane).x > pane.box.width - 90 ? -50 : 50), y: local(at, pane).y)
        for n in 0..<3 {
            let path = CGMutablePath()
            path.move(to: CGPoint(x: -18, y: -7))
            path.addLine(to: CGPoint(x: 0, y: 8))
            path.addLine(to: CGPoint(x: 18, y: -7))
            var place = CGAffineTransform(translationX: middle.x, y: middle.y).rotated(by: turn).translatedBy(x: 0, y: CGFloat(n - 1) * 26)
            for layer in stroke(path.copy(using: &place) ?? path, 5, pane) {
                layer.opacity = 0.25
                let blink = CABasicAnimation(keyPath: "opacity")
                blink.fromValue = 0.25
                blink.toValue = 1
                blink.duration = 0.25
                blink.autoreverses = true
                blink.repeatCount = 20
                blink.beginTime = CACurrentMediaTime() + Double(n) * 0.13
                layer.add(blink, forKey: "blink")
            }
        }
    }

    // MARK: without the mouse

    func box(_ rect: CGRect?, _ label: String) {
        clear()
        guard let rect, let pane = pane(CGPoint(x: rect.midX, y: rect.midY)) else {
            quietly { if let layer = banner(label) { spots.append(layer) } }
            return
        }
        let here = CGRect(origin: local(rect.origin, pane), size: rect.size)
        stroke(CGPath(roundedRect: here.insetBy(dx: -5, dy: -5), cornerWidth: 9, cornerHeight: 9, transform: nil), 3, pane)
        spots.append(tag(label, under: here, pane))
    }

    func move(_ from: CGRect, _ to: CGRect, _ label: String, seconds: Double) {
        clear()
        for pane in panes {
            func outline(_ r: CGRect) -> CGPath {
                CGPath(roundedRect: CGRect(origin: local(r.origin, pane), size: r.size).insetBy(dx: 3, dy: 3), cornerWidth: 9, cornerHeight: 9, transform: nil)
            }
            for layer in stroke(outline(to), 3, pane) { animate(layer, "path", outline(from), outline(to), seconds) }
        }
        if let pane = pane(CGPoint(x: to.midX, y: to.midY)) {
            spots.append(tag(label, under: CGRect(origin: local(to.origin, pane), size: CGSize(width: 10, height: 40)).offsetBy(dx: 12, dy: 0), pane))
        }
    }

    // MARK: keys

    /// The last keys, at the bottom of the display the mouse is on.
    func key(_ name: String) {
        guard let pane = pane(CGEvent(source: nil)?.location ?? .zero) ?? panes.first else { return }
        keys = Array((keys + [name]).suffix(12))
        quietly {
            caps?.removeFromSuperlayer()
            let row = CALayer(), height: CGFloat = 42
            var x: CGFloat = 0
            for (n, key) in keys.enumerated() {
                let last = n == keys.count - 1, cap = words(key, size: 18, color: last ? Marks.dark.withAlphaComponent(1) : .white, scale: pane.root.contentsScale, height: height)
                cap.frame.origin.x = x
                cap.backgroundColor = (last ? Marks.yellow : NSColor(srgbRed: 0.106, green: 0.122, blue: 0.153, alpha: 1)).cgColor
                cap.borderColor = (last ? Marks.dark : Marks.grey).cgColor
                cap.borderWidth = 1
                cap.cornerRadius = 9
                row.addSublayer(cap)
                x += cap.frame.width + 7
            }
            row.frame = CGRect(x: (pane.box.width - x + 7) / 2, y: pane.box.height - 170, width: x, height: height)
            pane.root.addSublayer(row)
            caps = row
        }
        capsOff?.invalidate()
        capsOff = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: false) { [weak self] _ in
            self?.quietly { self?.caps?.removeFromSuperlayer() }
            self?.caps = nil
            self?.keys = []
        }
    }

    // MARK: parts

    @discardableResult
    private func stroke(_ path: CGPath, _ width: CGFloat, _ pane: Pane, dash: [NSNumber]? = nil, fill: NSColor? = nil) -> [CAShapeLayer] {
        let layers = [(width + 3, Marks.dark), (width, Marks.yellow)].map { width, color -> CAShapeLayer in
            let layer = CAShapeLayer()
            layer.frame = pane.root.bounds
            layer.path = path
            layer.fillColor = color == Marks.yellow ? fill?.cgColor : nil
            layer.strokeColor = color.cgColor
            layer.lineWidth = width
            layer.lineCap = .round
            layer.lineJoin = .round
            layer.lineDashPattern = dash
            pane.root.addSublayer(layer)
            return layer
        }
        spots += layers
        return layers
    }

    private func words(_ text: String, size: CGFloat, color: NSColor, scale: CGFloat, height: CGFloat) -> CALayer {
        let string = NSAttributedString(string: text, attributes: [.font: NSFont.systemFont(ofSize: size, weight: .semibold), .foregroundColor: color])
        let extent = string.size(), plate = CALayer(), layer = CATextLayer()
        plate.frame = CGRect(x: 0, y: 0, width: max(height, extent.width + 22), height: height)
        layer.string = string
        layer.contentsScale = scale
        layer.frame = CGRect(x: (plate.frame.width - extent.width) / 2, y: (height - extent.height) / 2, width: extent.width + 1, height: extent.height)
        plate.addSublayer(layer)
        return plate
    }

    private func tag(_ text: String, under rect: CGRect, _ pane: Pane) -> CALayer {
        let plate = words(text, size: 15, color: Marks.dark.withAlphaComponent(1), scale: pane.root.contentsScale, height: 30)
        plate.backgroundColor = Marks.yellow.cgColor
        plate.borderColor = Marks.dark.cgColor
        plate.borderWidth = 1
        plate.cornerRadius = 7
        let y = rect.maxY + 12 + 30 > pane.box.height ? max(8, rect.minY - 42) : rect.maxY + 12
        plate.frame.origin = CGPoint(x: min(max(8, rect.minX), max(8, pane.box.width - plate.frame.width - 8)), y: y)
        pane.root.addSublayer(plate)
        return plate
    }

    private func banner(_ text: String) -> CALayer? {
        guard let pane = pane(CGEvent(source: nil)?.location ?? .zero) ?? panes.first else { return nil }
        let plate = tag(text, under: CGRect(x: 0, y: 30, width: 0, height: 10), pane)
        plate.frame.origin.x = (pane.box.width - plate.frame.width) / 2
        return plate
    }

    private func animate(_ layer: CALayer, _ key: String, _ from: Any, _ to: Any, _ seconds: Double) {
        let one = CABasicAnimation(keyPath: key)
        one.fromValue = from
        one.toValue = to
        one.duration = seconds
        one.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
        one.fillMode = .forwards
        one.isRemovedOnCompletion = false
        layer.add(one, forKey: key)
    }

    private func pane(_ p: CGPoint) -> Pane? { panes.first { $0.box.contains(p) } }
    private func local(_ p: CGPoint, _ pane: Pane) -> CGPoint { CGPoint(x: p.x - pane.box.minX, y: p.y - pane.box.minY) }
    private func around(_ p: CGPoint, _ r: CGFloat) -> CGRect { CGRect(x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r) }
    private func quietly(_ body: () -> Void) {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        body()
        CATransaction.commit()
    }
}
