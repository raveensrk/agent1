// Reading and pressing what an app shows, through the macOS accessibility
// API: windows, menus and the elements inside a window.
import AppKit
import ApplicationServices
import Foundation
import PilotCore

func runningApp(_ name: String) throws -> NSRunningApplication {
    let apps = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular }
    let want = name.lowercased()
    let found = apps.first(where: { $0.localizedName?.lowercased() == want })
        ?? apps.first(where: { $0.bundleIdentifier?.lowercased() == want })
        ?? apps.first(where: { $0.localizedName?.lowercased().contains(want) ?? false })
    guard let found else { throw PilotError("the app '\(name)' is not running") }
    return found
}

func axApp(_ name: String) throws -> AXUIElement {
    guard AXIsProcessTrusted() else {
        throw PilotError("no Accessibility permission; allow your terminal app in System Settings > Privacy & Security > Accessibility")
    }
    let element = AXUIElementCreateApplication(try runningApp(name).processIdentifier)
    AXUIElementSetMessagingTimeout(element, 2)
    return element
}

func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
    var value: CFTypeRef?
    return AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success ? value : nil
}

func text(_ element: AXUIElement, _ name: String) -> String? {
    guard let value = attribute(element, name) as? String, !value.isEmpty else { return nil }
    return value
}

func children(_ element: AXUIElement) -> [AXUIElement] {
    attribute(element, kAXChildrenAttribute) as? [AXUIElement] ?? []
}

func role(_ element: AXUIElement) -> String { text(element, kAXRoleAttribute) ?? "?" }

/// What a person would call the element: its title, else its description,
/// else its value, else its identifier.
func label(_ element: AXUIElement) -> String {
    for name in [kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute, kAXIdentifierAttribute] {
        if let found = text(element, name) { return found }
    }
    return ""
}

func frame(_ element: AXUIElement) -> CGRect? {
    guard let position = attribute(element, kAXPositionAttribute), let size = attribute(element, kAXSizeAttribute),
          CFGetTypeID(position) == AXValueGetTypeID(), CFGetTypeID(size) == AXValueGetTypeID() else { return nil }
    var point = CGPoint.zero
    var extent = CGSize.zero
    AXValueGetValue(position as! AXValue, .cgPoint, &point)
    AXValueGetValue(size as! AXValue, .cgSize, &extent)
    return CGRect(origin: point, size: extent)
}

func frontWindow(_ app: AXUIElement, _ name: String) throws -> AXUIElement {
    if let focused = attribute(app, kAXFocusedWindowAttribute), CFGetTypeID(focused) == AXUIElementGetTypeID() {
        return focused as! AXUIElement
    }
    if let first = (attribute(app, kAXWindowsAttribute) as? [AXUIElement])?.first { return first }
    throw PilotError("the app '\(name)' has no window")
}

struct Found {
    let id: String
    let element: AXUIElement
}

/// Walks the tree under `root`, parents before children. `visit` returns
/// false to stop the walk.
func walk(_ root: AXUIElement, maxDepth: Int, _ visit: (Found, Int) -> Bool) {
    var budget = 5000
    func step(_ element: AXUIElement, _ id: String, _ depth: Int) -> Bool {
        budget -= 1
        if budget < 0 || !visit(Found(id: id, element: element), depth) { return false }
        if depth >= maxDepth { return true }
        for (n, child) in children(element).enumerated() {
            if !step(child, id.isEmpty ? String(n) : "\(id).\(n)", depth + 1) { return false }
        }
        return true
    }
    _ = step(root, "", 0)
}

func describe(_ found: Found) -> String {
    let where_ = frame(found.element).map(show) ?? "no frame"
    return "\(found.id.isEmpty ? "." : found.id) \(role(found.element)) \"\(label(found.element))\" \(where_)"
}

