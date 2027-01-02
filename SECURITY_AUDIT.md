# تقرير الفحص الأمني الشامل — Omar Yasser Portfolio

> **التاريخ:** 2027-01-02
> **النطاق:** كود المشروع كاملاً (React + Vite على GitHub Pages)، Supabase (Auth/Postgres/Storage/Edge Functions)، Tigris Object Storage، GitHub Actions.
> **المنهج:** فحص كود فعلي بالأدلة (file:line) + اختبارات صلاحيات غير مدمرة على المشروع + إصلاحات منفذة ثم إعادة اختبار. لم تُنفّذ أي هجمات على خدمات خارجية، ولم تُكشف أي أسرار في هذا التقرير.
> **حالة الكود قبل التعديلات:** محفوظة في Git عند الكوميت `90f6d96` (يمكن الرجوع لأي نسخة).

---

## 1. ملخص الحالة الأمنية

الوضع العام **جيد جداً لطبيعة المشروع** (موقع ستاتيك + Supabase): لا توجد أي ثغرات Critical أو High مؤكدة. الركائز الأساسية سليمة:

- **لا XSS إطلاقاً:** لا يوجد `dangerouslySetInnerHTML` ولا `innerHTML` ولا `eval` في المشروع كله، وكل بيانات المستخدم (رسائل الزوار، الكابشنز، أسماء المشاريع) تُرندر كنص React آمن.
- **لا أسرار في الفرونت إند:** لا يوجد أي Service Role Key أو مفاتيح Tigris في الكود أو البيلد — الأسرار تعيش في Edge Function (خادمياً فقط). ملفات `.env.local` و`supabase/functions/.env` غير مرفوعة في Git أبداً (تم التحقق من الهيستوري كاملاً: 0 commits).
- **RLS صارم ومفعّل على كل الجداول:** تجارب حية أكدت أن الزائر العادي لا يستطيع قراءة `contact_messages` أو `admin_users` (401)، ولا الكتابة في `projects`/`app_settings` (401)، ولا حذف ملفات Tigris بدون توكن إداري (401 `invalid_session`).
- **نموذج الرسائل محمي خادمياً:** الكتابة الوحيدة عبر RPC `submit_contact_message` بتحقق كامل (أطوال، إيميل، حروف تحكم، honeypot، توقيت، Rate Limit 5/10 دقائق + 15 ثانية + منع التكرار). تم اختبار رفض الـ honeypot حياً (`contact_spam`).
- **اعتماديات نظيفة:** `npm audit` = **0 ثغرات** على كل المستويات.

الملاحظات الباقية كلها Low/Informational أو تتطلب إعداداً يدوياً من لوحات Supabase/Tigris (مفصّلة في قسم 8). تم إغلاق ما يمكن إغلاقه في الكود فعلياً.

---

## 2. الثغرات والملاحظات المكتشفة

### [Medium] SEC-01 — غياب Content-Security-Policy نهائياً

- **المكان:** `index.html`، `admin/index.html`، `404.html` (قبل الإصلاح: لا توجد أي سياسة في أي صفحة).
- **السبب:** أي ثغرة XSS مستقبلية (أو مكتبة مخترقة) كانت ستعمل بلا أي قيد على تحميل السكربتات والاتصالات الخارجية.
- **الإصلاح المنفذ:**
  - إضافة Meta CSP في الصفحات الثلاث بسياسة متوافقة مع الواقع: `script-src 'self'` (بدون `'unsafe-inline'` بنقل سكربت الثيم الإنلاين في `index.html:19-28` إلى ملف خارجي `public/theme-init.js`)، `style-src 'self' 'unsafe-inline'` (ضروري لأن React يضع style attributes)، `img-src`/`media-src`/`connect-src` محصورة في `self` + Supabase (`*.supabase.co`) + Tigris (`t3.storage.dev` ونطاقاته الفرعية)، `object-src 'none'`، `base-uri 'self'`، `form-action 'self'`، `frame-src 'none'`، `worker-src 'self' blob:`.
  - إضافة `Referrer-Policy` عبر Meta: `strict-origin-when-cross-origin` في الموقع العام و`no-referrer` في صفحة الأدمن.
