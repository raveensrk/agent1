// dictate_border - draws an animated white border around every screen until
// killed. Built and run by `dictate`; not run by hand. Arg: rec or busy.
// A soft white glow breathes, and a bright highlight runs around the edge:
// slow while recording, fast while transcribing. Core Animation draws it on
// the GPU. The windows are clear, click-through and on every Space.
import AppKit

let busy = CommandLine.arguments.dropFirst().first == "busy"
let lap: CFTimeInterval = busy ? 0.9 : 3.0 // seconds for one trip around
let width: CGFloat = 12
let radius: CGFloat = 14 // rounded corners
let start = CACurrentMediaTime() // one clock, so every screen stays in step
let fps = CAFrameRateRange(minimum: 20, maximum: 30, preferred: 30) // cheaper than 60+

func strokeLayer(_ bounds: CGRect) -> CAShapeLayer {
	let s = CAShapeLayer()
	s.frame = bounds
	// A frame: square outer edge flush with the screen, rounded inner edge.
	let path = CGMutablePath()
	path.addRect(bounds)
	path.addRoundedRect(in: bounds.insetBy(dx: width, dy: width),
		cornerWidth: radius, cornerHeight: radius)
	s.path = path
	s.fillRule = .evenOdd
	s.fillColor = NSColor.white.cgColor
	return s
}

func borderLayer(_ bounds: CGRect) -> CALayer {
	let root = CALayer()
	root.frame = bounds

	// Base: soft white line with a glow that breathes.
	let base = strokeLayer(bounds)
	base.opacity = 0.55
	base.shadowColor = NSColor.white.cgColor
	base.shadowRadius = 14
	base.shadowOffset = .zero
	base.shadowOpacity = 1
	let breathe = CABasicAnimation(keyPath: "opacity")
	breathe.fromValue = 0.3
	breathe.toValue = 0.8
	breathe.beginTime = start
	breathe.preferredFrameRateRange = fps
	breathe.duration = busy ? 0.5 : 1.6
	breathe.autoreverses = true
	breathe.repeatCount = .infinity
	breathe.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
	base.add(breathe, forKey: "breathe")
	root.addSublayer(base)

	// Shimmer: a conic gradient spun behind a mask shaped like the border.
	let shine = CALayer()
	shine.frame = bounds
	let mask = strokeLayer(bounds)
	shine.mask = mask
	let side = hypot(bounds.width, bounds.height)
	let grad = CAGradientLayer()
	grad.type = .conic
	grad.bounds = CGRect(x: 0, y: 0, width: side, height: side)
	grad.position = CGPoint(x: bounds.midX, y: bounds.midY)
	grad.startPoint = CGPoint(x: 0.5, y: 0.5)
	grad.endPoint = CGPoint(x: 0.5, y: 0)
	let clear = NSColor.white.withAlphaComponent(0).cgColor
	let white = NSColor.white.cgColor
	grad.colors = [clear, clear, white, clear, clear, white, clear]
	grad.locations = [0, 0.1, 0.25, 0.4, 0.6, 0.75, 0.9]
	let spin = CABasicAnimation(keyPath: "transform.rotation.z")
	spin.fromValue = 0
	spin.toValue = -2 * Double.pi
	spin.beginTime = start
	spin.preferredFrameRateRange = fps
	spin.duration = lap
	spin.repeatCount = .infinity
	grad.add(spin, forKey: "spin")
	shine.addSublayer(grad)
	// A mask clips its layer's shadow, so the glow sits on a parent layer.
	let glow = CALayer()
	glow.frame = bounds
	glow.addSublayer(shine)
	glow.shadowColor = NSColor.white.cgColor
	glow.shadowRadius = 24
	glow.shadowOffset = .zero
	glow.shadowOpacity = 1
	root.addSublayer(glow)
	return root
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
var windows: [NSWindow] = []
for screen in NSScreen.screens {
	let w = NSWindow(contentRect: screen.frame, styleMask: .borderless,
		backing: .buffered, defer: false)
	w.isOpaque = false
	w.backgroundColor = .clear
	w.hasShadow = false
	w.ignoresMouseEvents = true
	w.level = .screenSaver
	w.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenAuxiliary]
	let view = NSView(frame: NSRect(origin: .zero, size: screen.frame.size))
	view.wantsLayer = true
	view.layer?.addSublayer(borderLayer(view.bounds))
	w.contentView = view
	w.orderFrontRegardless()
	windows.append(w)
}
signal(SIGTERM) { _ in exit(0) }
app.run()
