# Free deployment guide — Oracle Cloud Always Free VM

Deploy the entire MotorMax stack (React SPA, Django ASGI + WebSockets, Celery worker + beat, PostgreSQL, Redis) on a single **Oracle Cloud Always Free** VM using the repository's Docker setup and **Caddy** for automatic HTTPS.

Everything runs on **one HTTPS origin** (`https://<VM_IP>.nip.io`), so session/CSRF cookies, WebSockets and uploaded images work exactly like in development — no Netlify, no custom domain, no cross-site cookie issues.

```
Internet ──HTTPS(443)──▶ Caddy (host, auto TLS) ──▶ frontend nginx container (127.0.0.1:8080)
                                                     ├─ /            → React SPA (built static files)
                                                     ├─ /media/      → shared "media" Docker volume
                                                     ├─ /api/        → backend container :8000 (Django ASGI)
                                                     └─ /ws/         → backend container :8000 (Channels WebSocket)
                                                    backend ─▶ db (PostgreSQL)   backend/worker/beat ─▶ redis
```

Files used:

| File | Purpose |
| --- | --- |
| `docker-compose.prod.yml` | Production stack: Postgres, Redis, backend (migrate + collectstatic + Daphne), Celery worker, Celery beat, nginx-served frontend. Only `127.0.0.1:8080` is exposed on the host. |
| `deploy/Caddyfile` | HTTPS reverse proxy for `https://<VM_IP>.nip.io` |
| `.env.production.example` | Template for secrets and site hostname (copy to `.env`) |
| `frontend/nginx.conf` | Same-origin proxy for `/api`, `/ws`, and static serving of `/media` |
| `backend/Dockerfile`, `frontend/Dockerfile` | Multi-stage images |

---

## 0. What you need

- An Oracle Cloud account (Always Free eligible; a card is used for identity verification, Always Free resources are not charged).
- An SSH key pair (generated during instance creation).
- The project pushed to a GitHub repository (private is fine) **or** a way to copy the folder to the VM (`scp`/`rsync`).
- About 15–20 minutes.

> The project folder on your machine is not a git repository yet. Create one and push before starting:
> ```powershell
> cd C:\Work\motor-max
> git init
> git add .
> git commit -m "MotorMax live auction module"
> git branch -M main
> git remote add origin https://github.com/<you>/motormax.git
> git push -u origin main
> ```
> `.gitignore` already excludes `.env`, `.venv`, `node_modules`, `.tools`, media and build output.

---

## 1. Create the free VM

1. Sign in to **Oracle Cloud Console** → **Compute → Instances → Create instance**.
2. **Name:** `motormax`.
3. **Image:** *Ubuntu 24.04* (or 22.04).
4. **Shape:** *Ampere A1 Flex* (ARM, Always Free eligible). Set **OCPU = 2**, **Memory = 12 GB** (or 4 / 24 if available). If ARM capacity is unavailable in your region/availability domain, try another AD or use an Always Free AMD micro shape (1 GB RAM — tighter; add swap: `sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile`).
5. **Networking:** keep the default VCN; ensure **Assign a public IPv4 address** is selected.
6. **SSH keys:** upload your public key (or download the generated private key).
7. Create the instance and note its **Public IP address**, e.g. `129.146.12.34`.

**Stable IP (recommended):** Oracle releases an *ephemeral* public IP when an instance is stopped. To keep the same address across restarts, create a **Reserved public IP** (Networking → IP management → Reserved public IPs) and attach it to the instance. Otherwise, if the IP changes, update `SITE_HOST`, `deploy/Caddyfile`, and rebuild the frontend.

**Free hostname:** `<VM_PUBLIC_IP>.nip.io` resolves to that IP automatically (e.g. `129.146.12.34.nip.io`). No DNS or domain purchase needed.

---

## 2. Open ports 80 and 443

In Oracle Console → **Networking → Virtual Cloud Networks → your VCN → Security Lists → Default Security List** → **Add Ingress Rules**:

| Source CIDR | IP Protocol | Destination Port |
| --- | --- | --- |
| `0.0.0.0/0` | TCP | `80` |
| `0.0.0.0/0` | TCP | `443` |

Keep the existing SSH rule on port `22`.

---

## 3. Connect to the VM

```bash
ssh -i /path/to/your-private-key ubuntu@<VM_PUBLIC_IP>
```

