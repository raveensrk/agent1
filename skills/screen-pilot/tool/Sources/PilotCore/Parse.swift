// The parts of pilot that need no screen: parsing and arithmetic.
// Everything here is covered by Tests/PilotCoreTests.
import CoreGraphics
import Foundation

public struct PilotError: Error, CustomStringConvertible {
    public let description: String
    public init(_ text: String) { description = text }
}

/// Split one steps-file line the way a shell would: blanks separate, single
/// or double quotes group, a `#` at the start of a word begins a comment.
public func splitLine(_ line: String) throws -> [String] {
    var out: [String] = []
    var cur = ""
    var quote: Character?
    var quoted = false
    for ch in line {
        if let q = quote {
            if ch == q { quote = nil } else { cur.append(ch) }
        } else if ch == "\"" || ch == "'" {
            quote = ch
            quoted = true
        } else if ch == " " || ch == "\t" {
            if quoted || !cur.isEmpty { out.append(cur) }
            cur = ""
            quoted = false
        } else if ch == "#" && cur.isEmpty && !quoted {
            break
        } else {
            cur.append(ch)
        }
    }
    if quote != nil { throw PilotError("unclosed quote") }
    if quoted || !cur.isEmpty { out.append(cur) }
    return out
}

public let modifierNames: [String: String] = [
    "cmd": "cmd", "command": "cmd", "shift": "shift",
    "opt": "option", "option": "option", "alt": "option",
    "ctrl": "control", "control": "control",
]

/// "shift,option" or "shift+option" -> ["option", "shift"].
public func parseMods(_ text: String) throws -> Set<String> {
    var mods = Set<String>()
    for part in text.lowercased().split(whereSeparator: { $0 == "," || $0 == "+" }) {
        guard let mod = modifierNames[String(part)] else {
            throw PilotError("unknown modifier '\(part)', use cmd, shift, option or control")
        }
        mods.insert(mod)
    }
    return mods
}

public struct Chord: Equatable {
    public var key: String
    public var mods: Set<String>
    public init(key: String, mods: Set<String>) {
        self.key = key
        self.mods = mods
    }
    /// The way a Mac menu writes it: ⇧⌘S.
    public var shown: String {
        let signs = [("control", "⌃"), ("option", "⌥"), ("shift", "⇧"), ("cmd", "⌘")].filter { mods.contains($0.0) }.map(\.1)
        let names = ["return": "↩", "enter": "↩", "tab": "⇥", "delete": "⌫", "backspace": "⌫", "forwarddelete": "⌦", "escape": "esc",
                     "left": "←", "right": "→", "up": "↑", "down": "↓", "pageup": "page up", "pagedown": "page down"]
        return (signs + [names[key] ?? (key.count == 1 ? key.uppercased() : key)]).joined(separator: " ")
    }
}

/// "cmd+shift+z" -> key z with cmd and shift. The key is the last part.
public func parseChord(_ text: String) throws -> Chord {
    let parts = text.lowercased().split(separator: "+", omittingEmptySubsequences: false).map(String.init)
    guard let key = parts.last, !key.isEmpty else { throw PilotError("no key in '\(text)'") }
    guard keyCodes[key] != nil else { throw PilotError("unknown key '\(key)'") }
    let mods = try parseMods(parts.dropLast().joined(separator: ","))
    return Chord(key: key, mods: mods)
}

/// Virtual key codes of a US keyboard.
public let keyCodes: [String: UInt16] = [
    "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9,
    "b": 11, "q": 12, "w": 13, "e": 14, "r": 15, "y": 16, "t": 17,
    "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23, "=": 24, "9": 25, "7": 26,
    "-": 27, "8": 28, "0": 29, "]": 30, "o": 31, "u": 32, "[": 33, "i": 34, "p": 35,
    "return": 36, "enter": 36, "l": 37, "j": 38, "'": 39, "k": 40, ";": 41, "\\": 42,
    ",": 43, "/": 44, "n": 45, "m": 46, ".": 47, "tab": 48, "space": 49, "`": 50,
    "delete": 51, "backspace": 51, "esc": 53, "escape": 53,
    "f1": 122, "f2": 120, "f3": 99, "f4": 118, "f5": 96, "f6": 97, "f7": 98, "f8": 100,
    "f9": 101, "f10": 109, "f11": 103, "f12": 111,
    "home": 115, "pageup": 116, "forwarddelete": 117, "end": 119, "pagedown": 121,
    "left": 123, "right": 124, "down": 125, "up": 126,
]