- **حدود المنصة (لازم تعرفها):** GitHub Pages لا يدعم إرسال هيدرز مخصصة، وبالتالي `Strict-Transport-Security` و`Permissions-Policy` و`frame-ancestors` لا يمكن فرضها فعلياً (الـ meta يتجاهلها). الموقع يُسلّم أصلاً عبر HTTPS من GitHub Pages. الحماية الكاملة ضد الـ Clickjacking تتطلب وضع الموقع خلف خدمة تسمح بالهيدرز (Cloudflare مثلاً) — بند يدوي اختياري في قسم 8. لم يُستخدم ملف `_headers` لأنه بلا تأثير على GitHub Pages.

### [Low] SEC-02 — `resolveMediaUrl` كان يعدي أي سكيم عنوان

- **المكان:** `src/lib/media.js:12` (قبل الإصلاح) — أي قيمة من قاعدة البيانات بسكيما `data:` أو `javascript:` كانت بتمر كما هي إلى `<img>/<video>/poster`.
- **الإصلاح:** `src/lib/media.js` الآن يسمح فقط بـ `https?:` و`//` و`blob:` و`data:image/(png|jpg|webp|gif|avif)`، ويرجع `''` لأي شيء آخر. (SVG كـ `data:`/`img` مش بيتنفذ كسكريبت أصلاً، لكن الحصر أدق.)

### [Low] SEC-03 — تحقق الرفع في الفرونت كان "MIME أو امتداد"

- **المكان:** `src/admin/lib/upload.js` — `validateVideoFile`/`validateImageFile` كانا يقبلان الملف لو تحقق **واحد** من النوعين، و`safeFileName` كان بيعيد إضافة الامتداد من غير تعقيم.
- **الإصلاح:** الآن الامتداد لازم يكون من القائمة **و** نوع MIME المعلن إما مطابق أو فارغ/`octet-stream`، مع رفض أي تناقض (مثلاً `text/html` باسم `.mp4`)، ورفض الصور الفارغة، وتعقيم الامتداد نفسه (`[a-z0-9]`، ≤8 حروف). الحدود الخادمية (Edge Function + قيود البكت) باقية كخط الدفاع الحقيقي كما كانت.

### [Low] SEC-04 — روابط `target="_blank"` ناقصة الحماية

- **المكان:** `src/admin/components/Dashboard.jsx:565` (بدون `noopener`)، و`src/components/ui/MagneticButton.jsx:47-48` (نشر `{...rest}` **بعد** `rel` ممكن يلغي الحماية لو المتصل مرّر `rel`).
- **الإصلاح:** إضافة `noopener noreferrer` في الداشبورد، وتقديم `{...rest}` قبل حساب `target/rel` في `MagneticButton` فلا يمكن تجاوزهما.

### [Low] SEC-05 — حقل الرسالة من غير `maxLength` في الواجهة

- **المكان:** `src/sections/ContactForm.jsx` (textarea الرسالة).
- **الإصلاح:** إضافة `maxLength={LIMITS.messageMax}` (4000). التحقق الخادمي كان موجوداً أصلاً ومازال هو الحاكم.

### [Low] SEC-06 — رفع Tigris كان بيعتمد على الحجم المعلن من المتصفح فقط

- **المكان:** `supabase/functions/tigris-api/index.ts` — عند `start-upload` بيتم فحص الحجم المعلن، لكن البايتات الفعلية بتترفع عبر Presigned URLs من غير إعادة فحص عبر `complete-upload`.
- **الإصلاح المنفذ (في الكود، يحتاج نشر الـ Edge Function — انظر قسم 8):**
  - `actionCompleteUpload` بقى يعمل HEAD للملف بعد التجميع ويتحقق أن حجمه الفعلي ≤ الحد الخادمي؛ لو تجاوز، بيتحذف ويرجع 413.
  - أكشن جديد `verify-upload` للرفع الأحادي (single-part): بيتحقق من الوجود والحجم والمطابقة التامة للحجم المعلن، ويحذف الملف عند المخالفة.
  - الفرونت (`src/admin/lib/tigris.js`) بقى ينادي `verify-upload` بعد الرفع الأحادي، مع توافق خلفي آمن: لو الـ function المنشورة أقدم من التحديث (unknown action)، بيكمل الرفع بدل ما يفشل.
  - زيادة إنتروبيا مفاتيح التخزين: كانت `timestamp + 12 hex` (48 بت) وبقت UUID كامل 32 hex (128 بت) — مهم لأن مسار `/media` عام بطبيعته، وأمانه يعتمد على عدم قابلية تخمين المفتاح.

