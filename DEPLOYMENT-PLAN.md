# KhedmaHub — Deployment Plan

**Status: plan only. No hosting provisioned, no migrations executed, no commits made. Cost figures are estimates, not verified prices (checked 2026-11-13 from general market knowledge; re-verify before purchase).**

## 1. Recommended architecture

**Option 2 — single VPS for everything, behind nginx** is recommended for launch:

```
Internet → HTTPS (nginx, Let's Encrypt)
             ├── /            → Angular static build (hashed assets, SPA fallback)
             └── /api/        → Node API (systemd service, 127.0.0.1:4000)
                                └── MariaDB/MySQL (localhost only, dedicated app user)
Backups: nightly mysqldump → off-server object storage (S3-compatible)
```

### Options compared (estimates, USD/month)

| Criterion | 1) Split: VPS API + separate SPA host | 2) Single VPS (all-in) | 3) Managed MySQL + split hosting |
|---|---|---|---|
| Cost | VPS $6–12 + static host $0–5 ≈ **$6–17** | 2–4 GB VPS **$6–15** (Hetzner ~€4–8, DigitalOcean $12, Scaleway similar) | VPS $6–12 + managed DB $15–30 ≈ **$21–42** |
| Security | More surfaces to harden | One SSH surface; DB localhost-only — smallest attack surface | Best DB ops (auto-backups, patching) |
| Reliability | Two platforms = two failure domains | Single host = single point of failure (mitigated by backups + fast rebuild) | Highest for the data tier |
| Maintenance | Two platforms | One platform, one bill, one firewall | Least DB maintenance |
| Backup/recovery | Manual on both | Nightly dump + off-server copy; full rebuild documented | Managed backups included |
| Scalability | Best long-term | Enough for a small internal dashboard (pool max 10, tiny tables) | Best for data growth |
| Deployment complexity | Medium (two DNS names/CDN) | **Lowest** (one box, one nginx) | Medium |

**Why Option 2:** KhedmaHub is an internal admin dashboard with ~4 admins, tiny tables (≤ dozens of rows), no file uploads, pool max 10. A 2 GB/1 vCPU VPS comfortably runs all three components. The DB stays private (localhost bind + dedicated user), backups go off-server, and total cost is lowest. Migrate to Option 3 (managed DB) when data or uptime requirements grow.

## 2. Pre-deployment checklist (must complete BEFORE deployment)

1. **Commit the codebase (owner approval required — currently everything is uncommitted; see §6).**
2. Execute both migrations per `DATABASE-MIGRATION-RUNBOOK.md` (backup → token-version → FK policy → verify → smoke test).
3. Configure Resend (account, verified domain, DNS records) → set `RESEND_API_KEY`/`MAIL_FROM` → one real delivery test of the complete Forgot-Password flow.
4. Provision VPS: hardened SSH (keys only), firewall (22/80/443 only), fail2ban optional.
5. Install Node ≥ 20 LTS, MariaDB/MySQL, nginx; create the **dedicated DB app user** (least privilege, never root).
6. Generate production secrets: fresh `JWT_SECRET_DASHBOARD` (≥24 chars, store in `/etc/khedmahub/khedmahub.env` chmod 600), strong `DB_PASSWORD`.
7. Set `NODE_ENV=production`, `CORS_ORIGINS=https://<dashboard-domain>`, `TRUST_PROXY=true`.
8. Build dashboard (`npm run build`) → deploy `dist/khedmahub-dashboard/browser` to nginx root; configure SPA fallback + TLS + gzip + caching headers.
9. systemd unit for the API (`npm start` = `node src/server.js`); verify boot passes the fail-fast env validation.
10. Take and test-restore the first backup.

## 3. Deployment day procedure (in order)

1. DNS → server IP; TLS issued (dry-run certbot first).
2. Stop API service (clean migration state) if migrations not yet run; run migrations per runbook.
3. Deploy built dashboard files; deploy backend source (`rsync` excluding `node_modules`, `.env`) → `npm ci --omit=dev` on the server.
4. Start API via systemd; `GET /health` must return `{"ok":true,"db":"up"}`.
5. Run the production smoke tests (`PRODUCTION-SMOKE-TESTS.md`).
6. Announce go-live; watch logs for 24 h.

