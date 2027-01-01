import XCTest

/// أول ما يفعله المستخدم: يفتح الرابط في Safari، ويضيفه إلى الشاشة الرئيسية، ثم يفتحه من أيقونته، مع الخادم ثم بعد قطعه.
/// لغة الهاتف هنا العربية، فتُطبع في السجل أسماء الأزرار كما يراها المستخدم.
final class HomeTests: Touch {
    let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    let web = XCUIApplication(bundleIdentifier: "com.apple.webapp")
    let choose = ["اختر صور السماء"]

    func shot(_ name: String) { ask("SHOT \(name)", wait: 6) }
    func named(_ what: String, _ e: XCUIElement) { say("NAME \(what): \(e.label)") }

    /// صف «إضافة إلى الشاشة الرئيسية» في لوحة المشاركة: قد يكون تحت «عرض المزيد»، وقد يحتاج إلى تمرير.
    /// والمطابقة تامة لأن نص الإرشاد أسفل التطبيق يحوي العبارة نفسها
    func homeRow() -> XCUIElement? {
        // اللوحة تظهر فارغة أولاً على الأجهزة البطيئة، والتمرير قبل امتلائها يغلقها
        _ = find("label == 'نسخ' OR label == 'Copy' OR label == 'عرض المزيد' OR label == 'View More'", in: every(safari), timeout: 90)
        for i in 0..<7 {
            if let e = find("label IN {'إضافة إلى الشاشة الرئيسية', 'إضافة إلى الصفحة الرئيسية', 'Add to Home Screen'}", in: every(safari), timeout: i == 0 ? 10 : 3), e.isHittable { return e }
            if let more = find("label == 'عرض المزيد' OR label == 'View More'", in: every(safari), timeout: 1), more.isHittable { named("more", more); tapCenter(more); sleep(2) } else { safari.swipeUp(); sleep(1) }
        }
        return nil
    }