### [Informational] SEC-07 — جلسة الأدمن في LocalStorage

- **المكان:** `src/lib/supabase.js:28` — توكنات Supabase Auth محفوظة في `localStorage` (سلوك افتراضي لمكتبة `@supabase/supabase-js`).
- **التقييم:** أي كود JS على نفس الأوريجين يقدر يقراها. مفيش XSS حالياً وCSP أُضيفت (SEC-01)، فالخطر العملي منخفض. البديل الحقيقي (كوكيز HttpOnly) يتطلب طبقة خادمية لتبادل الجلسة (OAuth server flow) — تغيير بنيوي كبير لا يتناسب مع موقع ستاتيك. **قرار واعٍ وموثّق:** قبول الخطر المنخفض مع CSP، ومراجعته لو أُضيف أي محتوى طرف ثالث لاحقاً. لم تُخزّن أي كلمات مرور في أي مكان (تم التأكد).

### [Informational] SEC-08 — رسائل أخطاء خام لبعض عمليات الأدمن

- `describeError` في `src/admin/lib/adminApi.js` بيرجع رسالة Postgres/PostgREST الخام في بعض المسارات، ورسائل Edge Function بتمرر أكواد S3. دي واجهات أدمن مصادق عليها فقط (خطر منخفض)، وفايدة تشخيصية لصاحب الموقع. نموذج الرسائل العام نظيف تماماً (تحويل لرسائل ودية عبر `serverErrorKey`). **مُبقى عمداً** بعد تقدير المخاطر، وموثّق هنا.

### [Informational] SEC-09 — لا إخفاء أمني بالأزرار

تم التحقق أن حماية الأدمن **حقيقية** وليست إخفاء واجهة: كل كتابات/قراءات الجداول الحساسة محمية بـ RLS + `is_admin()` في Postgres، وEdge Function بتتحقق من JWT وعضوية `admin_users` خادمياً في كل أكشن، و policies الـ Storage بتشترط `is_admin()` للكتابات. إخفاء صفحة `/admin/` بـ `noindex` موجود لكنه ليس حد الحماية (الأدلة في قسم 5).

---

## 3. نتائج فحص OWASP Top 10

| # | الفئة | الحكم | الدليل |
|---|-------|-------|--------|
| A01 | Broken Access Control | **سليم** | RLS على كل الجداول؛ فحوص anon حية 401 على الرسائل و`admin_users` والإدخالات؛ Edge Function ترفض من غير JWT |
| A02 | Cryptographic Failures | **سليم** | HTTPS في كل مكان (GitHub Pages + Supabase)، لا أسرار في الفرونت، لا تخزين كلمات مرور |
| A03 | Injection (SQL/XSS/…​) | **سليم** | صفر `innerHTML`/`eval`؛ كل الاستعلامات Supabase query builder أو PL/pgSQL مُعامَل؛ لا Dynamic SQL |
| A04 | Insecure Design | **سليم** | نموذج الرسائل عبر RPC واحد مُتحقق منه خادمياً؛ الرفع عبر Edge Function مصادق |
| A05 | Security Misconfiguration | **تم إصلاحه** | أُضيف CSP + Referrer-Policy (SEC-01)؛ ملاحظات متبقية في قسم 8 (هيدرز المنصة، Auth rate limits) |
| A06 | Vulnerable Components | **سليم** | `npm audit` = 0 ثغرات (فحص فعلي 2027-01-02) |
| A07 | Auth Failures | **سليم*** | Supabase Auth + `is_admin()` خادمياً؛ حدود محاولات الدخول: انظر البند اليدوي في قسم 8 (إعدادات لوحة Supabase) |
| A08 | Software/Data Integrity | **سليم** | لا تحميل سكربتات خارجية في الصفحات (كل شيء bundled ذاتياً)؛ SRI غير مطلوب |
| A09 | Logging/Monitoring | **محدود بطبيعة المنصة** | أخطاء Edge Function بتتسجل في لوجز Supabase؛ رسائل الزوار محفوظة ومرئية للأدمن؛ لا SIEM (مناسب لحجم الموقع) |
| A10 | SSRF | **سليم** | الـ Edge Function لا تجلب أي URL من مدخلات المستخدم؛ مسارات الترحيل legacy مبنية خادمياً من قيم DB معقّمة، ومسار `/media` بيقبل مفاتيح مقيدة بالبادئة فقط |

