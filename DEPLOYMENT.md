# Production Deployment Guide — Vercel (Frontend) + Render (Backend) + Managed MySQL

**UNIVERSAL AI LEARNING — Powered by VIDYA × VIGYAN**

---

## 1. Prerequisites

1. A **GitHub repository** containing this monorepo (never commit `.env`, `apps/server/.env`, or `apps/mobile/google-services.json`).
2. A **Managed MySQL 8 database** (for example: Aiven MySQL, Railway MySQL, DigitalOcean Managed MySQL, or TiDB Serverless with MySQL compatibility).
3. At least one **server-side AI API key** (`GEMINI_API_KEY`, `GROQ_API_KEY`, or `OPENROUTER_API_KEY`).

---

## 2. Step 1 — Managed MySQL Database Setup

1. Create a MySQL 8 database named `universal_ai_learning` with `utf8mb4` / `utf8mb4_unicode_ci`.
2. Copy the connection string (`DATABASE_URL`), including SSL/TLS parameters if required by your host, for example:
   ```text
   mysql://USER:PASSWORD@HOST:PORT/universal_ai_learning?sslaccept=strict
   ```
3. Run safe migrations & initial reference seed once from your PC (or via Render `preDeployCommand`):
   ```powershell
   $env:DATABASE_URL="mysql://USER:PASSWORD@HOST:PORT/universal_ai_learning?sslaccept=strict"
   npm --workspace=@universal-ai-learning/server run prisma:migrate:deploy
   npm --workspace=@universal-ai-learning/server run prisma:seed
   ```
   > Never run `prisma migrate reset` or `prisma db push --force-reset` against production.

---

## 3. Step 2 — Deploy Backend to Render

You can either import [`render.yaml`](render.yaml) as a **Render Blueprint**, or create a **New Web Service** manually with these exact settings:

| Setting | Exact Value |
|---|---|
| **Root Directory** | `.` *(leave empty / repository root)* |
| **Runtime** | `Node` *(Node 22 via `.nvmrc`)* |
| **Build Command** | `npm ci --include=dev && npm run build:shared && npm --workspace=@universal-ai-learning/server run prisma:generate && npm run build:server` |
| **Pre-Deploy Command** *(optional)* | `npm --workspace=@universal-ai-learning/server run prisma:migrate:deploy` |
| **Start Command** | `npm --workspace=@universal-ai-learning/server run start` |
| **Health Check Path** | `/api/v1/health` |

### Required Render Environment Variables
* `NODE_ENV` = `production`
* `API_PREFIX` = `/api/v1`
* `COOKIE_SECURE` = `true`
* `DATABASE_URL` = *(your cloud MySQL connection URL)*
* `JWT_ACCESS_SECRET` = *(random string, min 32 characters)*
* `JWT_REFRESH_SECRET` = *(different random string, min 32 characters)*
* `CORS_ORIGIN` = `https://your-vercel-app.vercel.app` *(no trailing slash; comma-separate multiple origins if using a custom domain)*
* `WEB_APP_URL` = `https://your-vercel-app.vercel.app`
* `AI_DEFAULT_PROVIDER` = `gemini` *(or `groq` / `openrouter`)*
* `AI_ALLOW_PAID_MODELS` = `false`
* `GEMINI_API_KEY` / `GROQ_API_KEY` / `OPENROUTER_API_KEY` = *(add the keys you want active)*

### Optional Render Persistent Disk (For File & Avatar Uploads)
* On Render's Free plan, local disk resets when the container restarts.
* On a paid Render plan, attach a **Persistent Disk** mounted at `/var/data/uploads` and set:
  * `UPLOAD_ROOT` = `/var/data/uploads`

After deploying, test:
```text
https://<your-render-service>.onrender.com/api/v1/health
```
It should return HTTP `200` with `"status": "ok"` and `"database": { "status": "connected", "connected": true }`.

---

## 4. Step 3 — Deploy Frontend to Vercel

Import the GitHub repository into **Vercel** with [`vercel.json`](vercel.json) at the repo root:

| Setting | Exact Value |
|---|---|
| **Framework Preset** | `Vite` |
| **Root Directory** | `.` *(leave empty / repository root — do NOT set `apps/web`, because `packages/shared` lives at root)* |
| **Install Command** | `npm ci` *(auto-loaded from `vercel.json`)* |
| **Build Command** | `npm run build:shared && npm --workspace=@universal-ai-learning/web run build` |
| **Output Directory** | `apps/web/dist` |

### Required Vercel Environment Variables
* `VITE_API_BASE_URL` = `https://<your-render-service>.onrender.com/api/v1`
* `VITE_APP_NAME` = `UNIVERSAL AI LEARNING`
* `VITE_BRAND_ATTRIBUTION` = `Powered by VIDYA × VIGYAN`

### Important Final Sync Step
Once Vercel gives you your live URL (e.g. `https://universal-ai-learning.vercel.app`):
1. Go back to **Render → Environment** and set:
   * `CORS_ORIGIN=https://universal-ai-learning.vercel.app`
   * `WEB_APP_URL=https://universal-ai-learning.vercel.app`
2. Trigger a quick Render restart/redeploy so the updated CORS origin takes effect.

---

## 5. Step 4 — Mobile App (Expo) Production Connection

Update `EXPO_PUBLIC_API_BASE_URL` in [`apps/mobile/eas.json`](apps/mobile/eas.json) (or Expo EAS Secrets) to `https://<your-render-service>.onrender.com/api/v1` before running `npx eas-cli build --platform android --profile production`.
