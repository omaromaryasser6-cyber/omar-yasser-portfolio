# Omar Yasser — Portfolio

A cinematic, motion-led portfolio for **Omar Yasser**, Video Editor & Motion Graphics Designer.

Built with **React 19 + Vite 6**, animated with **GSAP + ScrollTrigger**, smooth-scrolled with **Lenis**, and styled with hand-written CSS. Every video, poster, font and image is served locally from `public/assets` — no third-party video hosts, no remote fonts, no embed iframes.

> 🌐 **الموقع المنشور:** <https://omaromaryasser6-cyber.github.io/omar-yasser-portfolio/>
> 🔐 **لوحة التحكم:** <https://omaromaryasser6-cyber.github.io/omar-yasser-portfolio/admin/>
> 💻 **المستودع:** <https://github.com/omaromaryasser6-cyber/omar-yasser-portfolio>

---

## Quick start

Requires **Node.js 20+** (npm) on Windows.

```powershell
npm.cmd install        # PowerShell blocks npm.ps1, so use npm.cmd
npm.cmd run dev        # http://127.0.0.1:5173/
```

Production build and local preview:

```powershell
npm.cmd run build      # outputs to dist/
npm.cmd run preview    # http://127.0.0.1:4173/
```

The site is a static multi-page app (`/` + `/admin/`): `dist/` can be deployed to any static host (Netlify, Vercel, GitHub Pages, Cloudflare Pages, cPanel, …). Set `VITE_BASE` (e.g. `/my-repo/`) when deploying inside a sub-folder; the GitHub Actions workflow resolves it automatically for Pages.

---

## لوحة التحكم (Admin Dashboard) — بالعربية

يحتوي المشروع على لوحة تحكم كاملة ومحمية بكلمة مرور على المسار **`/admin/`** (أو `/<اسم-المستودع>/admin/` على GitHub Pages)، مدعومة بـ **Supabase** (Auth + Postgres + Storage + RLS):

- تسجيل دخول حقيقي عبر Supabase Auth، وصلاحيات كتابة محصورة في جدول `admin_users` عبر سياسات RLS على قاعدة البيانات نفسها (لا توجد كلمات مرور في كود الواجهة).
- إضافة وتعديل وحذف المشاريع، رفع الفيديو (مع كشف المدة والأبعاد والاتجاه وغلاف تلقائي WebP) أو استبداله، العنوان والوصف والتصنيف والوسوم.
- النشر كمسودة أو مباشرة، التمييز (Featured)، إضافة/إزالة من شريط Selected Reels، والترتيب بالسحب أو الأسهم لقسمي Work و Reels.
- **ضغط فيديو تكيّفي (Adaptive Video Compression) قبل الرفع:** داخل محرر المشروع قائمة **Compression target**: `Auto` (أفضل جودة ممكنة ضمن المساحة المتاحة فعلًا) أو حجم مستهدف محدد: **500 KB · 1 MB · 5 MB · 10 MB · 20 MB · 30 MB · 47 MB**. المحرر يحلّل الفيديو (المدة، الدقة، الاتجاه، حركة/تفاصيل الصورة) ويختار تلقائيًا الدقة ومعدل بت الفيديو والصوت، ويعرض «خطة الضغط» قبل البدء (الدقة، kbps، الحجم المتوقع، تقييم الجودة). لو كان الوصول للهدف يعني جودة غير مقبولة (فيديو طويل وهدف صغير جدًا) **لا يبدأ الضغط** ويظهر تحذير واضح مع اقتراح أكبر حجم مناسب وزر لاختياره. زر **Compress & compare** ينشئ نسخة مضغوطة داخل المتصفح ويعرض **الأصل مقابل المضغوط** جانبًا إلى جانب للمعاينة قبل الرفع، ثم يُعاد استخدام نفس النسخة عند الحفظ (بدون ضغط ثانٍ). الناتج دائمًا **MP4 (H.264 + AAC)** بمقاس زوجي، بنفس الاتجاه والأبعاد النسبية والمدة ومزامنة الصوت، مع تدوير الفيديو المُدوَّن في البيانات إلى بكسل فعلي (بدون بيانات rotation)، ودون تكبير الفيديوهات الصغيرة. التقدّم بنسبة مئوية حقيقية، وزر **Cancel** يلغي الضغط أو الرفع فورًا، وإعادة محاولة تلقائية عند انقطاع الشبكة، وتراجع كامل (حذف أي ملف جزئي) عند الفشل أو الإلغاء، وإعادة فحص المساحة بعد الضغط. يحتاج متصفحًا يدعم WebCodecs (Chrome / Edge حديث على كمبيوتر). **الفيديو الأصلي على جهازك وفي Supabase لا يُعدَّل أبدًا** — الضغط يحدث في المتصفح فقط والنسخة المضغوطة تُرفع بمسار جديد.
- **لوحة «Selected Reels order» (جديدة):** ترتيب ريلز الواجهة بمسودة محلية + **Save Order** صريح، بالسحب والإفلات أو الأسهم ↑ ↓ مع أرقام ترتيب `01..09` وصور مصغّرة، وزر **Reset Order** لإلغاء المسودة. لا شيء يُكتب في قاعدة البيانات قبل الحفظ، وأثناء الحفظ يُعطَّل الزر وتُقفل الصفوف وتُتجاهل الضغطات المكررة، وعند الفشل تبقى المسودة مع رسالة خطأ. تعيد استخدام عمود `reels_order` ودالة `reorder_projects` الموجودين دون أي تعديل على قاعدة البيانات. (التفاصيل في `ADMIN_SETUP.ar.md`.)
- **إبقاء Supabase نشطًا (Keep-Alive):** ملف `.github/workflows/supabase-keep-alive.yml` يرسل طلب قراءة صغيرًا يوميًا (cron + تشغيل يدوي) بمفتاح anon/publishable فقط لتقليل احتمال إيقاف المشروع المجاني بسبب الخمول — التفاصيل والحدود في [`SUPABASE_KEEP_ALIVE_SETUP.md`](./SUPABASE_KEEP_ALIVE_SETUP.md).
- **لوحة Storage في لوحة التحكم:** إجمالي المستخدَم من الحد المسموح (`VITE_STORAGE_LIMIT_MB`، افتراضيًا 1000MB تحت سقف الخطة المجانية 1GB)، عدد الفيديوهات، المساحة الحرة، حجم الصور المصغّرة، حجم كل فيديو وتاريخه والمشروع المرتبط به، معاينة أي ملف، وحذف الملفات غير المرتبطة بأي مشروع. **الرفع يُمنع قبل بدايته** برسالة واضحة إذا كان سيتجاوز الحد المسموح، مع تحذير عند بلوغ 90% منه. مساحة التخزين الفعلية المستخدمة حاليًا في مشروع Supabase الحقيقي ظاهرة في اللوحة.
- **قسم «تواصل معي» للزوار (جديد):** نموذج تواصل احترافي في آخر الموقع (الاسم + بريد اختياري + موضوع اختياري + الرسالة) يحفظ الرسائل في جدول `contact_messages` داخل Supabase عبر دالة `submit_contact_message` المحمية (SECURITY DEFINER) — الزائر لا يملك أي صلاحية قراءة، فلا يستطيع رؤية رسائل غيره. حماية من السبام: حقل مصيدة مخفي (honeypot)، حد أدنى لزمن الملء، حد لمعدل الإرسال (5 رسائل/10 دقائق ورسالة واحدة كل 15 ثانية لكل IP)، ومنع التكرار خلال دقيقتين.
- **صندوق «Customer messages» في لوحة التحكم (جديد):** لوحة إنجليزية بالكامل تعرض رسائل الزوار من الأحدث للأقدم مع شارة عدد غير المقروء في الشريط العلوي وإشعار فوري (Supabase Realtime + فحص احتياطي كل 20 ثانية)، فتح الرسالة يعلّمها كمقروءة، تبديل مقروء/غير مقروء، حذف بتأكيد، بحث، فلترة (الكل/غير مقروء/مقروء)، وزر اختياري لصوت الإشعار.
- **تخزين الفيديو على Tigris (اختياري عبر `VITE_STORAGE_PROVIDER=tigris`):** الفيديوهات والصور المصغّرة الجديدة تُرفع مباشرة إلى Tigris (S3-compatible) عبر Edge Function آمنة باسم `tigris-api` تحتفظ بمفاتيح Tigris و`service_role` في Supabase Secrets فقط. تدعم الرفع المجزّأ (multipart) للملفات الكبيرة حتى 500 MB (قابل للضبط)، الاستكمال بعد انقطاع الاتصال، نسبة تقدّم حقيقية، معاينة وبث عبر HTTP Range، ولوحة Storage تعرض المستخدَم والعدد وحجم كل فيديو ومساحة الحرة ونقل الفيديوهات القديمة من Supabase إلى Tigris مع إمكانية التراجع (Rollback) دون حذف الأصل. الوضع الافتراضي `supabase` يظل كما هو حتى تفعيل Tigris.
- الموقع العام يقرأ المشاريع **المنشورة** فقط من قاعدة البيانات؛ المشروع المنشور يظهر تلقائيًا، وإذا لم تُضبط متغيرات Supabase يعمل الموقع ببياناته المضمّنة (18 مشروعًا) وتُظهر `/admin/` خطوات الإعداد.
- النشر على GitHub Pages جاهز عبر `.github/workflows/deploy.yml`.

