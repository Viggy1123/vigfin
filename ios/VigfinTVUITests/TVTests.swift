import XCTest

/// Runs the Apple TV app with a pretend remote against a real Jellyfin with made-up movies (see scripts/).
final class TVTests: XCTestCase {
    private let server = "http://127.0.0.1:8097"
    private let app = XCUIApplication()
    private let remote = XCUIRemote.shared
    /// The test's own sign-in, to approve the code on the TV and to ask the server what is playing.
    private var token = ""

    override func setUp() { continueAfterFailure = false }
    override func tearDown() {
        if testRun?.failureCount ?? 0 > 0 { shot("failed") }
        app.terminate()
    }

    // MARK: The server

    @discardableResult
    private func ask(_ path: String, _ method: String = "GET", _ body: [String: Any]? = nil) -> Any? {
        var r = URLRequest(url: URL(string: server + "/jf" + path)!)
        r.httpMethod = method
        r.setValue("MediaBrowser Client=\"test\", Device=\"test\", DeviceId=\"tvtest\", Version=\"1\"" + (token.isEmpty ? "" : ", Token=\"\(token)\""), forHTTPHeaderField: "Authorization")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = body.flatMap { try? JSONSerialization.data(withJSONObject: $0) }
        var answer: Any?
        let done = expectation(description: path)
        URLSession.shared.dataTask(with: r) { data, _, error in
            if let error { print("ask \(path): \(error)") }
            answer = data.flatMap { try? JSONSerialization.jsonObject(with: $0, options: .fragmentsAllowed) }
            done.fulfill()
        }.resume()
        wait(for: [done], timeout: 30)
        return answer
    }

    /// What the Apple TV told the server it is playing, and how far it is.
    private func playing() -> (name: String, seconds: Double)? {
        for s in ask("/Sessions") as? [[String: Any]] ?? [] where s["DeviceName"] as? String == "Vigfin Apple TV" {
            guard let it = s["NowPlayingItem"] as? [String: Any], let p = s["PlayState"] as? [String: Any] else { continue }
            return (it["Name"] as? String ?? "", (p["PositionTicks"] as? Double ?? 0) / 10_000_000)
        }
        return nil
    }

    private func plays(_ name: String, past s: Double, timeout: TimeInterval = 60) {
        let end = Date.now.addingTimeInterval(timeout)
        var last: (name: String, seconds: Double)?
        while Date.now < end {
            last = playing() ?? last
            if let l = last, l.name == name, l.seconds > s { return }
            Thread.sleep(forTimeInterval: 1)
        }
        XCTFail("\(name) didn't get past \(s) s. Last: \(String(describing: last))")
    }

    // MARK: The remote

    private var focused: XCUIElement { app.descendants(matching: .any).matching(NSPredicate(format: "hasFocus == true")).firstMatch }

    /// Moves focus to something by comparing where it is with where focus is.
    private func go(to target: XCUIElement, _ name: String) {
        XCTAssert(target.waitForExistence(timeout: 20), "No \(name)")
        for _ in 0..<40 {
            if target.hasFocus { return }
            let f = focused
            guard f.exists else {
                remote.press(.down)
                continue
            }
            let a = f.frame, b = target.frame
            // rows first, then along the row
            if b.midY > a.maxY { remote.press(.down) } else if b.midY < a.minY { remote.press(.up) } else if b.midX > a.midX { remote.press(.right) } else { remote.press(.left) }
            Thread.sleep(forTimeInterval: 0.35)
        }
        XCTFail("Focus didn't reach \(name), it is on \(focused.exists ? focused.label : "nothing")")
    }

    private func press(_ target: XCUIElement, _ name: String) {
        go(to: target, name)
        remote.press(.select)
    }

    private func button(_ name: String) -> XCUIElement { app.buttons[name].firstMatch }

    private func tab(_ name: String) {
        let t = app.tabBars.buttons[name]
        for _ in 0..<12 where !app.tabBars.buttons.matching(NSPredicate(format: "hasFocus == true")).firstMatch.exists {
            remote.press(.up)
            Thread.sleep(forTimeInterval: 0.3)
        }
        go(to: t, "tab \(name)")
        Thread.sleep(forTimeInterval: 1.5)
    }

    private func shot(_ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }

    private func launch(reset: Bool = false, theme: String? = nil) {
        app.launchEnvironment = ["VIGFIN_TEST_SERVER": server]
        if reset { app.launchEnvironment["VIGFIN_TEST_RESET"] = "1" }
        if let theme { app.launchEnvironment["VIGFIN_TEST_THEME"] = theme }
        app.launch()
    }

    /// With the code on the TV, like from a phone.
    private func signIn() {
        token = (ask("/Users/AuthenticateByName", "POST", ["Username": "ann", "Pw": "pw"]) as? [String: Any])?["AccessToken"] as? String ?? ""
        XCTAssertFalse(token.isEmpty, "The test couldn't sign in")
        launch(reset: true)
        let code = app.staticTexts["code"]
        XCTAssert(code.waitForExistence(timeout: 40), "No code: \(app.debugDescription)")
        shot("tv-0-login")
        ask("/QuickConnect/Authorize?code=\(code.label)", "POST")
        XCTAssert(app.tabBars.buttons["Movies"].waitForExistence(timeout: 30), "No tabs: \(app.debugDescription)")
    }

