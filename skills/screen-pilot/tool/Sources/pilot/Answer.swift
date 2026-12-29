// What a command answers: plain text, or with --json one JSON object.
import CoreGraphics
import Foundation

var asJSON = false
private var results: [[String: Any]] = []
/// The line of the steps file that runs now.
var stepLine: Int?

/// One result. `fields` says the same as `text`, for a program.
func say(_ text: String, _ fields: [String: Any] = [:]) {
    guard asJSON else { return print(text) }
    var one = fields
    one["text"] = text.trimmingCharacters(in: .whitespaces)
    if let stepLine { one["line"] = stepLine }
    results.append(one)
}

func fields(_ p: CGPoint) -> [String: Double] { ["x": p.x, "y": p.y] }
func fields(_ r: CGRect) -> [String: Double] { ["x": r.minX, "y": r.minY, "width": r.width, "height": r.height] }
func fields(_ found: Found) -> [String: Any] {
    var out: [String: Any] = ["id": found.id.isEmpty ? "." : found.id, "role": role(found.element), "label": label(found.element)]
    if let rect = frame(found.element) { out["frame"] = fields(rect) }
    return out
}

func finish(_ command: String, _ error: Error?) {
    guard asJSON else { return }
    var all: [String: Any] = ["ok": error == nil, "command": command, "results": results]
    if let error {
        all["error"] = "\(error)"
        all["stopped"] = error is Stopped || (error as? StepError)?.stopped == true
        if let line = (error as? StepError)?.line { all["line"] = line }
    }
    let data = try? JSONSerialization.data(withJSONObject: all, options: [.sortedKeys, .withoutEscapingSlashes])
    print(String(decoding: data ?? Data("{\"ok\":false}".utf8), as: UTF8.self))
}
