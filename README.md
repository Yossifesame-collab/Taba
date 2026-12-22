# مشروع متجر ومعرض طابا (TABA Storefront & Admin Platform)

نسخة كاملة ومستقرة وجاهزة للتشغيل على **Windows / macOS / Linux** داخل **VS Code**، مع حل تعارضات التبعيات بالكامل (`npm install` يعمل بدون `--force` أو `--legacy-peer-deps`)، وفصل واضح وآمن بين **بيئة الاختبار** و**بيئة الإنتاج** دون أي مفاتيح سرية.

---

## 1. المتطلبات (إصدارات Node.js وnpm)

- **الموصى به:** **Node.js 24 LTS (`>=24.12.0`)** لتجنب أي تحذيرات `EBADENGINE` من حزم `firebase@13.5.1`، أو **Node.js 22 LTS (`>=22.13.0`)** (يوجد ملف `.nvmrc` بقيمة `22` ويعمل دون أخطاء مع تحذير غير مانع من Firebase).
- **الحد الأدنى المتوافق تقنيًا:** `Node.js >= 20.19.0` أو `>= 22.13.0` و**npm 10+** (مطلوب لـ `vite@8` و`eslint@10`).
- التحقق على جهازك:
  ```powershell
  node -v
  npm -v
  ```

---

## 2. التشغيل المحلي على Windows خطوة بخطوة

1. فك ضغط ملف `taba-final-project.zip` في مجلد قصير مثل `C:\Projects\taba-store`.
2. افتح مجلد المشروع داخل **VS Code** عبر: `File -> Open Folder...`.
3. افتح الطرفية داخل VS Code من: `Terminal -> New Terminal`.
4. نفّذ الأوامر التالية:

```powershell
# 1) تثبيت الحزم (بدون --force أو --legacy-peer-deps)
npm install

# 2) (اختياري) نسخ ملف متغيرات البيئة المرجعي (بدون مفاتيح سرية)
Copy-Item .env.example .env.local

# 3) تشغيل الموقع محليًا على بيئة الاختبار الآمنة فقط (taba-test-6bcd9)
npm run dev:test
```

5. افتح المتصفح على: `http://localhost:3000`
   - لوحة الإدارة: `http://localhost:3000/#/admin`

*(لإعادة البناء والفحص الكامل قبل أي تعديل أو رفع:)*
```powershell
npm run verify:all
```

> **ملاحظة Windows:** تم استبدال `VITE_FIREBASE_TARGET=taba-test ...` و`rm -rf` بسكربت Node متوافق مع CMD وPowerShell وGit Bash (`scripts/run-vite-target.mjs`)، لذا تعمل كل الأوامر مباشرة على Windows دون أي تعديل.

---

## 3. الفصل بين بيئة الاختبار وبيئة الإنتاج

| العنصر | بيئة الاختبار (Test) | بيئة الإنتاج (Production) |
| :--- | :--- | :--- |
| **Firebase Hosting Project** | `taba-test-6bcd9` (`https://taba-test-6bcd9.web.app/`) | `taba-store` |
| **Firebase Data Project** | `taba-test-6bcd9` | `gen-lang-client-0548729228` |
| **Firestore Database ID** | `(default)` | `ai-studio-taba-af6fc20e-1ec4-43c8-b865-229663efe550` |
| **Storage Bucket** | `taba-test-6bcd9.firebasestorage.app` | `gen-lang-client-0548729228.firebasestorage.app` |
| **ملف إعداد SDK** | `firebase-test-config.json` | `firebase-applet-config.json` |
| **ملف إعداد Firebase CLI** | `firebase.test.json` | `firebase.json` |
| **مجلد البناء** | `dist-test/` | `dist/` |
| **أمر التشغيل المحلي** | `npm run dev:test` | `npm run dev:prod` (للمعاينة الحذرة فقط) |
| **أمر البناء** | `npm run build:test` | `npm run build` (أو `npm run build:prod`) |
| **أمر معاينة البناء** | `npm run preview:test` | `npm run preview` |