    private func open(movie: String) {
        tab("Movies")
        press(button(movie), movie)
        XCTAssert(play.waitForExistence(timeout: 20))
    }

    private var play: XCUIElement { app.buttons.matching(NSPredicate(format: "label == 'Play' OR label BEGINSWITH 'Resume at'")).firstMatch }

    private func playFromStart() {
        let again = button("Play from start")
        if again.waitForExistence(timeout: 2) { press(again, "Play from start") } else { press(play, "Play") }
    }

    // MARK: Tests

    func testBrowse() {
        signIn()
        Thread.sleep(forTimeInterval: 5)
        remote.press(.down)
        Thread.sleep(forTimeInterval: 2)
        shot("tv-1-home")
        remote.press(.down)
        remote.press(.right)
        Thread.sleep(forTimeInterval: 2)
        shot("tv-2-home-rows")
        open(movie: "Ember Station")
        Thread.sleep(forTimeInterval: 2)
        shot("tv-3-movie")
        remote.press(.menu)
        Thread.sleep(forTimeInterval: 1)
        shot("tv-4-library")
        tab("TV")
        press(button("Glass Harbor"), "Glass Harbor")
        XCTAssert(app.staticTexts["Next up: S1:E1 Low Tide"].waitForExistence(timeout: 20))
        go(to: button("Low Tide"), "first episode")
        Thread.sleep(forTimeInterval: 1)
        shot("tv-5-show")
        remote.press(.menu)
        Thread.sleep(forTimeInterval: 1)
        tab("Discover")
        // the code doesn't sign in to requests
        XCTAssert(app.staticTexts["Enter your password once to connect requests and Discover."].waitForExistence(timeout: 20))
        shot("tv-6-discover")
        tab("My Stuff")
        shot("tv-7-mine")
        tab("Search")
        Thread.sleep(forTimeInterval: 1)
        shot("tv-8-search")
        tab("Settings")
        shot("tv-9-settings")
    }

    /// Repacked HEVC: starts, shows subtitles, jumps, and keeps the spot after Back.
    func testPlay() {
        signIn()
        open(movie: "Ember Station")
        playFromStart()
        plays("Ember Station", past: 5)
        // off shows the foreign parts only
        XCTAssert(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Foreign words'")).firstMatch.waitForExistence(timeout: 15), "No subtitles: \(app.debugDescription)")
        shot("tv-10-player")
        remote.press(.select)
        Thread.sleep(forTimeInterval: 2)
        shot("tv-11-controls")
        remote.press(.select)
        for _ in 0..<8 {
            remote.press(.right)
            Thread.sleep(forTimeInterval: 0.7)
        }
        plays("Ember Station", past: 65)
        shot("tv-12-jumped")
        for _ in 0..<4 where !play.exists {
            remote.press(.menu)
            Thread.sleep(forTimeInterval: 2)
        }
        XCTAssert(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Resume at 1:'")).firstMatch.waitForExistence(timeout: 20), "No resume: \(app.debugDescription)")
        XCTAssertNil(playing())
        shot("tv-13-resume")
    }

    func testNextEpisode() {
        signIn()
        tab("TV")
        press(button("Glass Harbor"), "Glass Harbor")
        press(play, "Play")
        plays("Low Tide", past: 3)
        remote.press(.down)
        Thread.sleep(forTimeInterval: 3)
        shot("tv-14-info")
        remote.press(.menu)
        Thread.sleep(forTimeInterval: 1)
        for _ in 0..<20 where playing()?.name == "Low Tide" {
            remote.press(.right)
            Thread.sleep(forTimeInterval: 0.6)
            if app.buttons["Next Episode"].exists { break }
        }
        shot("tv-15-next")
        plays("The Door", past: 1, timeout: 90)
    }

    /// The MP4 as it is, and 10-bit H.264 that has to be re-encoded.
    func testOtherFiles() {
        signIn()
        for name in ["The Long Winter", "Northbound"] {
            open(movie: name)
            playFromStart()
            plays(name, past: 5)
            for _ in 0..<4 where !play.exists {
                remote.press(.menu)
                Thread.sleep(forTimeInterval: 2)
            }
            remote.press(.menu)
            Thread.sleep(forTimeInterval: 1)
        }
    }

    func testThemes() {
        signIn()
        for t in ["netflix", "apple", "prime", "disney"] {
            app.terminate()
            launch(theme: t)
            XCTAssert(app.tabBars.buttons["Movies"].waitForExistence(timeout: 30))
            Thread.sleep(forTimeInterval: 4)
            remote.press(.down)
            Thread.sleep(forTimeInterval: 2)
            shot("tv-theme-\(t)")
        }
    }
}
