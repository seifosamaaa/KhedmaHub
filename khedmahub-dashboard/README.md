# KhedmaHub Dashboard

The administrative dashboard for **KhedmaHub** — an Arabic/English (RTL/LTR) service-business management console built with **Angular 21** (standalone components). It manages clients, craftsmen/providers, their identity documents, the services catalog, and the full service-request lifecycle, and is the only frontend of the product (the former Client and Provider mobile/web apps were removed from the product scope).

> **Scope note:** KhedmaHub provides the **administrative dashboard only**. There is no public client-facing or provider-facing application.

## Features

- **Dashboard overview** — live record statistics (clients, providers, services, requests).
- **Clients** — CRUD management with address history and delete-protection when live requests exist.
- **Providers (craftsmen)** — management, approval/rejection, block/unblock, and identity-document review.
- **Catalog** — craft categories, service categories, and public services.
- **Service requests (orders)** — create, status workflow (`pending → accepted → awaiting client confirmation → completed`, plus `rejected`/`cancelled`), pricing offers, per-client/per-provider history.
- **Users Management** — dashboard-account CRUD. **Admin-only** (the single Admin/User permission difference; enforced server-side and hidden client-side for non-admins).
- **Authentication** — login, forgot-password (OTP flow), session handling with route guards (guest/auth/admin) and a global 401 interceptor.
- **Internationalization** — English/Arabic via `@ngx-translate`, with full RTL/LTR layout support and locale-aware direction switching.

## Tech stack

| Layer | Technology |
|---|---|
| Framework | Angular 21 (standalone components, signals where applicable) |
| Language | TypeScript 5.9 |
| Styling | Tailwind CSS 4 (`@tailwindcss/postcss`) + component-scoped SCSS |
| i18n | `@ngx-translate/core` + `@ngx-translate/http-loader` |
| Testing | Vitest (via `ng test`) |
| Build | `@angular/build` (esbuild-based application builder) |

## Getting started

```bash
npm install
npm start          # dev server → http://localhost:4200
```

The dev server proxies `/api` to the backend (`proxy.conf.json` → `http://localhost:4000`), so the backend must be running first — see [`../khedmahub-backend/README.md`](../khedmahub-backend/README.md) for backend setup (`npm run dev` on port 4000).

### Configuration

- **Development:** `src/app/core/config/enviroment.ts` — `apiUrl: '/api'` (same-origin, via the dev proxy; no secrets are ever compiled into the bundle).
- **Production:** `src/app/core/config/enviroment.prod.ts` — swapped in by `angular.json` `fileReplacements`; also `apiUrl: '/api'`, expecting a reverse proxy or platform routing in front of the API.

There are no runtime environment variables for the frontend; only these two build-time config files.

## Scripts

| Command | What it does (verified against `package.json`) |
|---|---|
| `npm start` | `ng serve` — dev server with HMR on `http://localhost:4200`, `/api` proxied to `http://localhost:4000` |
| `npm run build` | `ng build` — production build to `dist/khedmahub-dashboard/browser` |
| `npm test` | `ng test` — Vitest unit tests |
| `npm run watch` | `ng build --watch --configuration development` |

> **Note:** no end-to-end (e2e) framework is configured in this project — the `ng e2e` command from stock Angular CLI scaffolding does not apply.

## Tests and build status

- Unit tests: **8/8 passing** (4 test files, Vitest).
- Production build: green (pre-existing, non-blocking bundle-size warnings for the initial chunk and a few component SCSS budgets).

## Project structure (high level)

```
src/app/
├── core/            # layout (header, sidebar), auth guards/interceptor, i18n, config
├── features/        # feature pages (dashboard, clients, providers, catalog, orders, users, login)
└── app.routes.ts    # route table with guest/auth/admin guards
```