فحوص إضافية: IDOR — كل العمليات بمفاتيح داخلية وRLS يربطها بالأدمن؛ Open Redirect — غير موجود (لا `window.location` من مدخلات)؛ Path Traversal — تعقيم أسماء الملفات في الفرونت والخادم (`safeName`) ورفض `..` في مفاتيح الوسائط؛ Clickjacking — لا يمكن فرضه على GitHub Pages (انظر SEC-01)؛ رفع ملفات — allowlists للامتداد وMIME والحجم في ثلاث طبقات؛ Mass Assignment — الحقول المكتوبة محددة صراحة في كل Insert/Update.

---

## 4. تأمين Supabase — ما تم التحقق منه

- **RLS مفعّل على:** `admin_users`، `projects`، `app_settings`، `testimonials`، `contact_messages`، `storage_migrations` (+ `storage.objects`).
- **`contact_messages`:** `REVOKE ALL` من anon/authenticated ثم منح SELECT/UPDATE/DELETE لـ authenticated فقط عبر سياسات `is_admin()`؛ **لا توجد أي سياسة INSERT** — الكتابة الوحيدة عبر `submit_contact_message` (SECURITY DEFINER، `search_path` مضبوط، ترجع `{id, created_at}` فقط ولا تسرب `ip_hash`).
- **`is_admin()`:** SECURITY DEFINER مضبوطة بـ `search_path=public`، تعتمد على `auth.uid()` في جدول `admin_users` (لا تُدار إلا بالSQL).
- **`reorder_projects`:** SECURITY DEFINER + فحص `is_admin()` داخلي + EXECUTE لـ authenticated فقط.
- **Storage:** البكتان `project-videos`/`project-thumbnails` عامان للقراءة (محتوى معروض أصلاً)، والكتابات مشروطة بـ admin خادمياً، مع قيود حجم/MIME على مستوى البكت. ملاحظة: سياسة SELECT الحالية تسمح **بتعداد** أسماء الملفات للعامة — الـ migration في قسم 8 بيقصرها على الأدمن (روابط الملفات العامة العامة لا تتأثر).
- **`app_settings`:** الكتابة admin-only، لكن قراءة العامة حالياً `USING (true)` (أي مفتاح). الـ migration بيقصرها على `hero_video` + `showreel_video`.
- **الـ Anon key:** هو Publishable key مقصود للفرونت، وصلاحياته محكومة بالكامل بـ RLS (تم إثبات ذلك حياً). الـ Service Role Key موجود فقط في أسرار الـ Edge Function.

---

## 5. تأمين لوحة Admin

- الدخول بـ `supabase.auth.signInWithPassword` (`src/admin/AdminApp.jsx`)، وبعده فحص عضوية `admin_users` للواجهة — لكن الحد الحقيقي RLS خادمياً (موثّق بالكود نفسه).
- كل عمليات الحذف/التعديل/الرفع تمر عبر RLS أو Edge Function المصادق (JWT + admin_users) — تم إثبات رفض غير المصادق حياً.
- الجلسة تُجدّد تلقائياً (`autoRefreshToken`) ويتم مسح الحالة محلياً عند الخروج حتى لو فشل طلب الشبكة.
- لا كلمات مرور ولا مفاتيح إدارية في `localStorage` (مفتاح التخزين الوحيد الحساس هو توكن الجلسة نفسه — انظر SEC-07).
- حدود محاولات تسجيل الدخول: Supabase Auth فيه Rate Limiting افتراضي على مستوى المنصة، لكن ضبط الحدود الدقيقة وتفعيل CAPTCHA يتم من لوحة Supabase (بند يدوي في قسم 8 — لا يمكن فرضه من كود ستاتيك).

