<<<<<<< HEAD
# CarbonLens — Measure. Trust. Reduce.

**AI-Powered Carbon Intelligence Platform for Indian MSMEs**  
*Team Stratiq | Aditya Birla Build to Lead Hackathon*

CarbonLens enables Indian MSMEs to register their plant, extract electricity/fuel/purchase documents, calculate Scope 1, 2 & applicable Scope 3 emissions from sourced factors, score data quality via the **Carbon Trust Score (CTS)**, simulate decarbonization in **CarbonTwin**, prioritize ROI-backed actions, detect purchase gaps & double-counting, and share permission-based **Supplier Carbon Passports**.

> **Honesty & Assurance Notice:** CTS evaluates **data completeness and reliability**, not regulatory compliance, government certification, or an independent audit. Scope 3 covers Category 1 (partial) and Category 4 (road freight tkm) only. Demo datasets and benchmarks are clearly marked illustrative/synthetic.

## Tech Stack
- **Frontend:** React 18, Vite 6, TypeScript, Tailwind CSS, Recharts, Lucide React, React Router v6, `pdfjs-dist`, `tesseract.js`
- **Backend:** Python 3.13, FastAPI, Uvicorn, Pydantic v2, PyMongo (optional MongoDB; `local_json_dev` fallback)
- **AI / ML:** `scikit-learn` (`IsolationForest`, `LinearRegression`), `pandas`, `numpy`, `joblib`, plus browser Naive Bayes line-item classifier

## Quick Start (Local)
### 1. Backend (FastAPI on port 8000)
```powershell
cd backend
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```
API Swagger UI: `http://127.0.0.1:8000/docs`  
Health Check: `http://127.0.0.1:8000/api/health`

### 2. Frontend (Vite on port 5173)
```powershell
npm.cmd install
npm.cmd run dev
```
App URL: `http://127.0.0.1:5173/`

### 3. Run Automated Tests & Production Build
```powershell
.\backend\.venv\Scripts\python.exe -m pytest backend\tests\ -v
npx.cmd tsc --noEmit; npm.cmd run build
```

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
- [TEST_REPORT.md](TEST_REPORT.md)
=======
# CarbonLens
AI-powered MSME Carbon Intelligence &amp; ROI Platform
>>>>>>> 7aaa6598e419b204486a9ef2077c7371c4716c9f