📗 **دليل Tigris + Supabase (تشغيل الـ SQL الجديد، إعداد bucket و CORS في Tigris، متغيرات البيئة وأماكنها، نشر Edge Function، نقل الفيديوهات القديمة، الحدود المجانية، واستكشاف الأخطاء):** [`TIGRIS_SUPABASE_SETUP.ar.md`](./TIGRIS_SUPABASE_SETUP.ar.md)

📘 **الدليل الكامل خطوة بخطوة (إنشاء مشروع Supabase، تشغيل SQL، إنشاء حساب الأدمن، متغيرات البيئة، النشر، الاستخدام، الأمان، واستكشاف الأخطاء):** [`ADMIN_SETUP.ar.md`](./ADMIN_SETUP.ar.md)

> ملخص سريع: شغّل `supabase/schema.sql` ثم `supabase/seed.sql` في SQL Editor، أنشئ مستخدمًا في Authentication وأضفه إلى `public.admin_users`، ثم اضبط `VITE_SUPABASE_URL` و `VITE_SUPABASE_ANON_KEY` في `.env.local` (محليًا) وفي GitHub Actions (للنشر). لا تضع `service_role key` في المتصفح أبدًا.

> ✅ **الوضع الحالي — المشروع منشور على GitHub Pages ومربوط بمشروع Supabase حقيقي:**
> - **الموقع:** <https://omaromaryasser6-cyber.github.io/omar-yasser-portfolio/> — **اللوحة:** <https://omaromaryasser6-cyber.github.io/omar-yasser-portfolio/admin/> — **المستودع:** <https://github.com/omaromaryasser6-cyber/omar-yasser-portfolio> (عام، الفرع `main`).
> - مشروع Supabase: `omar-yasser-portfolio` (المنطقة West EU – Ireland، الرابط `https://qgdtwwkaaottbinokoqn.supabase.co`) ونُفِّذ عليه `schema.sql` ثم `seed.sql` (18 مشروعًا منشورًا + 8 ريلز + دلوَا التخزين + السياسات). حساب الأدمن **`omaromaryasser6@gmail.com`** مُدرَج في `public.admin_users`، وكلمة مروره مولَّدة عشوائيًا (24 حرفًا) ومحفوظة **خارج المستودع فقط**، والتسجيل العام (Signups) موقوف.
> - متغيرات المستودع `VITE_SUPABASE_URL` و `VITE_SUPABASE_ANON_KEY` مضبوطة في **Settings → Secrets and variables → Actions → Variables**، و**Settings → Pages → Source = GitHub Actions**، وworkflow `Deploy to GitHub Pages` بينشر تلقائيًا عند كل `push` على `main`.
> - ملف `.env.local` موجود محليًا (ومستثنى من Git) ويحتوي نفس الرابط والمفتاح العام `sb_publishable_…` للتطوير المحلي.
> - المقاطع الأصلية الكبيرة في جذر المشروع (`assets*.mp4`، `reference.mp4`، `omar.webp`) **مستثناة من Git** في `.gitignore` (بعضها أكبر من حد GitHub 100 MB ولن يحتاجها الموقع) وباقية كما هي على الجهاز؛ النسخ المحسَّنة للموقع موجودة في `public/assets/` ومرفوعة مع المستودع.

---

## What is on the page

| # | Section | What it does |
|---|---------|--------------|
| — | **Preloader** | Branded intro; skipped when the visitor prefers reduced motion. |
| 00 | **Hero** | Exact headline and subtitle, real portrait with orbiting ring, magnetic CTAs, parallax glow. |
| 01 | **Showreel** | Hover plays a lightweight preview clip; click opens the full reel in a custom fullscreen player. |
| 02 | **Selected Reels** | Vertical 9:16 carousel of the published reels ordered by `reels_order` (currently 9), with arrows, native swipe/scroll-snap, live counter and full RTL support. |
| 03 | **Motion Graphics** | Editorial mixed-size grid of 6 motion pieces. |
| 04 | **Selected Work** | 7 filters across 6 categories, honest empty states, lazy hover previews. |
| 05 | **About** | Portrait, exact supplied bio, focus tags. |
| 06 | **Services** | 8 service cards. |
| 07 | **Contact** | Two phone numbers, WhatsApp, Facebook, TikTok, Instagram — all real `tel:` / `https:` links. |
| — | **Footer** | Navigation, socials, back-to-top. |

### Video behaviour

- Native HTML5 `<video>` with `preload="none"`; **no `.mp4` is requested on initial load**.
- Posters are lazy-loaded with an `IntersectionObserver` (`rootMargin: '320px'`), vertically and inside the horizontal reels carousel, so only cards near the viewport fetch their poster on first load; every other card fetches its poster as it approaches the viewport (all 32 posters return 200 after a full scroll + carousel walk).
- Card previews load their `src` only when the card is hovered **while in the viewport** (IntersectionObserver). Touch devices skip previews entirely and open the player on tap.
- Only **one** preview plays at a time; leaving a card or scrolling it offscreen pauses and rewinds it.
- The showreel hover uses a tiny `showreel-preview.mp4`; the full 24 MB `showreel.mp4` is only fetched when the player opens.

---

## SEO & discoverability

The public portfolio is a **single indexable page** (`https://omaromaryasser6-cyber.github.io/omar-yasser-portfolio/`); the admin dashboard and the 404 page are deliberately excluded.

### What was added

