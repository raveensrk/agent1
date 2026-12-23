import CoreGraphics
import XCTest
@testable import PilotCore

final class WatchTests: XCTestCase {
    func testEscTwiceNeedsTwoCloseTogether() {
        var esc = EscTwice()
        XCTAssertFalse(esc.key(isEsc: true, at: 1))
        XCTAssertTrue(esc.key(isEsc: true, at: 1.5))
        XCTAssertFalse(esc.key(isEsc: true, at: 1.6))   // a third starts anew
        XCTAssertFalse(esc.key(isEsc: true, at: 3))     // too late
        XCTAssertFalse(esc.key(isEsc: false, at: 3.1))  // another key between
        XCTAssertFalse(esc.key(isEsc: true, at: 3.2))
    }

    func testGlideEndsExactly() {
        let way = Glide(from: CGPoint(x: 10, y: 20), to: CGPoint(x: 333.3, y: -7))
        XCTAssertEqual(way.point(0), way.from)
        XCTAssertEqual(way.point(1), way.to)
        XCTAssertEqual(way.point(7), way.to)
    }

    func testPaceGoesQuickAfterTwentySteps() {
        XCTAssertFalse(Pace(step: 20).quick)
        XCTAssertTrue(Pace(step: 21).quick)
        XCTAssertEqual(Pace(step: 1).glide(0), 0)
        XCTAssertLessThanOrEqual(Pace(step: 1).glide(5000), 0.5)
        XCTAssertLessThanOrEqual(Pace(step: 21).glide(5000), 0.2)
        XCTAssertEqual(Pace(step: 1).letter(of: 5), 35)
        XCTAssertEqual(Pace(step: 1).letter(of: 5000), 8)
        XCTAssertGreaterThan(Pace(step: 1).letter(of: 0), 0)
    }

    func testFrontAppAfter() {
        XCTAssertNil(frontAppAfter([["click", "1", "2"]]))
        XCTAssertEqual(frontAppAfter([["place", "Notes"], ["key", "a"]]), "Notes")
        XCTAssertEqual(frontAppAfter([["place", "Notes"], ["menu", "TextEdit", "File>New"]]), "TextEdit")
        XCTAssertEqual(frontAppAfter([["grid", "halves", "Notes", "Finder", "--screen", "left"]]), "Finder")
        XCTAssertEqual(frontAppAfter([["act", "--el", "OK", "--app", "Mail"]]), "Mail")
    }

    func testChordShown() throws {
        XCTAssertEqual(try parseChord("cmd+shift+s").shown, "⇧ ⌘ S")
        XCTAssertEqual(try parseChord("return").shown, "↩")
    }
}
