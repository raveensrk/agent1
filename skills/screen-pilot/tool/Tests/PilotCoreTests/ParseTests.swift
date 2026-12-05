import XCTest
@testable import PilotCore

final class ParseTests: XCTestCase {
    func testSplitLineQuotesAndComments() throws {
        XCTAssertEqual(try splitLine("menu Freeform \"Insert>Shape>Triangle\""), ["menu", "Freeform", "Insert>Shape>Triangle"])
        XCTAssertEqual(try splitLine("click 10 -20   # the roof"), ["click", "10", "-20"])
        XCTAssertEqual(try splitLine("type '' x"), ["type", "", "x"])
        XCTAssertEqual(try splitLine("   # only a comment"), [])
        XCTAssertEqual(try splitLine("type 'a # b'"), ["type", "a # b"])
        XCTAssertThrowsError(try splitLine("type \"open"))
    }

    func testChord() throws {
        XCTAssertEqual(try parseChord("cmd+shift+z"), Chord(key: "z", mods: ["cmd", "shift"]))
        XCTAssertEqual(try parseChord("Esc"), Chord(key: "esc", mods: []))
        XCTAssertEqual(try parseChord("alt+a"), Chord(key: "a", mods: ["option"]))
        XCTAssertThrowsError(try parseChord("cmd+"))
        XCTAssertThrowsError(try parseChord("hyper+a"))
        XCTAssertThrowsError(try parseChord("cmd+bogus"))
    }

    func testMods() throws {
        XCTAssertEqual(try parseMods("shift,opt"), ["shift", "option"])
        XCTAssertEqual(try parseMods(""), [])
        XCTAssertThrowsError(try parseMods("meta"))
    }

    func testMenuPath() throws {
        XCTAssertEqual(try parseMenuPath("Insert > Shape>Triangle"), ["Insert", "Shape", "Triangle"])
        XCTAssertThrowsError(try parseMenuPath("Insert>>Triangle"))
        XCTAssertThrowsError(try parseMenuPath(""))
    }

    func testHexAndDistance() throws {
        XCTAssertEqual(try parseHex("#ff8800"), RGB(r: 255, g: 136, b: 0))
        XCTAssertEqual(try parseHex("0000FF").hex, "0000ff")
        XCTAssertEqual(RGB(r: 10, g: 20, b: 30).distance(RGB(r: 12, g: 5, b: 30)), 15)
        XCTAssertThrowsError(try parseHex("red"))
        XCTAssertThrowsError(try parseHex("fff"))
    }

    func testNumbers() throws {
        XCTAssertEqual(try parseNumbers("-1920, 0,300,400", count: 4, name: "--rect"), [-1920, 0, 300, 400])
        XCTAssertThrowsError(try parseNumbers("1,2,3", count: 4, name: "--rect"))
        XCTAssertThrowsError(try parseNumbers("1,2,x,4", count: 4, name: "--rect"))
    }

    func testMapDevicePoint() {
        // A 402x874 phone drawn at half size with its corner at 100,50.
        let (x, y) = mapDevicePoint(x: 201, y: 437, deviceWidth: 402, deviceHeight: 874,
                                    shownX: 100, shownY: 50, shownWidth: 201, shownHeight: 437)
        XCTAssertEqual(x, 200.5)
        XCTAssertEqual(y, 268.5)
    }
}