- **`index.html` head** — unique title + meta description, `author`, `robots` / `googlebot` (`index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1`), `theme-color`, **real Google Search Console verification meta tag** (`google-site-verification`), canonical URL, Open Graph (`profile` type, title, description, URL, site name, locale, 1200×630 `og-cover.jpg` with alt) and Twitter `summary_large_image` cards, plus the generated PNG/Apple touch icons and web manifest.
- **Structured data (JSON-LD `@graph`)** — `ProfilePage` ↔ `Person` (Omar Yasser / عمر ياسر, job title, real `tel:` phones, `knowsAbout`, Facebook + TikTok `sameAs` — no generic Instagram) ↔ `WebSite`. Nothing invented: no fake reviews, ratings, projects, awards or qualifications.
- **Crawler / no-JS fallback** — a styled `<noscript>` block with a real H1, section headings, real work titles, About summary, services and working `tel:` / WhatsApp links.
- **`public/robots.txt`** — allows crawling and points to `https://omaromaryasser6-cyber.github.io/omar-yasser-portfolio/sitemap.xml`. GitHub Pages serves it at the sub-path only; the host root `https://omaromaryasser6-cyber.github.io/robots.txt` returns 404, which means no crawl restrictions at host level either.
- **`public/sitemap.xml`** — one URL (the canonical homepage), `lastmod`, and two `image:image` entries (`omar.webp`, `og-cover.jpg`). No `admin/`, no `404.html`.
- **`404.html`** (repo root, deployed to the Pages root) — branded not-found page with `noindex, follow`, base-aware links and no JS dependency; GitHub Pages serves it with a real HTTP 404 status.
- **`admin/index.html`** keeps `noindex, nofollow, noarchive`.
- **`public/humans.txt`**, **`public/site.webmanifest`**, **`public/icons/*`**, **`public/assets/social/og-cover.jpg`**.
- **`scripts/seo-check.mjs`** (`npm.cmd run seo:check`) — 36 checks on the built `dist/` (head tags, JSON-LD, canonical, sitemap, robots, 404, admin noindex, local link integrity, noscript anchors…). It runs in CI as the **“Validate SEO files and metadata”** step before deploy.
- **Performance** — lazy poster loading in `SmartVideo` (see *Video behaviour*), `<link rel="preload" as="image" fetchpriority="high">` for the hero portrait, and `preconnect` / `dns-prefetch` to the Supabase origin; 0 video requests on first load is unchanged.

### Google Search Console — actual status (28 Dec 2026)

| Item | Result |
|------|--------|
| Property | URL-prefix `https://omaromaryasser6-cyber.github.io/omar-yasser-portfolio/` |
| Ownership | **Verified automatically** via the HTML tag method (`<meta name="google-site-verification" content="fhcHSBVVxX3FR_SvCnUvyhu33ldvAQO4Z9KkBBdEu50" />` is live in `<head>`) |
| Sitemap | `sitemap.xml` **submitted successfully** (confirmation shown in GSC), table row: type `غير معروف` / `Unknown`, submitted 28/12/2026, status **“Couldn't fetch”** / «تعذّر جلب الملف», 0 discovered URLs. The file itself is live: HTTP 200, `application/xml`, valid XML (checked with Python ElementTree and Googlebot user-agent). New properties often show this on the first fetch attempt; Google retries automatically — re-check and re-submit from **Indexing → Sitemaps** if it is still “Couldn't fetch” after 24–48 h. |
| URL inspection (homepage) | “URL is not on Google / Page is not indexed / Google couldn't recognize the URL” (expected for a brand-new property) |
| Indexing request | **Requested** — «تمّت إضافة عنوان URL إلى إحدى قوائم انتظار الزحف ذات الأولوية». Indexing itself is decided by Google and typically takes days. |

### Validations (all run on the live site)

