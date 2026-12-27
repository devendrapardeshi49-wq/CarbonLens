# CarbonLens — Repository Cleanup Report

Date: `2026-12-25` | No files deleted, no folders moved, no packages installed, no deployment or GitHub push executed.

## 1. README Changes (`README.md`)
- Confirmed **0 Git merge-conflict markers** (`<<<<<<<`, `=======`, `>>>>>>>`) remain in `README.md` (conflict markers from commit `d0402ac` were resolved).
- Added concise **Key Features**, **Folder Structure**, and explicit **known-limitation note** stating backend JWT/RBAC authentication is not yet implemented.
- Preserved project overview, tech stack, local setup commands, required environment variables, deployment architecture, official brand palette, and documentation links.

## 2. Nested `CarbonLens/` Folder Comparison
Inspected `f:\carbonlens\CarbonLens\` completely:
- **Contents:**
  - `.git/` (embedded nested Git directory — tracked as a gitlink `CarbonLens` in the root repository index)
  - `.gitattributes` (`66 bytes`: `* text=auto`)
- **Comparison vs. root project:**
  - `backend/`, `src/`, `ml/`, `datasets/`, and app configs are **NOT** duplicated inside `CarbonLens/`.
  - `.gitattributes` is **unique** to `CarbonLens/` (does not exist at root `f:\carbonlens\.gitattributes`).

## 3. Files / Folders Recommended for Deletion (Awaiting Your Approval)
*Nothing has been deleted automatically.*
- **`f:\carbonlens\CarbonLens\`** (nested gitlink containing only `.git/` + `.gitattributes`)
  - *Why safe to remove:* Contains zero application code, models, or datasets. Removing it eliminates the broken/confusing nested Git repo reference in GitHub.
  - *Optional step before removing:* Copy `CarbonLens\.gitattributes` → root `.gitattributes` to preserve LF line-ending normalization.
  - *Exact commands once approved:*
    ```powershell
    Copy-Item f:\carbonlens\CarbonLens\.gitattributes f:\carbonlens\.gitattributes
    git rm --cached CarbonLens
    Remove-Item -Recurse -Force f:\carbonlens\CarbonLens
    ```

## 4. Required Folder Verification
| Folder | Present | File Count *(excl. `node_modules`, `.venv`, `__pycache__`)* | Status |
|---|---|---:|---|
| `backend/` | Yes | `128` *(includes local pytest `.tmp_*` scratch dirs ignored by `.gitignore`)* | **Verified** |
| `datasets/` | Yes | `13` | **Verified** |
| `ml/` | Yes | `2` | **Verified** |
| `src/` | Yes | `36` | **Verified** |

No folders were renamed or moved.

## 5. Security Findings
- **Tracked `.env` / credential files:** Only `.env.example` and `backend/.env.example` (placeholder values only) are tracked in Git. Zero `.env`, `carbonlens_db.json`, `.pem`, `.key`, `.tmp_*`, or `uploads/` files are tracked.
- **`.gitignore` hardening applied:** Added `.env.*` / `backend/.env.*` with explicit `!.env.example` and `!backend/.env.example` exclusions so `.env.production` or `.env.staging` cannot be committed accidentally.
- **Prior secret scan:** Zero real API keys, tokens, or database passwords found in tracked files.

## 6. Remaining Issues
1. **Approval needed** to copy `.gitattributes` and remove the nested `CarbonLens/` gitlink folder.
2. **Uncommitted local changes** currently exist (`README.md`, `.gitignore`, `backend/app/config.py`, `backend/app/storage.py`, `vite.config.ts`, plus new audit reports & Vercel/Render configs) — ready for you to review and commit when ready.
3. **Optional local cleanup:** Ignored scratch folders `backend/tests/.tmp_*` exist locally (safe to ignore or delete if desired; they are not committed to Git).
4. **Production blockers (outside cleanup scope):** Backend JWT/RBAC authentication and live `MONGODB_URI` Atlas setup remain pending before public multi-tenant hosting.
