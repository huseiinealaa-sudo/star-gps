<div dir="rtl">

# رخص البيانات والمكتبات

كل ما يلي محفوظ داخل المشروع، ولا يُحمّل شيء منه وقت التشغيل. والصفحة نفسها معروضة داخل التطبيق من رابط «مصادر البيانات ورخصها».

## داخل التطبيق

| الملف | المحتوى | المصدر | الرخصة |
|---|---|---|---|
| `app/data/sky.json` | النجوم | HYG Database 4.1 | CC BY-SA 4.0 |
| `app/data/sky.json` | خطوط الكوكبات | d3-celestial 0.7.35 | BSD-3-Clause |
| `app/data/iraq.json` | محافظات العراق وأقضيته ومدنه | Overture Maps 2026-12-16.0 | ODbL 1.0 |
| `app/data/world.json` | دول العالم ومدنه الكبيرة | Natural Earth 5.1 | ملكية عامة |
| `app/vendor/libheif/` | فك صور HEIC | libheif-js 1.23.7 | LGPL-3.0 |
| `app/fonts/` | الخط | IBM Plex Sans Arabic | OFL-1.1 |

**النسبة إلى أصحاب البيانات:**

| المصدر | أصحابه |
|---|---|
| HYG Database | David Nash, astronexus |
| d3-celestial | Olaf Frohn |
| Overture Maps | © OpenStreetMap contributors, Esri Community Maps contributors (CC BY 4.0) |
| libheif-js | مشروعا libheif وlibde265. نصوص الرخص بجانب الملف |
| IBM Plex | IBM Corp. |

**شروط تنتقل إلى الملفات الناتجة:**

- ملف النجوم متاح بالرخصة `CC BY-SA 4.0`، لأنه مشتق من الفهرس.
- ملف العراق متاح بالرخصة `ODbL 1.0`، لأنه قاعدة بيانات مشتقة.
- مكتبة فك الصور ملف مستقل غير معدّل، ويمكن استبدال نسخة أخرى به.

## في الاختبارات وحدها

| الملف | المحتوى | الرخصة |
|---|---|---|
| `tests/fixtures/iphone*` | ترويسات أربع صور آيفون حقيقية، من ianare/exif-samples. حُذفت منها البكسلات وإحداثيات GPS | CC BY-SA 4.0 |
| `tests/fixtures/astropy.json` | قيم مرجعية حسبتها مكتبة astropy | من إنتاج المشروع |
| بقية الملفات | ملفات صغيرة ولّدها المشروع | من إنتاج المشروع |

## شيفرة التطبيق

لم أختر لها رخصة، فالقرار لصاحب المشروع. من دون رخصة تبقى كل الحقوق محفوظة له.

</div>
