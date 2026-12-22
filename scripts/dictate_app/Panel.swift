// Panel - the colors and the button that the panels share.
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

enum Panel {
	static let red = NSColor(hex: 0xff7b72), amber = NSColor(hex: 0xffb02e), blue = NSColor(hex: 0x5cb8ff)
	static let green = NSColor(hex: 0x4ade80), grey = NSColor(hex: 0x9aa7b5)
}
