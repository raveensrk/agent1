// The arithmetic behind what the person sees and how they stop it: how the
// mouse moves, how fast a step is shown, and what counts as Esc twice.
import CoreGraphics
import Foundation

/// How long the marks of a step take. The first steps of a job are easy to
/// follow; a long job then goes quicker.
public struct Pace: Equatable {
    public static let normalSteps = 20
    public let quick: Bool
    public init(step: Int) { quick = step > Pace.normalSteps }

    /// Seconds the mouse takes for a way of `distance` points.
    public func glide(_ distance: Double) -> Double {
        distance < 1 ? 0 : quick ? min(0.2, 0.1 + distance / 10_000) : min(0.5, 0.2 + distance / 4_000)
    }
    /// Milliseconds a box and a label stay before the step happens.
    public var hold: Int { quick ? 120 : 330 }
    /// Milliseconds between two typed letters: visible, but at most about 1.5 s in all.
    public func letter(of count: Int) -> Int { max(8, min(quick ? 12 : 35, 1500 / max(1, count))) }
}

/// The way of the mouse: a slight bend, with a soft start and a soft end.
public struct Glide {
    public let from: CGPoint, bend: CGPoint, to: CGPoint
    public init(from: CGPoint, to: CGPoint) {
        self.from = from
        self.to = to
        bend = CGPoint(x: (from.x + to.x) / 2 - (to.y - from.y) * 0.08, y: (from.y + to.y) / 2 + (to.x - from.x) * 0.08)
    }
    public var distance: Double { hypot(to.x - from.x, to.y - from.y) }
    /// Where the mouse is after the part `q` (0 to 1) of the time. Exact at both ends.
    public func point(_ q: Double) -> CGPoint {
        if q >= 1 { return to }
        let t = max(0, q) * max(0, q) * (3 - 2 * max(0, q)), u = 1 - t
        return CGPoint(x: u * u * from.x + 2 * u * t * bend.x + t * t * to.x, y: u * u * from.y + 2 * u * t * bend.y + t * t * to.y)
    }
}

/// Two presses of Esc, close together and with no other key between them.
public struct EscTwice {
    public static let within = 0.6
    private var last = -Double.infinity
    public init() {}
    public mutating func key(isEsc: Bool, at time: Double) -> Bool {
        guard isEsc else { last = -.infinity; return false }
        if time - last <= EscTwice.within { last = -.infinity; return true }
        last = time
        return false
    }
}
