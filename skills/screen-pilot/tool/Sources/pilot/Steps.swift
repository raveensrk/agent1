// Batches: checking every line first, then running them.
import Foundation
import PilotCore

/// A step of a batch that failed, with the line to go on from.
struct StepError: Error, CustomStringConvertible {
    let line: Int, stopped: Bool, description: String
}

/// The command a line names, with its full name ("ios tap") and what follows it.
/// Nil for a command with subcommands that was called without one.
func resolve(_ tokens: [String]) throws -> (Cmd, String, [String])? {
    guard let cmd = commands.first(where: { $0.name == tokens[0] }) else {
        throw PilotError("'\(tokens[0])' is not a command, see 'pilot --help'")
    }
    if cmd.subs.isEmpty { return (cmd, cmd.name, Array(tokens.dropFirst())) }
    guard tokens.count > 1, !["-h", "--help", "help"].contains(tokens[1]) else { return nil }
    guard let sub = cmd.subs.first(where: { $0.name == tokens[1] }) else {
        throw PilotError("'\(tokens[1])' is not a command, see 'pilot \(cmd.name) --help'")
    }
    return (sub, "\(cmd.name) \(sub.name)", Array(tokens.dropFirst(2)))
}

/// How many words a command takes at most, options left out.
private let most = ["screens": 0, "windows": 1, "spaces": 0, "activate": 1, "place": 1, "tree": 1, "inspect": 0, "set": 0, "act": 0,
                    "menu": 2, "click": 2, "drag": 4, "scroll": 2, "key": 1, "type": 1, "pixel": 2, "shot": 1, "wait": 1, "done": 0, "resume": 0,
                    "ios boot": 1, "ios screen": 0, "ios launch": 1, "ios tap": 2, "ios swipe": 4, "ios zoom": 1, "ios shot": 0,
                    "android tree": 0, "android tap": 2, "android swipe": 4, "android text": 1, "android key": 1, "android shot": 0]

/// Everything that can be known wrong about a command without looking at the
/// screen: its options, its numbers, a word too many.
func check(_ cmd: Cmd, _ path: String, _ rest: [String]) throws -> Args {
    let args = try parse(rest, for: cmd, path)
    if let limit = most[path], args.pos.count > limit {
        throw PilotError("'\(args.pos[limit])' is one word too many for '\(path)'; put a text with spaces in quotes")
    }
    for key in ["count", "steps", "step-ms", "hold-ms", "timeout", "tol", "depth", "settle", "ms", "by", "from"] { _ = try args.whole(key, 0) }
    for (key, count) in [("frame", 4), ("pos", 2), ("size", 2), ("rect", 4), ("at", 2)] {
        if let raw = args.opt[key] { _ = try parseNumbers(raw, count: count, name: "--\(key)") }
    }
    if let raw = args.opt["selected"], raw != "yes", raw != "no" { throw PilotError("--selected wants yes or no, got '\(raw)'") }
    if let raw = args.opt["expect"] { _ = try parseHex(raw) }
    _ = try args.mods()
    let needsApp = ["set", "act", "inspect", "click", "scroll", "wait"].contains(path)
    if needsApp, args.opt["el"] != nil { _ = try args.app() }
    switch path {
    case "activate", "place", "tree": _ = try args.text(0, "APP")
    case "grid": _ = try args.text(0, "PRESET")
    case "menu":
        _ = try args.text(0, "APP")
        if !args.flag.contains("list") || args.pos.count > 1 { _ = try parseMenuPath(try args.text(1, "the menu path")) }
    case "set", "act", "inspect": if args.opt["el"] == nil { throw PilotError("missing --el QUERY") }
    case "click": if args.opt["el"] == nil { _ = try args.point(0) }
    case "pixel", "ios tap": _ = try args.point(0)
    case "drag", "ios swipe", "android swipe":
        _ = try args.point(0)
        _ = try args.number(2, "X2")
        _ = try args.number(3, "Y2")
    case "scroll": _ = try args.lines()
    case "key": _ = try parseChord(try args.text(0, "CHORD"))
    case "type", "android text": _ = try args.text(0, "TEXT")
    case "shot":
        if args.opt["out"] == nil { throw PilotError("missing --out FILE") }
        if args.opt["rect"] == nil { _ = try args.text(0, "APP or --rect") }
    case "ios shot", "android shot": if args.opt["out"] == nil { throw PilotError("missing --out FILE") }
    case "wait":
        if let raw = args.opt["pixel"] {
            let parts = raw.split(separator: ",").map(String.init)
            guard parts.count == 3, Double(parts[0]) != nil, Double(parts[1]) != nil else { throw PilotError("--pixel wants X,Y,RRGGBB, got '\(raw)'") }
            _ = try parseHex(parts[2])
        } else if args.opt["el"] == nil { _ = try args.number(0, "MS") }
    case "run": _ = try args.text(0, "FILE, or - for standard input")
    case "ios launch": _ = try args.text(0, "BUNDLE_ID")
    case "ios zoom":
        let way = try args.text(0, "in or out")
        guard way == "in" || way == "out" else { throw PilotError("zoom wants in or out, got '\(way)'") }
    case "android tap": if args.opt["el"] == nil { _ = try args.point(0) }
    case "android key": _ = try args.text(0, "NAME")
    default: break
    }
    return args
}

