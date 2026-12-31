import XCTest

/// يختار صورتين من ألبوم «الصور» داخل Safari كما يختارهما المستخدم. ما وصل إلى التطبيق ترسله الصفحة إلى picker.js
final class PickerTests: XCTestCase {
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")

    func dump(_ name: String) {
        print("@@TREE \(name)")
        print(safari.debugDescription)
        print("@@END")
    }

    func tapCenter(_ e: XCUIElement) { e.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() }

    func first(_ names: [String], in q: XCUIElementQuery, timeout: TimeInterval) -> XCUIElement? {
        let e = q.matching(NSPredicate(format: "label IN %@", names)).firstMatch
        return e.waitForExistence(timeout: timeout) ? e : nil
    }

    func testPhotoLibrary() throws {
        continueAfterFailure = true
        safari.activate()
        guard let choose = first(["اختر صور السماء"], in: safari.buttons, timeout: 90) else { dump("page"); return XCTFail("زر الاختيار غير ظاهر") }
        tapCenter(choose)
        guard let library = first(["Photo Library", "مكتبة الصور"], in: safari.buttons, timeout: 20) else { dump("menu"); return XCTFail("القائمة غير ظاهرة") }
        dump("menu")
        tapCenter(library)
        sleep(8)
        dump("picker")
        let images = safari.images.matching(NSPredicate(format: "label CONTAINS[c] 'photo' OR label CONTAINS 'صورة'"))
        let mine = images.matching(NSPredicate(format: "label CONTAINS 'December 2'"))
        let q = mine.count > 0 ? mine : images, n = q.count
        print("@@COUNT \(images.count) \(mine.count)")
        for i in 0..<n { print("@@IMAGE \(q.element(boundBy: i).label)") }
        for i in max(0, n - 2)..<n { tapCenter(q.element(boundBy: i)); sleep(1) }
        guard let add = first(["Add", "Done", "إضافة", "تم"], in: safari.buttons, timeout: 10) else { dump("selected"); return XCTFail("زر الإضافة غير ظاهر") }
        tapCenter(add)
        sleep(20)
    }
}
