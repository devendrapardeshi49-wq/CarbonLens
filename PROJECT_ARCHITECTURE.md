# CarbonLens — Project Architecture

## System Overview
```
React 18 + Vite + TS (Port 5173)
  │  /api proxy (dev) or VITE_API_BASE_URL (prod)
  ▼
FastAPI Backend (Port 8000) — 48 routes, security headers, global error handler
  ├── Core Services (backend/app/)
  │     ├── config.py                  Env-driven config (no hardcoded secrets)
  │     ├── factors.py                 Single-source emission factors (CEA v22, IPCC, Scope 3 proxies)
  │     ├── validation.py              Unit normalization & 8-rule validation
  │     ├── calculator.py              Deterministic CO₂e = Activity × Factor
  │     ├── ocr_service.py             pypdf / optional pytesseract extraction
  │     ├── roi_engine.py              Net savings, ROI %, payback, 5-yr cumulative
  │     ├── recommendations_engine.py  10 rule-based levers + deterministic ranking
  │     ├── carbontwin_service.py      4-scenario simulator with waterfall overlap guard
  │     ├── intelligence_service.py    Purchase gaps, double-counting, trends, hotspots
  │     └── passport_service.py        Scoped read-only Supplier Carbon Passport
  ├── ML & Trust Services (backend/ml/)
  │     ├── services/trust_score.py       Authoritative CTS (30/30/25/15)
  │     ├── services/ml_inference.py      IsolationForest & LinearRegression loader
  │     ├── services/duplicate_detector.py Deterministic missing-field checks
  │     └── services/duplicate_engine.py   Exact + difflib fuzzy duplicate matching
  └── Persistence (backend/app/storage.py)
        ├── MongoDB (when MONGODB_URI is set) with unique & business_id indexes
        └── local_json_dev fallback (backend/data/carbonlens_db.json, atomic writes)
```

## Frontend Structure (`src/`)
- **15 Pages (`src/pages/`):** Landing, Auth (demo), Order Carbon (first in sidebar), Dashboard, Business Registration, Documents (`pdfjs-dist` + `tesseract.js`), Carbon Calculator, Recommendations, ROI Engine, Carbon Trust Score, Supplier Passport, Reports (PDF print / UTF-8 BOM CSV / JSON), Action Tracker, CarbonTwin, Settings.
- **Key Components (`src/components/`):** `CalcBreakdownDrawer`, `MlIntelligencePanel`, `CarbonIntelligencePanel`, `CopilotDrawer`, `ToastContainer`, `Logo`.
- **API Client (`src/services/api.ts`):** Typed fetch wrappers using `encodeURIComponent` on path params; transparently reports offline state.
- **Design System:** Official 10-colour CarbonLens CSS variable tokens (`src/index.css` & `tailwind.config.js`).

## Core Data Flow
`Business Activity / Documents` → `Validation & Unit Conversion` → `Sourced Emission Factors` → `Deterministic Calculation Engine` → `ML Anomaly/Forecast + Gap/Overlap Checks` → `Carbon Trust Score (0–100)` → `Rule-Based Recommendations & ROI` → `CarbonTwin Waterfall Simulator` → `Action Tracker (Estimates vs. Measured Actuals)` → `Reports & Scoped Supplier Carbon Passport`.