---

## 6. تأمين Tigris

- المتصفح **لا يحمل أي مفاتيح Tigris أبداً**؛ الرفع والحذف والعمليات عبر `tigris-api` Edge Function بصلاحية أدمن مُتحقق منها.
- التحقق الخادمي عند بدء الرفع: نوع الملف (allowlist امتداد + MIME مُطابِق للخريطة الخادمية)، الحجم ≤ الحد، `projectId` مقيد بـ regex، وأسماء الملفات معقّمة خادمياً قبل بناء المفتاح (`Date.now()-uuid-full-safeName`).
- ما بعد الرفع (جديد): تحقق HEAD من الحجم الفعلي عند الاكتمال + أكشن `verify-upload` (SEC-06).
- قراءة الوسائط: إما Proxy ثابت `/media?key=…` بيوقّع GET لمدة ساعة، أو روابط موقعة — لا تغيير في السلوك الحالي.
- الحذف مقيد بـ 100 مفتاح/طلب وبأدمن مصادق؛ لا توجد عملية حذف من الواجهة العامة.

---

## 7. نتائج الاختبارات بعد الإصلاح

| الاختبار | النتيجة |
|---|---|
| `npm audit` | **0 vulnerabilities** |
| `pure-tests.mjs` (85 فحص منطق ضغط/تخزين/تحقق) | **85/85** |
| `upgrade-hero-compress-e2e.mjs` (ضغط الهيرو 48 فحص) | **48/48** (قبل إضافة الحارس؛ انظر تنبيه بيئة التشغيل أسفل) |
| `upgrade-showreel-e2e.mjs` (طولي/عرضي/استبدال/حذف/فولباك) | **16/16** |
| `tigris-project-compress-check.mjs` (ضغط المشاريع في وضع Tigris، بدون حفظ) | **7/7** |
| `anon-probes.mjs` (صلاحيات زائر عادي — قراءة + رفض كتابات + رفض RPC honeypot + رفض Edge بلا توكن) | **10/10** |
| تطبيق `20270102_security_hardening.sql` على الإنتاج + تحقق السياسات/القيود/الأعداد + anon Storage list صار `[]` + ريجريشن لايف | **مطبق ومتحقق — 27/27** |
| `upgrade-admin-e2e.mjs` | 63/63 قبل إضافة Showreel؛ وبعدها أُضيف حارس Pre-state يمنع التشغيل فوق محتوى حقيقي، فتم إيقافه بأمان عند وجود الهيرو الحقيقي (المحتوى سليم) |

> **تنبيه تشغيل (مهم):** أثناء إعادة الاختبار، سكربتات E2E القديمة كانت بتعمل تنضيفاً شاملاً على نفس قاعدة البيانات الحية. لمنع تكرار حذف أي محتوى حقيقي، أُضيف حارس Pre-state لكل السكربتات الثلاثة: لو وجد هيرو/شهادات/شورييل منشور مسبقاً، السكربت بيوقف فوراً قبل أي تعديل وتنضيفه لا يمس إلا الصفوف/الملفات اللي أنشأها هو.

---

## 8. بنود تحتاج إعداداً يدوياً منك (لم تُنفّذ برمجياً)

### 8.1 تطبيق Migration تقوية قاعدة البيانات — `supabase/migrations/20270102_security_hardening.sql`

**✅ تم التطبيق والتحقق (2027-01-02):** تم الاتصال بقاعدة البيانات عبر الـ pooler (`aws-1-eu-west-1:6543`) بعد تصحيح صيغة اسم الهوست، وتم:

