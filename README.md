# UNIVERSAL AI LEARNING

**Powered by VIDYA × VIGYAN**  
*Think. Build. Innovate. — A Step Towards Viksit Bharat.*

A cross-platform AI-powered learning, document intelligence, examination preparation, smart study planning, and analytics ecosystem across **Web** (React + Vite) and **Android** (React Native + Expo), backed by one **Node.js + Express + Prisma + MySQL 8** modular monolith (`/api/v1`).

---

## 1. Key Features

* **Personalized Student Dashboard:** Mountain-summit welcome banner connected to student profile, exam countdown, daily AI motivation, lecture resume, and analytics.
* **AI Learning Workspace:** AI Doubt Tutor (Hindi/English + image support), Multi-format AI Notes (Detailed, Short, Revision, Formula Sheets), Visual Mind Maps, SM-2 Flashcards, AI Quizzes, RAG Document Chat, and Lecture-to-Notes Speech-to-Text fallback.
* **Lecture Classroom & Integrations:** Compliance-safe Physics Wallah (PW) batch/subject/chapter organization, smart study timer, YouTube metadata/captions import, and authorized PDF/DOCX/PPTX/TXT/Image OCR ingestion.
* **Examination Preparation Engine:** Configurable exam tracks, Question Bank & AI Question Generator, Daily Practice Problems (DPP), server-timed Mock Tests, Mistake Bank, and Performance Analytics.
* **Smart Study Planner & Engagement:** Daily/weekly/monthly schedules, adaptive rescheduling, SM-2 revision queue, weak-topic detection, streaks, achievements, notifications, and admin controls.
* **Multi-Format Exports:** Export study materials to selectable-text PDF, DOCX, and PPTX documents.

---

## 2. Technology Stack

| Layer | Technologies |
|---|---|
| **Web Frontend** | React 19, Vite 6, TypeScript, Tailwind CSS v4, Recharts, KaTeX |
| **Mobile App** | React Native 0.76, Expo SDK 52, Expo Router 4, Expo SecureStore |
| **Backend API** | Node.js (v20+ / v22 LTS in `.nvmrc`), Express 4, TypeScript, Zod, Pino, Helmet |
| **Database & ORM** | MySQL 8, Prisma 6 (`10` migrations) |
| **AI Engine** | Centralized multi-provider router supporting **Gemini**, **Groq**, and **OpenRouter** *(with caching, rate-limit failover, and budget guards)* |
| **Testing & CI** | Vitest, Supertest, Playwright, GitHub Actions (`.github/workflows/ci.yml`) |

---

## 3. Repository Structure

```text
UNIVERSAL-AI-LEARNING/
├── apps/
│   ├── server/              # Express REST API (/api/v1), Prisma schema & migrations
│   ├── web/                 # React + Vite web application
│   └── mobile/              # React Native + Expo Android application
├── packages/
│   └── shared/              # @universal-ai-learning/shared types, brand tokens & sanitizers
├── docs/                    # Architecture, DB design, API contracts, security & feature specs
├── scripts/
│   └── dev.mjs              # Unified local dev launcher (`npm run dev`)
├── tests/e2e/               # Playwright browser E2E suite
├── .github/workflows/       # GitHub Actions CI pipeline
├── .env.example             # Safe environment variable template (no real secrets)
├── vercel.json              # Vercel monorepo frontend deployment config
├── render.yaml              # Render Blueprint backend deployment config
├── DEPLOYMENT.md            # Step-by-step Vercel + Render + Cloud MySQL guide
└── package.json             # npm workspaces root configuration
```

---

## 4. Local Development Setup (Windows PowerShell)

### Prerequisites
1. **Node.js** `>= 20.0.0` (Node 22 LTS configured in `.nvmrc`) and **npm** `>= 10.0.0`
2. **MySQL Server 8.0+** running locally on port `3306`
3. *(Optional)* **Android Studio Emulator** or **Expo Go** for mobile testing

### Installation & Database Initialization
Run from the repository root:

```powershell
# 1. Install dependencies across all workspaces
npm install

# 2. Build shared contracts package
npm run build:shared

# 3. Create your private .env from the safe template
Copy-Item .env.example .env
```

Create your local MySQL database:
```sql
CREATE DATABASE IF NOT EXISTS universal_ai_learning
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
```

Update `DATABASE_URL` and your server-side AI keys in `.env` (never commit `.env`):
```env
DATABASE_URL="mysql://your_mysql_user:your_mysql_password@localhost:3306/universal_ai_learning"
```

Generate Prisma Client, apply migrations, and seed initial reference data:
```powershell
npm run prisma:generate
npm run prisma:migrate:deploy
npm run prisma:seed
```

### Start Development Servers
```powershell
# Unified startup (Backend :5000 + Web :5173)
npm run dev
```
Or run individually:
```powershell
npm run dev:server   # Backend API -> http://localhost:5000/api/v1
npm run dev:web      # Web App     -> http://localhost:5173
npm run dev:mobile   # Expo Mobile -> Android Emulator / Expo Go
```

