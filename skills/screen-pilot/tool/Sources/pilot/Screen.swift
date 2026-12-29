// Displays, screenshots and pixel colours. All in screen points, with 0,0
// at the top left of the main display.
import AppKit
import CoreGraphics
import Foundation
import ImageIO
import PilotCore
import ScreenCaptureKit
import UniformTypeIdentifiers

struct Display {
    let id: CGDirectDisplayID
    let frame: CGRect      // the whole display
    let usable: CGRect     // without the menu bar and the Dock
    let isMain: Bool
}

/// Every display, left to right.
func displays() -> [Display] {
    var count: UInt32 = 0
    CGGetActiveDisplayList(0, nil, &count)
    var ids = [CGDirectDisplayID](repeating: 0, count: Int(count))
    CGGetActiveDisplayList(count, &ids, &count)
    let mainHeight = CGDisplayBounds(CGMainDisplayID()).height
    let bars = (CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? [])
        .filter { $0[kCGWindowLayer as String] as? Int == Int(CGWindowLevelForKey(.mainMenuWindow)) }
        .compactMap { CGRect(dictionaryRepresentation: $0[kCGWindowBounds as String] as! CFDictionary) }
    let menuBar = NSScreen.screens.first.map { $0.frame.maxY - $0.visibleFrame.maxY } ?? 0
    var usable: [CGDirectDisplayID: CGRect] = [:]
    for screen in NSScreen.screens {
        guard let number = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber else { continue }
        let v = screen.visibleFrame   // AppKit: 0,0 at the bottom left of the main display
        // With one Space over all displays, macOS shows a menu bar on each but
        // takes only the main one's off visibleFrame. The bars are windows.
        let edge = mainHeight - screen.frame.maxY
        let hasBar = bars.contains { $0.minX == screen.frame.minX && $0.minY == edge }
        let top = edge + max(screen.frame.maxY - v.maxY, hasBar ? menuBar : 0)
        usable[number.uint32Value] = CGRect(x: v.origin.x, y: top, width: v.width, height: mainHeight - v.origin.y - top)
    }
    return ids.map { id in
        let frame = CGDisplayBounds(id)
        return Display(id: id, frame: frame, usable: usable[id] ?? frame, isMain: id == CGMainDisplayID())
    }.sorted { $0.frame.origin.x < $1.frame.origin.x }
}

/// The display that shows the terminal pilot was started from. Looks for
/// a window of an ancestor process; a terminal whose shells are not its
/// children (Rex) is found by the name its environment gives.
func terminalDisplay() -> Display? {
    let windows = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? [])
        .filter { ($0[kCGWindowLayer as String] as? Int) == 0 }
    func display(of window: [String: Any]) -> Display? {
        guard let bounds = window[kCGWindowBounds as String] as? [String: Any],
              let rect = CGRect(dictionaryRepresentation: bounds as CFDictionary) else { return nil }
        return displays().first(where: { $0.frame.contains(CGPoint(x: rect.midX, y: rect.midY)) })
    }
    var pid = getppid()
    for _ in 0..<12 where pid > 1 {
        if let window = windows.first(where: { ($0[kCGWindowOwnerPID as String] as? Int32) == pid }) { return display(of: window) }
        guard let out = try? shell("/bin/ps", ["-o", "ppid=", "-p", String(pid)]),
              let parent = Int32((String(data: out, encoding: .utf8) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)) else { break }
        pid = parent
    }
    let env = ProcessInfo.processInfo.environment
    let byProgram = ["ghostty": "Ghostty", "iTerm.app": "iTerm2", "Apple_Terminal": "Terminal"]
    let owner = env["REX_BLOCK"] != nil ? "Rex" : byProgram[env["TERM_PROGRAM"] ?? ""]
    guard let owner, let window = windows.first(where: { ($0[kCGWindowOwnerName as String] as? String) == owner }) else { return nil }
    return display(of: window)
}

/// "left", "right", "main", a number counted from the left starting at 1,
/// or "other": a display that does not hold the terminal pilot runs in, so
/// the person at the terminal can watch.
func display(named name: String) throws -> Display {
    let all = displays()
    guard !all.isEmpty else { throw PilotError("no display found") }
    switch name.lowercased() {
    case "left": return all.first!
    case "right": return all.last!
    case "main": return all.first(where: { $0.isMain }) ?? all.first!
    case "other":
        guard all.count > 1 else { return all[0] }
        guard let mine = terminalDisplay() else {
            throw PilotError("cannot tell which display holds the terminal; name one: left, right, main or 1 to \(all.count)")
        }
        return all.first(where: { $0.id != mine.id })!
    default:
        guard let n = Int(name), n >= 1, n <= all.count else {
            throw PilotError("no display '\(name)', use other, left, right, main or 1 to \(all.count)")
        }
        return all[n - 1]
    }
}

func displayIndex(of point: CGPoint) -> Int? {
    displays().firstIndex(where: { $0.frame.contains(point) }).map { $0 + 1 }
}