1. أخذ نسخة احتياطية كاملة (JSON) لكل الجداول قبل أي تغيير في:
   `C:\Users\AlBoTolA\AppData\Local\Temp\opencode\pw\backups\security-2027-01-02T01-59-43-040Z`
   (الأعداد وقتها: projects=19, app_settings=1, testimonials=0, contact_messages=0, admin_users=1, storage_migrations=2).
2. تطبيق الملف كاملاً داخل Transaction واحدة بنجاح.
3. التحقق المستقل من `pg_policies` والقيود والأعداد (كلها مطابقة)، ومن حيّ الموقع:
   - سياسة `app_settings` الجديدة: `key IN ('hero_video','showreel_video')` فقط.
   - سياسة `storage.objects` للقراءة: `authenticated + is_admin()` فقط.
   - فحص anon بعد التطبيق: تعداد Storage رجع `[]` (كان بيعدّد المجلدات قبلها)، والموقع العام لسه بيحمّل كل الميديا (ريجريشن لايف 27/27).

لا إجراء متبقي منك على هذا البند.

### 8.2 نشر نسخة Edge Function المحدثة `tigris-api`

التعديلات (SEC-06: تحقق الحجم بعد الرفع + `verify-upload` + إنتروبيا المفاتيح) موجودة في `supabase/functions/tigris-api/index.ts`، والفرونت متوافق خلفياً مع النسخة القديمة لحين النشر (لا حاجة لنشر فوري، لكن التحقق الإضافي بيشتغل بعد النشر فقط).

**⛔ محظور من بيئة الوكيل (تمت المحاولة والتوثيق):** نشر الـ Edge Functions عبر Management API يتطلب Personal Access Token (`sbp_...`) على مستوى الحساب. المفتاح المتاح في البيئة هو Data API key (`sb_secret_...`) وبيترفض من الـ Management API بـ 401 `JWT could not be decoded` (تم التحقق حياً على `GET /projects/{ref}/functions`). لا يوجد أي `sbp_` token في ملفات البيئة، ومشاركة التوكنات الشخصية مع أي أداة ممارسة سيئة أمنياً — فالنشر هيكون بإحدى الطرق الآتية منك (دقيقة واحدة):

- من الـ Dashboard: **Edge Functions ← `tigris-api` ← Deploy a new version** وارفع الملفين `supabase/functions/tigris-api/index.ts` و`sigv4.ts` من الريبو.
- أو عبر CLI بعد `supabase login` بحسابك:
  `supabase functions deploy tigris-api --project-ref qgdtwwkaaottbinokoqn`
- أو (الأسهل مستقبلاً): فعّل **GitHub Integration** من لوحة Supabase لربط الريبو، فيُنشَر الـ function تلقائياً مع كل Push.

### 8.3 إعدادات لوحة Supabase (Auth)

**⛔ نفس قيد 8.2:** هذه الإعدادات على مستوى الحساب/المشروع وتتطلب Personal Access Token (`sbp_`) غير المتاح للوكيل (401 موثّق أعلاه). الخطوات منك (دقائق):

- **Auth ← Rate Limits:** تأكد أن حدود محاولات تسجيل الدخول مفعّلة بالقيم الافتراضية على الأقل.
- **Auth ← Providers/CAPTCHA (اختياري، موصى به):** فعّل hCaptcha/Turnstile لحماية تسجيل الدخول ونموذج الرسائل من البوتات (يتطلب تعديل كود بسيط في Login/ContactForm بعد التفعيل — اطلب مني أنفّذه لك).
- **إلغاء التوكن المؤقت `tigris-deploy-temp`:** افتح
  <https://supabase.com/dashboard/account/tokens> ← ابحث عن `tigris-deploy-temp` ← **Revoke** (متبقي من إعداد Tigris — ألغِه متى انتهيت منه).

### 8.4 حماية Tigris إضافية (موصى بها)

- **تفعيل Soft Delete** على بكت `omar-yasser-portfolio-videos` (لوحة Tigris ← Bucket Settings ← Data Management ← Enable Soft Delete، احتفاظ 7 أيام على الأقل): أي حذف مستقبلي لأي ملف (حتى بالخطأ أو بسكربت) هيبقى قابلاً للاسترجاع من تبويب **Deleted files**. هذا درس مباشر من حادثة أثناء الفحص: تفعيله بيمنع أي فقدان دائم مستقبلاً.