public let modifierKeyCodes: [String: UInt16] = ["cmd": 55, "shift": 56, "option": 58, "control": 59]

/// "Insert > Shape > Triangle" -> ["Insert", "Shape", "Triangle"].
public func parseMenuPath(_ text: String) throws -> [String] {
    let parts = text.split(separator: ">", omittingEmptySubsequences: false)
        .map { $0.trimmingCharacters(in: .whitespaces) }
    if parts.isEmpty || parts.contains(where: { $0.isEmpty }) {
        throw PilotError("bad menu path '\(text)', write it as 'Insert>Shape>Triangle'")
    }
    return parts
}

public struct RGB: Equatable {
    public var r: Int, g: Int, b: Int
    public init(r: Int, g: Int, b: Int) {
        self.r = r
        self.g = g
        self.b = b
    }
    public var hex: String { String(format: "%02x%02x%02x", r, g, b) }
    /// The largest difference in any one channel, 0 to 255.
    public func distance(_ other: RGB) -> Int {
        max(abs(r - other.r), abs(g - other.g), abs(b - other.b))
    }
}

/// "ff8800" or "#ff8800" -> RGB.
public func parseHex(_ text: String) throws -> RGB {
    let digits = text.hasPrefix("#") ? String(text.dropFirst()) : text
    guard digits.count == 6, let value = Int(digits, radix: 16) else {
        throw PilotError("bad colour '\(text)', write it as 6 hex digits like ff8800")
    }
    return RGB(r: value >> 16, g: (value >> 8) & 0xff, b: value & 0xff)
}

/// "10,20,300,400" -> [10, 20, 300, 400]; the count must match.
public func parseNumbers(_ text: String, count: Int, name: String) throws -> [Double] {
    let parts = text.split(separator: ",").map { Double($0.trimmingCharacters(in: .whitespaces)) }
    guard parts.count == count, !parts.contains(nil) else {
        throw PilotError("\(name) wants \(count) numbers separated by commas, got '\(text)'")
    }
    return parts.map { $0! }
}

/// A point on a device screen (device points) -> the Mac screen point that
/// shows it, when the device screen is drawn in `shown` (Mac screen points).
public func mapDevicePoint(x: Double, y: Double, deviceWidth: Double, deviceHeight: Double,
                           shownX: Double, shownY: Double, shownWidth: Double, shownHeight: Double) -> (Double, Double) {
    (shownX + x * shownWidth / deviceWidth, shownY + y * shownHeight / deviceHeight)
}

public struct ElementQuery {
    public enum Match { case none, partial, exact }
    private let path: String?
    private let requiredRole: String?
    private let needle: String
    let pick: Int

    public init(_ query: String, indexed: Bool = true) {
        var base = query
        var index = 1
        if indexed, let hash = query.lastIndex(of: "#") {
            let suffix = query[query.index(after: hash)...]
            if suffix == "last" || Int(suffix) != nil {
                index = Int(suffix).map { max(1, $0) } ?? 0
                base = String(query[..<hash])
            }
        }
        pick = index
        path = !base.isEmpty && base.allSatisfy { $0.isNumber || $0 == "." } ? base : nil
        if base.hasPrefix("AX"), let colon = base.firstIndex(of: ":") {
            requiredRole = String(base[..<colon])
            needle = base[base.index(after: colon)...].lowercased()
        } else {
            requiredRole = nil
            needle = base.lowercased()
        }
    }

    public func match(id: String, role: @autoclosure () -> String,
                      label: @autoclosure () -> String) -> Match {
        if let path { return path == id ? .exact : .none }
        if let requiredRole {
            guard role() == requiredRole else { return .none }
            if needle.isEmpty { return .exact }
        }
        let value = label().lowercased()
        if value == needle { return .exact }
        return value.contains(needle) ? .partial : .none
    }
}

/// Stop only when the requested exact hit is known. A later exact match
/// always outranks a substring, even when there are too few exact hits.
public struct ElementSearch<Item> {
    private let query: ElementQuery
    private var exact = 0
    private var partial = 0
    public private(set) var result: Item?