func runSteps(_ args: Args) throws {
    let file = try args.text(0, "FILE, or - for standard input"), name = file == "-" ? "standard input" : file
    let body = file == "-" ? String(decoding: FileHandle.standardInput.readDataToEndOfFile(), as: UTF8.self)
        : try? String(contentsOfFile: (file as NSString).expandingTildeInPath, encoding: .utf8)
    guard let body else { throw PilotError("cannot read \(file)") }
    let settle = try args.whole("settle", 80), from = max(1, try args.whole("from", 1))
    let values = Array(args.pos.dropFirst())

    // First every line, and only then the first step.
    var steps: [(line: Int, tokens: [String])] = [], wrong: [(Int, String)] = [], placed = false
    let lines = body.components(separatedBy: "\n")
    for (n, line) in lines.enumerated() {
        do {
            let tokens = try bindStep(splitLine(line), values: values)
            guard let first = tokens.first else { continue }
            if ["run", "done", "resume"].contains(first) { throw PilotError("'\(first)' cannot be a step") }
            guard let (cmd, path, rest) = try resolve(tokens) else { throw PilotError("'\(first)' needs a subcommand") }
            let args = try check(cmd, path, rest)
            // The person at the terminal must be able to watch: nothing
            // touches the Mac screen before a window has been placed.
            if first == "place" || first == "grid" { placed = true }
            let needsPlace = touching.contains(path) && first != "android" && !["activate", "ios boot", "ios launch"].contains(path)
            if needsPlace && !placed && !args.flag.contains("list") {
                throw PilotError("'\(path)' comes before any 'place'; start the file with 'place APP' (a simulator: 'place Simulator --keep-size') so the app is in front on the display without the terminal")
            }
            steps.append((n + 1, tokens))
        } catch { wrong.append((n + 1, "\(error)")) }
    }
    if let (line, _) = wrong.first {
        throw StepError(line: line, stopped: false, description: "nothing has run yet; fix this first:\n"
            + wrong.map { "\(name):\($0.0): \($0.1)" }.joined(separator: "\n"))
    }
    if from > lines.count { throw PilotError("--from \(from): \(name) has only \(lines.count) lines") }

    let started = Date()
    var done = 0
    if from > 1, let app = frontAppAfter(steps.filter { $0.line < from }.map(\.tokens)) { try dispatch(["activate", app]) }
    for (line, tokens) in steps where line >= from {
        stepLine = line
        defer { stepLine = nil }
        do {
            try dispatch(tokens)
            done += 1
            try rest(settle)
        } catch {
            let stopped = error is Stopped
            throw StepError(line: line, stopped: stopped, description: "\(name):\(line): \(error)"
                + "\n\(done) steps are done; line \(line) may be half done. To go on from there: --from \(line)")
        }
    }
    let seconds = Date().timeIntervalSince(started)
    say(String(format: "run %d steps in %.1f s", done, seconds), ["steps": done, "seconds": (seconds * 10).rounded() / 10])
}
