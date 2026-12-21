// dictate_border - draws a lit border around every screen until killed.
// Built and run by `dictate`; not run by hand. Arg: rec (red) or busy (orange).
// The windows are clear, click-through and on every Space.
import AppKit

let busy = CommandLine.arguments.dropFirst().first == "busy"
let color = busy ? NSColor.systemOrange : NSColor.systemRed

final class Border: NSView {
	override func draw(_ dirtyRect: NSRect) {
		let path = NSBezierPath(rect: bounds.insetBy(dx: 4, dy: 4))
		path.lineWidth = 8
		color.setStroke()
		path.stroke()
	}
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
	w.contentView = Border(frame: NSRect(origin: .zero, size: screen.frame.size))
	w.orderFrontRegardless()
	windows.append(w)
}
signal(SIGTERM) { _ in exit(0) }
app.run()
