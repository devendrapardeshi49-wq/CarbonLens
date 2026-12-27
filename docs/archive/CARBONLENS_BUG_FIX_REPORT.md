# CarbonLens — Repository Audit Bug Fix Report

Date: `2026-12-25`

| # | File | Issue Found | Classification | Resolution / Reason |
|---|---|---|---|---|
| 1 | `README.md` | Committed Git merge-conflict markers (`<<<<<<< HEAD`, `=======`, `>>>>>>> 7aaa6598e419b204486a9ef2077c7371c4716c9f`) | **FIXED** | Rewrote clean single README with accurate backend/frontend startup commands, all env vars & Vercel/Render/Atlas architecture. Verified `0` markers remain. |
| 2 | `backend/app/config.py`, `backend/app/storage.py` | Silent fallback to ephemeral `local_json_dev` even when `CARBONLENS_ENV=production` and `MONGODB_URI` is missing or unreachable | **FIXED** | Added `ALLOW_LOCAL_JSON_IN_PROD` flag (default `false`); production now raises `RuntimeError` immediately instead of silently losing records on ephemeral disks. Verified by 3 new tests in `backend/tests/test_prod_storage_guard.py`. |
| 3 | `vite.config.ts` | Single monolithic `1,499.76 kB` JS bundle | **FIXED** | Added Rollup `manualChunks` (`vendor-react`, `vendor-charts`, `vendor-icons`, `vendor-pdf`, `vendor-ocr`). Main app chunk reduced to **`340.83 kB` (`85.16 kB` gzip)**; build time `19.40s`. |
| 4 | `vercel.json` | Missing SPA rewrite fallback & headers for Vercel | **FIXED** | Created `vercel.json` rewriting `/(.*)` → `/index.html` with `nosniff`, `DENY`, `strict-origin-when-cross-origin`. |
| 5 | `render.yaml`, `backend/Procfile` | Missing Render service blueprint & start command | **FIXED** | Created `render.yaml` (`rootDir: backend`, `healthCheckPath: /api/health`, placeholders only) and `backend/Procfile`. |
| 6 | `CarbonLens/` *(nested gitlink)* | Stray embedded `.git/` directory containing only `.gitattributes` | **NOT FIXED** | Left intact per preservation rule; zero source code duplicated. Exact safe removal command documented in `CARBONLENS_COMPLETE_FILE_AUDIT.md`. |
| 7 | `backend/app/main.py` | Backend imports when started from `backend/` (`Render` rootDir) vs repo root | **VERIFIED** | Tested both working directories — both load all `48` routes cleanly (`IMPORT_FROM_BACKEND_DIR_OK: 48`, `IMPORT_FROM_ROOT_DIR_OK: 48`). |
| 8 | `src/services/api.ts`, `vite.config.ts` | Hardcoded `localhost`/`127.0.0.1` check | **VERIFIED** | Production runtime uses `VITE_API_BASE_URL` (default `/api`); `127.0.0.1:8000` exists only in `vite.config.ts` dev proxy and a comment. |
| 9 | `backend/app/` & `backend/ml/` | Hardcoded machine-specific file paths check | **VERIFIED** | Zero hardcoded `F:\` / `C:\` paths found. |
| 10 | Full backend test suite | Run all 6 test files (API, CTS, ML, Recommendations/ROI/CarbonTwin, Prompt 5 Intelligence/Passport, Prod DB Guard) | **VERIFIED** | **`39 passed, 1 warning in 24.23s`**. |
| 11 | Frontend build | `npx.cmd tsc --noEmit; npm.cmd run build` | **VERIFIED** | Exit `0` (`2056 modules transformed`, `19.40s`). Only `vendor-pdf` is `500.10 kB` (0.10 kB over Vite's 500 kB default warning threshold). |
| 12 | Live MongoDB Atlas connection | End-to-end Atlas write/ping test | **BLOCKED** | `MONGODB_URI` is not set in local environment. |
