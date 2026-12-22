import XCTest
@testable import PilotCore

final class SpaceTests: XCTestCase {
    func testLineCountsAnAppsWindowsAndKeepsFrontFirst() {
        let space = Space(display: 1, fullScreen: false, now: true, apps: ["Notes", "Maps", "Notes"])
        XCTAssertEqual(space.line, "display 1: desktop (now): Notes x2, Maps")
    }

    func testLineOfAnEmptyHiddenDesktop() {
        XCTAssertEqual(Space(display: 2, fullScreen: false, now: false, apps: []).line, "display 2: desktop: no windows")
    }

    func testLineOfASharedFullScreen() {
        XCTAssertEqual(Space(display: nil, fullScreen: true, now: false, apps: ["Maps"]).line, "all displays: full screen: Maps")
    }
}
