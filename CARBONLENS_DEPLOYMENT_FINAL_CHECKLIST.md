# CarbonLens — Final Pre-Deployment Checklist (Vercel + Render + MongoDB Atlas)

**Status:** Deployment files prepared locally — **NOT deployed or published yet**.

## 1. Repository Cleanup (Manual — Pending Approval)
- [ ] **NOT FIXED:** Remove stray nested `CarbonLens/` gitlink after optionally moving `CarbonLens/.gitattributes` to root (`git rm --cached CarbonLens`).
- [x] **FIXED:** `README.md` merge-conflict markers removed (`0` remaining).
- [x] **VERIFIED:** No secrets, `.env`, `carbonlens_db.json`, or uploads tracked in Git history.

## 2. Database — MongoDB Atlas
- [ ] **BLOCKED:** Create free/shared or production MongoDB Atlas cluster.
- [ ] **BLOCKED:** Create dedicated DB user with least privilege (`readWrite` on `carbonlens`).
- [ ] **BLOCKED:** Restrict Atlas Network Access IP allowlist (or Render outbound IPs) and enable automated backups.
- [ ] **BLOCKED:** Copy connection string to Render `MONGODB_URI` (never commit to Git).
- [x] **VERIFIED:** Indexes auto-created on startup in `backend/app/storage.py` (12 collections).
- [x] **FIXED:** Production refuses silent fallback to ephemeral local JSON (`test_prod_storage_guard.py` passes).

## 3. Backend — Render (`render.yaml` ready)
- **Root Directory:** `backend`
- **Build Command:** `pip install -r requirements.txt`
- **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- **Health Check Path:** `/api/health`
- **Required Render Environment Variables:**
  - `CARBONLENS_ENV=production`
  - `MONGODB_URI=<your-atlas-uri>`
  - `MONGODB_DB=carbonlens`
  - `CORS_ORIGINS=https://<your-vercel-app>.vercel.app`
  - `MAX_UPLOAD_MB=10`
  - `ALLOW_LOCAL_JSON_IN_PROD=false`
- **Persistent Storage Warning:** Render free/ephemeral disks wipe `backend/data/uploads/` on restart; attach a **Render Persistent Disk** mounted at `/var/data/carbonlens/uploads` (set `UPLOAD_DIR=/var/data/carbonlens/uploads`) or migrate file uploads to S3/R2/GCS.
- [ ] **NOT IMPLEMENTED:** Backend JWT authentication & tenant RBAC (mandatory before untrusted public users).

## 4. Frontend — Vercel (`vercel.json` ready)
- **Framework Preset:** Vite
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Required Vercel Environment Variable:**
  - `VITE_API_BASE_URL=https://<your-render-service>.onrender.com/api`
- [x] **VERIFIED:** `vercel.json` SPA rewrites (`/(.*)` → `/index.html`) and security headers created.
- [x] **VERIFIED:** Production build exits `0` (`index`: `340.83 kB` / `85.16 kB` gzip).

## 5. Post-Deployment Smoke Test Plan (Execute After Deploy)
- [ ] `GET https://<render>/api/health` returns `storage_mode: "mongodb"`, `is_production_mongodb: true`.
- [ ] Frontend loads on Vercel with zero console/CORS errors.
- [ ] Register business → upload bill → calculate Scope 1/2/3 → verify CTS → run recs/ROI/CarbonTwin → save action → export report → create & revoke Passport share link.
