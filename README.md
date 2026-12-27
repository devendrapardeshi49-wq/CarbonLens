# CarbonLens — Measure. Trust. Reduce.

**AI-Powered Carbon Intelligence & ROI Platform for Indian MSMEs**  
*Team Stratiq | Aditya Birla Build to Lead Hackathon*

CarbonLens enables Indian MSMEs to register their plant, upload and extract electricity bills, fuel receipts, and purchase invoices, calculate Scope 1, 2 & applicable Scope 3 emissions from sourced factors, evaluate data quality via the **Carbon Trust Score (CTS)**, simulate decarbonization in **CarbonTwin**, prioritize rupee **ROI & payback**, detect purchase gaps & double-counting, and share revocable read-only **Supplier Carbon Passports**.

> **Assurance Notice:** CTS evaluates **data completeness and reliability**, not regulatory compliance, government certification, or an independent audit. Scope 3 covers Category 1 (partial) and Category 4 (road freight tkm) only. Demo datasets and benchmarks are clearly labeled illustrative/synthetic. Backend authentication is implemented with `bcrypt` password hashing, signed `HS256` JWTs, server-side session revocation on logout, business-level tenant isolation, and admin RBAC (`/api/admin/*`).

## Key Features
- **Carbon per Order:** Buyer-ready per-order and per-part CO₂e estimates with printable PDF certificate (marked not third-party verified).
- **Business Registration & Document Intelligence:** Multi-step plant setup plus PDF/image extraction (`pdfjs-dist` + `tesseract.js`), editable review, and duplicate blocking.
- **Carbon Calculator & Factor Traceability:** Deterministic `CO₂e = Activity × Emission Factor` using sourced CEA v22.0 & IPCC factors plus clearly marked `UNVERIFIED` Scope 3 proxies.
- **Carbon Trust Score (CTS) & Intelligence:** Explainable 4-pillar data quality score (`DR 30% + DC 30% + EFR 25% + DQ 15%`), purchase gap detector, extended double-counting prevention, and `IsolationForest` / `LinearRegression` ML helpers.
- **Recommendations, ROI & CarbonTwin:** 10 rule-based decarbonization levers, net savings/ROI/payback calculator (handles zero/negative cases), and 4-scenario simulator with waterfall overlap prevention.
- **Action Tracker & Supplier Carbon Passport:** 5-status action plan separating estimates from measured actuals, plus revocable read-only buyer sharing tokens.

## Folder Structure
```
carbonlens/
├── backend/       # FastAPI API, carbon/CTS/ROI/CarbonTwin/intelligence engines, ML models & tests
├── datasets/      # Original reference files (CEA v22, IPCC EFDB, UCI Steel, GHG Scope 3) + synthetic/processed data
├── ml/            # Browser Naive Bayes invoice line-item classifier dataset & trainer
├── src/           # React 18 + TypeScript + Tailwind frontend (15 pages, reusable components, API client)
├── vercel.json    # Vercel SPA rewrite & security headers
├── render.yaml    # Render backend blueprint
└── *.md           # Architecture, API, DB, model, deployment, test & audit documentation
```

## Tech Stack
- **Frontend:** React 18, Vite 6, TypeScript, Tailwind CSS, Recharts, Lucide React, React Router v6, `pdfjs-dist`, `tesseract.js`
- **Backend:** Python 3.12–3.13, FastAPI, Uvicorn, Pydantic v2, PyMongo, `bcrypt`, HS256 JWT auth & RBAC
- **Database:** MongoDB Atlas (production) with `local_json_dev` fallback strictly for local development/testing
- **AI / ML:** `scikit-learn` (`IsolationForest`, `LinearRegression`), `pandas`, `numpy`, `joblib`, plus browser Naive Bayes line-item classifier

## Local Setup & Run Commands

### 1. Backend (FastAPI on port 8000)
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```
- API Docs (Swagger UI): `http://127.0.0.1:8000/docs`
- Health Check: `http://127.0.0.1:8000/api/health`

### 2. Frontend (Vite on port 5173)
From the repository root:
```powershell
npm.cmd install
npm.cmd run dev
```
- App URL: `http://127.0.0.1:5173/`

