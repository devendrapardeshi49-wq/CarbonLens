# CarbonLens — Rollback Guide

## 1. Frontend Rollback (Static Hosting)
1. Re-promote the previous immutable production build artifact (`dist/` commit/deployment ID) on your hosting platform (Vercel / Netlify / Nginx symlink swap).
2. Verify `VITE_API_BASE_URL` matches the running backend API version.

## 2. Backend Rollback (FastAPI)
1. Revert to the previous container image or code tag without modifying persisted database collections or `UPLOAD_DIR`.
2. Restart Uvicorn/Gunicorn workers and verify `GET /api/health` returns `{"status": "ok"}`.

## 3. Database Rollback
- **Never** drop production collections or overwrite `backend/data/carbonlens_db.json` with test fixtures.
- **MongoDB:** Restore from the latest automated snapshot taken prior to deployment; verify index integrity and business counts (`businesses`, `carbon_calculations`, `documents`, `passport_shares`).
- **`local_json_dev`:** Restore the timestamped backup copy of `backend/data/carbonlens_db.json` after stopping FastAPI.
- **Additive schema guarantee:** Prompts 4–6 only added new collections (`recommendations`, `carbontwin_scenarios`, `action_items`, `passport_shares`) and optional metadata fields — prior collections remain backward-compatible.

## 4. Verification After Rollback
1. Probe `GET /api/health` → HTTP `200`.
2. Check business profile fetch (`GET /api/business/profile?business_id=<id>`).
3. Check calculation summary (`GET /api/carbon/summary?business_id=<id>`).
4. Verify no unauthorized data exposure on shared Passport tokens.