### Local URLs & Android Networking
* **Web App:** `http://localhost:5173`
* **Backend API:** `http://localhost:5000/api/v1`
* **Health Check:** `http://localhost:5000/api/v1/health`
* **Android Emulator:** Uses `http://10.0.2.2:5000/api/v1` in development.
* **Physical Android Device:** Set `EXPO_PUBLIC_API_BASE_URL=http://<YOUR_PC_LAN_IP>:5000/api/v1` before starting Expo.

---

## 5. AI Providers & Security Rules

* All AI API keys (`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`) live **strictly on the backend** (`apps/server`). Never put secret keys into `VITE_*` or `EXPO_PUBLIC_*` variables.
* Never commit `.env`, `apps/server/.env`, `apps/mobile/google-services.json`, certificates, or `uploads/` (all excluded in `.gitignore`).
* Paid models stay blocked by default (`AI_ALLOW_PAID_MODELS=false`) with per-user and global daily request caps.

---

## 6. Build, Typecheck & Testing Commands

```powershell
# Validate Prisma schema & check types across shared, server, web & mobile
npm run prisma:validate
npm run typecheck

# Build shared, server (dist/), and web (apps/web/dist/)
npm run build

# Run automated tests
npm test              # Server + Mobile Vitest suites
npm run test:server   # Backend API & integration tests
npm run test:mobile   # Mobile unit tests
npm run test:e2e      # Playwright E2E suite (requires web + backend running)
```

---

## 7. Production Deployment Summary (Vercel + Render + Cloud MySQL)

See the full walkthrough in **[DEPLOYMENT.md](DEPLOYMENT.md)**.

### Backend — Render (`render.yaml`)
* **Root Directory:** `.` *(repository root)*
* **Build Command:**
  ```text
  npm ci --include=dev && npm run build:shared && npm --workspace=@universal-ai-learning/server run prisma:generate && npm run build:server
  ```
* **Start Command:**
  ```text
  npm --workspace=@universal-ai-learning/server run prisma:migrate:deploy && npm --workspace=@universal-ai-learning/server run start
  ```
* **Health Check Path:** `/api/v1/health`
* **Required Render Env Vars:** `NODE_ENV=production`, `API_PREFIX=/api/v1`, `COOKIE_SECURE=true`, `DATABASE_URL` *(public MySQL URL from Railway/cloud host without quotes)*, `JWT_ACCESS_SECRET` *(32+ chars)*, `JWT_REFRESH_SECRET` *(32+ chars)*, `CORS_ORIGIN`, `WEB_APP_URL`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`.

### Frontend — Vercel (`vercel.json`)
* **Root Directory:** `.` *(repository root)*
* **Install Command:** `npm ci`
* **Build Command:** `npm run build:shared && npm --workspace=@universal-ai-learning/web run build`
* **Output Directory:** `apps/web/dist`
* **Required Vercel Env Vars:** `VITE_API_BASE_URL=https://<your-render-service>.onrender.com/api/v1`, `VITE_APP_NAME=UNIVERSAL AI LEARNING`, `VITE_BRAND_ATTRIBUTION=Powered by VIDYA × VIGYAN`.

### Mobile Android Builds (Expo EAS)
Configured in [apps/mobile/eas.json](apps/mobile/eas.json) and [apps/mobile/app.json](apps/mobile/app.json):
```powershell
cd apps/mobile
npx eas-cli build --platform android --profile preview     # Internal APK
npx eas-cli build --platform android --profile production  # Play Store AAB
```

---

## 8. Common Troubleshooting

* **`503 DATABASE_UNAVAILABLE` / `/api/v1/health` shows `disconnected`:** Verify `DATABASE_URL` has no quotes or spaces, uses the public MySQL host (e.g. Railway `MYSQL_PUBLIC_URL`), and run `prisma:migrate:deploy` + `prisma:seed`.
* **`503 AI_NOT_CONFIGURED`:** Set a valid `GEMINI_API_KEY`, `GROQ_API_KEY`, or `OPENROUTER_API_KEY` on the server and restart.
* **Shared type errors after modifying `packages/shared`:** Re-run `npm run build:shared`.

---

## 9. Documentation Index

* [Production Deployment Guide](DEPLOYMENT.md)
* [Architecture](docs/architecture.md)
* [Database Design](docs/database-design.md)
* [API Contract Plan](docs/api-contract-plan.md)
* [Security Plan](docs/security-plan.md)
* [AI Engine & Prompts](docs/ai-engine.md)
* [Examination Engine](docs/exam-engine.md)
* [Planner & Analytics](docs/planner-and-analytics.md)
* [Notifications, Motivation & Admin](docs/notifications-motivation-admin.md)
