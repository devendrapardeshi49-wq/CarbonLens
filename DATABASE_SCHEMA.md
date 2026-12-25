# CarbonLens — Database Schema

Storage Manager: `backend/app/storage.py`
- **Production Mode:** MongoDB (`MONGODB_URI` & `MONGODB_DB` in `backend/.env`).
- **Development Fallback:** `local_json_dev` (`backend/data/carbonlens_db.json`) with atomic temp-file writes and thread locking; data persists across restarts.

## Collections (12)
| Collection | Primary Key / Indexes | Purpose |
|---|---|---|
| `businesses` | `business_id` *(unique)* | MSME profiles, energy/fuel baselines, production, `not_applicable_categories` |
| `documents` | `id` *(unique)*, `business_id` | Uploaded bill/receipt metadata, review status, duplicate flag |
| `extracted_records` | `id`, `document_id` | Raw extracted text snippet & editable field confidence records |
| `suppliers` | `id`, `business_id` | Supplier directory & Scope 3 purchase attributes |
| `emission_factors` | `factor_id` | Synced single-source factor registry (CEA v22, IPCC, GHG Protocol proxies) |
| `carbon_calculations` | `id`, `business_id` | Deterministic Scope 1/2/3 calculation ledger + factor citations |
| `reporting_periods` | `id` *(unique: `business_id:YYYY-MM`)* | Tracked active reporting periods per business |
| `trust_scores` | `id` *(unique: `business_id`)* | Persisted dynamic CTS score & 4-dimension breakdown |
| `recommendations` | `id` *(unique: `business_id`)* | Latest generated recommendations & ranking snapshot |
| `carbontwin_scenarios` | `id`, `business_id` | Saved what-if simulation inputs & waterfall-adjusted results |
| `action_items` | `id` *(unique)*, `business_id` | 5-status action plan separating estimates from measured actuals |
| `passport_shares` | `id` *(unique)*, `share_token` *(unique)*, `business_id` | Permission-based read-only buyer sharing tokens & revocation state |

## Data Isolation Rules
- Every tenant-owned record carries `business_id`.
- Duplicate invoice detection, CTS scoring, recommendations, CarbonTwin scenarios, Action Tracker items, intelligence reports, and Passport shares filter strictly by `business_id`.
- Suspected duplicates are flagged for review and **never auto-deleted**.
