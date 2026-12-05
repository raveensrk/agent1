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
    var usable: [CGDirectDisplayID: CGRect] = [:]
    for screen in NSScreen.screens {
        guard let number = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber else { continue }
        let v = screen.visibleFrame   // AppKit: 0,0 at the bottom left of the main display
        usable[number.uint32Value] = CGRect(x: v.origin.x, y: mainHeight - v.origin.y - v.height, width: v.width, height: v.height)
    }
    return ids.map { id in
        let frame = CGDisplayBounds(id)
        return Display(id: id, frame: frame, usable: usable[id] ?? frame, isMain: id == CGMainDisplayID())
    }.sorted { $0.frame.origin.x < $1.frame.origin.x }
}

/// "left", "right", "main" or a number counted from the left, starting at 1.
func display(named name: String) throws -> Display {
    let all = displays()
    guard !all.isEmpty else { throw PilotError("no display found") }
    switch name.lowercased() {
    case "left": return all.first!
    case "right": return all.last!
    case "main": return all.first(where: { $0.isMain }) ?? all.first!
    default:
        guard let n = Int(name), n >= 1, n <= all.count else {
            throw PilotError("no display '\(name)', use left, right, main or 1 to \(all.count)")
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

func capture(_ rect: CGRect) throws -> CGImage {
    let done = DispatchSemaphore(value: 0)
    let result = CaptureResult()
    Task.detached {
        do { result.image = try await SCScreenshotManager.captureImage(in: rect) } catch { result.failure = error }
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
/// read off the picture is the position to click.
func saveShot(_ rect: CGRect, to path: String) throws {
    let image = try capture(rect)
    let context = try redraw(image, width: Int(rect.width.rounded()), height: Int(rect.height.rounded()))
    guard let scaled = context.makeImage() else { throw PilotError("cannot scale the screenshot") }
    let url = URL(fileURLWithPath: (path as NSString).expandingTildeInPath)
    guard let out = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil) else {
        throw PilotError("cannot write \(url.path)")
    }
    CGImageDestinationAddImage(out, scaled, nil)
    guard CGImageDestinationFinalize(out) else { throw PilotError("cannot write \(url.path)") }
}