Check whether the OS firewall blocks HTTP/HTTPS (Oracle Ubuntu images usually don't need changes; if the site is unreachable after setup, run this):

```bash
sudo iptables -L INPUT -n --line-numbers
# If there is a REJECT rule for tcp dpt:80/443, insert ACCEPT rules before it (use its line number):
sudo iptables -I INPUT 6 -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -p tcp --dport 443 -j ACCEPT
sudo apt-get install -y iptables-persistent
sudo netfilter-persistent save
```

---

## 4. Install Docker + Compose plugin

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
```

Log out and back in (or run `newgrp docker`) so the `docker` group applies, then verify:

```bash
docker --version
docker compose version
```

---

## 5. Install Caddy (automatic HTTPS)

```bash
sudo apt update
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update
sudo apt install -y caddy
```

---

## 6. Get the code onto the VM

```bash
git clone https://github.com/<you>/motormax.git ~/motormax
cd ~/motormax
```

(Alternative without GitHub: from your PC run `scp -i key.pem -r backend frontend deploy docker-compose.prod.yml .env.production.example ubuntu@<VM_PUBLIC_IP>:~/motormax/`, excluding `.venv`, `node_modules`, `.env`, `media`.)

---

## 7. Configure environment

```bash
cd ~/motormax
cp .env.production.example .env
openssl rand -base64 48          # copy output → DJANGO_SECRET_KEY
openssl rand -hex 24             # copy output → POSTGRES_PASSWORD
nano .env
```

Edit `.env`:

```env
SITE_HOST=<VM_PUBLIC_IP>.nip.io
POSTGRES_PASSWORD=<generated strong password, letters/digits only>
DJANGO_SECRET_KEY=<generated secret>

# Default for the demo: emails are printed to backend logs (see step 11).
# For real email delivery, configure SMTP here (Brevo/Resend/Mailgun/Gmail app password).
EMAIL_BACKEND=django.core.mail.backends.console.EmailBackend
...
```

Save (`Ctrl+O`, `Enter`, `Ctrl+X`).

---

## 8. Configure Caddy

```bash
sudo cp ~/motormax/deploy/Caddyfile /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile
```

Replace `<VM_PUBLIC_IP>` with your VM's IP, so the site block reads for example:

```
129.146.12.34.nip.io {
    encode zstd gzip
    reverse_proxy 127.0.0.1:8080 { ... }
}
```

Then reload Caddy:

```bash
sudo systemctl enable --now caddy
sudo systemctl reload caddy
sudo systemctl status caddy --no-pager
```

Caddy obtains a Let's Encrypt certificate automatically on the first HTTPS request (ports 80/443 must be open).

---

## 9. Build and start the stack

```bash
cd ~/motormax
docker compose -f docker-compose.prod.yml up -d --build
```

First build takes ~3–6 minutes (Python deps, frontend `npm ci` + build). Check status and logs:

```bash
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f backend
```

What happens automatically on start:
- `backend` runs `collectstatic` (WhiteNoise), `migrate`, then Daphne on port 8000 (not published to the host).
- `worker` runs Celery worker; `beat` runs Celery Beat (periodic start/close scan every 3s, reminders every 60s).
- `db` and `redis` are only reachable inside the Docker network.
- `frontend` nginx listens on `127.0.0.1:8080` for Caddy, and mounts the shared `media` volume read-only at `/var/www/media`.

Wait until `backend` logs show `Listening on TCP address 0.0.0.0:8000` and the worker shows `celery@... ready.`

---

## 10. Create the admin user

```bash
docker compose -f docker-compose.prod.yml exec backend python manage.py createsuperuser
```

Enter **Email address**, **Full name**, **Password**. The account is created active, staff, superuser and email-verified.

> Do **not** run `seed_demo` in production — it creates demo vehicles, auctions and accounts.

---

## 11. Verify the deployment

Open **https://<VM_PUBLIC_IP>.nip.io** in a browser.

1. **API health:** `https://<VM_PUBLIC_IP>.nip.io/api/v1/auctions/live/` returns JSON.
2. **Login as admin:** `/login` → your superuser → the **Admin** link appears → `/admin` dashboard opens.
3. **Add a vehicle + auction:** `/admin/vehicles` → create a vehicle → upload images → `/admin/auctions` → create an auction (start in the past or near future) → **Publish** → (start manually or wait for Beat).
4. **Bidder flow:** `/register` → a verification email is generated. With the default console email backend, read the link from the logs:
   ```bash
   docker compose -f docker-compose.prod.yml logs backend | grep -E "verify-email" | tail -n 3
   ```
   Open that link, sign in, open the live auction and place a bid.
5. **Real-time check:** the auction page must show **“Live updates connected”** (WebSocket over `wss://` via Caddy → nginx → Daphne). Use two browsers to confirm bids/outbid updates arrive live.
6. **Automatic lifecycle:** create an upcoming auction ~1 minute ahead → Beat starts it; an auction ending soon closes automatically and records a result.
7. **Images:** uploads appear on auction pages from `https://<VM_IP>.nip.io/media/...` (served by nginx from the `media` volume).

### Optional: real email instead of log links

Set these in `.env`, then recreate the services:

```env
EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend
EMAIL_HOST=smtp.example.com
EMAIL_PORT=587
EMAIL_HOST_USER=...
EMAIL_HOST_PASSWORD=...
EMAIL_USE_TLS=True
DEFAULT_FROM_EMAIL=MotorMax Auctions <no-reply@yourdomain.com>
```

```bash
docker compose -f docker-compose.prod.yml up -d backend worker beat
```

(Production settings never expose verification/reset tokens in API responses.)

---

## 12. Day-to-day operations

```bash
cd ~/motormax

# Update after code changes
git pull
docker compose -f docker-compose.prod.yml up -d --build

# Logs
docker compose -f docker-compose.prod.yml logs -f backend worker beat

# Restart one service
docker compose -f docker-compose.prod.yml restart backend

# Stop everything (data stays in volumes)
docker compose -f docker-compose.prod.yml down

# Database backup
docker compose -f docker-compose.prod.yml exec -T db pg_dump -U auction_user motor_max > backup-$(date +%F).sql

# Restore
cat backup-2026-12-19.sql | docker compose -f docker-compose.prod.yml exec -T db psql -U auction_user motor_max

# Reclaim disk after rebuilds
docker system prune -f
```

- **Never** expose ports 5432/6379/8000 publicly.
- Keep `SITE_HOST` in `.env` and the domain in `/etc/caddy/Caddyfile` in sync if the IP or hostname changes; a changed hostname requires rebuilding the frontend (`up -d --build`) because Vite bakes nothing host-specific (same-origin), but Caddy and Django `ALLOWED_HOSTS`/CSRF origins depend on `SITE_HOST`.
- If you want S3-compatible media (Cloudflare R2 free tier) instead of the local volume, set `MEDIA_STORAGE=s3` and add the `AWS_*` variables from `backend/.env.example` to the `backend`, `worker`, `beat` environments in `docker-compose.prod.yml`.

---

## 13. Troubleshooting

| Symptom | Check |
| --- | --- |
| Site does not load / connection timed out | Oracle Security List ingress rules for 80/443 **and** VM `iptables` (step 3) |
| Caddy certificate error | `sudo journalctl -u caddy -n 100 --no-pager`; confirm `<IP>.nip.io` resolves to the VM IP and port 80 is reachable from the internet |
| Login seems to succeed but you are signed out / CSRF error | You must use the **https://** URL (secure cookies). Don't use `http://<IP>:8080` |
| “Live updates connected” never appears | `docker compose -f docker-compose.prod.yml logs backend frontend`; confirm `WS_ALLOWED_ORIGINS=https://<SITE_HOST>` and that you opened the https URL |
| Uploaded images 404 | Check `frontend` container logs and that the `media` volume is mounted at `/var/www/media` (it is in `docker-compose.prod.yml`) |
| Verification email not received | Default backend prints it to `backend` logs (step 11) — configure SMTP for real delivery |
| Build fails on the VM (out of memory) | Use the 24 GB ARM shape, or add swap (see step 1), then rebuild |

---

## 14. Keeping it free

- Stay within **Always Free** limits: Ampere A1 up to 4 OCPU / 24 GB total, 200 GB block storage, 10 TB outbound/month. A 2 OCPU / 12 GB VM with the default 50 GB boot volume is well inside the free allowance.
- The stack is idle-light: Postgres/Redis/Celery use little RAM; the only periodic work is a 3-second lifecycle scan and a 60-second reminder check.
- Set a billing alert at $0 in Oracle Billing to be notified of any unexpected usage.