### أوامر التحقق والتنظيف

```powershell
npm run lint           # فحص TypeScript (tsc --noEmit)
npm run lint:rules     # فحص قواعد firestore.rules
npm test               # اختبارات الوحدة (13 اختبارًا محليًا بالكامل بدون لمس الإنتاج)
npm run build:test     # بناء نسخة الاختبار المعزولة داخل dist-test
npm run verify:all     # تشغيل كل ما سبق + verify-launch-readiness.ts
npm run clean          # حذف dist وdist-test محليًا (متوافق مع Windows)
```

### أوامر النشر اليدوي (ملاحظة: لا تنشر من بيئة الاختبار إلى الإنتاج)

- **نشر الاختبار فقط (`taba-test-6bcd9`):**
  ```powershell
  npm run build:test
  npx firebase-tools login
  npx firebase-tools deploy --config firebase.test.json --project taba-test-6bcd9 --only firestore:rules,hosting
  ```
- **نشر الإنتاج الرسمي (مقسم بين الاستضافة والبيانات — عند جاهزيتك ومراجعتك فقط):**
  - **Hosting فقط** على مشروع الاستضافة `taba-store` (مجلد `dist` من `npm run build`):
    ```powershell
    npm run build
    npx firebase-tools deploy --config firebase.json --project taba-store --only hosting
    ```
  - **قواعد Firestore فقط** على مشروع البيانات `gen-lang-client-0548729228` (قاعدة `ai-studio-taba-af6fc20e-1ec4-43c8-b865-229663efe550`):
    ```powershell
    npx firebase-tools deploy --config firebase.json --project gen-lang-client-0548729228 --only firestore:rules
    ```
  - **Storage Rules** (فقط بعد تفعيل Storage Bucket على Blaze مستقبلًا):
    ```powershell
    npx firebase-tools deploy --config firebase.json --project gen-lang-client-0548729228 --only storage
    ```

> **تنبيه مهم:** لأن مشروع الاستضافة (`taba-store`) منفصل عن مشروع البيانات (`gen-lang-client-0548729228`)، لا تستخدم `--only firestore:rules,hosting` على مشروع واحد للإنتاج.

---

## 4. ملفات الإعدادات ومتغيرات البيئة

الملفات التالية موجودة ومضبوطة بالفعل (إعدادات Web App عامة وليست مفاتيح سرية):
- `firebase-applet-config.json` (إعدادات الإنتاج — محفوظة دون تعديل)
- `firebase-test-config.json` (إعدادات الاختبار)
- `firebase.json` (إعدادات الإنتاج — محفوظة دون تعديل)
- `firebase.test.json` (إعدادات الاختبار)

متغيرات بيئة اختيارية (في `.env.local` على جهازك إن احتجت):
- `VITE_SITE_URL`: رابط النطاق الرسمي (مثال: `https://taba-store.com`).
- `VITE_GSC_VERIFICATION`: كود توثيق Google Search Console (اختياري).
- `VITE_FIREBASE_TARGET`: يُفضّل تركه فارغًا واستخدام `npm run dev:test` / `npm run build:test` بدل تعديله يدويًا.
- لا تحتاج لأي مفاتيح سرية أو Service Account لتشغيل الموقع محليًا.

---

## 5. ملاحظات هامة

- **سنة التأسيس الرسمية:** `2007` (`19 عامًا من الثقة`).
- **الأمان:** جميع الاختبارات المحلية (`npm test` و`verify-launch-readiness.ts`) تعمل دون اتصال بقاعدة الإنتاج ودون أي كتابة أو حذف.
- **النسخة الاحتياطية:** تم الحفاظ على `backups/prod-public-predeploy-2026-12-18.json` دون أي تعديل، وهي مستبعدة من الرفع على Hosting في كلٍّ من `firebase.json` و`firebase.test.json`.
- **توثيق خطة الرجوع والـ CI:** راجع `docs/ROLLBACK_AND_CI.md` و`.github/workflows/ci.yml`.
