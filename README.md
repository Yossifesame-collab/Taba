# مشروع متجر ومعرض طابا (TABA Storefront & Admin Platform)

النسخة الكاملة والنهائية للمشروع بعد جميع الإصلاحات الأخيرة، جاهزة للفتح والتشغيل مباشرة على **VS Code**. تشمل الكود المصدري الكامل، قواعد الأمان لـ Firestore وStorage، نظام مراقبة الأخطاء، إعدادات البناء والنشر لكلٍّ من الإنتاج (`gen-lang-client-0548729228`) وبيئة الاختبار (`taba-test-6bcd9`)، ملفات الاختبارات والنسخ الاحتياطي والتوثيق، دون أي مفاتيح سرية أو ملفات `.env` فعلية أو Service Account.

---

## 1. هيكل الملفات الرئيسي

- `src/`: جميع ملفات التطبيق والمكونات والمنطق البرمجي:
  - `src/firebase.ts`: التهيئة المعزولة لـ Firebase (يستخدم `firebase-applet-config.json` تلقائيًا في البناء الرسمي `npm run build`، ويستخدم `firebase-test-config.json` فقط عند البناء بـ `VITE_FIREBASE_TARGET=taba-test`).
  - `src/context/TabaContext.tsx`: إدارة حالة المتجر، الطلبات، المخزون، المرتجعات، العروض، الكوبونات، الإشعارات، سجل التدقيق، الحفظ المتسلسل للإعدادات، والنسخ الاحتياطي/الاستعادة مع نقطة رجوع آمنة تلقائية.
  - `src/components/storefront/`: واجهة المتجر (البانرات، صفحة المنتج الكاملة والمعاينة السريعة، السلة، التتبع، العروض، المفضلة، «مش لاقي المنتج؟»، فيديو الشرح، تقييم الموقع، ومركز خدمة العملاء).
  - `src/components/admin/`: لوحة الإدارة الكاملة ونظام الصلاحيات RBAC وإدارة المنتجات والطلبات والمرتجعات والنسخ الاحتياطي وعارض سجل الأخطاء (`AdminMaintenanceBackup.tsx`).
  - `src/utils/errorMonitor.ts`: نظام مراقبة الأخطاء المحلي (مع إزالة التكرار وإخفاء أرقام الهواتف والبيانات الحساسة وتصدير JSON).
  - `src/utils/catalogMigration.ts`: منطق الترحيل الآمن غير المدمّر (تصحيح سنة التأسيس `2007 -> 2008` وعزل الأسعار الداخلية إلى `product_pricing/`) وفحص ملفات النسخ الاحتياطي (`verifyBackupPayload`).
  - `src/utils/crypto.ts`, `src/utils/imageProcessor.ts`, `src/utils/themePresets.ts`, `src/utils/whatsapp.ts`: أدوات التجزئة SHA-256، ضغط الصور الذكي مع Fallback داخل Firestore، الثيمات، وروابط واتساب.
- `public/`: الأصول الثابتة، شعار المعرض، `robots.txt`، و`sitemap.xml`.
- `scripts/`:
  - `scripts/run-tests.ts`: اختبارات الوحدة والتشفير وسلامة الترحيل والنسخ الاحتياطي ومراقب الأخطاء.
  - `scripts/verify-launch-readiness.ts`: فحص عزل حزمة الاختبار وقواعد Storage ومنع تكرار الطلبات ومصفوفة صلاحيات المالكين.
  - `scripts/runtime-check.ts`: فحص تشغيلي للقراءة فقط لحزمة البناء وصلاحيات الإنتاج.
  - `scripts/backup-prod-public.ts`: سحب وفحص نسخة احتياطية عامة من الإنتاج دون أي كتابة.
- `backups/`:
  - `backups/prod-public-predeploy-2026-12-18.json`: النسخة الاحتياطية العامة المفحوصة قبل النشر (الأقسام، المنتجات بالأسعار، البانرات بالصور، المناطق، الأسئلة، وإعدادات المتجر). مستبعدة تلقائيًا من الرفع على Hosting.