### 3. Tests & Production Build
```powershell
.\backend\.venv\Scripts\python.exe -m compileall -q backend\app backend\ml backend\tests
.\backend\.venv\Scripts\python.exe -m pytest backend\tests\ -v
npx.cmd tsc --noEmit; npm.cmd run build
```

## Required Environment Variables

### Backend (`backend/.env` — copy from `backend/.env.example`)
| Variable | Default (dev) | Required in Prod | Description |
|---|---|---|---|
| `CARBONLENS_ENV` | `development` | Yes (`production`) | Disables silent local JSON fallback in production |
| `MONGODB_URI` | *(empty)* | Yes | MongoDB Atlas connection string |
| `MONGODB_DB` | `carbonlens` | Optional | Database name |
| `CORS_ORIGINS` | `http://127.0.0.1:5173,http://localhost:5173` | Yes | Comma-separated HTTPS frontend origins (no `*`) |
| `UPLOAD_DIR` | `data/uploads` | Optional | Persistent upload volume directory |
| `MAX_UPLOAD_MB` | `10` | Optional | Max document upload size (bounded read) |
| `ALLOW_LOCAL_JSON_IN_PROD` | `false` | Optional | Keep `false` in production |
| `JWT_SECRET_KEY` | *(dev file)* | Yes | Secret key used to sign/verify `HS256` JWT tokens (never commit) |
| `SESSION_TTL_HOURS` | `24` | Optional | JWT/session expiration window in hours |
| `ADMIN_EMAIL` | *(empty)* | Yes | Platform admin account email bootstrapped securely on startup |
| `ADMIN_PASSWORD` | *(empty)* | Yes | Platform admin account password bootstrapped securely on startup (hashed with `bcrypt`) |
| `GEMINI_API_KEY` | *(empty)* | Optional | Optional Gemini Vision API key for server-side PDF/image bill extraction |
| `OPENAI_API_KEY` | *(empty)* | Optional | Optional OpenAI Vision API key fallback for server-side bill extraction |
| `VISION_OCR_MODEL` | *(empty)* | Optional | Optional override for the Vision OCR model name |
| `TESSERACT_CMD` | *(empty)* | Optional | Path to host `tesseract` binary if installed |

### Frontend (`.env.production` — copy from `.env.example`)
| Variable | Default (dev) | Required in Prod | Description |
|---|---|---|---|
| `VITE_API_BASE_URL` | `/api` | Yes | Deployed FastAPI API URL (e.g. `https://<service>.onrender.com/api`) |

## Deployment Architecture
- **Frontend:** Vercel (`vercel.json` SPA rewrites & security headers)
- **Backend:** Render (`render.yaml`, `rootDir: backend`, `healthCheckPath: /api/health`)
- **Database:** MongoDB Atlas (`MONGODB_URI`, indexes auto-created at startup)

## Official Brand Palette
| Colour | Hex | Usage |
|---|---|---|
| Forest Green | `#0B2F24` | Sidebar, primary brand |
| Deep Green | `#155E3B` | Buttons, primary actions |
| Teal | `#00A676` | Charts, analytics |
| Mint | `#A7F3D0` | Highlights |
| Gold | `#D4AF37` | Premium accents |
| Soft Cream | `#F8FAF7` | Main background |
| Slate Dark | `#1F2937` | Primary text |
| Steel Blue | `#475569` | Secondary text |
| Light Gray | `#D1D5DB` | Borders |
| Warm Beige | `#FFF7E6` | Highlight cards |

## Documentation
- [PROJECT_ARCHITECTURE.md](PROJECT_ARCHITECTURE.md)
- [API_DOCUMENTATION.md](API_DOCUMENTATION.md)
- [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)
- [MODEL_DOCUMENTATION.md](MODEL_DOCUMENTATION.md)
- [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md)
- [PRODUCTION_ENV_TEMPLATE.md](PRODUCTION_ENV_TEMPLATE.md)
- [PRODUCTION_CHECKLIST.md](docs/archive/PRODUCTION_CHECKLIST.md)
- [ROLLBACK_GUIDE.md](ROLLBACK_GUIDE.md)
- [TEST_REPORT.md](docs/archive/TEST_REPORT.md)
