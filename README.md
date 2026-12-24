# MotorMax — Live Automotive Auction Platform

A full-stack, real-time automotive auction platform with **server-authoritative bidding**. Every bid is validated and accepted inside a PostgreSQL transaction with row-level locking — the browser is never trusted for prices, minimum increments, countdowns or auction state.

[![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5+-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vite.dev)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Django](https://img.shields.io/badge/Django-5.2-092E20?logo=django&logoColor=white)](https://www.djangoproject.com)
[![Django REST Framework](https://img.shields.io/badge/DRF-3.16-A30000?logo=django&logoColor=white)](https://www.django-rest-framework.org)
[![Django Channels](https://img.shields.io/badge/Channels-4-0C4B33)](https://channels.readthedocs.io)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17+-336791?logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![Redis](https://img.shields.io/badge/Redis-7+-DC382D?logo=redis&logoColor=white)](https://redis.io)
[![Celery](https://img.shields.io/badge/Celery-5-37814A?logo=celery&logoColor=white)](https://docs.celeryq.dev)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](https://docs.docker.com/compose/)

**Live demo:** [motormax-web.onrender.com](https://motormax-web.onrender.com) · **API docs:** [motormax-api.onrender.com/api/docs/](https://motormax-api.onrender.com/api/docs/)

> The demo runs on free-tier infrastructure, so the first request after a period of inactivity may take up to ~50 seconds.

---

## Highlights

- **Server-authoritative bid engine** — `SELECT … FOR UPDATE` row lock on the auction, recomputed minimum next bid from durable bid rows, exact `Decimal` money arithmetic, idempotency keys, and immutable accepted bids.
- **Live auction room** — Django Channels WebSockets with Redis channel layer, server-clock offset sync, exponential-backoff reconnection, authoritative REST resync, private outbid notifications, and masked bidder identities.
- **Complete auction lifecycle** — Draft → Upcoming → Live → Completed / Unsold / Cancelled with reserve price logic, anti-sniping extensions, idempotent finalization, winner determination and result notifications.
- **Reliable scheduling** — Celery worker + Beat recovery scans, scheduled start/close tasks, start reminders and an idempotent lifecycle "tick" endpoint for serverless/free-tier deployments.
- **Premium dark automotive UI** — React 19 + TypeScript + Tailwind CSS 4, accessible custom components, responsive layouts, clear loading/empty/error/success states.
- **Admin console** — real aggregate metrics and charts, vehicle inventory with validated image uploads, auction control, live bid monitoring, user management and an append-only audit log.

---

## Features

### Public experience
- Landing page with featured live auctions, upcoming lots, recent results and how-it-works.
- Live, upcoming and past auction listings with search, filters (make, model, body type, transmission, fuel, year range, location), ordering and pagination.
- Auction detail page with vehicle gallery, specifications, condition notes, auction terms, live bid activity and a sticky bid panel.
- Responsive layouts for mobile, tablet and desktop.

### Bidder portal
- Automatic bidder registration: any active, email-verified account can bid — no manual approval.
- Email verification, password reset and secure session/token authentication.
- Live bidding panel: minimum next bid, quick increment buttons, validation, idempotency on retries, outbid warnings and live price/countdown sync.
- Dashboard overview with real stats and account status, My Auctions, Notifications and profile management.
- Full watchlist, bid history and won-auctions pages (available in the API and pages; the prototype UI can hide secondary screens via a single config flag in `frontend/src/config/ui.ts`).

### Live bidding & realtime
- WebSocket endpoint: `/ws/auctions/<auction_id>/`
- Events: `AUCTION_STATE`, `BID_ACCEPTED`, `AUCTION_EXTENDED`, `AUCTION_STARTED`, `AUCTION_ENDED`, `AUCTION_CANCELLED`, `CONNECTION_STATUS`, plus private `OUTBID_NOTIFICATION` and `NOTIFICATION` events delivered only to the owning user's group.
- Session-cookie auth on desktop and token fallback (`?token=`) for mobile browsers that block cross-site cookies.
- Origin validation, draft visibility rules, suspended-account rejection and REST-only bid submission.

### Admin console
- Dashboard with live metrics, 14-day auction/bid activity charts, status distribution and recent audit activity.
- Vehicle management: create/edit/archive vehicles, upload validated images (JPEG/PNG/WebP ≤ 5 MB), primary image, reordering.
- Auction management: draft creation, critical-field locking after bidding starts, publish, start, cancel with reason, manual close with reason.
- Bid monitoring: per-auction statistics and full bid audit with bidder details.
- User management: search, suspend (reason required) and reactivate accounts.
- Audit log: append-only, filterable record of privileged and lifecycle actions with before/after data.

---

## Architecture

```mermaid
flowchart LR
    subgraph Client["Browser"]
        UI["React 19 + TypeScript SPA"]
        WS["WebSocket hook"]
    end

    subgraph API["Django 5.2"]
        REST["Django REST Framework"]
        ASGI["Daphne ASGI"]
        CONSUMER["Channels Consumer"]
        SERVICES["Domain services\nbid engine · lifecycle · finalization"]
        ADMIN["Admin APIs + Dashboard"]
    end

    UI -->|HTTPS /api/v1| REST
    WS -->|WSS /ws/auctions/:id| CONSUMER
    REST --> SERVICES
    ADMIN --> SERVICES
    REST --> ADMIN
    CONSUMER --> REDIS[("Redis\nChannels layer + cache")]
    SERVICES -->|post-commit events| REDIS
    SERVICES --> PG[("PostgreSQL")]
    ADMIN --> PG
    WORKER["Celery worker"] --> SERVICES
    BEAT["Celery Beat"] --> WORKER
    WORKER --> REDIS
    BEAT --> REDIS
```

### Server-authoritative bid flow

1. Authenticate the user and check bidder eligibility (active, email-verified, not suspended).
2. Parse the submitted amount as an exact `Decimal`.
3. Open a PostgreSQL transaction and lock the auction row with `select_for_update()`.
4. Check the idempotency key (same key + same auction/amount returns the original bid).
5. Re-check auction state and **server time** (never a client clock).
6. Read the latest accepted bid and compute the minimum next bid.
7. Reject stale or invalid bids with a typed error (`BID_TOO_LOW`, `AUCTION_ENDED`, …).
8. Insert the immutable accepted `Bid` and update the auction's cached price/highest bid/count.
9. Apply anti-sniping extension rules when a bid lands in the final window.
10. Create durable notifications, commit, then publish realtime events (**after commit only**).

Finalization is idempotent: a single `AuctionResult` is created per auction, with reserve-price checks and winner determination.

---

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, React Router, TanStack Query, React Hook Form, Zod, Lucide React |
| Backend | Python 3.12, Django 5.2, Django REST Framework, Django Channels 4, Daphne ASGI |
| Data & messaging | PostgreSQL, Redis (Channels layer, cache, throttling), Celery + Celery Beat |
| API docs | drf-spectacular — OpenAPI 3, Swagger UI, ReDoc |
| Media | Local volume (Docker/VM) or S3-compatible object storage (django-storages) |
| Email | SMTP or HTTPS email APIs (Brevo / Resend backends included) |
| Testing | pytest + pytest-django, Vitest + Testing Library, Playwright |
| Infrastructure | Docker, Docker Compose, Render Blueprint, Caddy (HTTPS), nginx |

---

## Repository structure

```
motor-max/
├── backend/
│   ├── config/                 # settings, ASGI/WSGI, Celery, URLs, WebSocket routing & auth
│   ├── common/                 # shared permissions, exceptions, pagination, realtime, email backends
│   ├── apps/
│   │   ├── accounts/           # custom User, auth, email verification, password reset
│   │   ├── vehicles/           # vehicles, validated images, upload services
│   │   ├── auctions/           # auctions, lifecycle, public API, WebSocket consumer, tasks
│   │   ├── bidding/            # immutable bids, bid engine, finalization
│   │   ├── notifications/      # notifications, dispatch, email tasks
│   │   ├── watchlist/          # watchlist
│   │   ├── dashboard/          # bidder dashboard APIs + admin APIs/aggregates
│   │   └── audit/              # append-only audit log
│   ├── tests/                  # pytest suite (80 tests)
│   ├── requirements/           # pinned dependencies
│   ├── Dockerfile
│   └── manage.py
├── frontend/
│   ├── src/
│   │   ├── app/                # router, providers, guards
│   │   ├── components/         # UI primitives + layouts
│   │   ├── features/           # auth, auctions, bidding, watchlist, notifications, admin…
│   │   ├── hooks/              # useAuctionSocket, useServerNow, useDebouncedValue
│   │   ├── lib/                # API client, auth token, formatters, query client
│   │   ├── pages/              # all screens
│   │   └── types/              # typed API models
│   ├── e2e/                    # Playwright end-to-end tests
│   ├── Dockerfile / nginx.conf
│   └── package.json
├── deploy/
│   ├── Caddyfile
│   ├── ORACLE_FREE_DEPLOY.md   # single-VM deployment with Docker Compose + Caddy
│   └── RENDER_FREE_DEPLOY.md   # Render + Neon + Upstash free deployment
├── docker-compose.yml
├── docker-compose.prod.yml
├── render.yaml
└── .env.production.example
```

---

## Getting started

### Prerequisites

- Python 3.12, Node.js 24 (with npm)
- PostgreSQL 16+ (verified on PostgreSQL 18)
- Redis 7+ (Docker `redis:7-alpine`, or a Redis-compatible server)

### Option A — Docker Compose

```bash
docker compose up --build
docker compose exec backend python manage.py seed_demo
```

- App: http://localhost:5173
- API docs: http://localhost:8000/api/docs/
- Seeded admin: `admin@motormax.local` / `AdminPass123!`
- Seeded bidder: `bidder@motormax.local` / `BidderPass123!`

### Option B — Local development

**1. Database**

```sql
CREATE ROLE auction_user LOGIN PASSWORD 'auction_password' CREATEDB;
CREATE DATABASE motor_max OWNER auction_user;
```

**2. Backend**

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate
source .venv/bin/activate
pip install -r requirements/dev.txt
cp .env.example .env
python manage.py migrate
python manage.py seed_demo
python -m daphne -b 0.0.0.0 -p 8000 config.asgi:application
```

**3. Celery worker and beat** (two more terminals)

```bash
cd backend
celery -A config worker -l info     # Windows: add --pool=solo
celery -A config beat -l info
```

**4. Frontend**

```bash
cd frontend
npm install
cp .env.example .env
npm run dev        # http://localhost:5173
```

### Environment variables

Copy the example files and adjust:

- `backend/.env.example` — secret key, database/Redis URLs, frontend URL, CORS/CSRF/WebSocket origins, email settings (`EMAIL_*`, `BREVO_API_KEY` / `RESEND_API_KEY`), media storage (`MEDIA_STORAGE=local|s3`).
- `frontend/.env.example` — `VITE_API_BASE_URL`, `VITE_WS_BASE_URL`.
- `.env.production.example` — production stack variables for `docker-compose.prod.yml`.

Never commit real `.env` files — they are excluded by `.gitignore`.

### Useful management commands

| Command | Description |
| --- | --- |
| `python manage.py seed_demo [--reset]` | Create demo users, vehicles, auctions and bids (development only) |
| `python manage.py grant_admin <email>` | Grant staff role + all domain model permissions |
| `python manage.py process_auctions [--reminders]` | Run the idempotent lifecycle recovery scan |
| `python manage.py close_auction <auction_id>` | Finalize one auction using reserve/winner rules |
| `python manage.py createsuperuser` | Create a Django superuser |

---

## Testing

| Scope | Command | Coverage |
| --- | --- | --- |
| Backend (80 tests) | `cd backend && pytest` | Auth, email verification, permissions, vehicles, auctions, bidding, increments, anti-sniping, idempotency, PostgreSQL concurrency, WebSocket broadcasting/auth/reconnect, lifecycle, finalization, notifications, dashboard, admin, audit, email backends |
| Frontend (56 tests) | `cd frontend && npx vitest run` | Formatters, countdown, auction cards, bid panel, filters/pages, dashboard, sign-out flow, route guards, API token fallback, WebSocket reconnection, dialogs |
| Type check & build | `cd frontend && npx tsc --noEmit && npm run build` | Strict TypeScript + production bundle |
| End-to-end (Playwright) | `cd frontend && npx playwright test` | Full bidder journey in two browser contexts: register → verify → login → live bid → outbid live → finalize → result/notifications; admin route protection |

Backend concurrency tests run against **PostgreSQL** with real threads and row locks — never SQLite. WebSocket tests use the real ASGI application and Redis channel layer.

---

## Deployment

- **Docker Compose (single VM):** `docker-compose.prod.yml` runs PostgreSQL, Redis, Daphne ASGI, Celery worker, Celery beat and an nginx-served SPA behind Caddy with automatic HTTPS. See [`deploy/ORACLE_FREE_DEPLOY.md`](deploy/ORACLE_FREE_DEPLOY.md).
- **Render Blueprint (free, no VM):** `render.yaml` provisions a Python web service and a static site; Neon provides PostgreSQL + S3-compatible object storage, Upstash provides Redis, and a 1-minute cron calls the token-protected lifecycle tick endpoint. See [`deploy/RENDER_FREE_DEPLOY.md`](deploy/RENDER_FREE_DEPLOY.md).

---

## Security

- Server-side eligibility checks on every bid; suspended or unverified accounts cannot bid.
- Immutable accepted bids and append-only audit logs (model-level guards + read-only Django admin).
- HttpOnly, SameSite cookies with CSRF protection, plus bearer-token fallback for mobile browsers and WebSocket token auth; tokens are revoked on logout.
- Rate limiting on login, registration, verification, password reset, bidding and watchlist actions.
- Safe image uploads: size/type checks, Pillow verification, dimension limits, UUID filenames.
- Idempotency keys with database uniqueness; private bidder data never appears in public REST payloads or public WebSocket events.
- Environment-based secrets with production settings for secure cookies and HTTPS.

---

## Notes

- This is a portfolio/demo project. Vehicle imagery is original generated placeholder artwork; no payments, deposits or settlement are processed.
- Winning bids may be subject to separate sale confirmation and settlement rules.
