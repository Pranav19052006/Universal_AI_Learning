# UNIVERSAL AI LEARNING

**Powered by VIDYA × VIGYAN**

A cross-platform AI-powered learning, document intelligence, examination preparation, smart study planning, motivation, and administration ecosystem across **Web** and **Native Android**, backed by one **Node.js + Express + Prisma + MySQL 8** modular monolith (`/api/v1`).

---

## 1. Repository Structure

```text
UNIVERSAL-AI-LEARNING/
├── apps/
│   ├── server/          # Express + TypeScript REST API (/api/v1) & Prisma MySQL 8 ORM
│   ├── web/             # React 19 + Vite + TypeScript + Tailwind CSS v4 + Recharts
│   └── mobile/          # React Native + Expo SDK 52 + Expo Router (Native Android)
├── packages/
│   └── shared/          # @universal-ai-learning/shared brand tokens & DTO contracts
├── scripts/
│   └── dev.mjs          # Unified root development launcher (`npm run dev`)
├── docs/                # Architecture, DB design, API contracts, security & setup docs
├── tests/e2e/           # Playwright browser E2E suite
├── .env.example         # Safe environment variable template
└── package.json         # npm workspaces root configuration
```

---

## 2. Required Software (Windows)

1. **Node.js:** `>= 20.0.0` (verified on Node v25.x)
2. **Package Manager:** `npm` `>= 10.0.0` (workspaces configured in root `package.json`)
3. **Database:** **MySQL Server 8.0+** (running locally on port `3306` or remote instance)
4. **Android Testing (Optional):** Android Studio Emulator (`API 33+`) or **Expo Go**, plus EAS CLI (`npx eas-cli`) for APK/AAB builds

---

## 3. Initial Setup & Installation on Windows

Run from the repository root (`UNIVERSAL-AI-LEARNING`):

```powershell
# 1. Install all workspace dependencies
npm install

# 2. Build shared contracts package
npm run build:shared

# 3. Validate & generate Prisma Client for MySQL 8
npm run prisma:generate
```

---

## 4. MySQL 8 Database Setup & Prisma Migrations

1. Ensure your local **MySQL 8.0** Windows service (`MySQL80`) is started.
2. Create the database in MySQL Workbench or `mysql` shell:

```sql
CREATE DATABASE IF NOT EXISTS universal_ai_learning
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
```

3. Create `.env` from `.env.example` and configure `DATABASE_URL` with your MySQL username and password:

```powershell
Copy-Item .env.example .env
```

Example `DATABASE_URL` in `.env`:

```env
DATABASE_URL="mysql://YOUR_MYSQL_USER:YOUR_MYSQL_PASSWORD@localhost:3306/universal_ai_learning"
```

4. Apply migrations and run the idempotent seed script:

```powershell
npm run prisma:migrate:deploy
npm run prisma:seed
```

> Use `npm run prisma:migrate:dev` during schema development if creating new migrations.

---

## 5. Starting the Applications

### Option A — Unified Root Startup (Backend + Web together)
```powershell
npm run dev
```

### Option B — Separate PowerShell Terminals
```powershell
# Terminal 1 — Backend API (default PORT=5000 -> http://localhost:5000/api/v1)
npm run dev:server

# Terminal 2 — Web Frontend (Vite -> http://localhost:5173)
npm run dev:web

# Terminal 3 — Native Android / Expo CLI
npm run dev:mobile
```

### Key Local URLs
- **Web Application:** `http://localhost:5173`
- **Backend API Base:** `http://localhost:5000/api/v1`
- **Backend Health Check:** `http://localhost:5000/api/v1/health`

### Android Networking Rules
- **Android Emulator:** Uses `http://10.0.2.2:5000/api/v1` by default in development.
- **Physical Android Device on LAN:** Set `EXPO_PUBLIC_API_BASE_URL=http://<YOUR_PC_LAN_IP>:5000/api/v1` before running `npm run dev:mobile`.
- **Production Builds:** `EXPO_PUBLIC_API_BASE_URL` **must** be set to a deployed `https://` API URL (non-dev builds throw an error if omitted).