/// A query is an id from `pilot tree` ("0.3.1"), or text to look for in the
/// label, with an optional role in front ("AXButton:Share"). `exact` wants
/// the whole label; otherwise the text may be anywhere in it.
func matches(_ found: Found, _ query: String, exact: Bool = false) -> Bool {
    if !query.isEmpty, query.allSatisfy({ $0.isNumber || $0 == "." }) { return found.id == query }
    var want = query.lowercased()
    if let colon = query.firstIndex(of: ":"), query.hasPrefix("AX") {
        if role(found.element) != String(query[..<colon]) { return false }
        want = String(query[query.index(after: colon)...]).lowercased()
        if want.isEmpty { return true }
    }
    let have = label(found.element).lowercased()
    return exact ? have == want : have.contains(want)
}

/// The elements a query names, best first: labels that are the text, then
/// labels that hold it. A query may end in #2 (the second) or #last (the
/// newest, since apps list new items last).
func findAll(_ query: String, in root: AXUIElement) -> [Found] {
    var whole: [Found] = []
    var part: [Found] = []
    walk(root, maxDepth: 40) { found, _ in
        if matches(found, query, exact: true) { whole.append(found) } else if matches(found, query) { part.append(found) }
        return true
    }
    return whole.isEmpty ? part : whole
}

func find(_ query: String, in root: AXUIElement) -> Found? {
    var base = query
    var pick = 1
    if let hash = query.lastIndex(of: "#") {
        let tail = String(query[query.index(after: hash)...])
        if tail == "last" || Int(tail) != nil {
            base = String(query[..<hash])
            pick = tail == "last" ? 0 : max(1, Int(tail)!)
        }
    }
    let hits = findAll(base, in: root)
    return pick == 0 ? hits.last : (hits.count >= pick ? hits[pick - 1] : nil)
}

func menuTitles(_ items: [AXUIElement]) -> String {
    items.compactMap { text($0, kAXTitleAttribute) }.joined(separator: ", ")
}

/// The children of a menu bar, a menu bar item or a menu item, as the
/// items a person sees: the AXMenu in between is skipped.
func menuChildren(_ element: AXUIElement) -> [AXUIElement] {
    let kids = children(element)
    if kids.count == 1, role(kids[0]) == "AXMenu" { return children(kids[0]) }
    return kids
}

func menuItem(_ app: AXUIElement, _ path: [String]) throws -> AXUIElement {
    guard let bar = attribute(app, kAXMenuBarAttribute), CFGetTypeID(bar) == AXUIElementGetTypeID() else {
        throw PilotError("the app has no menu bar")
    }
    var current = bar as! AXUIElement
    for (n, name) in path.enumerated() {
        let items = menuChildren(current)
        let next = items.first(where: { text($0, kAXTitleAttribute) == name })
            ?? items.first(where: { text($0, kAXTitleAttribute)?.lowercased() == name.lowercased() })
        guard let next else {
            let upTo = path[...n].joined(separator: ">")
            throw PilotError("no menu item '\(upTo)'; that menu has: \(menuTitles(items))")
        }
        current = next
    }
    return current
}

/// True when the keyboard focus is in a password field.
func focusIsSecure() -> Bool {
    let system = AXUIElementCreateSystemWide()
    guard let focused = attribute(system, kAXFocusedUIElementAttribute), CFGetTypeID(focused) == AXUIElementGetTypeID() else { return false }
    let element = focused as! AXUIElement
    return role(element) == "AXSecureTextField" || text(element, kAXSubroleAttribute) == "AXSecureTextField"
}

func setFrame(_ window: AXUIElement, _ rect: CGRect) {
    var origin = rect.origin
    var size = rect.size
    guard let position = AXValueCreate(.cgPoint, &origin), let extent = AXValueCreate(.cgSize, &size) else { return }
    // Position, size, position: a window too big for its old display
    // refuses the size until it has moved.
    AXUIElementSetAttributeValue(window, kAXPositionAttribute as CFString, position)
    AXUIElementSetAttributeValue(window, kAXSizeAttribute as CFString, extent)
    AXUIElementSetAttributeValue(window, kAXPositionAttribute as CFString, position)
}
