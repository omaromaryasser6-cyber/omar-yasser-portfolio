# Supabase Keep-Alive — Setup Guide

> **بالعربي باختصار:** الملف ده بيشرح الـ Workflow الجديد `supabase-keep-alive.yml` اللي بيبعت طلب قراءة صغير جدًا (GET) كل يوم لمشروع Supabase بتاعك عشان المشروع يفضل نشط وميتوقفش بسبب الخمول. الـ Workflow منفصل تمامًا عن `deploy.yml` ومش بيعدّل أي بيانات. محتاج بس إنك تتأكد إن `SUPABASE_URL` و `SUPABASE_ANON_KEY` (أو أسماء `VITE_*` الموجودة أصلًا) متسجلين في GitHub Secrets/Variables. التفاصيل الكاملة تحت.

---

## 1. What the workflow does

`.github/workflows/supabase-keep-alive.yml` runs **once a day** (cron `17 6 * * *`, i.e. 06:17 UTC) and can also be started manually.

Each run:

1. Reads the Supabase URL and the **anon / publishable** key from GitHub Secrets or Variables.
2. Sends **one tiny read-only request**:

   ```
   GET https://<project-ref>.supabase.co/rest/v1/projects?select=id&published=eq.true&limit=1
   ```

   It uses the existing public `projects` table and the existing Row Level Security policy that lets the anon role read **published** rows only. The response is at most one `id` (a few bytes).
3. Checks the HTTP status code and that the response is a JSON array.
4. Prints a short result to the Actions log (HTTP code, response size, time). **Keys and row contents are never printed.**
5. Fails the job with a clear error annotation if the URL/key is missing, the project is unreachable, or the status is not `200`.

It does **not** touch `deploy.yml`, does not write to the database, does not upload files, does not call any RPC, and never uses the `service_role` key. It only runs on GitHub's schedule — nothing is added to the public website bundle.

---

## 2. Requirements on the Supabase side

The workflow assumes what the portfolio already has (see `supabase/schema.sql`):

- The `projects` table exists in the `public` schema.
- Row Level Security is enabled and there is a `SELECT` policy for the `anon` role on published rows.
- The key you store is the project's **anon / publishable** key (Project Settings → API Keys). Never the `service_role` / secret key.

No SQL migration is needed.

---

## 3. Adding it to GitHub

The workflow file is already committed at `.github/workflows/supabase-keep-alive.yml`. Once it is on the `main` branch, GitHub shows it under the repository's **Actions** tab as **Supabase Keep-Alive**. Nothing else needs to be installed or enabled — scheduled workflows on the default branch run automatically.

If you are adding it to another repository manually:

1. Copy `.github/workflows/supabase-keep-alive.yml` into `.github/workflows/` in that repository.
2. Commit and push to the default branch.
3. Add the secrets/variables described below.

---

## 4. Required Secrets / Variables

The workflow accepts the dedicated names first and falls back to the names the site already uses for `deploy.yml`, so **you may not need to add anything new**:

| Purpose | Recommended name | Fallback (already used by the site) | Where to put it |
| --- | --- | --- | --- |
| Project URL | `SUPABASE_URL` | `VITE_SUPABASE_URL` (Variable) | Secret or Variable |
| Anon / publishable key | `SUPABASE_ANON_KEY` | `VITE_SUPABASE_ANON_KEY` (Secret or Variable) | Secret (preferred) |

Resolution order used by the workflow:

- URL: `secrets.SUPABASE_URL` → `vars.SUPABASE_URL` → `vars.VITE_SUPABASE_URL`
- Key: `secrets.SUPABASE_ANON_KEY` → `vars.SUPABASE_ANON_KEY` → `secrets.VITE_SUPABASE_ANON_KEY` → `vars.VITE_SUPABASE_ANON_KEY`

Where to add them on GitHub:

**Settings → Secrets and variables → Actions**

- **Secrets** tab → *New repository secret* → name `SUPABASE_URL` (or skip if `VITE_SUPABASE_URL` exists), value `https://<project-ref>.supabase.co`
- **Secrets** tab → *New repository secret* → name `SUPABASE_ANON_KEY`, value = your anon/publishable key

### How to get the values

1. Open <https://supabase.com/dashboard> and select the portfolio project (`qgdtwwkaaottbinokoqn`).
2. **Project URL**: Project Settings (gear) → **Data API** (or General) → *Project URL*. It looks like `https://<project-ref>.supabase.co` — no trailing slash needed.
3. **Anon / publishable key**: Project Settings → **API Keys** → the key labelled **anon / publishable** (it may be shown under "Legacy anon, service_role API keys" as `anon public`, or as a `sb_publishable_…` key in the newer API keys view).
4. **Never** copy the `service_role` / `secret` key into these names. The anon/publishable key is designed to be public and is already embedded in the deployed website; the service-role key bypasses RLS and must stay private. The workflow refuses a value that looks like a service-role key (`…service_role…`) or a newer secret key (`sb_secret_…`).

> The public site's anon key is already visible in the built JavaScript bundle. Storing it in GitHub Secrets keeps the workflow tidy, but it is not a secret in the strict sense — the real protection is Supabase RLS. Do **not** store the service-role key anywhere in this repository.

---

## 5. Running it manually