    /// زر المشاركة ظاهر في بعض تخطيطات Safari، وداخل قائمة في غيرها
    func openShare() -> XCUIElement? {
        for _ in 0..<5 {
            for id in ["ShareButton", "MoreMenuButton", "PageFormatMenuButton"] {
                let b = safari.buttons.matching(identifier: id).firstMatch
                guard b.exists, b.isHittable else { continue }
                named(id, b); tapCenter(b); sleep(2)
                if id != "ShareButton" {
                    guard let share = find("label BEGINSWITH 'مشاركة' OR label BEGINSWITH 'Share'", in: every(safari), timeout: 4), share.isHittable else {
                        dump("menu \(id)", safari); shot("menu-\(id)")
                        safari.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.12)).tap(); sleep(2); continue
                    }
                    shot("menu"); named("share", share); tapCenter(share)
                }
                sleep(3); shot("share")
                if let row = homeRow() { return row }
                dump("share", safari)
                return nil
            }
            // نافذة تعريفية من Safari نفسه قد تغطي الأزرار، وتُغلق بضغطة خارجها
            safari.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.12)).tap(); sleep(3)
        }
        return nil
    }

    func launchIcon() -> Bool {
        XCUIDevice.shared.press(.home); sleep(2)
        let icon = board.icons.matching(NSPredicate(format: "label CONTAINS 'سَمْت' OR label CONTAINS 'سمت'")).firstMatch
        guard icon.waitForExistence(timeout: 20) else { dump("board", board); return false }
        // الأيقونة قد تقع في صفحة أخرى، وجهة الصفحات تنعكس في العربية
        for i in 0..<8 where !icon.isHittable { if i < 4 { board.swipeRight() } else { board.swipeLeft() }; sleep(2) }
        guard icon.isHittable else { dump("board", board); shot("board"); return false }
        icon.tap()
        return web.wait(for: .runningForeground, timeout: 40)
    }

    func testHomeScreen() throws {
        // إحضار Safari إلى الواجهة يتجاوز المهلة أحياناً على جهاز بطيء، فيُعاد. وما بعده يتحقق من ظهور الصفحة نفسها
        continueAfterFailure = true
        let slow = XCTExpectedFailure.Options(); slow.isStrict = false
        for _ in 0..<3 where safari.state != .runningForeground { XCTExpectFailure("تشغيل Safari بطيء", options: slow) { safari.activate() } }
        continueAfterFailure = false
        guard first(choose, in: safari.buttons, timeout: 180) != nil else { dump("page", safari); return XCTFail("الصفحة لم تفتح") }
        _ = find("label CONTAINS 'محفوظ، ويعمل دون إنترنت'", in: every(safari), timeout: 60)
        say("SAFARI-HINT \(find("label CONTAINS 'سبعة أيام'", in: every(safari), timeout: 5) != nil)")
        shot("safari")
        guard let row = openShare() else { dump("safari", safari); return XCTFail("لم يظهر صف الإضافة إلى الشاشة الرئيسية") }
        named("row", row); shot("row"); tapCenter(row); sleep(4)
        shot("add"); dump("add", safari)
        guard let add = first(["إضافة", "Add"], in: safari.buttons, timeout: 15) else { return XCTFail("زر الإضافة غير ظاهر") }
        named("add", add); tapCenter(add); sleep(4)

        guard launchIcon() else { ask("APPS"); shot("home"); return XCTFail("لم يُفتح التطبيق من أيقونته") }
        guard first(choose, in: web.buttons, timeout: 60) != nil else { dump("web", web); shot("web"); return XCTFail("الصفحة لم تظهر من الأيقونة") }
        say("SAVED \(find("label CONTAINS 'محفوظ، ويعمل دون إنترنت'", in: every(web), timeout: 90) != nil)")
        say("WEB-HINT \(find("label CONTAINS 'سبعة أيام'", in: every(web), timeout: 2) != nil)")
        shot("online")

        // الوعد في التطبيق: بعد ظهور «محفوظ» يُفتح دون إنترنت، ولو أُغلق تماماً ولم يُفتح من أيقونته إلا مرة
        ask("DISK saved"); ask("CUT")
        XCUIDevice.shared.press(.home); sleep(3); web.terminate(); sleep(2)
        guard launchIcon(), first(choose, in: web.buttons, timeout: 60) != nil else {
            dump("offline", web); shot("offline"); ask("DISK offline")
            // للتشخيص وحده: هل كانت تكفي فتحة ثانية متصلة؟
            web.terminate(); ask("BACK"); sleep(2)
            let again = launchIcon() && first(choose, in: web.buttons, timeout: 60) != nil
            sleep(8); ask("DISK reopened"); ask("CUT"); XCUIDevice.shared.press(.home); sleep(3); web.terminate(); sleep(2)
            say("SECOND online=\(again) offline=\(launchIcon() && first(choose, in: web.buttons, timeout: 60) != nil)"); shot("second")
            return XCTFail("لم يُفتح بعد قطع الخادم")
        }
        say("OFFLINE true"); shot("offline")

        // سماء تجريبية كاملة بلا خادم
        guard let sky = first(["سماء تجريبية"], in: web.links, timeout: 10) else { dump("nav", web); return XCTFail("قسم السماء التجريبية غير ظاهر") }
        tapCenter(sky)
        guard let random = first(["مكان عشوائي"], in: web.buttons, timeout: 15) else { dump("sky", web); return XCTFail("زر المكان العشوائي غير ظاهر") }
        tapCenter(random); sleep(2)
        guard let go = first(["ولّد السماء واكتشف المكان"], in: web.buttons, timeout: 10) else { dump("sky", web); return XCTFail("زر التوليد غير ظاهر") }
        for _ in 0..<4 where !go.isHittable || go.frame.maxY > web.frame.height - 110 { web.swipeUp(velocity: .slow); sleep(1) }
        shot("sky"); tapCenter(go)
        let done = find("label CONTAINS 'النتيجة من'", in: every(web), timeout: 120)
        say("RESULT \(done != nil)")
        sleep(2); shot("result"); dump("result", web)
    }
}