/// A screenshot of `rect`. The image has the display's own pixel density.
final class CaptureResult: @unchecked Sendable {
    var image: CGImage?
    var failure: Error?
}

/// The marks of the helper are for the person: a picture or a colour is read as
/// if they were not there.
func imageWithoutMarks(_ rect: CGRect) async throws -> CGImage {
    let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? []
    let marks = Set(windows.filter { $0[kCGWindowOwnerName as String] as? String == "pilot" }.compactMap { $0[kCGWindowNumber as String] as? CGWindowID })
    if !marks.isEmpty {
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        let ours = content.windows.filter { marks.contains($0.windowID) }
        // One picture for each display `rect` touches; two are put together.
        var parts: [(part: CGRect, image: CGImage)] = []
        for display in content.displays {
            let part = display.frame.intersection(rect)
            if part.isNull || part.isEmpty { continue }
            let filter = SCContentFilter(display: display, excludingWindows: ours)
            let setup = SCStreamConfiguration()
            setup.sourceRect = part.offsetBy(dx: -display.frame.minX, dy: -display.frame.minY)
            setup.width = Int(part.width * CGFloat(filter.pointPixelScale))
            setup.height = Int(part.height * CGFloat(filter.pointPixelScale))
            setup.showsCursor = false
            parts.append((part, try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: setup)))
        }
        if parts.count == 1, parts[0].part == rect { return parts[0].image }
        if !parts.isEmpty { return try joined(parts, over: rect) }
    }
    return try await SCScreenshotManager.captureImage(in: rect)
}

/// The displays' pictures side by side, as sharp as the sharpest one; what lies
/// outside every display stays black.
private func joined(_ parts: [(part: CGRect, image: CGImage)], over rect: CGRect) throws -> CGImage {
    let scale = parts.map { CGFloat($0.image.width) / $0.part.width }.max() ?? 1
    guard let space = CGColorSpace(name: CGColorSpace.sRGB),
          let context = CGContext(data: nil, width: Int(rect.width * scale), height: Int(rect.height * scale), bitsPerComponent: 8,
                                  bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else {
        throw PilotError("cannot make a bitmap for the screenshot")
    }
    for (part, image) in parts {
        context.draw(image, in: CGRect(x: (part.minX - rect.minX) * scale, y: (rect.maxY - part.maxY) * scale,
                                       width: part.width * scale, height: part.height * scale))
    }
    guard let image = context.makeImage() else { throw PilotError("cannot join the displays' pictures") }
    return image
}

func capture(_ rect: CGRect) throws -> CGImage {
    let done = DispatchSemaphore(value: 0)
    let result = CaptureResult()
    Task.detached {
        do { result.image = try await imageWithoutMarks(rect) } catch { result.failure = error }
        done.signal()
    }
    if done.wait(timeout: .now() + 5) == .timedOut {
        throw PilotError("the screenshot timed out after 5 s")
    }
    if let image = result.image { return image }
    throw PilotError("cannot take a screenshot (\(result.failure?.localizedDescription ?? "no image")); allow Screen Recording for your terminal app in System Settings > Privacy & Security")
}

/// `image` redrawn at `width` x `height` pixels, in sRGB.
func redraw(_ image: CGImage, width: Int, height: Int) throws -> CGContext {
    guard let space = CGColorSpace(name: CGColorSpace.sRGB),
          let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                                  space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else {
        throw PilotError("cannot make a bitmap of \(width)x\(height)")
    }
    context.interpolationQuality = .high
    context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    return context
}

/// The colour of the screen at `point`: the middle of a 3x3 point patch, so
/// a hairline or one dot of the grid does not decide the answer.
func pixel(at point: CGPoint) throws -> RGB {
    let image = try capture(CGRect(x: point.x - 1, y: point.y - 1, width: 3, height: 3))
    let context = try redraw(image, width: 3, height: 3)
    guard let data = context.data else { throw PilotError("the bitmap has no data") }
    let bytes = data.bindMemory(to: UInt8.self, capacity: 36)
    let at = (1 * 3 + 1) * 4
    return RGB(r: Int(bytes[at]), g: Int(bytes[at + 1]), b: Int(bytes[at + 2]))
}

/// Saves `rect` as a PNG with one pixel per screen point, so a position
/// read off the picture is the position to click; `full` keeps every pixel.
func saveShot(_ rect: CGRect, to path: String, full: Bool = false) throws {
    let image = try capture(rect)
    let context = try redraw(image, width: full ? image.width : Int(rect.width.rounded()), height: full ? image.height : Int(rect.height.rounded()))
    guard let scaled = context.makeImage() else { throw PilotError("cannot scale the screenshot") }
    let url = URL(fileURLWithPath: (path as NSString).expandingTildeInPath)
    guard let out = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil) else {
        throw PilotError("cannot write \(url.path)")
    }
    CGImageDestinationAddImage(out, scaled, nil)
    guard CGImageDestinationFinalize(out) else { throw PilotError("cannot write \(url.path)") }
}
