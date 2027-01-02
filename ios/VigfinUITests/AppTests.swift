import XCTest

/// Runs the app against a real Jellyfin with made-up movies (see scripts/), on the address in the scheme's environment.
final class AppTests: XCTestCase {
    private let server = "http://127.0.0.1:8097"
    private let app = XCUIApplication()

    override func setUp() { continueAfterFailure = false }
    override func tearDown() { if testRun?.failureCount ?? 0 > 0 { shot("failed") } }

    /// Below on an iPhone, on top on an iPad.
    private func tab(_ name: String) -> XCUIElement {
        UIDevice.current.userInterfaceIdiom == .pad ? app.buttons[name].firstMatch : app.tabBars.buttons[name]
    }

    private func launch(reset: Bool = false, server: String? = nil, theme: String? = nil) {
        app.launchEnvironment = ["VIGFIN_TEST_SERVER": server ?? self.server]
        if reset { app.launchEnvironment["VIGFIN_TEST_RESET"] = "1" }
        if let theme { app.launchEnvironment["VIGFIN_TEST_THEME"] = theme }
        app.launch()
    }

    private func signIn() {
        launch(reset: true)
        XCTAssert(app.staticTexts["Server found"].waitForExistence(timeout: 30))
        let user = app.textFields["User"]
        user.tap()
        user.typeText("ann\n") // return goes on to the password
        let password = app.secureTextFields["Password"]
        let focused = expectation(for: NSPredicate(format: "hasKeyboardFocus == true"), evaluatedWith: password)
        wait(for: [focused], timeout: 10)
        password.typeText("pw\n")
        // iOS offers to save the password, sometimes a while later, and that covers the app
        let ask = NSPredicate(format: "label == 'Not Now'")
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for _ in 0..<8 {
            if let no = [app, springboard].map({ $0.buttons.matching(ask).firstMatch }).first(where: \.exists) {
                no.tap()
                break
            }
            Thread.sleep(forTimeInterval: 1)
        }
        if !tab("Movies").waitForExistence(timeout: 30) {
            XCTFail("No tabs after signing in: \(app.debugDescription)")
        }
    }

    private func shot(_ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }

    private func open(movie: String) {
        tab("Movies").tap()
        let card = app.buttons[movie].firstMatch
        if !card.waitForExistence(timeout: 20) { XCTFail("No \(movie) in Movies: \(app.debugDescription)") }
        card.tap()
        XCTAssert(app.buttons.matching(NSPredicate(format: "label == 'Play' OR label BEGINSWITH 'Resume at'")).firstMatch.waitForExistence(timeout: 20))
    }

    /// Another test may have left it halfway.
    private func playFromStart() {
        let again = app.buttons["Play from start"].firstMatch
        (again.exists ? again : app.buttons["Play"].firstMatch).tap()
    }

    private func seconds() -> Int {
        let bar = app.descendants(matching: .any)["seekbar"].firstMatch
        if !bar.exists { app.descendants(matching: .any)["player-left"].firstMatch.tap() }
        guard bar.waitForExistence(timeout: 5), let v = bar.value as? String else { return -1 }
        return v.split(separator: ":").reduce(0) { $0 * 60 + (Int($1) ?? 0) }
    }

    /// Waits until the video really runs past a moment.
    private func plays(past s: Int, timeout: TimeInterval = 60) {
        let end = Date.now.addingTimeInterval(timeout)
        while Date.now < end {
            if seconds() > s { return }
            if app.staticTexts["This didn't play"].exists {
                shot("failure")
                break
            }
            Thread.sleep(forTimeInterval: 0.5)
        }
        XCTFail("The video didn't get past \(s) s, it is at \(seconds())")
    }

    private func close() {
        let x = app.buttons["Close"].firstMatch
        if !x.exists { app.descendants(matching: .any)["player-left"].firstMatch.tap() }
        XCTAssert(x.waitForExistence(timeout: 10))
        x.tap()
    }

    func testBrowse() {
        signIn()
        XCTAssert(app.buttons["Ember Station"].firstMatch.waitForExistence(timeout: 20) || app.buttons["Northbound"].firstMatch.exists)
        Thread.sleep(forTimeInterval: 2)
        shot("1-home")
        let because = app.staticTexts["Because you watched Northbound"].firstMatch
        for _ in 0..<6 where !because.exists { app.swipeUp() }
        XCTAssert(because.exists)
        shot("1b-because")
        open(movie: "Ember Station")
        Thread.sleep(forTimeInterval: 1)
        shot("2-movie")
        tab("TV").tap()
        app.buttons["Glass Harbor"].firstMatch.tap()
        XCTAssert(app.staticTexts["Next up: S1:E1 Low Tide"].waitForExistence(timeout: 20))
        // below the edge of a small screen, where rows don't exist yet
        if !app.staticTexts["1. Low Tide"].waitForExistence(timeout: 3) { app.swipeUp() }
        XCTAssert(app.staticTexts["1. Low Tide"].waitForExistence(timeout: 10))
        Thread.sleep(forTimeInterval: 1)
        shot("3-show")
        app.buttons["Search"].firstMatch.tap()
        let field = app.searchFields.firstMatch
        XCTAssert(field.waitForExistence(timeout: 10))
        field.tap()
        field.typeText("90s heist movies")
        XCTAssert(app.staticTexts["In your library: 1990s · Heist"].waitForExistence(timeout: 20))
        shot("4b-describe")
        app.buttons["Clear text"].firstMatch.tap()
        field.typeText("north")
        XCTAssert(app.buttons["Northbound"].firstMatch.waitForExistence(timeout: 20))
        XCTAssert(app.staticTexts["Request something new"].waitForExistence(timeout: 10))
        shot("4-search")
        app.buttons["Saturn Falls"].firstMatch.tap()
        XCTAssert(app.buttons["Request"].waitForExistence(timeout: 20))
        shot("5-request")
        app.buttons["Request"].tap()
        tab("Discover").tap()
        XCTAssert(app.buttons["Redwood"].firstMatch.waitForExistence(timeout: 20))
        shot("6-discover")
    }