## 4. Post-deployment (first week)

1. Nightly `mysqldump --single-transaction` cron + off-server sync + one restore drill.
2. Log rotation (logrotate or journald limits); watch for CORS warning (must be absent).
3. SSL expiry monitoring (certbot renew timer + alert).
4. Disk usage alert (uploads are none today, but logs and backups accumulate).
5. Add `npm audit` to CI; patch the dependency vulnerabilities listed in the Phase 3 report.

## 5. Rollback plan

- Dashboard: keep the previous `dist` directory; switch nginx root back (seconds).
- API: keep the previous release directory; `systemctl restart`; JWT secrets unchanged = sessions survive.
- DB: restore latest pre-migration dump (only needed if a migration fails and rollback SQL is insufficient — runbook §6).
- Total realistic RTO with this plan: < 1 hour (fresh VPS rebuild from backups).

## 7. Backup, recovery & monitoring plan (to be configured post-approval)

### Backups

| Aspect | Recommendation | Rationale |
|---|---|---|
| Method | nightly `mysqldump --single-transaction` cron (02:00 server time) | DB is small; dump is instant, atomic with InnoDB |
| Retention | 7 daily + 4 weekly + 3 monthly | ~2 months of history at trivial storage cost |
| Off-server copy | `rclone`/`aws s3 cp` to S3-compatible object storage immediately after each dump | protects against host loss (the single-VPS trade-off) |
| Encryption | client-side (e.g. `age`/GPG) before upload; keys stored separately from backups | dumps contain client PII (names, phones, addresses) |
| Restore testing | quarterly drill: restore latest dump into a scratch DB + row-count check (procedure in `DATABASE-MIGRATION-RUNBOOK.md` §2) | unverified backups are not backups |

**RPO target: 24 h** (nightly dumps) — acceptable for an internal dashboard where records change a few times per day at most. Trade-off: up to one day of data entry could be lost in a total-loss event. If the owner wants RPO ≤ 1 h, add binlog-based point-in-time recovery (more operational overhead) — decision for post-launch.

**RTO target: < 1 h** — rebuild path is fully documented (§5): fresh VPS → install → restore dump → deploy build → health check.

### Monitoring (minimum viable set)

| Signal | How | Alert |
|---|---|---|
| API availability | external uptime probe on `GET /health` every 60 s (UptimeRobot free tier or cron+script) | down 2 consecutive checks → email/Telegram |
| TLS expiry | `certbot` auto-renew timer + probe on days-to-expiry | < 14 days → alert |
| Disk usage | cron `df` check | > 80% → alert (logs + backups are the growth drivers; no uploads exist) |
| DB availability & errors | `/health` already reports `db`; watch MariaDB error log | service restart alert via systemd (`OnFailure=` unit → notify) |
| Application errors | journald/log file watch for 5xx rate + the loud boot warnings (CORS unset, AUTO_SEED, DB_SYNC_ALTER) | weekly review at minimum; error monitoring service (Sentry) recommended post-launch |
| Backup freshness | cron check on dump file age + off-server copy size | > 26 h old → alert |

None of the above is configured yet — provisioning requires owner approval.

## 6. Critical repository finding (owner action required)

The repository currently has **exactly one commit** (`aec5fb7 "Initial commit"`) tracking the *old* paths `eldakrory-backend/` (76 files) + `eldakrory-dashboard/` (68 files). The **entire current codebase** (`khedmahub-backend/`, `khedmahub-dashboard/`, all reports) is **untracked** — 144 "deleted" status entries are simply the renamed old paths, and the working product exists only on this machine. All Phase 1–3 work has **no backup beyond this disk**.

**Recommended (requires owner approval, not performed):** one commit of the current state to `chore/khedmahub-dashboard-review`, then push. Before that commit: add root `.gitignore` entries (`.env`, `node_modules/`, `*.log`, `dist/`) — the package-level gitignores already cover backend `.env` and dashboard `dist`, but root-level coverage is defense-in-depth.
