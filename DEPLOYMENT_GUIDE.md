# CarbonLens — Deployment Guide

## Environment Variables
### Backend (`backend/.env` — copy from `backend/.env.example`)
| Variable | Default | Purpose |
|---|---|---|
| `CARBONLENS_ENV` | `development` | Environment label |
| `CARBONLENS_HOST` | `127.0.0.1` | Bind host (`0.0.0.0` in container) |
| `CARBONLENS_PORT` | `8000` | API port |
| `MONGODB_URI` | *(empty)* | Set to connect MongoDB; blank uses `local_json_dev` |
| `MONGODB_DB` | `carbonlens` | MongoDB database name |
| `UPLOAD_DIR` | `data/uploads` | Persistent upload storage directory |
| `LOCAL_DB_PATH` | `data/carbonlens_db.json` | Fallback JSON DB path |
| `MAX_UPLOAD_MB` | `10` | Max upload size (enforced with bounded read) |
| `CORS_ORIGINS` | `http://127.0.0.1:5173,http://localhost:5173` | Comma-separated allowed frontend origins |
| `TESSERACT_CMD` | *(empty)* | Optional path to host `tesseract` binary |

### Frontend (`.env.production` — copy from `.env.example`)
| Variable | Default | Purpose |
|---|---|---|
| `VITE_API_BASE_URL` | `/api` | Deployed FastAPI base URL (e.g. `https://api.yourdomain.com/api`) |

## Local / Demo Startup
```powershell
# Backend
.\backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000

# Frontend
npm.cmd run dev
```

## Production Build & Hosting Checklist
1. **Frontend:** Run `npm.cmd run build` and deploy `dist/` to static hosting (Vercel / Netlify / Nginx) with SPA fallback to `index.html` and `VITE_API_BASE_URL` set.
2. **Backend:** Install `backend/requirements.txt` in Python 3.11–3.13, configure `MONGODB_URI` and production `CORS_ORIGINS`, run with Gunicorn + Uvicorn workers behind TLS reverse proxy.
3. **Health Check:** Configure load balancer probe against `GET /api/health`.
4. **Before Public Production Launch (Mandatory):**
   - Implement backend JWT/session authentication, password hashing (`argon2`/`bcrypt`), and tenant-scoped RBAC.
   - Provision MongoDB Atlas (with automated backups) and object storage (S3/GCS) for uploaded bills.
   - Add API rate limiting and route-level code splitting for `dist/` bundle size reduction.
   - Note: No public cloud deployment or credential publishing is performed automatically.
