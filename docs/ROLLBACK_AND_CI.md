# دليل الاختبار والنسخ الاحتياطي وخطة الرجوع الشاملة (4 طبقات Rollback)

## 1. بوابة الاختبار الإلزامية قبل أي نشر (Pre-Deploy Gate)
قبل رفع أي تحديث إلى بيئة الإنتاج (`gen-lang-client-0548729228`)، يتم تشغيل أمر التحقق الشامل:

```bash
npm run verify:all
```

يشغّل هذا الأمر 5 مراحل متتالية:
1. فحص أنواع TypeScript (`npm run lint`).
2. فحص قواعد أمان Firestore عبر ESLint الرسمي (`npm run lint:rules`).
3. اختبارات الوحدة والتشفير وسلامة الترحيل والنسخ الاحتياطي (`npm test`).
4. بناء نسخة الاختبار المعزولة (`npm run build:test` -> مجلد `dist-test` المرتبط بمشروع `taba-test-6bcd9` فقط).
5. فحص جاهزية الإطلاق والعزل التام وعدم تسرب صور القوالب أو النسخ الاحتياطية أو أرقام قديمة (`npx tsx scripts/verify-launch-readiness.ts`).

---

## 2. النسخ الاحتياطي المسبق للإنتاج قبل أي نشر
- **البيانات العامة والإعدادات (مُنفّذ تلقائيًا ومفحوص)**:
  `npx tsx scripts/backup-prod-public.ts`
  يُصدر ملف `backups/prod-public-predeploy-2026-12-18.json` (الأقسام، المنتجات بالأسعار، البانرات بالصور، المناطق، الأسئلة، التقييمات، وإعدادات المتجر) ويفحص قابليته للاستعادة دون لمس بيانات الإنتاج.
- **البيانات الخاصة الحساسة (يجب أن ينفّذها المالك من لوحة الإدارة قبل النشر)**:
  1. افتح لوحة الإدارة الحالية -> **الصيانة والنسخ الاحتياطي**.
  2. اضغط **حفظ نسخة احتياطية بالنظام الآن** ثم **تصدير نسخة كاملة (JSON)** واحتفظ بالملف محليًا (يشمل: `orders`، `complaints`، `returnRequests`، `coupons`، `reviews`، وباقي الكتالوج).
- **وسم Git مرجعي قبل النشر مباشرة**:
  ```bash
  git tag -a "pre-prod-deploy-$(date +%Y%m%d-%H%M)" -m "Pre-deploy checkpoint"
  ```

---

## 3. أوامر النشر على الإنتاج (تفصل بين خطة Spark وخدمة Storage)

### أ) النشر الآمن على خطة Spark الحالية (بدون تفعيل Blaze):
> تم التحقق عمليًا أن حزمة Storage الافتراضية (`gen-lang-client-0548729228.firebasestorage.app` و`.appspot.com`) **غير مهيّأة بعد (`404 Not Found`)** لأن إنشاء Storage Bucket افتراضي يتطلب ربط مشروع Firebase بخطة **Blaze** في Firebase Console (مع بقاء الشريحة المجانية 5 GB تخزين و1 GB/يوم تنزيل).
> الموقع يعمل حاليًا بالكامل على Spark لأن نظام الرفع يضغط الصور تلقائيًا إلى WebP صغير (`inline-fallback`) داخل Firestore.

```bash
npm run build
# الاستضافة (Hosting) على مشروع taba-store فقط
npx firebase-tools deploy --config firebase.json --project taba-store --only hosting
# قواعد Firestore فقط على مشروع البيانات gen-lang-client-0548729228
npx firebase-tools deploy --config firebase.json --project gen-lang-client-0548729228 --only firestore:rules
```

### ب) نشر قواعد Storage (فقط في حال تفعيل Storage على Blaze مستقبلاً):
```bash
npx firebase deploy --project gen-lang-client-0548729228 --only storage
```

---

## 4. خطة الرجوع الشاملة لآخر نسخة مستقرة (4-Layer Rollback Plan)

### الطبقة 1: الرجوع الفوري لواجهة الموقع (`Firebase Hosting`)
يعيد توجيه الدومين مباشرة إلى الإصدار المستقر السابق خلال ثوانٍ دون إعادة بناء:
```bash
npx firebase-tools hosting:rollback --project taba-store
```
أو عبر Firebase Console:
`Hosting -> Release history -> اختر آخر نسخة مستقرة -> Rollback`.

### الطبقة 2: الرجوع لقواعد `Firestore Rules` (`firestore.rules`)
- **عبر Firebase Console (الأسرع — خلال ثوانٍ دون CLI)**:
  `Firestore Database -> Rules -> اختر النسخة السابقة من سجل الإصدارات (Version history) -> Publish`.
- **عبر Git + CLI**:
  ```bash
  git show <PRE_DEPLOY_TAG>:firestore.rules > firestore.rules
  npm run lint:rules
  npx firebase deploy --project gen-lang-client-0548729228 --only firestore:rules
  ```

### الطبقة 3: الرجوع لقواعد `Storage Rules` (`storage.rules`)
*(تُطبّق فقط بعد تفعيل Storage Bucket مستقبلاً)*:
- **عبر Firebase Console**:
  `Storage -> Rules -> Version history -> اختر الإصدار السابق -> Publish`.
- **عبر Git + CLI**:
  ```bash
  git show <PRE_DEPLOY_TAG>:storage.rules > storage.rules
  npx firebase deploy --project gen-lang-client-0548729228 --only storage
  ```

### الطبقة 4: استعادة البيانات (`Firestore Documents Rollback`)
1. **من لوحة الإدارة (الأسرع للاستعادة الجزئية أو الكاملة)**:
   - افتح تبويب **الصيانة والنسخ الاحتياطي -> استعادة نسخة احتياطية**.
   - ارفع ملف JSON المصدّر قبل النشر (`البيانات الكاملة للمالك` أو ملف `backups/prod-public-predeploy-2026-12-18.json` لاستعادة الكتالوج والإعدادات فقط بنطاق `المنتجات والأقسام` أو `الإعدادات والبانرات`).
   - يمرّ الملف أولًا على `verifyBackupJson` للتأكد من سلامة البنية وعدم تلف أي حقول قبل الكتابة.
2. **الحماية التلقائية ضد الاستعادة الخاطئة (`Pre-Restore Safe Point`)**:
   - قبل أي استعادة، يُنشئ النظام تلقائيًا لقطة في `backup_snapshots` بعنوان `قبل الاستعادة (نقطة رجوع آمنة)` + نسخة محلية في متصفح المدير `taba_pre_restore_rollback_v1`.
3. **استعادة الكود نفسه عند الحاجة**:
   ```bash
   git revert <BAD_COMMIT_HASH>
   npm run verify:all
   npm run build
   npx firebase-tools deploy --config firebase.json --project taba-store --only hosting
   ```
4. *(خيار مؤسسي إضافي على خطة Blaze فقط)*: تفعيل **Firestore PITR** (استعادة لأي دقيقة خلال 7 أيام) أو جدولة `gcloud firestore exports` إلى Cloud Storage.