1. Open the repository on GitHub → **Actions**.
2. In the left sidebar choose **Supabase Keep-Alive**.
3. Click **Run workflow** → keep branch `main` → **Run workflow**.
4. Open the new run and watch the `Ping Supabase (read-only)` job.

---

## 6. Verifying success

A healthy run shows, in the job log of the **Send lightweight read-only request** step:

```
HTTP 200 OK — database responded. Response size: … bytes.
Request: GET /rest/v1/projects?select=id&published=eq.true&limit=1
No keys or response contents were printed.
```

and the run's Summary page shows a green **Result: OK** block.

You can also test the same request from your own machine (replace the placeholders) — this is the exact call the workflow makes:

```bash
curl -i --max-time 25 \
  -H "apikey: <ANON_KEY>" \
  -H "Authorization: Bearer <ANON_KEY>" \
  "https://<project-ref>.supabase.co/rest/v1/projects?select=id&published=eq.true&limit=1"
```

A `200 OK` with a JSON array such as `[{"id":"…"}]` (or `[]` if nothing is published) means the table, RLS policy and key are all fine.

---

## 7. Reading the logs and understanding failures

Go to **Actions → Supabase Keep-Alive → (run) → Ping Supabase (read-only)**. Each step prints a concise message:

| Symptom | Meaning / fix |
| --- | --- |
| `Missing Supabase URL` | No `SUPABASE_URL` / `VITE_SUPABASE_URL` secret or variable is set. |
| `Missing Supabase anon key` | No `SUPABASE_ANON_KEY` / `VITE_SUPABASE_ANON_KEY` is set. |
| `Refusing to run` | The stored key looks like a `service_role` key or an `sb_secret_…` key — replace it with the anon/publishable key. |
| `Supabase unreachable` (curl exit non-zero, HTTP `000`, DNS error, timeout) | The project may be paused, the URL is wrong, or Supabase had a network hiccup. The workflow already retries twice with a 5 s delay. |
| `Supabase returned HTTP 401` / `403` | Wrong key type, key was rotated/revoked, or RLS does not allow anon reads on `projects`. |
| `Supabase returned HTTP 404` | The `projects` table is not exposed / URL is wrong. |
| `Unexpected response` | HTTP 200 but the body is not the expected JSON array (e.g. a proxy or error page). |
| Scheduled run did not start at 06:17 UTC | GitHub delays scheduled jobs when its runners are busy, and **disables schedules on repos with no activity for 60 days**. Re-enable from the Actions tab or push any commit; manual runs still work. |

The logs only contain the HTTP status, the endpoint path, response size and a truncated (≤300 chars) response snippet on error. Keys are never echoed. If the request fails, the job exits non-zero so the failure is visible in the Actions list and in GitHub's failure notifications.

---

## 8. Does this actually prevent the free-plan pause? (Honest limits)

**Yes, this type of request is the activity Supabase describes — but it is not a guarantee.**

What Supabase's official documentation says (checked when this workflow was written):

- *Project Pausing* (<https://supabase.com/docs/guides/platform/free-project-pausing>): a Free Plan project *"is considered inactive if it does not receive sufficient user database activity over the past week. Projects with too few user queries during that window are the clearest candidates for pausing… Typically a few user requests to the database each day over the previous week is enough to keep the project from being paused."* The same page lists *"making API calls to your project or sending requests via your connected application"* as a way to generate activity.
- *Do Supabase projects pause when they're inactive?* (<https://supabase.com/kb/faqs/platform/free-project-pausing>): *"Opening the project in the dashboard or sending real requests from your app both count as activity. A few requests a day is usually enough to keep a project [from pausing]."*

The keep-alive request is a real PostgREST query that hits the Postgres database (`SELECT id FROM projects WHERE published = true LIMIT 1` through RLS), so it falls under "API calls to your project" / "user database activity" — not a fake ping to a static endpoint.

What it **does not** guarantee:

- Supabase does not publish an exact numeric threshold ("sufficient" / "a few requests a day" is deliberately vague). One query per day is very likely enough, but Supabase reserves the right to pause projects it considers low-activity (for example a project with almost no other traffic or data).
- A paused project cannot be woken by this workflow — once paused, restore it from the dashboard (**Resume project**; possible for up to 1 year).
- Pausing rules, thresholds and the free plan itself may change in the future. Re-check the pages above if the project gets paused despite green runs.
- GitHub's scheduler is best-effort: runs can be delayed, skipped during outages, or disabled after 60 days without repository activity. It is not an uptime SLA.
- If the workflow runs successfully but the site still has no visitors, the activity level is still only one query per day.
- The only way to remove the risk completely is upgrading to a paid plan, which Supabase says is not subject to inactivity pausing. This workflow stays entirely on the free tier and needs no payment card.

---

## 9. Cost and safety

- Free: uses standard GitHub Actions minutes (a run takes a few seconds; scheduled workflows on public repos are free) and one trivial Supabase query per day, far below any free-tier quota.
- Read-only: only `GET` with `select=id&limit=1`; no inserts, updates, deletes or RPC calls; no user data is read or changed.
- No secrets in public files: the workflow reads values from GitHub's `secrets`/`vars` contexts at runtime; the anon key is not written into the YAML or the site.
- `deploy.yml` is untouched; the two workflows are independent.