- `docs/ROLLBACK_AND_CI.md`: دليل الاختبار قبل النشر وخطة الرجوع الشاملة ذات 4 طبقات (`Hosting`، `Firestore Rules`، `Storage Rules`، والبيانات).
- `.github/workflows/ci.yml`: مسار التحقق الآلي (Typecheck، فحص قواعد الأمان، الاختبارات، بناء بيئة الاختبار، وفحص الجاهزية).
- `firestore.rules` و`storage.rules`: قواعد الأمان المشددة لـ Firestore وFirebase Storage.
- `firebase-applet-config.json`: إعدادات Web App العامة لمشروع الإنتاج (`gen-lang-client-0548729228`).
- `firebase-test-config.json`: إعدادات Web App العامة لمشروع الاختبار (`taba-test-6bcd9`).
- `firebase.json`: إعدادات النشر الرسمية للإنتاج (`dist` + قاعدة البيانات `ai-studio-taba-af6fc20e-1ec4-43c8-b865-229663efe550` + قواعد Firestore وStorage + استبعاد `backups/**`).
- `firebase.test.json`: إعدادات النشر لبيئة الاختبار (`dist-test`).
- `firebase-blueprint.json`, `security_spec.md`, `walkthrough.md`: التوثيق الأمني ومخطط البيانات.
- `package.json`, `package-lock.json`, `bun.lock`, `eslint.config.mjs`, `tsconfig.json`, `vite.config.ts`, `.env.example`.

---

## 2. خطوات فتح المشروع وتشغيله على VS Code

المتطلبات: **Node.js 20+** و**npm 10+**.

1. فك ضغط الملف `taba-final-project.zip` في مجلد جديد على جهازك.
2. افتح برنامج **VS Code** ثم اختر: `File -> Open Folder...` وحدد مجلد المشروع.
3. افتح الطرفية داخل VS Code من: `Terminal -> New Terminal`.
4. نفّذ الأوامر التالية بالترتيب:

```bash
# 1) تثبيت الحزم والاعتماديات
npm ci

# (أو في حال استخدام npm install)
# npm install --legacy-peer-deps

# 2) (اختياري) نسخ ملف متغيرات البيئة المرجعي دون أي مفاتيح سرية
cp .env.example .env.local

# 3) تشغيل بوابة التحقق الشاملة (الأنواع + القواعد + الاختبارات + بناء الاختبار + فحص الجاهزية)
npm run verify:all

# 4) تشغيل الموقع محليًا للمعاينة على http://localhost:3000
npm run dev
```

*(للوصول إلى لوحة الإدارة محليًا أضف `#/admin` إلى نهاية الرابط: `http://localhost:3000/#/admin`)*

---

## 3. طريقة البناء والنشر

### أ) بناء ونشر النسخة الرسمية للإنتاج (`gen-lang-client-0548729228`)
> **تنبيه مهم:** لم يتم تنفيذ أي نشر أو تفعيل فوترة من داخل بيئة العمل.
> على خطة **Spark** الحالية بدون تفعيل Firebase Storage Bucket، انشر القواعد والواجهة فقط (`--only firestore:rules,hosting`) لتفادي فشل خطوة `storage` (`404 Not Found`).

```bash
# 1) التحقق الكامل قبل النشر
npm run verify:all

# 2) بناء نسخة الإنتاج داخل مجلد dist (يستهدف gen-lang-client-0548729228 تلقائيًا)
npm run build

# 3) تسجيل الدخول إلى Firebase CLI (عند النشر لأول مرة على جهازك)
npx firebase-tools login

# 4) نشر قواعد Firestore وواجهة Hosting على مشروع الإنتاج (متوافق مع Spark)
npx firebase-tools deploy --config firebase.json --project gen-lang-client-0548729228 --only firestore:rules,hosting

# 5) نشر قواعد Storage (فقط بعد تفعيل Storage Bucket على خطة Blaze مستقبلًا)
# npx firebase-tools deploy --config firebase.json --project gen-lang-client-0548729228 --only storage
```

