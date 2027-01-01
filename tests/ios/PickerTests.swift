import XCTest

/// يختار صورتين من ألبوم «الصور» داخل Safari كما يختارهما المستخدم. ما وصل إلى التطبيق ترسله الصفحة إلى picker.js
final class PickerTests: XCTestCase {
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    let choose = ["اختر صور السماء"]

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

    /// جولة لكل قيمة من accept: الصفحة تفرغ التطبيق بعد كل جولة، فيعود زر الاختيار إلى الظهور
    func pickTwo(_ round: Int) -> Bool {
        var library: XCUIElement?
        // الضغطة الأولى قد تغلق نافذة تعريفية من Safari نفسه ولا تصل إلى الصفحة
        for _ in 0..<4 where library == nil {
            guard let button = first(choose, in: safari.buttons, timeout: 120) else { dump("page \(round)"); XCTFail("زر الاختيار غير ظاهر"); return false }
            tapCenter(button)
            library = first(["Photo Library", "مكتبة الصور"], in: safari.descendants(matching: .any), timeout: 6)
        }
        if round == 0 { dump("menu") }
        guard let library else { XCTFail("القائمة غير ظاهرة"); return false }
        tapCenter(library)
        let images = safari.images.matching(NSPredicate(format: "label CONTAINS[c] 'photo' OR label CONTAINS 'صورة'"))
        _ = images.firstMatch.waitForExistence(timeout: 40)
        sleep(3)
        if round == 0 { dump("picker") }
        let mine = images.matching(NSPredicate(format: "label CONTAINS 'December 2'"))
        let q = mine.count > 0 ? mine : images, n = q.count
        print("@@COUNT \(images.count) \(mine.count)")
        for i in 0..<n { print("@@IMAGE \(q.element(boundBy: i).label)") }
        for i in max(0, n - 2)..<n { tapCenter(q.element(boundBy: i)); sleep(1) }
        if round == 0 { dump("selected") }
        guard let add = first(["Add", "Done", "إضافة", "تم"], in: safari.buttons, timeout: 10) else { dump("no add"); XCTFail("زر الإضافة غير ظاهر"); return false }
        tapCenter(add)
        // يختفي زر الاختيار عند وصول الصور، ثم يعود بعد أن تسجلها الصفحة
        let gone = safari.buttons.matching(NSPredicate(format: "label IN %@", choose)).firstMatch
        for _ in 0..<40 where gone.exists { sleep(1) }
        return true
    }

    func testPhotoLibrary() throws {
        continueAfterFailure = true
        safari.activate()
        for round in 0..<3 { if !pickTwo(round) { break } }
        sleep(45)
    }
}