    public init(_ text: String) { query = ElementQuery(text) }

    public mutating func visit(_ item: Item, id: String, role: @autoclosure () -> String,
                               label: @autoclosure () -> String) -> Bool {
        switch query.match(id: id, role: role(), label: label()) {
        case .none: break
        case .partial:
            partial += 1
            if exact == 0 && (query.pick == 0 || partial == query.pick) { result = item }
        case .exact:
            exact += 1
            result = query.pick == 0 || exact == query.pick ? item : nil
            if exact == query.pick { return false }
        }
        return true
    }
}

/// Only substitute text after tokenization. Parameters cannot inject steps or flags.
public func bindStep(_ tokens: [String], values: [String]) throws -> [String] {
    guard tokens.first == "type-param" else { return tokens }
    guard tokens.count == 2, let n = Int(tokens[1]), n > 0, n <= values.count else {
        throw PilotError("type-param needs a supplied parameter number starting at 1")
    }
    return ["type", "--", values[n - 1]]
}

/// One thing on an Android screen, from `uiautomator dump`.
public struct Node: Equatable {
    public let kind: String      // the class, without its package
    public let label: String     // its text, else its description, else its id
    public let rect: CGRect      // device pixels
    public init(kind: String, label: String, rect: CGRect) {
        self.kind = kind
        self.label = label
        self.rect = rect
    }
}

func unescapeXML(_ text: String) -> String {
    var out = text
    for (entity, char) in [("&lt;", "<"), ("&gt;", ">"), ("&quot;", "\""), ("&apos;", "'"), ("&#10;", " "), ("&amp;", "&")] {
        out = out.replacingOccurrences(of: entity, with: char)
    }
    return out
}

/// The nodes of a `uiautomator dump`, in the order the file lists them.
public func androidNodes(_ xml: String) -> [Node] {
    func value(_ name: String, in tag: Substring) -> String {
        guard let start = tag.range(of: " \(name)=\"") else { return "" }
        let rest = tag[start.upperBound...]
        return unescapeXML(String(rest[..<(rest.firstIndex(of: "\"") ?? rest.endIndex)]))
    }
    var nodes: [Node] = []
    for tag in xml.split(separator: "<") where tag.hasPrefix("node ") {
        let numbers = value("bounds", in: tag).split(whereSeparator: { "[],".contains($0) }).compactMap { Double($0) }
        guard numbers.count == 4 else { continue }
        let label = [value("text", in: tag), value("content-desc", in: tag), value("resource-id", in: tag)].first(where: { !$0.isEmpty }) ?? ""
        let kind = value("class", in: tag).split(separator: ".").last.map(String.init) ?? "?"
        nodes.append(Node(kind: kind, label: label,
                          rect: CGRect(x: numbers[0], y: numbers[1], width: numbers[2] - numbers[0], height: numbers[3] - numbers[1])))
    }
    return nodes
}

/// Named window grids: each preset splits a display's usable area into equal
/// cells, no gaps, filled in order. `main-side` is a big left half and the
/// right half split top and bottom.
public let gridPresets: [String: Int] = ["halves": 2, "stack": 2, "thirds": 3, "quad": 4, "main-side": 3]

public func gridFrames(_ preset: String, in area: CGRect) throws -> [CGRect] {
    // Whole points: a window cannot stand on half a point. Shared edges round
    // alike, so no gap opens.
    try gridCells(preset, in: area).map { cell in
        let x = cell.minX.rounded(), y = cell.minY.rounded()
        return CGRect(x: x, y: y, width: cell.maxX.rounded() - x, height: cell.maxY.rounded() - y)
    }
}

