import XCTest
@testable import PilotCore

final class GridTests: XCTestCase {
    let area = CGRect(x: 100, y: 25, width: 1200, height: 800)

    func testEveryPresetTilesTheAreaWithNoGaps() throws {
        for (name, count) in gridPresets {
            let cells = try gridFrames(name, in: area)
            XCTAssertEqual(cells.count, count, name)
            XCTAssertEqual(cells.reduce(0) { $0 + $1.width * $1.height }, area.width * area.height, name)
            for c in cells { XCTAssertTrue(area.contains(c), name) }
        }
    }

    func testCellOrder() throws {
        XCTAssertEqual(try gridFrames("thirds", in: area)[1], CGRect(x: 500, y: 25, width: 400, height: 800))
        XCTAssertEqual(try gridFrames("quad", in: area)[3], CGRect(x: 700, y: 425, width: 600, height: 400))
        XCTAssertEqual(try gridFrames("main-side", in: area)[2], CGRect(x: 700, y: 425, width: 600, height: 400))
        XCTAssertEqual(try gridFrames("stack", in: area)[1], CGRect(x: 100, y: 425, width: 1200, height: 400))
    }

    func testUnknownPresetNamesTheChoices() {
        XCTAssertThrowsError(try gridFrames("bogus", in: area)) {
            XCTAssertTrue("\($0)".contains("halves"))
        }
    }
}
