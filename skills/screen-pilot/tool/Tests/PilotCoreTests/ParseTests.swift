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

    func testLookupStopsAtExactAndSkipsUnneededAttributes() {
        var search = ElementSearch<Int>("AXButton:Save")
        var reads = 0
        func read() -> String { reads += 1; return "Save" }
        XCTAssertTrue(search.visit(1, id: "0", role: "AXLink", label: read()))
        XCTAssertTrue(search.visit(2, id: "1", role: "AXButton", label: "Save as"))
        XCTAssertFalse(search.visit(3, id: "2", role: "AXButton", label: read()))
        XCTAssertEqual(reads, 1)
        XCTAssertEqual(search.result, 3)
    }

    func testLookupOrderAndIndexes() {
        func hit(_ query: String) -> Int? {
            var search = ElementSearch<Int>(query)
            for (i, label) in ["Save as", "Save all", "SAVE", "Close", "close"].enumerated() {
                if !search.visit(i, id: "0.\(i)", role: "AXButton", label: label) { break }
            }
            return search.result
        }
        XCTAssertNil(hit("save#2"))
        XCTAssertEqual(hit("save #2"), 1)
        XCTAssertEqual(hit("save #last"), 1)
        XCTAssertEqual(hit("Close#2"), 4)
        XCTAssertEqual(hit("Close#last"), 4)
        XCTAssertEqual(hit("0.2"), 2)
        XCTAssertEqual(hit("AXButton:"), 0)
        XCTAssertNil(hit("Missing"))
        XCTAssertEqual(ElementQuery("test#2", indexed: false).match(id: "", role: "", label: "test#2"), .exact)
    }

    func testStepDataIsLiteral() throws {
        let input = "--allow-secure\nclick 10 20 # '\""
        XCTAssertEqual(try bindStep(["type-param", "2"], values: ["a", input]), ["type", "--", input])
        XCTAssertEqual(try bindStep(["type", "$1"], values: ["x"]), ["type", "$1"])
        for tokens in [["type-param"], ["type-param", "0"], ["type-param", "2"], ["type-param", "1", "2"]] {
            XCTAssertThrowsError(try bindStep(tokens, values: ["a"]))
        }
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

    func testAndroidNodes() {
        let xml = """
        <?xml version='1.0'?><hierarchy rotation="0"><node index="0" text="" resource-id="android:id/content" class="android.widget.FrameLayout" content-desc="" bounds="[0,0][1080,2400]"><node index="1" text="Network &amp; internet" resource-id="android:id/title" class="android.widget.TextView" content-desc="" bounds="[189,759][625,830]" /><node text="" resource-id="" class="android.view.View" content-desc="Home" bounds="[0,63][1080,2337]" /><node text="x" class="a.B" bounds="bad" /></node></hierarchy>
        """
        let nodes = androidNodes(xml)
        XCTAssertEqual(nodes.count, 3)
        XCTAssertEqual(nodes[0], Node(kind: "FrameLayout", label: "android:id/content", rect: CGRect(x: 0, y: 0, width: 1080, height: 2400)))
        XCTAssertEqual(nodes[1], Node(kind: "TextView", label: "Network & internet", rect: CGRect(x: 189, y: 759, width: 436, height: 71)))
        XCTAssertEqual(nodes[2].label, "Home")
    }
}