private func gridCells(_ preset: String, in area: CGRect) throws -> [CGRect] {
    let x = area.minX, y = area.minY, w = area.width, h = area.height
    switch preset {
    case "halves":
        return [CGRect(x: x, y: y, width: w / 2, height: h),
                CGRect(x: x + w / 2, y: y, width: w / 2, height: h)]
    case "stack":
        return [CGRect(x: x, y: y, width: w, height: h / 2),
                CGRect(x: x, y: y + h / 2, width: w, height: h / 2)]
    case "thirds":
        return (0..<3).map { CGRect(x: x + w * CGFloat($0) / 3, y: y, width: w / 3, height: h) }
    case "quad":
        return [CGRect(x: x, y: y, width: w / 2, height: h / 2),
                CGRect(x: x + w / 2, y: y, width: w / 2, height: h / 2),
                CGRect(x: x, y: y + h / 2, width: w / 2, height: h / 2),
                CGRect(x: x + w / 2, y: y + h / 2, width: w / 2, height: h / 2)]
    case "main-side":
        return [CGRect(x: x, y: y, width: w / 2, height: h),
                CGRect(x: x + w / 2, y: y, width: w / 2, height: h / 2),
                CGRect(x: x + w / 2, y: y + h / 2, width: w / 2, height: h / 2)]
    default:
        let names = gridPresets.keys.sorted().joined(separator: ", ")
        throw PilotError("no grid preset '\(preset)'; use one of: \(names)")
    }
}

/// Does each app's minimum size fit the cell it is given, in order?
/// Return the first window that did not settle in its assigned cell.
public func gridMismatch(_ actual: [CGRect], _ cells: [CGRect]) -> Int? {
    guard actual.count == cells.count else { return min(actual.count, cells.count) }
    for (index, frames) in zip(actual, cells).enumerated() {
        let (got, want) = frames
        let offsets = [got.minX - want.minX, got.maxX - want.maxX,
                       got.minY - want.minY, got.maxY - want.maxY]
        if offsets.contains(where: { abs($0) > 1 }) { return index }
    }
    // A point of rounding is harmless at the Dock, not at a shared seam.
    for i in cells.indices {
        for j in cells.indices where i != j {
            let a = cells[i], b = cells[j]
            if a.maxX == b.minX, min(a.maxY, b.maxY) > max(a.minY, b.minY),
               actual[i].maxX != actual[j].minX { return j }
            if a.maxY == b.minY, min(a.maxX, b.maxX) > max(a.minX, b.minX),
               actual[i].maxY != actual[j].minY { return j }
        }
    }
    return nil
}

public func fits(_ mins: [CGSize], _ cells: [CGRect]) -> Bool {
    mins.count == cells.count && zip(mins, cells).allSatisfy { $0.width <= $1.width + 0.5 && $0.height <= $1.height + 0.5 }
}

func permutations(_ items: [Int]) -> [[Int]] {
    if items.count <= 1 { return [items] }
    return items.indices.flatMap { i -> [[Int]] in
        var rest = items
        let head = rest.remove(at: i)
        return permutations(rest).map { [head] + $0 }
    }
}

func combinations(_ n: Int, _ k: Int) -> [[Int]] {
    if k == 0 { return [[]] }
    if n < k { return [] }
    return combinations(n - 1, k - 1).map { $0 + [n - 1] } + combinations(n - 1, k)
}

/// Other presets where every app fits: for each preset, the first set of
/// apps (dropping only apps that fit, never one in `mustKeep`) and the first
/// order, closest to the given order, whose minimum sizes fit the cells.
/// Returns (preset, app indexes in cell order), in preset name order.
public func gridSuggestions(except preset: String, mins: [CGSize], mustKeep: Set<Int>, in area: CGRect) -> [(String, [Int])] {
    var out: [(String, [Int])] = []
    for name in gridPresets.keys.sorted() where name != preset {
        guard let cells = try? gridFrames(name, in: area), cells.count <= mins.count else { continue }
        let sets = combinations(mins.count, cells.count).map { $0.sorted() }
            .filter { mustKeep.isSubset(of: $0) }
            .sorted { $0.lexicographicallyPrecedes($1) }
        search: for set in sets {
            for order in permutations(set) where fits(order.map { mins[$0] }, cells) {
                out.append((name, order))
                break search
            }
        }
    }
    return out
}

/// The app that is in front after these steps, as far as the steps say.
public func frontAppAfter(_ steps: [[String]]) -> String? {
    for tokens in steps.reversed() {
        switch tokens.first {
        case "place", "activate", "menu": return tokens.dropFirst().first { !$0.hasPrefix("--") }
        case "grid":
            let end = tokens.firstIndex(of: "--screen") ?? tokens.count
            if end > 2 { return tokens[end - 1] }
        case "ios": return "Simulator"
        case "set", "act":
            if let at = tokens.firstIndex(of: "--app"), at + 1 < tokens.count { return tokens[at + 1] }
        default: break
        }
    }
    return nil
}
