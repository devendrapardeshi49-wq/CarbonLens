# CarbonLens — Production Launch Checklist

- [x] Official brand design system & responsive layouts verified at build time
- [x] All 48 FastAPI routes registered with Pydantic v2 validation
- [x] Security headers middleware (`nosniff`, `DENY`, `strict-origin-when-cross-origin`, `Permissions-Policy`)
- [x] Bounded 10 MB uploads, filename regex sanitization & path-traversal check
- [x] Global HTTP 500 handler hides stack traces & internal config
- [x] Root `.gitignore` excludes `.env`, `carbonlens_db.json`, `uploads/`, `node_modules/`, `.venv/`
- [x] MongoDB unique & `business_id` lookup indexes implemented in `backend/app/storage.py`
- [x] `backend/requirements.txt` updated with all Prompt 2 & Prompt 3 dependencies
- [ ] **Initialize Git repository & protect `main` branch**
- [ ] **Implement backend JWT/session auth, password hashing (`argon2`/`bcrypt`) & tenant RBAC**
- [ ] **Provision MongoDB Atlas + automated daily backups**
- [ ] **Set `backend/.env` and `.env.production` from `PRODUCTION_ENV_TEMPLATE.md`**
- [ ] **Add `Dockerfile` / `docker-compose.yml` & TLS reverse proxy (HTTPS only)**
- [ ] **Add API rate limiting & malware scanning on uploaded documents**
- [ ] **Add route-level `React.lazy` code-splitting to shrink 1.50 MB JS bundle**
- [ ] **Execute live post-deployment smoke tests on staging URL before public announcement**