    /// The MKV with HEVC: repacked by the server, subtitles, another sound track, jumping, and the spot is kept.
    func testPlayMKV() {
        signIn()
        open(movie: "Ember Station")
        playFromStart()
        plays(past: 3)
        // off shows the foreign parts only
        XCTAssert(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Foreign words'")).firstMatch.waitForExistence(timeout: 15))
        _ = seconds()
        app.buttons["Audio & Subtitles"].tap()
        XCTAssert(app.buttons["English"].firstMatch.waitForExistence(timeout: 5))
        shot("tracks")
        app.buttons["English"].firstMatch.tap()
        XCTAssert(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'English line'")).firstMatch.waitForExistence(timeout: 20))
        _ = seconds()
        shot("7-player")
        app.descendants(matching: .any)["seekbar"].firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.6, dy: 0.5)).tap()
        plays(past: 107)
        _ = seconds()
        app.buttons["Audio & Subtitles"].tap()
        let french = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'French'")).firstMatch
        XCTAssert(french.waitForExistence(timeout: 5))
        french.tap()
        Thread.sleep(forTimeInterval: 2)
        plays(past: 110)
        close()
        XCTAssert(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Resume at 1:5'")).firstMatch.waitForExistence(timeout: 20))
        shot("8-resume")
    }

    func testPlayMP4AndTenBit() {
        signIn()
        open(movie: "The Long Winter")
        playFromStart()
        plays(past: 3)
        close()
        XCTAssert(tab("Movies").waitForExistence(timeout: 10))
        app.navigationBars.buttons.firstMatch.tap()
        open(movie: "Northbound")
        playFromStart()
        plays(past: 3)
        close()
    }

    func testNextEpisode() {
        signIn()
        tab("TV").tap()
        app.buttons["Glass Harbor"].firstMatch.tap()
        XCTAssert(app.buttons["Play"].firstMatch.waitForExistence(timeout: 20))
        app.buttons["Play"].firstMatch.tap()
        plays(past: 1)
        // close to the end, so the next one starts by itself
        app.descendants(matching: .any)["seekbar"].firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.96, dy: 0.5)).tap()
        XCTAssert(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'S1:E2'")).firstMatch.waitForExistence(timeout: 60) || seconds() < 60)
        plays(past: 1)
        XCTAssertLessThan(seconds(), 60)
        close()
    }

    /// Downloads the repacked HEVC file, then plays it with no server at all.
    func testDownloadAndPlayOffline() {
        signIn()
        open(movie: "Ember Station")
        app.buttons["Download"].firstMatch.tap()
        app.buttons["Original quality"].tap()
        tab("Downloads").tap()
        let done = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH '3m · '")).firstMatch
        XCTAssert(done.waitForExistence(timeout: 90))
        // the subtitles come right after the video
        let whole = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH '3m · ' AND NOT label CONTAINS 'subtitles'")).firstMatch
        XCTAssert(whole.waitForExistence(timeout: 60))
        shot("9-downloads")
        app.terminate()

        launch(server: "http://127.0.0.1:9")
        XCTAssert(app.staticTexts["Can't reach the server. Downloads still play."].waitForExistence(timeout: 30))
        shot("10-offline")
        app.staticTexts["Ember Station"].firstMatch.tap()
        plays(past: 3)
        XCTAssert(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Foreign words'")).firstMatch.waitForExistence(timeout: 15))
        _ = seconds()
        app.descendants(matching: .any)["seekbar"].firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        plays(past: 92)
        shot("11-offline-player")
        close()
        app.terminate()

        // back at home, the server learns how far it was watched
        launch()
        open(movie: "Ember Station")
        XCTAssert(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Resume at 1:'")).firstMatch.waitForExistence(timeout: 20))
    }

    func testThemes() {
        signIn()
        for t in ["netflix", "apple", "prime", "disney"] {
            app.terminate()
            launch(theme: t)
            XCTAssert(tab("Movies").waitForExistence(timeout: 30))
            Thread.sleep(forTimeInterval: 3)
            shot("theme-\(t)")
        }
    }
}
