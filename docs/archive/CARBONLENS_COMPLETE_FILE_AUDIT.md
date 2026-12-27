# CarbonLens — Complete File & Repository Audit

Repository: `https://github.com/devendrapardeshi49-wq/CarbonLens`  
Audit Date: `2026-12-25` | Every issue classified strictly as `FIXED`, `VERIFIED`, `NOT FIXED`, `BLOCKED`, or `NOT IMPLEMENTED`.

## 1. Directory Inventory & Verification
| Path | Contents | Status | Notes |
|---|---|---|---|
| `backend/app/` | 14 Python modules (`main.py`, `config.py`, `storage.py`, `factors.py`, `validation.py`, `calculator.py`, `ocr_service.py`, `roi_engine.py`, `recommendations_engine.py`, `carbontwin_service.py`, `intelligence_service.py`, `passport_service.py`, `schemas.py`, `__init__.py`) | **VERIFIED** | Zero broken imports from both `backend/` and repo root (`48` routes); zero hardcoded machine paths |
| `backend/ml/` | Preprocessing, training, evaluation, inference, `duplicate_detector.py`, `duplicate_engine.py`, `trust_score.py`, saved `.joblib` models + `registry.json` | **VERIFIED** | Models load cleanly; zero invented factors |
| `backend/tests/` | 6 pytest files (`test_api.py`, `test_cts_dynamic.py`, `test_prompt3_ml.py`, `test_recommendations_roi_twin.py`, `test_prompt5_intelligence.py`, `test_prod_storage_guard.py`) | **VERIFIED** | `39/39 passed` in `24.23s` |
| `datasets/` | Original CEA v22.0, IPCC EFDB, UCI Steel 2018, GHG Protocol Scope 3 PDF + synthetic MSME 8,000-row CSV + processed outputs | **VERIFIED** | Original files untouched (verified by SHA256 test) |
| `ml/` | `dataset_invoice_lines.json`, `train_classifier.mjs` (browser Naive Bayes trainer) | **VERIFIED** | Artifact synced to `src/data/lineItemModel.json` |
| `src/pages/` | 15 React route pages (Landing, Auth, Order Carbon, Dashboard, Business Registration, Documents, Carbon Calculator, Recommendations, ROI Engine, CTS & Intelligence, Supplier Passport, Reports, Action Tracker, CarbonTwin, Settings) | **VERIFIED** | Zero TypeScript errors; SPA routing verified |
| `src/components/` | `CalcBreakdownDrawer`, `CarbonIntelligencePanel`, `MlIntelligencePanel`, `CopilotDrawer`, `Logo`, `ToastContainer`, `ui/Badges` | **VERIFIED** | Official palette preserved |
| `CarbonLens/` *(nested extra dir)* | Contains ONLY `.git/` and a 66-byte `.gitattributes` (`* text=auto`) — tracked as embedded gitlink `CarbonLens` | **NOT FIXED** *(preserved pending approval)* | Zero duplicate source code inside; safe cleanup: move `.gitattributes` to root if desired, then `git rm --cached CarbonLens` and remove folder |
| `backend/tests/.tmp_*/` | Local pytest scratch directories (ignored by `.gitignore`, not tracked in git) | **VERIFIED** | Cleanly excluded from commits |
| `README.md` | Had Git merge-conflict markers (`<<<<<<< HEAD` / `=======` / `>>>>>>> 7aaa6598...`) | **FIXED** | Clean professional README written; `0` conflict markers remain |
| `vercel.json` | Missing SPA rewrite config for Vercel | **FIXED** | Created with SPA rewrite + security headers |
| `render.yaml` | Missing Render Blueprint for FastAPI backend | **FIXED** | Created (`rootDir: backend`, `healthCheckPath: /api/health`) |
| `backend/Procfile` | Missing PaaS startup fallback | **FIXED** | Created (`uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}`) |
| `vite.config.ts` | Single 1.50 MB JS bundle | **FIXED** | Added `manualChunks` splitting (`index`: `340.83 kB` / `85.16 kB` gzip) |

## 2. Recommended Clean Root Structure
Keep existing root structure (`backend/`, `datasets/`, `ml/`, `src/`, config files, and markdown docs) and remove only the stray `CarbonLens/` gitlink after moving its `.gitattributes` to root:
```powershell
Move-Item f:\carbonlens\CarbonLens\.gitattributes f:\carbonlens\.gitattributes
git rm --cached CarbonLens
# Then delete the empty f:\carbonlens\CarbonLens directory
```
*(Not deleted automatically here to preserve all original files pending explicit user approval.)*
