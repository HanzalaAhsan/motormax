# Free deployment without a VM — Render + Neon + Upstash

No credit card, no Oracle signup. Everything below is on free tiers and deploys from your GitHub repo.

```
Browser
  ├─ https://motormax-web.onrender.com   → Render Static Site (React SPA, free, never sleeps)
  └─ https://motormax-api.onrender.com   → Render Web Service (Django ASGI + WebSockets, free)
                                             ├─ Neon      (PostgreSQL, free)   ← DATABASE_URL
                                             ├─ Upstash   (Redis TLS, free)    ← REDIS_URL (cache, channel layer)
                                             └─ cron-job.org (free, every minute) → POST /api/v1/internal/tick/
```

Why this works without the code being rewritten:
- `onrender.com` is treated as a shared hosting domain (public suffix), so `motormax-web.onrender.com` and `motormax-api.onrender.com` are **cross-site**. The blueprint therefore sets `SESSION_COOKIE_SAMESITE=None` and `CSRF_COOKIE_SAMESITE=None` with `*_COOKIE_SECURE=True`, so the session/CSRF cookies are sent with `fetch(credentials: "include")` and the WebSocket handshake. The frontend reads the CSRF token from `GET /auth/csrf/` (response body) because the cookie belongs to the API hostname.
- **`CELERY_TASK_ALWAYS_EAGER=True`** replaces the Celery worker/beat: notification/verification emails run inline and realtime WS broadcasts are unaffected (they are published in `on_commit`, not via Celery).
- A token-protected **tick endpoint** (`/api/v1/internal/tick/`) runs the same idempotent lifecycle scan as Celery Beat (start due auctions, close overdue auctions, send start reminders). An external free cron calls it every minute — which also keeps the free Render web service awake (Render grants 750 free instance hours/month; one always-awake service ≈ 730 h).
- **Media on Neon S3-compatible object storage** (`MEDIA_STORAGE=s3`, bucket `uploads`): uploaded vehicle images persist across redeploys. The Neon storage endpoint requires path-style addressing (`AWS_S3_ADDRESSING_STYLE=path`); the app returns fresh presigned URLs (valid 1 hour) for images.
- Neon's Better Auth / AI Gateway / Realtime products are **not needed** — the app uses its own Django session auth, Channels + Upstash Redis for realtime, and Celery for background jobs.

Free-tier limitations (acceptable for a client prototype):
- Render free web service sleeps after ~15 min **only if nothing pings it**; the 1-minute cron prevents that. If you skip the cron, first request after idle takes ~50 s and auctions won't auto start/close.
- Email: Render free instances **block outbound SMTP** (Gmail SMTP `:587` times out after `EMAIL_TIMEOUT`). The blueprint therefore uses the app's **HTTPS email backend** `common.email_backends.BrevoEmailBackend`, which posts to Brevo's transactional API over port 443. Create a free Brevo account (300 emails/day), verify the sender `hanzalaahsan1000@gmail.com` (Brevo → Senders → add & verify via code), create an API key (Brevo → SMTP & API → API keys), and paste it into Render as `BREVO_API_KEY` (`sync: false`). `common.email_backends.ResendEmailBackend` + `RESEND_API_KEY` is also available. If email delivery fails, registration/bids still succeed (failures are logged) and verification/reset links remain in Render **Logs**.
- Upstash free (500k commands/month) and Neon free (0.5 GB) are plenty for a demo.

---

## 1. Push the updated code

The deployment support files (`render.yaml`, `frontend/public/_redirects`, the tick endpoint in `backend/config/api_urls.py` + `backend/apps/auctions/views.py`, `TICK_TOKEN` setting) must be in GitHub first.

```powershell
cd C:\Work\motor-max
git add .
git commit -m "Add render free deployment blueprint and lifecycle tick endpoint"
git push origin main
```

---

## 2. Create free PostgreSQL — Neon

1. Sign up at **https://neon.tech** (GitHub login works, no card).
2. **Create project** → name `motormax`, pick the region closest to your Render region.
3. Copy the **connection string** shown (it looks like):
   ```
   postgresql://neondb_owner:AbCdEf123@ep-cool-name-123456.ap-southeast-1.aws.neon.tech/neondb?sslmode=require
   ```
   Keep it for step 4. (If you use the pooled hostname, it also works.)

## 3. Create free Redis — Upstash

1. Sign up at **https://upstash.com** (GitHub login, no card).
2. **Create Database** → name `motormax-redis`, type **Regional** (not Global), pick the same region, **TLS enabled**.
3. Open the database → **Connect** → copy the **Redis URL** with TLS:
   ```
   rediss://default:AZ...@your-db.upstash.io:6379
   ```
   Keep it for step 4.

## 3b. S3-compatible media storage — Neon Object Storage (already in the blueprint)

