import XCTest

/// ما تشترك فيه اختبارات الضغط. الأسطر التي تبدأ بعلامتي @ يقرؤها ui.js
class Touch: XCTestCase {
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")

    /// سطر يصل إلى ui.js فوراً، بلا انتظار امتلاء الذاكرة الوسيطة
    func say(_ line: String) { FileHandle.standardOutput.write(Data("@@\(line)\n".utf8)) }

    /// يطلب من ui.js عملاً خارج المحاكي، ويمهله
    func ask(_ line: String, wait: UInt32 = 4) { say(line); sleep(wait) }

    func dump(_ name: String, _ app: XCUIApplication) { say("TREE \(name)\n\(app.debugDescription)\n@@END") }

    func tapCenter(_ e: XCUIElement) { e.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() }

    /// أول عنصر يطابق الشرط، مع انتظار ظهوره
    func find(_ format: String, _ args: [Any] = [], in q: XCUIElementQuery, timeout: TimeInterval) -> XCUIElement? {
        let e = q.matching(NSPredicate(format: format, argumentArray: args)).firstMatch
        return e.waitForExistence(timeout: timeout) ? e : nil
    }

    func first(_ names: [String], in q: XCUIElementQuery, timeout: TimeInterval) -> XCUIElement? { find("label IN %@", [names], in: q, timeout: timeout) }

    func every(_ app: XCUIApplication) -> XCUIElementQuery { app.descendants(matching: .any) }
}
