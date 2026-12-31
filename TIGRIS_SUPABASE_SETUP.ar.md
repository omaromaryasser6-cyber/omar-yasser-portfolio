# دليل تشغيل Tigris + Supabase — تخزين الفيديو الكبير ورسائل «تواصل معي»

> دليل عملي بالعربية لتشغيل الترقية الجديدة:
> **(1)** تخزين الفيديوهات والصور المصغّرة الجديدة على **Tigris** (متوافق مع S3) عبر Edge Function آمنة،
> **(2)** قسم «تواصل معي» العام وصندوق رسائل العملاء في لوحة التحكم.
>
> كل ما في هذا الدليل إضافي وآمن: لا حذف لجداول أو ملفات قديمة، والوضع الافتراضي يبقى Supabase Storage كما هو تمامًا حتى تُفعّل Tigris يدويًا.

---

## 1. صورة سريعة: إيه اللي اتغير؟

```
زائر الموقع ──► نموذج «تواصل معي» ──► Supabase RPC آمنة ──► جدول contact_messages
                                                                  ▲ (RLS: الأدمن فقط يقرأ)
أدمن اللوحة ──► لوحة Customer messages (Realtime + Polling) ───────┘

أدمن اللوحة ──► tigris-api Edge Function (مفاتيح Tigris + service_role هنا فقط)
                        │  SigV4 + روابط موقّتة
                        ▼
                     Tigris Bucket (فيديو حتى 500 MB + رفع مجزّأ واستكمال)
```

- **الوضع الافتراضي** (`VITE_STORAGE_PROVIDER` غير مضبوط أو `supabase`): كل شيء يعمل كما كان — رفع Supabase Storage مع ضغط المتصفح.
- **وضع Tigris** (`VITE_STORAGE_PROVIDER=tigris`): الفيديوهات والصور المصغّرة **الجديدة** ترفع إلى Tigris مباشرة من المتصفح عبر روابط موقّعة قصيرة العمر من الدالة؛ لا تمر الملفات عبر الدالة (إلا نسخ الملفات القديمة أثناء الترحيل).
- ملفات Supabase القديمة **لا تُحذف تلقائيًا أبدًا**؛ ترحّلها يدويًا من لوحة Storage مع إمكانية Rollback في أي وقت.

---

## 2. تشغيل SQL (مرة واحدة — آمن وقابل لإعادة التشغيل)

الملف:

```
supabase/migrations/20261231_tigris_storage_and_contact_messages.sql
```

**على مشروعك الحالي `qgdtwwkaaottbinokoqn` تم تطبيقه بالفعل** (في 31 ديسمبر 2026) وأُعيد تطبيقه بنجاح دون أي تغيير على البيانات الموجودة. هذا القسم للمرجعية أو عند إعداد مشروع جديد.

طريقة التشغيل:

1. افتح **Supabase Dashboard** ← مشروعك ← **SQL Editor** ← **New query**.
2. الصق محتوى الملف كاملًا واضغط **Run**.
3. النتيجة المتوقعة: `Success. No rows returned` (السكربت Idempotent — تشغيله مرة ثانية لا يكرر أو يحذف شيئًا).

ماذا يضيف السكربت؟

| الإضافة | الوظيفة |
|---|---|
| عمودا `projects.video_storage` و`projects.thumbnail_storage` | تصنيف مكان الملف: `supabase` / `tigris` / `bundled` |
| جدول `storage_migrations` | سجل كل عمليات نسخ القديم إلى Tigris + بيانات التراجع |
| جدول `contact_messages` | رسائل الزوار (`id, name, email, subject, message, created_at, is_read` + `ip_hash` للحد من السبام) |
| دالة `submit_contact_message(...)` | SECURITY DEFINER: تحقق + Honeypot + حد زمني + Rate limit + منع تكرار، ولا تُرجع إلا `id, created_at` |
| سياسات RLS | الزائر: لا قراءة/كتابة مباشرة للجداول؛ الأدمن فقط يقرأ/يعدل/يحذف الرسائل وسجل الترحيل |
| منشور Realtime | إضافة `contact_messages` إلى `supabase_realtime` إن وُجد (مع Polling احتياطي كل 20 ثانية) |
| صلاحيات | `service_role` يقرأ `admin_users` ويكتب `projects` (تحتاجها الدالة) |

> ⚠️ لا تشغّل أي سكربت قديم أو `schema.sql` بنية «إعادة البناء» على قاعدة بياناتك الحية؛ الترحيل الجديد إضافي فقط.