### ب) بناء ونشر نسخة الاختبار المعزولة (`taba-test-6bcd9`)
```bash
npm run build:test
npx firebase-tools deploy --config firebase.test.json --project taba-test-6bcd9 --only firestore:rules,hosting
```

---

## 4. الفرق بين إعدادات الإنتاج والاختبار

| العنصر | المشروع الحقيقي (Production) | مشروع الاختبار (Test) |
| :--- | :--- | :--- |
| **Project ID** | `gen-lang-client-0548729228` | `taba-test-6bcd9` |
| **ملف إعداد Firebase SDK** | `firebase-applet-config.json` | `firebase-test-config.json` |
| **ملف إعداد النشر** | `firebase.json` | `firebase.test.json` |
| **قاعدة بيانات Firestore** | `ai-studio-taba-af6fc20e-1ec4-43c8-b865-229663efe550` | `(default)` |
| **Storage Bucket** | `gen-lang-client-0548729228.firebasestorage.app` | `taba-test-6bcd9.firebasestorage.app` |
| **أمر البناء** | `npm run build` | `npm run build:test` |
| **متغير البيئة عند البناء** | غير مُعرّف (يختار الإنتاج تلقائيًا) | `VITE_FIREBASE_TARGET=taba-test` |
| **مجلد المخرجات** | `dist/` | `dist-test/` |

---

## 5. أبرز الإصلاحات والتحسينات المضمّنة في هذه النسخة

1. **إصلاح استقرار دخول الإدارة وتعدد الملاك (Multi-Owner RBAC)**: تصنيف أخطاء المصادقة بدقة (`classifyFirebaseError`)، إمكانية إضافة مالك شريك وحماية المالك المؤسس، وتغيير كلمة المرور أو إزالة الحساب الذاتية مع نقل الملكية عند الحاجة.
2. **منع رجوع البيانات والتصميم للقيم القديمة**: اعتماد `catalogUpdatedAt` و`storeInitialized`، تسلسل كتابة الإعدادات (`writeSettingsDocSerialized`) لمنع الكتابة المتعارضة، وعزل `refreshStorefrontCatalog` عن الـ listeners الدائمة في الواجهة العامة لتقليل استهلاك Firestore.
3. **نظام مراقبة الأخطاء (`src/utils/errorMonitor.ts`)**: التقاط الأخطاء التشغيلية وأخطاء Firebase/Storage مع إزالة التكرار وإخفاء أرقام الهواتف، وعرضها وتصديرها للمدير من تبويب **الصيانة والنسخ الاحتياطي**.
4. **الترحيل الآمن للأسعار وسنة التأسيس (`src/utils/catalogMigration.ts`)**: توحيد سنة التأسيس **2008** (دون المساس بأي أكواد أو أسعار تحتوي `2007` أو `18`)، وعزل الأسعار الداخلية إلى `product_pricing/` دون استبدال أي سعر محفوظ مسبقًا، مع دعم التنفيذ على دفعات (`commitBatchedOps`).
5. **النسخ الاحتياطي والتحقق والاستعادة ذات 4 طبقات**: سحب وفحص نسخة عامة من الإنتاج داخل `backups/`، دعم استعادة الطلبات والمرتجعات لأي مالك نشط في `firestore.rules`، نقطة رجوع آمنة تلقائية قبل الاستعادة، وتوثيق خطة الرجوع الكاملة في `docs/ROLLBACK_AND_CI.md`.
6. **رفع وعرض الصور ومنع تكرار الطلبات**: ضغط WebP ذكي مع Fallback داخل Firestore، فحص حدود حجم الصور، وقفل منع تكرار الطلبات (`idempotencyKey` + بصمة 90 ثانية + تطبيع الأرقام العربية + قفل بين التبويبات).
7. **أمان التتبع وحماية الأسعار**: سلسلة تجزئة SHA-256 Lamport لتتبع وتعديل الطلبات، عزل `/phone_order_histories` و`/product_pricing`، وحماية قواعد `firestore.rules` و`storage.rules`.

