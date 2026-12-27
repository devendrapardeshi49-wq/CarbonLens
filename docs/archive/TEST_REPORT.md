# CarbonLens — Final Test & Verification Report

Generated: `2026-12-25` | Environment: Windows, Python 3.13.15 (`backend/.venv`), Node/Vite 6.4.6, `local_json_dev` storage.

## 1. Automated Backend Test Suite (`pytest backend/tests/ -v`)
- **Result:** **PASS — `36 passed, 1 warning in 19.76s`**
- Suites:
  - `test_api.py` (8 tests): Business registration, upload/extraction, review/approval, electricity & fuel calculations with unit conversions, scope summary updates, invalid/missing checks, restart persistence — **PASS**
  - `test_cts_dynamic.py` (8 tests): Weights/rounding, complete vs. elec-only, missing vs. N/A fuels, Case A/B/C fuel matching, volume neutrality, duplicate penalties, invalid/missing factors, 3-business isolation — **PASS**
  - `test_prompt3_ml.py` (10 tests): Dataset inspection & SHA256 integrity, preprocessing outputs, synthetic labelling, anomaly detection, forecasting, missing purchase data, fuzzy duplicate matching, CTS explainability, model registry — **PASS**
  - `test_recommendations_roi_twin.py` (6 tests): SGEW dynamic recs, ROI edge cases (incl. ₹40k/₹18k = 45%/2.22 yr & ₹4L/₹60k = 15%/6.67 yr), tariff/consumption sensitivity, CarbonTwin overlap guard, Action Tracker actuals separation, HTTP 422/400 regressions & persistence — **PASS**
  - `test_prompt5_intelligence.py` (4 tests): Factor traceability fields, 2-business CTS isolation, purchase gaps + double-counting (`auto_deleted_count == 0`) + emission spike detection, Supplier Carbon Passport buyer sharing & revocation (`403` revoked / `404` unknown) — **PASS**
- Non-blocking warning: `starlette.testclient` `anyio.abc.BlockingPortal` deprecation warning.

## 2. Prompt 6 End-to-End Workflows (A–D)
- **Workflow A** (`Register -> Records -> Calc -> CTS -> Passport`): **PASS** — `total_kg=55803.0`, `CTS=48`, `passport_certified=False`
- **Workflow B** (`Recommendations -> ROI -> CarbonTwin -> Action`): **PASS** — `10` recs, Solar ROI `26.24%` (exact match between engines), CarbonTwin `-15.93%`, Action saved with `has_verified_actuals=False`
- **Workflow C** (`Purchases -> Gaps -> Duplicates -> Passport -> Share`): **PASS** — `gaps=2`, `dup_alerts=2`, `auto_del=0`, buyer token read-only & Scope 3 restricted on `Summary Only`
- **Workflow D** (`Multi-business isolation`): **PASS** — `WF-A=55803.0 kg / CTS=48` vs `WF-C=0.0 kg / CTS=31`, zero leakage

## 3. Compilation & Build Checks
- **Backend Syntax (`compileall`):** **PASS** (Exit `0`)
- **Frontend Build (`npx.cmd tsc --noEmit; npm.cmd run build`):** **PASS** (Exit `0`, `2056 modules transformed`, `dist/assets/index-CZAqowpH.js 1,499.00 kB`, `built in 22.47s`; non-blocking chunk-size warning > 500 kB)

## 4. Performance & Load Tests (Measured in Prompt 4.2, isolated DB)
- Endpoint avg latencies: Summary `12.24 ms`, ROI `18.41 ms`, CarbonTwin `23.05 ms`, Health `44.22 ms`, CTS `60.62 ms`, Calculate `96.69 ms`, Recommendations `99.91 ms`.
- Concurrent load tests:
  - 1 user (5 reqs): `5/5 OK`, avg `54.26 ms`, max `110.41 ms`, `0.0%` errors
  - 5 users (25 reqs): `25/25 OK`, avg `158.87 ms`, max `336.12 ms`, `0.0%` errors
  - 10 users (50 reqs): `50/50 OK`, avg `313.45 ms`, max `710.64 ms`, `0.0%` errors

## 5. Known Gaps & Blocked Tests
- Live MongoDB connectivity & failover: **BLOCKED** (`MONGODB_URI` not set).
- Headless Playwright browser E2E click-through: **BLOCKED** (no browser automation run).
- Host `tesseract.exe` binary: **NOT INSTALLED** (`Tesseract.js` covers image OCR in-browser).
- Production JWT/RBAC authentication & password hashing: **NOT IMPLEMENTED**.