---

## 3. إعداد Tigris (Bucket + مفاتيح + CORS)

### 3.1 إنشاء الحاوية والمفاتيح

1. سجّل الدخول إلى [Tigris Console](https://console.tigris.dev/) (أو أنشئ حسابًا — راجع صفحة الأسعار الرسمية لحدود الخطة المجانية الحالية).
2. أنشئ **Bucket** جديدًا باسم مثل `omar-yasser-videos` (اسم فريد عالميًا).
3. من إعدادات الوصول / **Access Keys** أنشئ مفتاحًا جديدًا:
   - **Access Key ID**
   - **Secret Access Key** — يظهر مرة واحدة فقط؛ احفظه فورًا.
4. الإعدادات الثابتة:
   - **Endpoint:** `https://t3.storage.dev`
   - **Region:** `auto`
   - الوضع الافتراضي في الكود هو **Virtual-hosted style**: `https://<bucket>.t3.storage.dev/...`
   - رابط القراءة العام الافتراضي: `https://<bucket>.t3.tigrisfiles.io/<key>`

### 3.2 هل الحاوية عامة أم خاصة؟

- **حاوية عامة (Public):** روابط التشغيل دائمة على `https://<bucket>.t3.tigrisfiles.io/...` — وهذا الوضع الافتراضي.
  - ملاحظة: بعض حسابات/المؤسسات الأحدث قد يُطلب منها توثيق الدفع قبل تفعيل الوصول العام. إن واجهت ذلك لديك خياران: توثيق الحساب، أو استخدام وضع الروابط الموقّتة (التالي).
- **حاوية خاصة (Private) بدون أي إعداد عام:** اضبط في أسرار الدالة:
  ```
  TIGRIS_USE_PRESIGNED_DOWNLOADS=true
  TIGRIS_DOWNLOAD_TTL_SECONDS=604800
  ```
  فتولّد الدالة روابط GET موقّتة لكل فيديو/صورة (الحد الأقصى المسموح به 90 يومًا = `7776000` ثانية). لوحة التحكم والموقع يعملان دون تغيير في الكود؛ تنتهي صلاحية الرابط وتُولّد الدالة رابطًا جديدًا عند الحاجة.

### 3.3 إعداد CORS (مهم جدًا للرفع والتشغيل من المتصفح)

المتصفح يرفع الأجزاء مباشرة إلى Tigris ويشغّل الفيديو عبر Range، لذا يجب السماح لأصل موقعك. في إعدادات CORS الخاصة بالـ Bucket أضف قاعدة مثل:

```json
{
  "CORSRules": [
    {
      "AllowedOrigins": [
        "https://omaromaryasser6-cyber.github.io",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
        "http://localhost:5173",
        "http://127.0.0.1:5173"
      ],
      "AllowedMethods": ["GET", "PUT", "POST", "DELETE", "HEAD"],
      "AllowedHeaders": ["*"],
      "ExposeHeaders": ["ETag", "Content-Range", "Content-Length", "Accept-Ranges"],
      "MaxAgeSeconds": 86400
    }
  ]
}
```

- `ETag` و`Content-Range` و`Accept-Ranges` في **ExposeHeaders** ضرورية لاستكمال الرفع المجزّأ وللبحث في الفيديو (Seeking).
- إن كانت لوحة Tigris لا توفر محرر CORS، يمكن تطبيقها عبر AWS CLI:
  ```bash
  aws s3api put-bucket-cors \
    --bucket omar-yasser-videos \
    --cors-configuration file://cors.json \
    --endpoint-url https://t3.storage.dev
  ```

---

## 4. متغيرات البيئة — فين كل متغير بالظبط؟

### 4.1 متغيرات الواجهة (تُبنى في الملفات الثابتة — عامة بطبيعتها)

في التطوير المحلي: ملف `.env.local` (موجود ومتجاهَل من Git).
في النشر على GitHub Pages: **Repository → Settings → Secrets and variables → Actions → Variables** (أو Secrets للأنون كي فقط).

| المتغير | مطلوب؟ | القيمة / الافتراضي |
|---|---|---|
| `VITE_SUPABASE_URL` | نعم (موجود) | `https://qgdtwwkaaottbinokoqn.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | نعم (موجود) | المفتاح العام `sb_publishable_...` |
| `VITE_STORAGE_PROVIDER` | لتفعيل Tigris | `tigris` — وأي قيمة أخرى/تركه = `supabase` |
| `VITE_TIGRIS_API_URL` | اختياري | افتراضيًا `<VITE_SUPABASE_URL>/functions/v1/tigris-api` |
| `VITE_TIGRIS_MAX_VIDEO_MB` | اختياري | `500` (يجب ألا يتجاوز حد الدالة) |
| `VITE_STORAGE_LIMIT_MB` | اختياري | `5000` في وضع Tigris (عداد تنبيهي للوحة فقط، ليس حد فوترة) |
| `VITE_BASE` | حسب النشر | `/omar-yasser-portfolio/` على GitHub Pages |

> 🚫 لا تضع أبدًا `TIGRIS_SECRET_ACCESS_KEY` أو `SUPABASE_SERVICE_ROLE_KEY` في أي متغير `VITE_*` أو في GitHub Variables — متغيرات `VITE_*` تُكتب حرفيًا في حزم الجافاسكربت العامة.

### 4.2 أسرار الدالة (Server-side فقط — لا تصل للمتصفح)

تُخزَّن في **Supabase Secrets**، وليس في GitHub ولا في الكود. الأسماء (نموذج في `.env.example`):

```bash
# Tigris
TIGRIS_ENDPOINT=https://t3.storage.dev
TIGRIS_REGION=auto
TIGRIS_BUCKET=omar-yasser-videos
TIGRIS_ACCESS_KEY_ID=...
TIGRIS_SECRET_ACCESS_KEY=...

# Supabase (نفس المشروع)
SUPABASE_URL=https://qgdtwwkaaottbinokoqn.supabase.co
SUPABASE_ANON_KEY=sb_publishable_...
SUPABASE_SERVICE_ROLE_KEY=sb_secret_...   # أو service_role JWT القديم

# اختياري
TIGRIS_PUBLIC_BASE_URL=                   # افتراضي https://<bucket>.t3.tigrisfiles.io
TIGRIS_USE_PRESIGNED_DOWNLOADS=false      # true للحاوية الخاصة
TIGRIS_DOWNLOAD_TTL_SECONDS=604800        # 7 أيام (الحد الأقصى 90 يومًا)
TIGRIS_MULTIPART_THRESHOLD_MB=16          # أكبر من هذا يستخدم Multipart
TIGRIS_PART_SIZE_MB=16                    # حجم الجزء (حد أدنى 5)
TIGRIS_UPLOAD_URL_TTL_SECONDS=900         # صلاحية رابط الرفع (15 دقيقة)
TIGRIS_MAX_VIDEO_MB=500
TIGRIS_MAX_IMAGE_MB=10
ALLOWED_ORIGINS=                          # قائمة مفصولة بفواصل؛ الافتراضي يشمل موقع GitHub و localhost
```

---

## 5. نشر Edge Function (مرة واحدة)

المتطلبات: [Supabase CLI](https://supabase.com/docs/guides/cli) و Node 20+.

```bash
# من جذر المشروع
supabase login
supabase link --project-ref qgdtwwkaaottbinokoqn

# 1) جهّز ملف أسرار محلي مؤقت (متجاهَل من Git): supabase/functions/.env
#    انسخ فيه القيم من القسم 4.2

# 2) ارفع الأسرار إلى Supabase
supabase secrets set --env-file supabase/functions/.env

# 3) انشر الدالة (ملف config.toml يعطّل JWT gateway لأن الدالة تتحقق بنفسها)
supabase functions deploy tigris-api
```

ملف `supabase/config.toml` يحتوي:

```toml
[functions.tigris-api]
verify_jwt = false
```

والدالة نفسها تتحقق من:
1. وجود جلسة أدمن صالحة (`/auth/v1/user` بالـ JWT).
2. وجود المستخدم في جدول `public.admin_users` عبر `service_role`.
3. أصل الطلب ضمن `ALLOWED_ORIGINS`.

### التحقق بعد النشر

```bash
curl "https://qgdtwwkaaottbinokoqn.supabase.co/functions/v1/tigris-api?action=health"
```

المتوقع:

```json
{"ok":true,"service":"tigris-api","configured":true,"storageConfigured":true,"supabaseConfigured":true, ...}
```

- `configured:false` مع `missingTigris` / `missingSupabase` يحدد بالضبط أي سر ناقص.
- فحص CORS من المتصفح: طلب OPTIONS من أصل موقعك يجب أن يرجع `204` مع `access-control-allow-origin: <origin>`.

### تشغيل الدالة محليًا (اختياري)

```bash
supabase functions serve tigris-api --env-file supabase/functions/.env
```

---

## 6. تفعيل وضع Tigris في الموقع المنشور

بعد نشر الدالة وضبط CORS:

1. GitHub → المستودع → **Settings → Secrets and variables → Actions → Variables**.
2. أضف/عدّل:
   - `VITE_STORAGE_PROVIDER` = `tigris`
   - `VITE_TIGRIS_API_URL` = اتركه فارغًا (الافتراضي يبنيه من `VITE_SUPABASE_URL`) أو ضع رابط الدالة الصريح.
   - `VITE_TIGRIS_MAX_VIDEO_MB` = `500`
   - `VITE_STORAGE_LIMIT_MB` = `5000`
3. اعمل **Run workflow** يدويًا من تبويب Actions (أو ادفع أي تحديث عادي على `main` بعد إذنك).
4. بعد النشر افتح `/admin/` → قسم **Storage**: يجب أن ترى شارة **Tigris · &lt;bucket&gt;** وعدّاد فيديوهات `00`.

للرجوع إلى السلوك القديم في أي وقت: احذف متغير `VITE_STORAGE_PROVIDER` (أو اجعله `supabase`) وأعد النشر. ملفات Tigris تبقى في مكانها، والمشاريع التي تشير إليها ستستمر بالعمل لأن روابطها محفوظة في قاعدة البيانات؛ لكن الرفع الجديد يعود إلى Supabase.

---

## 7. استخدام لوحة التحكم

### 7.1 رفع فيديو جديد

- **New project / Edit** → اختر الفيديو (MP4/WebM/MOV حتى 500 MB افتراضيًا).
- في وضع Tigris لا يوجد ضغط متصفح: يُرفع الملف كما هو بالجودة الأصلية.
- الملفات حتى عتبة الـ 16 MB تُرفع بطلب PUT واحد؛ الأكبر تُرفع **Multipart** بأجزاء 16 MB.
- شريط التقدم يعرض النسبة المئوية الحقيقية واسم الجزء (`Uploading part 2 of 4`).
- عند انقطاع الشبكة أو فشل جزء: تظهر رسالة واضحة، وعند الضغط على **Save مرة أخرى** يستأنف من الأجزاء المكتملة (نفس المفتاح — لا نسخ مكررة) عبر سجل استئناف محلي + `ListParts`.
- الغلاف (Thumbnail): يُلتقط تلقائيًا من الفيديو أو يُرفع يدويًا، ويُخزَّن في Tigris أيضًا في وضع Tigris.

### 7.2 لوحة Storage

- إجمالي المستخدم، عدد الفيديوهات، إجمالي الثمبنيل، المساحة المتبقية من العداد.
- كل فيديو: الحجم الحقيقي من Tigris (`ListObjectsV2`)، التاريخ، شارة **Used by &lt;project&gt;** أو **Unused file**، مع زر **Preview** و**Open project** أو **Delete** للملفات اليتيمة.
- البحث/الفلترة في المشاريع لا يؤثر على لوحة التخزين؛ القائمة تعرض الأحدث أولًا مع «Show all».

### 7.3 ترحيل فيديو قديم من Supabase إلى Tigris

في أسفل لوحة Storage قسم **Legacy Supabase files**:

1. كل مشروع ما زال يشير إلى Supabase Storage يظهر له صف (فيديو و/أو صورة).
2. اضغط **Migrate to Tigris**:
   - الدالة تنسخ الملف من Supabase إلى Tigris (نسخ مباشر من الخادم، مع Multipart للملفات الكبيرة).
   - تُحدَّث صفوف المشروع (`video_url`, `video_path`, `video_storage='tigris'`).
   - **ملف Supabase الأصلي يبقى كما هو دون أي حذف.**
   - يُسجَّل صف في `storage_migrations` مع المصدر والوجهة والحجم.
3. يبقى الصف في القسم مع زر **Roll back** — التراجع يعيد المشروع إلى رابط Supabase الأصلي ومساره وحالته، ويترك نسخة Tigris (التي تظهر بعدها كملف **Unused** يمكن حذفه بزر Delete).
4. إن غيّرت ميديا المشروع يدويًا بعد الترحيل، يرفض التراجع بـ `project_changed` حمايةً لملف أحدث.
5. **Migration history** تعرض كل العمليات (Copied/Reverted) بالأحدث أولًا.

> فيديوهات الموقع المضمّنة مع الكود (18 مشروعًا) مصنفة `bundled` ولا تظهر للترحيل؛ فقط الملفات المرفوعة فعلًا إلى Supabase Storage (مشروع واحد حاليًا: «advice content»).

### 7.4 صندوق رسائل العملاء (Customer messages)

- زر **Messages** في الشريط العلوي مع شارة حمراء بعدد غير المقروء ونبضة تنبيه.
- اللوحة تعرض الرسائل من الأحدث للأقدم: الاسم، البريد (إن وُجد)، الموضوع، مقتطف، التاريخ.
- بحث فوري، فلتر **All / Unread / Read** بعدّادات، وحالة فارغة واضحة.
- فتح الرسالة يعلّمها مقروءة تلقائيًا؛ يمكن التبديل مقروء/غير مقروء، والحذف بتأكيد.
- تحديث فوري عبر **Supabase Realtime** مع فحص احتياطي كل 20 ثانية عند عودة التبويب للظهور؛ وزر صوت اختياري للتنبيه.
- اللوحة إنجليزية بالكامل كما بقية لوحة التحكم؛ رسائل الزوار نفسها تُعرض بنصها الأصلي.

---

## 8. نموذج «تواصل معي» العام

- موجود في نهاية الموقع بعنوان **«تواصل معي»** حرفيًا (في النسختين العربية والإنجليزية) مع `data-testid="contact-title"`.
- الحقول: الاسم (مطلوب)، البريد (اختياري لكن يُتحقق من صحته إن كُتب)، الموضوع (اختياري)، الرسالة (مطلوبة، 10–4000 حرف).
- الحماية:
  - حقل مصيدة مخفي (Honeypot).
  - حد أدنى لزمن التعبئة (≈ ثانية) ورفض الأزمنة غير المعقولة.
  - حد المعدل: 5 رسائل / 10 دقائق، ورسالة واحدة / 15 ثانية لكل IP (تُخزَّن بصيغة MD5 مملحة، لا يُخزَّن الـ IP الخام).
  - منع الرسالة المكررة خلال دقيقتين.
  - تنظيف أحرف التحكم وحدود الأطوال.
- بعد النجاح تظهر رسالة تأكيد، ويبرد النموذج 15 ثانية قبل إرسال آخر.
- الزائر لا يستطيع قراءة أو تعديل أو حذف أي رسالة (لا صلاحيات مباشرة على الجدول إطلاقًا؛ كل الكتابة عبر الـ RPC).

---

## 9. الحدود والمساحات — الواقع قبل التفعيل

- **عداد 5000 MB** في وضع Tigris هو حد تنبيهي من الواجهة فقط (`VITE_STORAGE_LIMIT_MB`)؛ الحد الحقيقي للتخزين والخروج (Egress) هو خطة Tigris لديك — راجع [أسعار Tigris](https://www.tigrisdata.com/pricing/) للأرقام الحالية قبل رفع ملفات ضخمة.
- حد الملف في الدالة افتراضيًا **500 MB فيديو / 10 MB صورة** (`TIGRIS_MAX_VIDEO_MB`)؛ ارفعه إن احتجت بشرط أن تسمح خطة Tigris واتصال الرفع.
- روابط الرفع الموقّتة صالحة 15 دقيقة افتراضيًا (قابلة للضبط حتى 7 أيام)؛ روابط القراءة الموقّتة حتى 90 يومًا.
- Supabase الخطة المجانية (وقت كتابة الدليل): حوالي **1 GB Storage** و**50 MB حد للملف** و**500 MB قاعدة بيانات** — وهذا سبب بقاء وضع `supabase` الافتراضي بضغط المتصفح، وسبب توفّر وضع Tigris للملفات الأكبر. راجع [أسعار Supabase](https://supabase.com/pricing) للأرقام المحدثة.
- الدوال Edge لها حدود استدعاء/ذاكرة/زمن تنفيذ حسب خطة Supabase؛ عمليات الترحيل الكبيرة جدًا تتم على دفعات Multipart وتتجنب تحميل الملف كاملًا في ذاكرة الدالة عند الإمكان.

---

## 10. استكشاف الأخطاء

| العرض | السبب / الحل |
|---|---|
| `not_configured` / `missingTigris` | أسرار Tigris ناقصة أو لم تُرفع: `supabase secrets list` ثم أعد `supabase secrets set`. |
| `admin_check_failed` (502) | تأكد من تشغيل أحدث SQL (يمنح `service_role` صلاحية قراءة `admin_users` والكتابة في `projects`). |
| `origin_not_allowed` (403) | أضف أصل موقعك إلى `ALLOWED_ORIGINS` في أسرار الدالة ثم أعد النشر. |
| فشل رفع الجزء مع خطأ CORS / ETag | راجع CORS في Tigris ووجود `ETag` في `ExposeHeaders` و`AllowedHeaders: *`. |
| الفيديو لا يبحث (Seeking) / لا يعمل | تأكد أن الاستجابة تدعم Range (الدالة/الرابط العام) وأن CORS يكشف `Content-Range` و`Accept-Ranges`. في الوضع الخاص استخدم روابط القراءة الموقّتة. |
| `file_too_large` (413) | الملف أكبر من `TIGRIS_MAX_VIDEO_MB` أو `VITE_TIGRIS_MAX_VIDEO_MB`؛ ارفع الحدين معًا. |
| رسالة «Press Save again to resume» | فشل جزء مؤقت؛ اضغط Save مجددًا — نفس المفتاح يُستأنف دون نسخ مكررة. |
| رسائل اللوحة لا تتحدث لحظيًا | Realtime غير مفعّل على الجدول؛ الفحص الاحتياطي كل 20 ثانية يعمل، أو شغّل Realtime من Database → Publications. |
| `contact_invalid` / `contact_spam` / `contact_rate_limited` | رفض طبيعي من الـ RPC (حقول/سبام/معدل)؛ الواجهة تعرض رسالة مناسبة. |
| بعد تغيير أسرار الدالة ما زالت قديمة | الأسرار تُقرأ عند الطلب؛ إن لزم أعد النشر: `supabase functions deploy tigris-api`. |
| الموقع لا يرى Tigris بعد النشر | تأكد أن متغير GitHub اسمه `VITE_STORAGE_PROVIDER` وقيمته `tigris` وأن الـ Workflow أعاد البناء (ولم يُستخدم كاش قديم). |

---

## 11. قائمة أمان سريعة

- [ ] مفاتيح Tigris و`SUPABASE_SERVICE_ROLE_KEY` في Supabase Secrets فقط.
- [ ] `.env.local` و`supabase/functions/.env` غير مرفوعين (موجودان في `.gitignore`).
- [ ] CORS مقصور على أصول موقعك و localhost — ليس `*` مع أوراق اعتماد.
- [ ] لا توجد سياسات RLS مفتوحة للقراءة على `contact_messages` أو `storage_migrations`.
- [ ] مفاتيح الـ GitHub Actions متغيرات عامة فقط؛ لا أسرار خادم في `VITE_*`.
- [ ] بعد أول ترحيل ناجح وراجعت التشغيل، يمكنك لاحقًا حذف ملفات Supabase اليتيمة يدويًا من لوحة Storage فقط — النظام لن يحذفها تلقائيًا.

---

## 12. نتائج الاختبار المحلي لهذه الترقية

- **31/31** فحصًا حيًا لقاعدة Supabase الحقيقية: صلاحيات الزائر، التحقق من الرسائل، Rate limit، منع التكرار، دورة الأدمن كاملة، وتنظيف كل بيانات الاختبار.
- **99/99** فحصًا تكامليًا للدالة ضد محاكي Tigris/S3 محلي يتحقق من توقيع SigV4 بشكل مستقل: CORS، المصادقة، رفع مفرد ومجزّأ، إعادة توقيع الأجزاء، الاستكمال، Abort، الحذف، روابط القراءة الموقّتة، الترحيل والتراجع وحماية `project_changed`.
- اختبار متصفح E2E على بناء إنتاجي بوضع Tigris: رفع صغير، رفع مجزّأ بحقن فشل جزء ثم الاستئناف، تقدم النسبة، تشغيل وبحث عبر Range، تعديل البيانات، معاينة Storage، حذف المشروع والملفات، الثبات بعد إعادة التحميل، ترحيل ملف حقيقي (19.2 MB) ثم التراجع وحذف النسخة اليتيمة، وتجاوب الموبايل.

> الاختبارات الآلية استخدمت محاكي S3 محلي لأن مفاتيح Tigris الحقيقية غير متوفرة بعد؛ يبقى اختبار رفع/تشغيل حقيقي على Tigris بعد إدخال المفاتيح خطوة تحقق أخيرة قبل الاعتماد الكامل.