The blueprint configures `MEDIA_STORAGE=s3` with the Neon object storage endpoint, bucket `uploads`, region `ap-southeast-1` and **path-style addressing** (required by Neon's S3 endpoint). You only need to provide the access keys when Render prompts for the `sync: false` variables:

| Render env var (app) | Value |
| --- | --- |
| `AWS_ACCESS_KEY_ID` | Neon `AWS_ACCESS_KEY_ID` (`nak_live_...`) |
| `AWS_SECRET_ACCESS_KEY` | Neon `AWS_SECRET_ACCESS_KEY` (`nsk_live_...`) |
| `AWS_STORAGE_BUCKET_NAME` | `uploads` (fixed in blueprint) |
| `AWS_S3_ENDPOINT_URL` | `https://br-billowing-flower-bi106ooh.storage.c-5.ap-southeast-1.aws.neon.tech` (fixed in blueprint) |
| `AWS_S3_REGION_NAME` | `ap-southeast-1` (fixed in blueprint) |
| `AWS_S3_ADDRESSING_STYLE` | `path` (fixed in blueprint) |

Images are stored in the bucket and served to the browser via fresh presigned URLs (1-hour expiry, regenerated on each API response). If you later create a different Neon storage bucket/endpoint, update the three fixed values in `render.yaml` (or Render env) and redeploy.

> **Security:** the Neon keys you pasted in chat should be rotated in the Neon console after setup; update `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` in Render if you rotate them. Never commit real keys to `render.yaml` — the blueprint keeps them `sync: false` so you enter them only in Render's UI.

## 4. Deploy both Render services from the Blueprint

1. Sign up / log in at **https://render.com** with GitHub (no card needed for free plans).
2. **New + → Blueprint** → select your `HanzalaAhsan/motormax-live-auction` repository → **Connect**.
3. Render reads `render.yaml` and shows two services:
   - `motormax-api` (Python web service, free)
   - `motormax-web` (static site, free)
4. It prompts for the five `sync: false` values — paste:
   - `DATABASE_URL` = your Neon **direct** connection string (`postgresql://...@ep-...neon.tech/neondb?sslmode=require&channel_binding=require`) — the pooled URL also works
   - `REDIS_URL` = your Upstash `rediss://...` URL
   - `AWS_ACCESS_KEY_ID` = Neon storage access key
   - `AWS_SECRET_ACCESS_KEY` = Neon storage secret key
   - `BREVO_API_KEY` = Brevo transactional API key (for reliable email delivery over HTTPS)
5. Click **Apply / Deploy**. First deploy takes ~3–5 minutes (Python install, `collectstatic`, `migrate`, then Daphne; frontend `npm ci && npm run build`). The build runs migrations against the empty Neon database.
6. **If Render says a service name is taken** (e.g. `motormax-api` already used), pick another name like `motormax-api-xyz`, then update:
   - `motormax-api` env: `DJANGO_ALLOWED_HOSTS` → `<new-api-name>.onrender.com,localhost,127.0.0.1`
   - `motormax-web` env: `VITE_API_BASE_URL` → `https://<new-api-name>.onrender.com/api/v1`, `VITE_WS_BASE_URL` → `wss://<new-api-name>.onrender.com`
   - redeploy both.

Verify:
- `https://motormax-api.onrender.com/api/v1/auctions/live/` → JSON with `count: 0`.
- `https://motormax-web.onrender.com` → MotorMax landing page loads and refreshing `/auctions/live` does not 404.

## 5. Create the admin account

Open the Render dashboard → `motormax-api` → **Shell** (if available) and run:

```bash
python manage.py createsuperuser
```

If the Shell is unavailable or the service is asleep, run it from your PC against the same Neon database (the app's venv is already set up):

```powershell
cd C:\Work\motor-max\backend
$env:DATABASE_URL="postgresql://...your Neon URL..."
.\.venv\Scripts\python.exe manage.py createsuperuser
Remove-Item Env:DATABASE_URL
```

Enter email, full name and password. Then sign in at `https://motormax-web.onrender.com/login` → **Admin** link appears → `/admin`.

> `seed_demo` is development-only; don't use it here.

## 6. Set up the 1-minute tick cron (lifecycle + keep-awake)

1. Get the tick secret: Render → `motormax-api` → **Environment** → value of `TICK_TOKEN` (generated by the blueprint).
2. Sign up at **https://cron-job.org** (free) → **Create cronjob**:
   - **Title:** MotorMax lifecycle tick
   - **URL:** `https://motormax-api.onrender.com/api/v1/internal/tick/`
   - **Schedule:** every **1 minute**
   - **Request method:** `POST` (GET also works)
   - **Headers:** `X-Tick-Token` = `<TICK_TOKEN value>`
   - Enable notifications/execution history if you like.
3. Click **Test run** — expect HTTP `200` and body like `{"ok":true,"started":0,"closed":0,"reminders":0}`.

What this does every minute:
- Starts UPCOMING auctions whose `start_at` has passed.
- Finalizes LIVE/overdue auctions whose end time has passed (reserve/winner rules, notifications, audit).
- Sends start reminders in the 15 minutes before start.
- Keeps the free Render web service from sleeping.

Without the cron, you can still demo: bidding on an upcoming auction lazily starts it; admin can Close manually; but automatic end-of-auction won't fire.

## 7. Verify the full flow

1. **Admin:** `/admin/vehicles` → create a vehicle → upload images (stored in the Neon `uploads` bucket, shown via signed URLs) → `/admin/auctions` → create an auction (start ~1 minute in the future, end ~10 minutes) → **Publish**.
2. Wait ~1–2 minutes: the cron tick starts it → status becomes **LIVE** automatically.
3. **Bidder:** open the site in another browser → `/register` → then read the verification link from Render **Logs** of `motormax-api`:
   - Dashboard → `motormax-api` → **Logs** → search `verify-email` → copy the `https://motormax-web.onrender.com/verify-email?token=...` link.
   - The blueprint configures **Brevo over HTTPS** (`EMAIL_BACKEND=common.email_backends.BrevoEmailBackend`, `EMAIL_TIMEOUT=10`, `DEFAULT_FROM_EMAIL="MotorMax Auctions <hanzalaahsan1000@gmail.com>"`). Render free blocks outbound SMTP, so this HTTP API backend is used instead of Gmail SMTP.
   - Create a free **Brevo** account (brevo.com, no card, 300 emails/day) → **Senders/Domains** → add `hanzalaahsan1000@gmail.com` and enter the verification code sent to that inbox → **SMTP & API → API keys** → create a key → in Render `motormax-api → Environment` set `BREVO_API_KEY` to the key → Save (redeploy).
   - Alternative: implement Resend by setting `EMAIL_BACKEND=common.email_backends.ResendEmailBackend`, `RESEND_API_KEY=...` and a sender address your Resend account can send from.
   - If email delivery fails for any reason, registration/bidding still work (failures are logged, never raised) and verification/reset links remain in the backend logs. For a demo, verifying users from `/django-admin/` (Users → `is email verified`) works instantly.
4. Sign in, open the live auction: **“Live updates connected”** must appear (proves `wss://` via Render + `WS_ALLOWED_ORIGINS`). Place bids from two browsers to see live price/outbid updates.
5. Let the end time pass (or admin **Close**): the cron tick finalizes it; bidders get result notifications on `/dashboard/notifications`.
6. Admin monitoring `/admin/monitoring`, users, audit log all work.

## 8. Updating the deployment

```powershell
git add .
git commit -m "changes"
git push origin main
```

Render auto-deploys both services on push to `main`. The backend build re-runs `collectstatic` + `migrate`. Uploaded images live in Neon object storage, so they survive redeploys.

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Backend build fails at `pip install` | Check the Render build log; adjust `PYTHON_VERSION` in `render.yaml` / env if that patch version isn't offered |
| Build fails at `collectstatic` / `migrate` | `DATABASE_URL` is wrong/unreachable — verify the Neon string (with `?sslmode=require`) |
| 400 DisallowedHost | `DJANGO_ALLOWED_HOSTS` must contain your actual `*.onrender.com` API hostname |
| Login appears to work, then dashboard shows “Authentication credentials were not provided” (403), or CSRF errors, or WebSocket connects as anonymous | Cookies are not being sent cross-site. Ensure `motormax-api` env has `SESSION_COOKIE_SAMESITE=None`, `CSRF_COOKIE_SAMESITE=None`, `SESSION_COOKIE_SECURE=True`, `CSRF_COOKIE_SECURE=True`; also `CORS_ALLOWED_ORIGINS`, `CSRF_TRUSTED_ORIGINS`, `WS_ALLOWED_ORIGINS`, `FRONTEND_URL` must be exactly `https://motormax-web.onrender.com` (no trailing slash). Open the site via the https URL, sign out and sign in again after changing cookie settings. |
| Web fails to build | Check `motormax-web` build log (Node 24 pinned via `NODE_VERSION`); confirm `package-lock.json` was pushed |
| Web shows old frontend or API hits wrong host | `VITE_API_BASE_URL` / `VITE_WS_BASE_URL` are build-time values — change them, then **Manual Deploy → Clear build cache & deploy** the static site |
| Tick returns 404 | `TICK_TOKEN` missing in Render env or the header name/value doesn't match |
| Tick returns 502/slow first call | Free service was asleep (cron not running) — the call wakes it (~50s); keep the cron enabled |
| Image upload fails or returns 500 | Check the `motormax-api` logs: `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` wrong, or `AWS_S3_ADDRESSING_STYLE` not `path` (Neon storage fails with virtual-host style), or bucket `uploads` was renamed |
| Image URL loads 403 | The presigned URL expired (1 hour) — refresh the page; or the S3 keys were rotated and Render env wasn't updated |