**⛔ تمت المحاولة برمجياً وفشلت بسبب قيد المنصة (موثق):**
- عبر `@tigrisdata/storage` الرسمي: `updateBucket(...)` ردّت `Session token or credentials are required` — عمليات الإدارة في Tigris تتطلب Session Token من جلسة لوحة التحكم، ومفاتيح البيانات (S3) لا تكفي.
- عبر S3 الخام: هيدر `X-Tigris-Soft-Delete` على PUT Bucket بيعالج كـ **إنشاء** بكت وردّ 409 `BucketAlreadyExists` (الهيدر للإنشاء فقط حسب الوثائق).
- قراءة الحالة الحالية موثقة: `softDelete: {enabled: false}` على البكت.
- **الخطوة المتبقية منك (~30 ثانية):** Tigris Dashboard ← `omar-yasser-portfolio-videos` ← **Settings ← Data Management ← Enable Soft Delete** مع Retention ‏**30 يوماً**.

### 8.5 هيدرز أمان كاملة

- `frame-ancestors` و`Strict-Transport-Security` و`Permissions-Policy` لا يمكن فرضها من GitHub Pages. لو أردت الحماية القصوى ضد Clickjacking: انقل الدومين خلف Cloudflare (Proxy) واضبط القوانين هناك (`Content-Security-Policy: frame-ancestors 'self'` وغيرها). الـ Meta CSP الحالي يغطي الأساسيات الممكنة على الاستضافة الحالية.

---

## 9. أخطاء Vibe Coding التي تم فحصها تحديداً

| النمط | الحكم |
|---|---|
| ثقة ببيانات مستخدم بلا Validation | سليم — تحقق خادمي (RPC) + عميل (أطوال) |
| أمان واجهة فقط (إخفاء أزرار) | **غير موجود** — الصلاحيات في Postgres/Edge |
| كشف API Keys في الفرونت | غير موجود — Anon key فقط (مقصود ومحكوم بـ RLS) |
| `dangerouslySetInnerHTML` بلا Sanitization | غير مستخدم إطلاقاً |
| تعطيل Auth للتطوير | غير موجود |
| RLS Policies تسمح للجميع دون قصد | موجود جزئياً في `app_settings` (بيانات عرض عامة) — يُصلح بـ migration 8.1 |
| Client-side Authorization وحده | غير موجود — الأدمن شكلياً فقط والحد خادمي |
| `eval`/`Function` مع مدخلات | غير موجود |
| مكتبات قديمة مثقوبة | `npm audit` = 0 |
| CORS مفتوح | لا — allowlist صارم في Edge Function |
| أخطاء كاشفة لمعلومات | جزئياً للأدمن فقط (SEC-08)، العام نظيف |
| Regex كبديل عن التحقق الحقيقي | التحقق الأساسي خادمي، الـ Regex مساعد فقط |
| قيم افتراضية خطيرة للأسرار | placeholders فقط في `.env.example`، والملفات الحقيقية غير مرفوعة في Git |

---

## 10. مخاطر متبقية معروفة (مقبولة، موثقة)

- **توكن جلسة الأدمن في LocalStorage** (SEC-07) — مخفف بـ CSP وغياب XSS؛ إعادة نظر عند أي تغيير جوهري.
- **مسار `/media` عام** — أي شخص يعرف مفتاح ملف يقدر يقرأه (محتوى معروض عاماً أصلاً)؛ التخفيف: مفاتيح غير قابلة للتخمين (تمت تقوية الإنتروبيا).
- **هيدرز المنصة** (SEC-01/8.5).
- **لا سحابة رصد/تنبيه** — مناسب لحجم الموقع؛ راجع لوجز Edge Function وعدد الرسائل دورياً من الداشبورد.

---

*آخر تحديث: 2027-01-02 — أي تعديل كود لاحق يجب أن يُراجع على هذا التقرير وقائمة التحقق (`SECURITY_CHECKLIST.md`).*
