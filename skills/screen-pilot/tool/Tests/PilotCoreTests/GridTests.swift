import XCTest
@testable import PilotCore

final class GridTests: XCTestCase {
    let area = CGRect(x: 100, y: 25, width: 1200, height: 800)

    func testFinalReadbackRejectsTheRexPreviewGap() throws {
        let screen = CGRect(x: 0, y: 35, width: 1710, height: 980)
        let cells = try gridFrames("halves", in: screen)
        XCTAssertNil(gridMismatch(cells, cells))
        var actual = cells
        actual[0].size.width = 800
        XCTAssertEqual(gridMismatch(actual, cells), 0)
        actual = cells
        actual[1].origin.x -= 20
        XCTAssertEqual(gridMismatch(actual, cells), 1)
    }

    func testEveryPresetTilesTheAreaWithNoGaps() throws {
        for (name, count) in gridPresets {
            let cells = try gridFrames(name, in: area)
            XCTAssertEqual(cells.count, count, name)
            XCTAssertEqual(cells.reduce(0) { $0 + $1.width * $1.height }, area.width * area.height, name)
            for c in cells { XCTAssertTrue(area.contains(c), name) }
        }
    }

    func testCellsStandOnWholePoints() throws {
        let odd = CGRect(x: -1861, y: 31, width: 1861, height: 1049)
        let halves = try gridFrames("halves", in: odd)
        XCTAssertEqual(halves[0].maxX, halves[1].minX)
        XCTAssertEqual(halves[1].maxX, odd.maxX)
        let quad = try gridFrames("quad", in: odd)
        for v in quad.flatMap({ [$0.minX, $0.minY, $0.width, $0.height] }) { XCTAssertEqual(v, v.rounded()) }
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

final class FitTests: XCTestCase {
    let area = CGRect(x: 0, y: 35, width: 1710, height: 990)
    let small = CGSize(width: 300, height: 200)
    let tall = CGSize(width: 400, height: 532)   // like Font Book

    func testFitsChecksEveryCell() throws {
        let quad = try gridFrames("quad", in: area)
        XCTAssertTrue(fits([small, small, small, small], quad))
        XCTAssertFalse(fits([small, small, small, tall], quad))
        XCTAssertFalse(fits([small], quad))
    }

    func testSuggestionsPutTheTallAppInABigCellAndKeepIt() {
        let got = gridSuggestions(except: "quad", mins: [small, small, small, tall], mustKeep: [3], in: area)
        let byName = Dictionary(uniqueKeysWithValues: got)
        XCTAssertEqual(byName["main-side"], [3, 0, 1])
        XCTAssertEqual(byName["thirds"], [0, 1, 3])
        XCTAssertEqual(byName["halves"], [0, 3])
        XCTAssertNil(byName["stack"])   // 495 tall cells only
        XCTAssertNil(byName["quad"])
    }

    func testNoSuggestionWhenTheAppFitsNowhere() {
        let huge = CGSize(width: 2000, height: 2000)
        XCTAssertTrue(gridSuggestions(except: "quad", mins: [small, huge], mustKeep: [1], in: area).isEmpty)
    }
}