| Tool | Result |
|------|--------|
| [W3C Nu HTML Checker](https://validator.w3.org/nu/?doc=https%3A%2F%2Fomaromaryasser6-cyber.github.io%2Fomar-yasser-portfolio%2F) | Homepage, `404.html`, `admin/` → **0 errors, 0 warnings** |
| [Schema.org validator](https://validator.schema.org/#url=https%3A%2F%2Fomaromaryasser6-cyber.github.io%2Fomar-yasser-portfolio%2F) | **0 errors, 0 warnings**, 1 valid triple group (`ProfilePage`) |
| [Google Rich Results Test](https://search.google.com/test/rich-results/result?id=jm63pZ8rRr3TXrFi1PK8kw) | **1 valid item** detected — «صفحة الملف الشخصي» (Profile page), crawled successfully 28/12/2026 12:28:26 PM |
| [PageSpeed Insights — mobile](https://pagespeed.web.dev/analysis/https-omaromaryasser6-cyber-github-io-omar-yasser-portfolio/4x99t135usl4c351g9ylda?form_factor=mobile) | **Performance 88 · Accessibility 96 · Best Practices 100 · SEO 100** — FCP 1.8 s, LCP 3.3 s, TBT 210 ms, CLS 0.001, SI 2.4 s (Moto G Power emulation, Slow 4G, Lighthouse 13.9.0, 28 Dec 2026 12:30 PM) |
| [PageSpeed Insights — desktop](https://pagespeed.web.dev/analysis/https-omaromaryasser6-cyber-github-io-omar-yasser-portfolio/4x99t135usl4c351g9ylda?form_factor=desktop) | **Performance 90 · Accessibility 96 · Best Practices 100 · SEO 100** — FCP 0.4 s, LCP 0.8 s, TBT 250 ms, CLS 0.002, SI 0.9 s |
| [CI workflow run #6](https://github.com/omaromaryasser6-cyber/omar-yasser-portfolio/actions/runs/52274393430) (commit `8477e4f`) | Build ✓ · Validate SEO files and metadata (36/36) ✓ · Deploy to GitHub Pages ✓ |

> PageSpeed notes: the remaining performance gap is mostly things GitHub Pages does not let us change (short `Cache-Control` on static assets — “Use efficient cache lifetimes” ~370 KiB) plus main-thread work from the animation stack. The PageSpeed API (`runPagespeed`) answered **HTTP 429 Too Many Requests** from this network without an API key, so the numbers above are from the live pagespeed.web.dev report of the same timestamp. Accessibility 96: the report flags minor contrast/label items; no layout or content change was made for it.

### SEO verification runs

- `npm.cmd run seo:check` → **36/36 passed** (build-time, also in CI).
- Local production build QA (`vite preview` under `/omar-yasser-portfolio/`) → **27/27 passed**: rendered head/JSON-LD, live Supabase data, 0 video requests on load, lazy posters (all 32 return 200 after scroll + carousel walk), modal playback, mobile 375 px no overflow, no-JS fallback, 404 page, admin login screen, 0 unexpected console errors.
- Live GitHub Pages E2E → **20/20 passed**: static + rendered head, all 12 SEO files/assets HTTP 200 with correct content types, sitemap/robots contents, JSON-LD graph, 18 work / 8 reels / 6 motion from Supabase, 0 video requests on load, lazy posters, project modal, mobile 375 px, no-JS fallback, unknown URL → **HTTP 404** with branded `noindex, follow` page, admin `noindex` + read-only sign-in (18 rows, Storage panel) + sign-out, 0 unexpected console errors.

---

## Project structure

```
.
├─ public/
│  ├─ favicon.svg · robots.txt · sitemap.xml · humans.txt · site.webmanifest
│  ├─ icons/                favicon 32/48/96, apple-touch-icon 180, app icons 192/512
│  └─ assets/
│     ├─ social/og-cover.jpg  1200×630 Open Graph / Twitter card
│     ├─ videos/            web-optimised MP4s (H.264 + AAC, faststart)
│     │  ├─ showreel.mp4            ← PLACEHOLDER reel (replace me)
│     │  ├─ showreel-preview.mp4    ← short low-bitrate hover preview
│     │  ├─ commercial/ (3)   motion/ (6)   promotional/ (5)   reels/ (4)
│     ├─ posters/           WebP poster frames (one per video, incl. showreel)
│     └─ images/
│        ├─ profile/omar.webp       real 288×288 portrait
│        └─ projects/               19 WebP thumbnails
├─ scripts/
│  ├─ prepare_media.py      ffmpeg pipeline: originals → public/assets
│  ├─ build_showreel.py     renders the placeholder showreel + preview + posters
│  └─ seo-check.mjs         36-check SEO validator for dist/ (npm run seo:check, runs in CI)
├─ src/
│  ├─ data/
│  │  ├─ site.js            nav, contact links, SHOWREEL config, services
│  │  └─ projects.js        18 real projects, categories, reels/motion selections
│  ├─ context/
│  │  ├─ PlayerContext.jsx   global single-player state (open/close modal)
│  │  ├─ ProjectsContext.jsx live projects from Supabase + fallback
│  │  └─ UiContext.jsx       language (en/ar) + theme (warm/blue), persisted in localStorage (`oy-lang`, `oy-theme`)
│  ├─ i18n/                 en.js · ar.js — every visible string + aria labels, keyed flat (dependency-free)
│  ├─ lib/
│  │  ├─ gsap.js            GSAP + ScrollTrigger registration
│  │  ├─ smoothScroll.js    Lenis setup, scroll lock, hash scrolling
│  │  ├─ videoManager.js    "only one video plays" registry
│  │  └─ format.js          small helpers
│  ├─ hooks/                usePrefersReducedMotion, useMagnetic
│  ├─ components/
│  │  ├─ Navbar, Footer, Marquee, Preloader, VideoModal
│  │  ├─ CustomCursor.jsx    dot + spring ring (text/play/button/link/drag modes), magnetic hover, click ring
│  │  ├─ WaterRipple.jsx     canvas water-ripple trail (fine pointers only, pauses + clears when idle)
│  │  ├─ RobotCompanion.jsx  layered-SVG AI guide robot: welcome, per-section bubbles, pointer tracking, click disassembly
│  │  └─ ui/  SplitHeading (Arabic word-mode safe), Reveal, MagneticButton, SmartVideo, VideoCard, BrandIcons, UiToggles (EN/AR + theme)
│  ├─ sections/             Hero, Showreel, Reels, Motion, Work, About, Services, Contact
│  ├─ styles/               tokens, base, layout, sections, responsive, index, blue-theme (generated), effects (cursor, ripple, robot, i18n/RTL, themes) — effects loaded last
│  ├─ App.jsx · main.jsx · index.css
├─ 404.html                 branded not-found page (noindex, follow; built as a Vite entry)
├─ admin/index.html         /admin/ dashboard page (separate Vite entry)
├─ src/admin/               Admin dashboard app (AdminApp, components, lib, admin.css)
│  ├─ lib/compress.js       adaptive in-browser compression (mediabunny + WebCodecs → H.264/AAC MP4; Auto + 500 KB…47 MB planner, content analysis, quality floor)
│  ├─ lib/storage.js        Storage usage listing + headroom check (blocks uploads over VITE_STORAGE_LIMIT_MB)
│  ├─ lib/upload.js         validation, XHR upload with progress + retry/cancel, poster capture
│  └─ components/
│     ├─ StoragePanel.jsx   Storage panel: usage meter, per-video sizes, preview, orphan cleanup
│     └─ ReelsOrderPanel.jsx "Selected Reels order": draft reorder (drag/drop, ↑/↓, 01-based), Save Order / Reset Order, statuses, duplicate-save guard
├─ src/lib/                 supabase.js · projectMapper.js · media.js   live data layer
├─ supabase/
│  ├─ schema.sql            tables, RLS policies, reorder RPC, storage buckets
│  ├─ seed.sql              the 18 bundled projects (generated)
│  ├─ config.toml           Edge Function config (tigris-api: verify_jwt = false, admin verified inside)
│  ├─ migrations/20261231_tigris_storage_and_contact_messages.sql   additive migration (contact_messages + RPC + storage provider columns + migration tracking)
│  └─ functions/tigris-api/ Edge Function (Deno): SigV4 presign + presigned uploads/multipart + usage + legacy migrate/rollback
├─ .github/workflows/
│  ├─ deploy.yml            build + deploy to GitHub Pages (optional Tigris build vars)
│  └─ supabase-keep-alive.yml  daily read-only GET (cron + workflow_dispatch) to keep the free Supabase project active
├─ .env.example             frontend VITE_* vars + backend secret NAMES (TIGRIS_*, SUPABASE_*)
├─ ADMIN_SETUP.ar.md        دليل لوحة التحكم وإعداد Supabase (بالعربية)
├─ TIGRIS_SUPABASE_SETUP.ar.md  دليل إعداد Tigris + Supabase + نشر Edge Function + النقل والتراجع (بالعربية)
├─ SUPABASE_KEEP_ALIVE_SETUP.md  إعداد واختبار Keep-Alive + سياسة الخمول الرسمية من Supabase (عربي/إنجليزي)
├─ index.html
├─ package.json · vite.config.js
│
├─ assets videos*.mp4 …     18 original source clips (untouched)
├─ assetsvideos*.mp4
├─ omar.webp                original portrait (untouched)
└─ reference.mp4            old portfolio reference — NOT used on the site
```

The files at the project root are the originals and are **never modified** by the app or the scripts.

---

## Replacing the showreel

No official showreel was supplied, so `public/assets/videos/showreel.mp4` is a clearly labelled branded placeholder. The UI marks it as “Placeholder” and the player explains it.

To swap in the real reel:

1. Export the reel as **MP4 (H.264 + AAC, 16:9, 1920×1080, faststart)** and overwrite:
   ```
   public/assets/videos/showreel.mp4
   ```
2. *(Recommended)* Make the hover preview lighter so the big file only loads on click:
   ```
   public/assets/videos/showreel-preview.mp4   (same content, ~720p, low bitrate, 5–10 s or loop)
   ```
3. *(Optional)* Replace the poster/thumbnail shown before playback:
   ```
   public/assets/posters/showreel.webp
   public/assets/images/projects/showreel.webp
   ```
4. Open `src/data/site.js`, find `SHOWREEL`, and update:
   - `isPlaceholder: false` — removes the “Placeholder” badge and the explanatory note in the player.
   - `duration` / `durationSeconds` — displayed length.
   - `title` / `description` — optional wording.

No other code changes are needed. A quick ffmpeg recipe for a web-friendly encode:

```powershell
ffmpeg -i my-reel.mov -c:v libx264 -preset slow -crf 20 -profile:v high -pix_fmt yuv420p `
       -c:a aac -b:a 160k -movflags +faststart public/assets/videos/showreel.mp4
```

---

## Adding or changing projects

With Supabase configured, projects are managed from the **`/admin/` dashboard** (stored in `public.projects`); `src/data/projects.js` is then the bundled fallback shown when Supabase is unreachable or not configured, and the source for `supabase/seed.sql` (`npm.cmd run seed:export` regenerates it). Without Supabase, all content lives in two files:

- **`src/data/projects.js`** — the `PROJECTS` array (18 entries). Each entry has `id`, `slug`, `title`, `category`, `description`, `video`, `poster`, `thumbnail`, `duration`, `orientation`, `tags`, and optional `featured` / `aspect`. Sections pick from this list:
  - **Motion Graphics** section — curated by `motionProjects`
  - **Selected Reels** carousel — curated by `selectedReels`
  - **Selected Work** — all 18 projects, filtered by `category`
- **`src/data/site.js`** — navigation, contact links, showreel config, the 8 services, marquee words.

Category keys in `projects.js` map to the filter labels in the Work section:

| Key | Filter label |
|-----|--------------|
| `commercial` | Commercial Editing |
| `reels` | Social Media Reels |
| `cinematic` | Cinematic Videos |
| `documentary` | Documentary Editing |
| `motion` | Motion Graphics |
| `promotional` | Promotional Videos |

`cinematic` and `documentary` currently have **no** entries, so their filters show an honest empty state (“This space is reserved for real work — never placeholders.”). To publish one, add an entry with that category and drop its MP4, poster and thumbnail into `public/assets/…`.

---

## Regenerating the media

The optimization scripts are reproducible and keep the originals intact.

```powershell
python scripts/prepare_media.py     # originals → public/assets/videos + posters + thumbnails
python scripts/build_showreel.py    # placeholder showreel.mp4 + preview + posters/thumbnails
```

Requirements:

- **Python 3.10+** with `Pillow` and `numpy` (`pip install pillow numpy`)
- **ffmpeg / ffprobe** available on `PATH`
- Fonts for `build_showreel.py` are read from `C:\Windows\Fonts`

`prepare_media.py` holds the `MEDIA` map (source file → folder/slug/poster timestamp). Edit it if you add new source clips, then run it again. Add your own new project files directly to `public/assets/…` if you do not need to re-encode.

---

## Design & motion system

- **Palette** — near-black burgundy backgrounds, cream text, rose `#f2a4b4`, peach `#ffd0b0`, pink `#e45d7f`, burgundy `#7a1633`.
- **Type** — Anton (display), Instrument Serif italic (accents), Manrope (body) — all bundled locally via `@fontsource`.
- **Motion** — GSAP + ScrollTrigger for the hero timeline, section reveals, split-text headings (words/chars with masks), parallax glows and modal transitions; Lenis for inertial wheel scrolling; a custom trailing cursor on fine pointers; magnetic buttons.
- **Reduced motion** — when `prefers-reduced-motion: reduce` is set, the preloader, Lenis, custom cursor, split-text animation, ring rotation and marquee are all disabled and content is shown immediately.
- **Responsive** — desktop → small laptop (≤1280) → tablet with mobile nav (≤1024) → single column (≤900) → phone (≤680) → small phone (≤420), plus short-landscape refinements.

---

## Premium upgrade (Dec 2026)

A 13-part upgrade adding interaction, bilingual support, a second theme and a safer admin reels workflow. **No new libraries** were added (`package.json` unchanged) and **no database migrations** were needed.

| Feature | What it does | How to use / notes |
|---|---|---|
| **Custom cursor** | Theme-coloured dot + springy outer ring with soft glow; grows/magnetises over buttons, links, headings, video cards and draggable rows; a ring + ripple plays on click. Modes: `text`, `play` (with translated “Play” label), `button`, `link`, `drag`. | Automatic on desktop mice (`pointer: fine`). The layer is `pointer-events: none` and never intercepts clicks. **Disabled on touch devices and with `prefers-reduced-motion`.** Logic: `src/components/CustomCursor.jsx`. |
| **Water-ripple trail** | Lightweight `<canvas>` trailing rings in the active theme colour behind the pointer; the animation loop stops and the canvas clears when idle. | Automatic on fine pointers only, capped element count, hidden on touch/reduced-motion. Logic: `src/components/WaterRipple.jsx`. |
| **AI Robot Companion** | Layered white/silver SVG robot in the bottom corner with blue glowing eyes. Scroll lean, idle breathing, random blink, eye + head tracking the pointer. Typed welcome bubble (EN/AR) on entry that auto-hides; after that one guide bubble per section (once per section) with Replay and Close buttons; clicking the robot triggers a cinematic disassembly → glowing inner mechanics → hold → spring reassembly. | Decorative guide — it does not claim real AI and never takes clicks from content (bubble is pointer-transparent, robot body is small). Smaller robot + touch tap on phones; static robot with working bubbles under reduced motion. Logic + SVG: `src/components/RobotCompanion.jsx`, styles in `src/styles/effects.css`. The layered SVG is hand-drawn from the user's reference image: silver/chrome humanoid with twin ball-tipped antennae, ear discs, silver face with big glowing cyan eyes, dark chest panel with a horizontal cyan light slot and side slashes, segmented arms/hands with cyan fingertips and armoured legs/boots. |
| **Arabic / English (full i18n)** | Every site string, robot bubble, `aria-label`, tooltip and alt text comes from `src/i18n/en.js` / `src/i18n/ar.js` via `UiContext`. Switching to العربية sets `<html lang="ar" dir="rtl">`, flips the layout, and Arabic headings are split by **words** (never letters) in `SplitHeading`. Artwork titles and the name “Omar Yasser” are kept as they are. | Toggle **EN / AR** in the navbar (next to the theme button). Choice persists in `localStorage` under `oy-lang`; a tiny inline script in `index.html` applies language/direction before first paint. The admin dashboard stays **English-only**. |
| **Theme 1 / Theme 2 (Warm · Blue & Black)** | *Warm* is the original palette and the default — unchanged. *Blue & Black* swaps the CSS tokens/gradients/glow/borders (including cursor and robot glow) via `html[data-theme="blue"]` in `src/styles/blue-theme.css` (generated by the temp `gen-blue-theme.mjs` helper) plus tokens in `src/styles/effects.css`. | Toggle **sun / moon** in the navbar. Persists in `localStorage` under `oy-theme`, applied pre-paint by the inline script (no flash). Smooth colour transitions; reduced-motion users get instant switching. |
| **Selected Reels order panel** (admin) | New panel under Storage in `/admin/`: lists **all** reels with `01..0N` positions, thumbnails, title and duration; drag & drop (reordered on drop from the pointer position) or ↑/↓ arrows; local draft with **Save Order** / **Reset Order**; statuses `clean` / `dirty` / `saving` / `saved` / `error`; buttons and rows locked while saving and duplicate clicks ignored; failed saves keep the draft. | Reuses the existing `projects.reels_order` column and `reorder_projects(ids, 'reels')` RPC — **no new column, function or table**. The older auto-saving quick list (Reels carousel order mode) remains untouched. Admin UI text is English. Code: `src/admin/components/ReelsOrderPanel.jsx` (mounted in `Dashboard.jsx`). |
| **Supabase Keep-Alive** | Separate workflow `.github/workflows/supabase-keep-alive.yml`: daily cron `17 6 * * *` + manual `workflow_dispatch`, tiny read-only `GET /rest/v1/projects?select=id&published=eq.true&limit=1`, 5-minute job timeout, retries, validates HTTP 200 + JSON array, refuses keys matching `*service_role*` / `sb_secret_*`, never prints the key. | Add repository **Actions variables** `SUPABASE_URL` + `SUPABASE_ANON_KEY` (anon / publishable key only; `VITE_*` names are accepted as fallback). Full setup, verification and the honest Supabase inactivity-policy summary are in [`SUPABASE_KEEP_ALIVE_SETUP.md`](./SUPABASE_KEEP_ALIVE_SETUP.md). |
| **Performance & accessibility** | No heavy dependencies; GPU transforms; `requestAnimationFrame` loops that stop when idle (ripple, pointer tracking); `IntersectionObserver` for section guides; mouse effects not even mounted on coarse pointers; full `prefers-reduced-motion` fallback; video loading path (`preload="none"`, lazy posters) unchanged. | Tested on desktop 1440×900, tablet 820×1180 and mobile 390×844 touch contexts. |

**Not changed:** `.github/workflows/deploy.yml`, `public/` assets, `supabase/schema.sql` / `seed.sql`, existing data or RPCs. `package.json` dependencies are the same as before.

**Files added:** `src/components/RobotCompanion.jsx`, `src/components/WaterRipple.jsx`, `src/components/ui/UiToggles.jsx`, `src/context/UiContext.jsx`, `src/i18n/en.js`, `src/i18n/ar.js`, `src/styles/effects.css`, `src/styles/blue-theme.css`, `src/admin/components/ReelsOrderPanel.jsx`, `.github/workflows/supabase-keep-alive.yml`, `SUPABASE_KEEP_ALIVE_SETUP.md`.
**Files modified:** `index.html`, `src/App.jsx`, `src/components/CustomCursor.jsx`, `Navbar.jsx`, `Footer.jsx`, `Marquee.jsx`, `Preloader.jsx`, `VideoModal.jsx`, `ui/SmartVideo.jsx`, `ui/VideoCard.jsx`, `ui/SplitHeading.jsx`, `src/data/site.js`, all 8 `src/sections/*.jsx`, `src/styles/index.css`, `src/admin/components/Dashboard.jsx`, `src/admin/admin.css`, `ADMIN_SETUP.ar.md`, `README.md`.

### Premium upgrade verification (local production build + real Supabase)

| Suite | Result | Covers |
|---|---|---|
| `qa-upgrade.mjs` (Playwright, `dist/` on `vite preview` at the real sub-path) | **59/59** | Desktop 1440×900 warm/EN: robot mount, welcome typing, HOME + other section guides (once, no repeat), replay, close, pointer eye/head tracking, blink, disassembly/reassembly; cursor modes text/play/button/link/drag + translated play label; ripple paints and clears when idle; click ring; overlay `pointer-events`; no console/page errors. Arabic: `lang=ar`, `dir=rtl`, `oy-lang` persisted across reload, translated nav/hero/guides, word-only heading split, no horizontal overflow. Blue & Black: tokens applied, `oy-theme` persisted, pre-paint script, cursor/robot aura colours, toggle back to warm. Tablet 820×1180 layout; mobile 390×844 touch (no cursor/ripple, smaller robot, tap close/replay, no overflow); `prefers-reduced-motion` (no preloader, no cursor, no ripple, static robot). |
| `seo-qa.mjs` (local preview, real Supabase data) | **27/27** | Same baseline as before the upgrade: 19 work / 9 reels / 6 motion / 34 cards, videos 35, 0 video requests on load, lazy posters, modal, 404, admin login screen, no console errors. |
| `npm.cmd run seo:check` | **36/36** | Built `dist/` metadata, JSON-LD, sitemap, robots, 404, admin noindex, local links. |
| `pure-tests.mjs` (compression planner etc.) | **72/72** | Existing pure-logic suite still green after the upgrade. |
| `reels-order-e2e.mjs` (real hosted Supabase, production `/admin/`) | **32/32** | Login; panel lists 9 reels in DB order with `01..09` + loaded thumbnails; clean state; real pointer drag #1→#4; dirty state; DB untouched before Save; ↑/↓ undo; Save with delayed RPC shows `saving`, disables Save, sets `aria-busy`, locks rows, ignores duplicate clicks (exactly **1** RPC, mode `reels`); `saved`; DB order matches and is contiguous `1..9`; only `reels_order` (+ auto `updated_at` on the 9 reels) changed; admin reload persists; fresh public visitor sees the same order in the carousel (9 reels); Reset discards draft without DB write; aborted RPC → error alert, draft kept, Save re-enabled, DB untouched; original order restored via the RPC; every row/column back to baseline (except refreshed `updated_at`); 0 JS errors. |
| Keep-alive workflow | valid | PyYAML parse: triggers `schedule` (`17 6 * * *`) + `workflow_dispatch`, single job, `timeout-minutes: 5`, 2 bash steps, read-only GET, key guard. Live `curl` equivalent with the publishable key → **HTTP 200** `[{"id":"before-after-plants"}]`; wrong key → **401** (fails clearly). No `service_role` anywhere. |

> **Deployment status:** these upgrade changes (commits `36e073c` plus the follow-up robot-SVG rebuild commit, the latter to match the supplied reference image) were verified on the local production build and against the real Supabase project, but were **not pushed** to GitHub Pages because no valid GitHub token was available. The live site still serves the previous commit until the two local commits are pushed to `main` (the existing `deploy.yml` then builds and deploys automatically).

---

## Verification

The site was validated against a headless-Chrome Playwright audit (desktop 1440×900, mobile 390×844 touch, reduced-motion context) — **69/69 checks passed**, including:

- preloader completion, **0 `.mp4` requests on initial load**
- exact hero headline (accessible name) + subtitle, real portrait, hero buttons
- every nav link scrolls to its section and sets the active state
- showreel hover loads only `showreel-preview.mp4` and plays; click opens the modal with `showreel.mp4`, autoplays, labels the placeholder, pauses the background preview; Escape closes and unlocks scroll
- reels carousel: 8 slides, next/prev arrows, counter
- all 7 work filters return exact counts (18 / 3 / 4 / 0 / 0 / 6 / 5) and honest empty states
- hover previews lazy-load, only one video is active, leaving pauses
- modal controls: play/pause, seek slider, mute, keyboard seek, backdrop close
- all contact links (`tel:`, WhatsApp, Facebook, TikTok, Instagram) match the supplied URLs exactly
- About copy and all 8 service titles exact; 6 motion pieces, 8 reels
- all posters/images resolve locally (HTTP 200); no iframes or third-party media
- mobile: no overflow, burger menu with scroll lock + aria, menu link navigation, tap-to-open modal, modal fits the viewport, clean console
- reduced motion: no preloader/Lenis/cursor, hero text immediately visible, ring animation off

The **production build** (`dist/`, served with `npm.cmd run preview`) was checked separately with a smoke suite (production has no dev-only `window.__lenis` handle): **24/24 passed** — preloader, 0 MP4s on load, exact hero copy, section counts, nav scrolling, empty state, hover preview, player playback + Escape, contact links, mobile layout/menu/tap-player, reduced motion, clean console on desktop and mobile.

### Admin dashboard & live data

- **SQL** (`supabase/schema.sql` + `supabase/seed.sql`) executed on real PostgreSQL via PGlite: **33/33 checks** — idempotent re-runs, buckets, RLS (anon and non-admin can only read published rows and cannot write), admin CRUD, `reorder_projects` RPC, storage policies, re-seeding never overwrites edits.
- **Admin E2E** against the configured production build with a local Supabase-compatible mock server (Auth + PostgREST + Storage): **86/86 checks** — login + wrong-password + non-admin rejection, persisted session, search/filters, portrait upload with auto-detected metadata and auto-captured WebP poster, publish → appears on the public Work grid and Selected Reels and plays from Storage, edit + thumbnail replacement with old-file cleanup, feature toggle, publish/draft visibility, arrow + drag reorder (Work and Reels), landscape draft with manual cover, delete confirmation + Storage cleanup, mobile 390×844 layouts, sign-out, and the “Connect the database” setup screen when env vars are missing.
- **Public site** re-verified unchanged after the live-data layer: dev audit **69/69**, production smoke **24/24** (bundled fallback) and the same audit **69/69** with Supabase env vars pointing at the mock (live data path).
- **Real hosted Supabase project** (`omar-yasser-portfolio`, `qgdtwwkaaottbinokoqn.supabase.co`) — created and verified end to end:
  - `schema.sql` + `seed.sql` applied to the real Postgres (18 published projects, 8 reels, 2 storage buckets, 4 + 4 policies, `is_admin` / `reorder_projects` / `set_updated_at`).
  - Direct API checks against the hosted project (REST + Auth + Storage): **29/29 passed** — anon reads only published rows and cannot read `admin_users`, insert/update/delete, reorder, upload or delete objects; wrong password rejected; admin sign-in, `is_admin() = true`, CRUD on a temporary row, reorder round-trip, real Storage upload → public URL → delete.
  - Headless-Chrome run of the configured production build against the hosted project: **25/25 passed**, twice in a row — public site loads live rows (18 work / 8 reels / 6 motion), real login (wrong password rejected, generated password accepted), dashboard shows `18 / 18 / 00 / 06 / 08`, a project created through the UI uploads a real clip + auto-captured WebP poster to Storage (~1.5 s) and appears on the public site (19 work / 9 reels), deleting it through the UI removes the row and both Storage objects and the public site returns to 18 / 8 / 6, sign-out and the `/admin/` guard work, no unexpected console errors.
  - Public signups disabled and verified (`signup` → `422 signup_disabled`).
  - Note: after a Storage object is deleted, Supabase's Smart CDN may keep serving the old public URL from edge cache for a short while (origin returns 400 immediately). The dashboard gives every upload a unique path, so media never collides; see the troubleshooting table in `ADMIN_SETUP.ar.md`.
- **Deployed site on GitHub Pages** (<https://omaromaryasser6-cyber.github.io/omar-yasser-portfolio/>, workflow run #2, commit `475ec28`): **17/17 checks passed** — page + assets served under `/omar-yasser-portfolio/`, live rows fetched from the hosted Supabase REST API, 18 work / 8 reels / 6 motion in seed order, every poster/thumbnail resolves under the base path with zero failed requests, thumbnail 200 + video range request 206, `/admin/` renders the real login, wrong password rejected, real admin login shows 18 rows with stats `18 / 18 / 00 / 06 / 08`, session survives reload, sign-out clears it and `/admin/` stays locked.
  - The first deployment exposed a real sub-path bug: `resolveMediaUrl()` was applied twice to mapped projects (mapper → player/video card), producing `/omar-yasser-portfolio/omar-yasser-portfolio/assets/…` 404s for posters. `resolveMediaUrl()` is now idempotent (a path already starting with the base is returned unchanged); the fix was verified locally at the sub-path and on the live site.
- **Deployed admin — real create/delete**: the full create → publish → public-site → delete flow (same suite as the real-Supabase run above) was repeated against the live GitHub Pages `/admin/` and passed — a project created from the deployed dashboard uploaded its clip + auto poster to Supabase Storage, appeared on the live public site, and was deleted again with its Storage objects.
- **In-browser compression + Storage allowance (real Supabase project, production build)** — pure logic **35/35** (bitrate/resolution planner, validation, headroom decisions, filenames) and Playwright E2E **66/66**:
  - 472 KB MP4 uploaded directly byte-for-byte (no re-encode), and a simulated network drop was retried automatically (1/2) on the same path and succeeded.
  - 94 MB portrait clip (1080×1920, 28 s) → compressed in the browser to **36.4 MB** (H.264 + AAC, 1080×1920, 28.01 s, 2 passes because pass 1 landed at 48.8 MB, above the 47 MB target) → uploaded → played on the public site (desktop + mobile 390×844 emulation) from Supabase Storage; 163–214 s total (compress + upload + save) across runs on the 4-core test machine with software encoding.
  - 270 MB landscape clip (1920×1080, 60 s) → compressed to **43.5 MB** (H.264 + AAC, 1920×1080, 60.01 s, 1 pass) → uploaded → played; 163–187 s.
  - Real progress per phase (compress → upload → save), public URLs answer `Range` with 206, full downloads are byte-exact, and the public page still makes 0 video requests on load.
  - **Cancel** during compression and during an in-flight upload stops the work, shows “Upload cancelled. Nothing was saved.”, creates no row and leaves no file in Storage.
  - **Storage panel**: used / video count / free space / per-video sizes and “Used by …” badges match the real bucket contents; Preview modal streams the exact stored file; orphan (unreferenced) files show as *Unused file* and can be deleted; referenced files offer no Delete. Deleting the 3 temporary projects returned Postgres (19 rows) and both buckets (44.70 MB + 26 KB) to the exact baseline.
  - **Allowance enforcement** with small limits on the same real data (**8/8** + **7/7** checks): `VITE_STORAGE_LIMIT_MB=45` → “Used of 45.0 MB allowance · 44.7 MB · 283 KB free” + amber 99% warning + editor shows `Storage: 44.7 MB of 45.0 MB used · 283 KB free.` + upload blocked before it starts (“Not enough storage: this upload needs 0.48 MB but only 0.28 MB is free (44.7 MB of 45.0 MB used)”); `VITE_STORAGE_LIMIT_MB=1` → red “Storage limit reached — new uploads are blocked” banner + “Storage full: 44.7 MB of 1.0 MB used.” in the editor + upload blocked. No upload request is sent and no row is created in either case.
  - No access tokens or secrets are present in `dist/` (only the public anon/publishable key that the live site already ships).
- **Deployed compression + Storage panel (GitHub Pages, workflow run `52097423442`, commit `bd84eb6`)** — live check **15/15 passed** against <https://omaromaryasser6-cyber.github.io/omar-yasser-portfolio/>:
  - public site shows the real data (19 work / 9 reels / 6 motion), 0 video requests on load, all 19 posters HTTP 200, no failed requests;
  - live `/admin/` serves the new bundle `admin-C_u8w9vn.js` (not the previous `admin-DgNE7GsW.js`), real login shows 19 rows and stats `19 / 19 / 00 / 06 / 09`;
  - live Storage panel reads the real bucket: “Used of 1000 MB allowance · 44.7 MB · 01 · 955 MB free” (meter 4%), lists the stored video as `44.7 MB · Used by مزاكره`, and Preview plays that stored video (1080×1920) from Supabase Storage;
  - live editor shows `Storage: 44.7 MB of 1000 MB used · 955 MB free.`, recognises the 94 MB clip → announces in-browser compression → starts compressing with real progress + Cancel upload; Cancel stops it in 0.5–1.4 s with “Upload cancelled. Nothing was saved.” and the database / Storage remain untouched (19 rows, same single file);
  - sign-out works and no unexpected console or page errors were recorded.

- **Adaptive Video Compression — verification (29 Dec 2026, real Supabase project, production build):** pure logic **72/72** and real-browser E2E **153/153** across 7 runs, every uploaded clip verified as stored bytes + `ffprobe` + `Range 206/200` + playback on the public site in desktop (1440×900) and mobile (390×844) emulation.

  | Suite (`adaptive-check.mjs` mode) | Checks | What it proves |
  |---|---|---|
  | `light` | 70/70 | selector offers Auto + 7 presets; content profile shown; 5 s / 720p → **500 KB** and **1 MB** compress, **5 MB** on a 12 MB / 6 s 1080p clip compresses, Auto leaves a 2.2 MB clip untouched (uploaded byte-for-byte), rotation-metadata clip → upright portrait without rotation metadata; each with plan card, pre-encode estimate ≤ target, side-by-side original-vs-compressed preview that plays, reuse of the compressed preview on submit (no second pass), stored size ≤ target |
  | `heavy100` | 23/23 | 104 MB / 31 s portrait 1080×1920: 500 KB and 1 MB **refused before encoding** with warning + “Use suggested 5 MB” (disabled submit does nothing, 500 KB still refused after visiting other targets); suggestion → 5 MB plan becomes acceptable; cancelling the comparison preview stops the encode and uploads nothing; Auto → 47 MB |
  | `heavy200` | 17/17 | 202 MB / 45 s landscape 1920×1080, Auto → 47 MB |
  | `long240` | 16/16 | 72 MB / 240 s 640×360, Auto → 47 MB (keeps 640×360, no upscale) |
  | `cancel` | 7/7 | Cancel while saving is compressing → “Upload cancelled. Nothing was saved.”, no upload/save phase, no row/objects; Cancel on the comparison preview → editor ready, nothing uploaded |
  | `limited` (build with `VITE_STORAGE_LIMIT_MB=95`) | 17/17 | Auto resolves from live headroom (83 MB used → 11.9 MB free) to **10 MB**, 1080×1920 portrait 9.78 MB |
  | `full` (build with `VITE_STORAGE_LIMIT_MB=1`) | 3/3 | usage above the limit → “Storage full” hint, Auto shows “Not enough free storage … (500 KB)” warning with no plan/compress button, submit blocked with “Not enough storage: this upload needs 0.48 MB but only 0.00 MB is free …”, no row created |
  | `verify` (local build, real data) | 40/40 | all 9 temporary projects exist and are listed on the public site, stored files are H.264 + AAC stereo 48 kHz MP4 with expected dimensions/duration and no rotation metadata, Range 206 + GET 200, and each plays in the public modal on desktop and mobile (close button inside viewport, no horizontal overflow, no page errors) |

  Uploaded results (all stored files checked with `ffprobe`; original source clips are never modified):

  | Test clip (source) | Target | Stored | Output | Preview / compare | Submit (reused) |
  |---|---|---|---|---|---|
  | 2.2 MB · 5 s · 1280×720 | 500 KB | **0.479 MB** | 960×540 H.264/AAC 801 kbps | 5 s | 3.8 s |
  | 2.2 MB · 5 s · 1280×720 | 1 MB | **0.851 MB** | 1280×720 1424 kbps | 14.5 s | 2.7 s |
  | 12 MB · 6 s · 1920×1080 | 5 MB | **4.276 MB** | 1920×1080 5962 kbps | 14.5 s | 6.2 s |
  | 2.2 MB · 5 s · 1280×720 | Auto | **2.194 MB** (unchanged) | 1280×720 3680 kbps | — | 5.5 s |
  | 2.2 MB · 5 s · 1280×720 + rotate 90 | 500 KB | **0.475 MB** | 540×960 upright, no rotation metadata | 4.8 s | 3.0 s |
  | **104 MB** · 31 s · 1080×1920 portrait | Auto → 47 MB | **21.915 MB** | 1080×1920 5924 kbps | 40.8 s | 24.8 s |
  | **202 MB** · 45 s · 1920×1080 landscape | Auto → 47 MB | **33.142 MB** | 1920×1080 6176 kbps | 51.0 s | 35.4 s |
  | 72 MB · 240 s · 640×360 long | Auto → 47 MB | **19.53 MB** | 640×360 683 kbps | 37.9 s | 21.9 s |
  | 104 MB · 31 s · 1080×1920 (limit 95 MB build) | Auto → 10 MB | **9.78 MB** | 1080×1920 2644 kbps | 42.7 s | 12.5 s |

  - Plan examples: 104 MB / 31 s portrait 500 KB → refused (“500 KB is too small for this 00:31 clip — compression will not start. Only about 60 kbps would be left for video at 360×640, below the 312 kbps minimum for acceptable quality. Use 5 MB or larger…”); Auto → 1080×1920 capped at 5720+128 kbps (estimate 23.0 MB, actual 21.9 MB).
  - Also re-run on the final default build: `npm.cmd run seo:check` **36/36**, `seo-qa.mjs` local **27/27**, pure tests **72/72**. The older single-target suites (`compress-check.mjs`, `limit-check.mjs`) are **superseded** by `adaptive-check.mjs` (they tested the previous fixed 47 MB / 50 MB flow).
  - **Live deployment (GitHub Pages, workflow run #8, commit `f5e1631`):** the live `/admin/` serves the new bundle `admin-CRPAFIOy.js` + `admin-BkIpb1f5.css` (public `main-DZftj7ex.js` / `main-COSfvII7.css` unchanged). `adaptive-check.mjs verify` against <https://omaromaryasser6-cyber.github.io/omar-yasser-portfolio/> → **40/40**: all 9 test clips are listed on the live public site (27 work cards) and **each stored file plays in the live modal on desktop (1440×900) and mobile (390×844) emulation** (H.264/AAC, expected dimensions/duration, no overflow, no page errors). Live admin smoke → **9/9**: real login shows 27 rows, the live editor shows the `Compression target` selector with Auto + 7 presets, plans an existing clip (Auto: no compression needed for a 2.2 MB clip) and adapts the plan on 500 KB (960×540 · 674+96 kbps · ~500 KB · fair); the drawer was closed without saving and sign-out worked. After verification the 9 temporary `ZZ Adaptive - …` projects were deleted: Postgres is back to **18 published rows** (same IDs), `project-videos` and `project-thumbnails` are **empty (0 bytes)**, `seo-live.mjs` **20/20** and local `seo-qa.mjs` **27/27** pass on the clean baseline.

> Note: pausing/rewinding a streaming preview cancels pending HTTP range requests in the browser (`net::ERR_ABORTED` on the range request). That is normal media behaviour, not a console error.

---

## Notes

- **Premium upgrade data state (30 Dec 2026):** real Supabase project still holds **19 published projects** (19 work / 9 reels / 6 motion, 0 drafts); `reels_order` is `1..9` in the original order. The reels E2E test temporarily changed and then restored the order through `reorder_projects`, which refreshed `updated_at` on the 9 reel rows (no other column or row changed). **No new rows, columns, functions or buckets were created.**
- **Portfolio data state (28 Dec 2026):** the live site reads **18 published projects** from Supabase (18 work / 8 reels / 6 motion = 32 cards) and the `project-videos` bucket is empty. Earlier verification runs in this file that mention 19 rows, the «مزاكره» project or 44.7 MB in Storage describe the state at that time; the row and stored clip were removed later outside the SEO work, and no portfolio data was modified during the SEO/GSC work.
- `window.__lenis` is exposed **only in dev mode** (`import.meta.env.DEV`) to make scrolling easy to drive from DevTools or tests; it is removed on destroy and absent from production builds.
- `reference.mp4` in the root is an older portfolio reference and is not referenced anywhere in the app.