---

## 6. Testing & Verification Commands

```powershell
# TypeScript checks across shared, server, web & mobile
npm run typecheck

# Backend Vitest + Supertest suite & Mobile Vitest unit tests
npm run test
npm run test:server
npm run test:mobile

# Playwright Web E2E suite (start `npm run dev:web` on port 5173 first)
npm run test:e2e

# Prisma schema check
npm run prisma:validate
```

---

## 7. Production & Android Build Commands

```powershell
# Build shared, server (dist/), and web (apps/web/dist/)
npm run build
npm run build:shared
npm run build:server
npm run build:web
```

### Android APK / AAB Builds (Expo EAS)
Configured in [apps/mobile/eas.json](file:///c:/Users/prana/OneDrive/Desktop/UNIVERSAL-AI-LEARNING/apps/mobile/eas.json) and [apps/mobile/app.json](file:///c:/Users/prana/OneDrive/Desktop/UNIVERSAL-AI-LEARNING/apps/mobile/app.json):
```powershell
cd apps/mobile
# Update EXPO_PUBLIC_API_BASE_URL in eas.json or EAS secrets to your HTTPS backend URL first
npx eas-cli build --platform android --profile preview     # Internal APK
npx eas-cli build --platform android --profile production  # Play Store AAB
```

---

## 8. Common Troubleshooting (Windows)

- **`GET /api/v1/health` shows `database: "disconnected"` / `503 DATABASE_UNAVAILABLE`:** Verify MySQL 8 is running on port `3306`, `.env` exists at repo root (or `apps/server/.env`), and `DATABASE_URL` credentials match your local MySQL user. Run `npm run prisma:migrate:deploy` and `npm run prisma:seed`.
- **`503 AI_NOT_CONFIGURED` on AI Tutor / Notes / Quizzes:** Set a valid `GEMINI_API_KEY` in `.env` (server-side only) and restart the backend server.
- **`MISSING_FIREBASE` or Push / Email returning `NOT_CONFIGURED`:** Configure `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` for FCM HTTP v1 push, and `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` for SMTP email in `.env`.
- **Playwright `net::ERR_CONNECTION_REFUSED at http://localhost:5173`:** Ensure `npm run dev:web` is running before executing `npm run test:e2e`.
- **Shared type errors after editing `packages/shared`:** Re-run `npm run build:shared`.

---

## 9. Production Deployment & Documentation Index

- **Production Deployment Guide (Vercel + Render + Managed MySQL):** [DEPLOYMENT.md](DEPLOYMENT.md)
- [Architecture](file:///c:/Users/prana/OneDrive/Desktop/UNIVERSAL-AI-LEARNING/docs/architecture.md)
- [Database Design](file:///c:/Users/prana/OneDrive/Desktop/UNIVERSAL-AI-LEARNING/docs/database-design.md)
- [API Contract Plan](file:///c:/Users/prana/OneDrive/Desktop/UNIVERSAL-AI-LEARNING/docs/api-contract-plan.md)
- [Security Plan](file:///c:/Users/prana/OneDrive/Desktop/UNIVERSAL-AI-LEARNING/docs/security-plan.md)
- [Development Status](file:///c:/Users/prana/OneDrive/Desktop/UNIVERSAL-AI-LEARNING/docs/development-status.md)
- [AI Engine & Prompts](file:///c:/Users/prana/OneDrive/Desktop/UNIVERSAL-AI-LEARNING/docs/ai-engine.md)
- [Examination Engine](file:///c:/Users/prana/OneDrive/Desktop/UNIVERSAL-AI-LEARNING/docs/exam-engine.md)
- [Planner & Analytics](file:///c:/Users/prana/OneDrive/Desktop/UNIVERSAL-AI-LEARNING/docs/planner-and-analytics.md)
- [Notifications, Motivation & Admin](file:///c:/Users/prana/OneDrive/Desktop/UNIVERSAL-AI-LEARNING/docs/notifications-motivation-admin.md)
