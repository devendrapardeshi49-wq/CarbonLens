# CarbonLens — Production Environment Template

**Placeholders ONLY — NEVER commit real secrets to version control.**

## Backend (`backend/.env`)
```env
CARBONLENS_ENV=production
CARBONLENS_HOST=0.0.0.0
CARBONLENS_PORT=8000

# Database (required for production multi-user concurrency)
MONGODB_URI=mongodb+srv://<USERNAME>:<PASSWORD>@<CLUSTER_HOST>/<DB_NAME>?retryWrites=true&w=majority
MONGODB_DB=carbonlens

# Persistent upload directory (replace with S3/GCS adapter in multi-instance cloud)
UPLOAD_DIR=/var/data/carbonlens/uploads
LOCAL_DB_PATH=/var/data/carbonlens/carbonlens_db.json
MAX_UPLOAD_MB=10

# Strict allowlist of deployed HTTPS frontend origins (comma-separated, no wildcard *)
CORS_ORIGINS=https://<YOUR_FRONTEND_DOMAIN>

# Optional host OCR binary path
TESSERACT_CMD=/usr/bin/tesseract
```

## Frontend (`.env.production`)
```env
VITE_API_BASE_URL=https://<YOUR_API_DOMAIN>/api
```
