// LiveScreen - the pictures a Gemini Live session sends.
// One window: only that window's own pixels, so nothing on top of it is
// sent. Every display: side by side in one picture, without Dictate's own
// windows. Pictures stay in memory; none is written to disk.
import AppKit
import ScreenCaptureKit

enum LiveTarget: Equatable { case window(CGWindowID), displays }

enum LiveScreen {
	/// hidden: minimized or on another desktop. gone: the window was closed.
	enum Look { case frame(Data), hidden, gone }
	static let longest: CGFloat = 3840 // longest side of a picture, in pixels

	/// The window in front, unless it is Dictate's own.
	static func frontWindow() -> CGWindowID? {
		guard let pid = NSWorkspace.shared.frontmostApplication?.processIdentifier, pid != getpid(),
			let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
				as? [[String: Any]] else { return nil }
		return all.first { w in
			guard w[kCGWindowOwnerPID as String] as? pid_t == pid, w[kCGWindowLayer as String] as? Int == 0,
				let dict = w[kCGWindowBounds as String] as? NSDictionary,
				let b = CGRect(dictionaryRepresentation: dict) else { return false }
			return b.width > 50 && b.height > 50 // skip an app's tiny helper windows
		}?[kCGWindowNumber as String] as? CGWindowID
	}

	/// Where the window is on screen, counted from the bottom as AppKit does; nil when it is not shown.
	static func frame(_ id: CGWindowID) -> CGRect? {
		guard let w = (CGWindowListCopyWindowInfo([.optionIncludingWindow], id) as? [[String: Any]])?.first,
			w[kCGWindowIsOnscreen as String] as? Bool == true, let dict = w[kCGWindowBounds as String] as? NSDictionary,
			let b = CGRect(dictionaryRepresentation: dict), let main = NSScreen.screens.first else { return nil }
		return CGRect(x: b.minX, y: main.frame.height - b.maxY, width: b.width, height: b.height)
	}

	static func appName(_ id: CGWindowID) -> String? {
		(CGWindowListCopyWindowInfo([.optionIncludingWindow], id) as? [[String: Any]])?.first?[kCGWindowOwnerName as String] as? String
	}

	/// The window's app is hidden or has a minimized window, so it can come back.
	static func putAway(_ id: CGWindowID) -> Bool {
		guard let w = (CGWindowListCopyWindowInfo([.optionAll], kCGNullWindowID) as? [[String: Any]])?
			.first(where: { $0[kCGWindowNumber as String] as? CGWindowID == id }),
			let pid = w[kCGWindowOwnerPID as String] as? pid_t else { return false }
		if NSRunningApplication(processIdentifier: pid)?.isHidden == true { return true }
		var list: CFTypeRef?
		AXUIElementCopyAttributeValue(AXUIElementCreateApplication(pid), kAXWindowsAttribute as CFString, &list)
		return ((list as? [AXUIElement]) ?? []).contains {
			var small: CFTypeRef?
			AXUIElementCopyAttributeValue($0, kAXMinimizedAttribute as CFString, &small)
			return small as? Bool == true
		}
	}

	/// One picture, or an error after 3 seconds: when two programs ask macOS for a
	/// picture at the same moment, the call can hang for good.
	@MainActor static func look(_ target: LiveTarget) async throws -> Look {
		try await withCheckedThrowingContinuation { c in
			var open: CheckedContinuation<Look, Error>? = c // answered once, by whichever is first
			Task { @MainActor in
				do { let l = try await take(target); open?.resume(returning: l) } catch { open?.resume(throwing: error) }
				open = nil
			}
			Task { @MainActor in
				try? await Task.sleep(for: .seconds(3))
				open?.resume(throwing: NSError(domain: "LiveScreen", code: 1,
					userInfo: [NSLocalizedDescriptionKey: "macOS did not answer in 3 s"]))
				open = nil
			}
		}
	}

	private static func take(_ target: LiveTarget) async throws -> Look {
		let all = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
		switch target {
		case .window(let id):
			guard let w = all.windows.first(where: { $0.windowID == id }) else { return .gone }
			guard w.isOnScreen else { return .hidden }
			let filter = SCContentFilter(desktopIndependentWindow: w)
			let size = filter.contentRect.size, scale = CGFloat(filter.pointPixelScale)
			return jpeg(try await shot(filter, size, min(scale, longest / max(size.width, size.height, 1))))
		case .displays:
			let mine = all.applications.filter { $0.processID == getpid() }
			let box = all.displays.reduce(CGRect.null) { $0.union($1.frame) }
			guard !box.isEmpty else { return .hidden }
			let scale = min(2, longest / max(box.width, box.height))
			guard let page = CGContext(data: nil, width: Int(box.width * scale), height: Int(box.height * scale),
				bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
				bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return .hidden }
			for d in all.displays {
				let filter = SCContentFilter(display: d, excludingApplications: mine, exceptingWindows: [])
				let image = try await shot(filter, d.frame.size, scale)
				// Display frames count down from the top; a CGContext counts up.
				page.draw(image, in: CGRect(x: (d.frame.minX - box.minX) * scale, y: (box.maxY - d.frame.maxY) * scale,
					width: d.frame.width * scale, height: d.frame.height * scale))
			}
			guard let image = page.makeImage() else { return .hidden }
			return jpeg(image)
		}
	}

	private static func shot(_ filter: SCContentFilter, _ size: CGSize, _ scale: CGFloat) async throws -> CGImage {
		let c = SCStreamConfiguration()
		c.width = max(1, Int(size.width * scale)); c.height = max(1, Int(size.height * scale))
		c.ignoreShadowsSingleWindow = true
		return try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: c)
	}

	private static func jpeg(_ image: CGImage) -> Look {
		let d = NSBitmapImageRep(cgImage: image).representation(using: .jpeg, properties: [.compressionFactor: 0.7])
		return d.map { .frame($0) } ?? .hidden
	}
}
