# CarbonLens — API Documentation

Base URL (local): `http://127.0.0.1:8000`  
Interactive OpenAPI / Swagger UI: `http://127.0.0.1:8000/docs`  
Total registered routes: **48** (44 `/api/*` endpoints + OpenAPI/docs routes).

## Health & System
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Service status, active storage mode (`mongodb` or `local_json_dev`), OCR status |
| `GET` | `/api/emission-factors` | Single-source factor registry with `source_document`, `version`, `last_updated`, `verification_status` |

## Business & Suppliers
| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/business/register` | Register new MSME business, persist suppliers & initial CTS |
| `GET` | `/api/businesses` | List registered businesses |
| `GET` | `/api/business/profile` | Get active profile (optional `?business_id=`) |
| `PUT` | `/api/business/profile` | Update profile & recalculate CTS |
| `GET` | `/api/suppliers` | List suppliers |
| `POST` | `/api/suppliers` | Add supplier with validation warnings |

## Documents & OCR Review
| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/documents/upload` | Bounded multipart upload (max 10 MB), extraction, business-scoped duplicate check |
| `GET` | `/api/documents` | List documents (optional `?business_id=`) |
| `GET` | `/api/documents/{doc_id}` | Retrieve document + extracted fields |
| `GET` | `/api/documents/{doc_id}/file` | Download raw stored file (path-traversal guarded) |
| `PUT` | `/api/documents/{doc_id}/review` | Edit extracted fields, approve/reject, recalculate CTS |
| `DELETE` | `/api/documents/{doc_id}` | Delete document & recalculate CTS |

## Carbon Calculator & Trust Score
| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/carbon/validate` | Dry-run validation & unit conversion |
| `POST` | `/api/carbon/calculate` | Calculate `CO₂e = Activity × Factor`; rejects duplicate/rejected doc IDs (`409`/`400`) |
| `GET` | `/api/carbon/summary` | Scope 1/2/3 totals & coverage note (optional `?business_id=`) |
| `GET` | `/api/carbon/history` | Calculation log (optional `?scope=&business_id=`) |
| `GET` | `/api/carbon/trust-score` | Dynamic business-specific CTS (`?business_id=`) |
| `POST` | `/api/carbon/trust-score` | Compute CTS from explicit 0–100 dimension inputs |

## AI / ML Services (Prompt 3)
| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/ml/anomaly-detection` | IsolationForest energy intensity anomaly detection |
| `POST` | `/api/ml/forecast` | LinearRegression energy consumption forecast |
| `POST` | `/api/ml/data-quality` | Deterministic missing purchase field detector |
| `POST` | `/api/ml/duplicate-detection` | Exact + fuzzy duplicate transaction scanner (never auto-deletes) |
| `GET` | `/api/ml/model-performance` | Saved model metadata & evaluation metrics from `registry.json` |

## Recommendations, ROI, CarbonTwin & Action Tracker (Prompt 4)
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/recommendations/{business_id}` | Rule-based 10-lever recommendations + 3 deterministic rankings |
| `POST` | `/api/recommendations/generate` | Generate recommendations from saved ID or override payload (`422` on invalid input) |
| `POST` | `/api/roi/calculate` | Net savings, ROI %, payback (`null` when net savings ≤ 0), 5-yr cumulative |
| `POST` | `/api/carbontwin/simulate` | 4-scenario simulator with waterfall overlap prevention (`422` on invalid fuel/tariff) |
| `GET` | `/api/carbontwin/scenarios/{business_id}` | List saved scenarios isolated by `business_id` |
| `POST` | `/api/carbontwin/scenarios/save` | Simulate and persist scenario |
| `GET` | `/api/actions/{business_id}` | List action items isolated by `business_id` |
| `POST` | `/api/actions/create` | Create action (`Recommended`/`Planned`/`In Progress`/`Completed`/`On Hold`; `actual_*` start `null`) |
| `PUT` | `/api/actions/{action_id}` | Update status & compute actuals strictly from measured inputs |
| `DELETE` | `/api/actions/{action_id}` | Delete action item (`404` if missing) |

## Advanced Intelligence & Supplier Carbon Passport (Prompt 5)
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/intelligence/{business_id}` | Full intelligence report (hotspots, trends, anomalies, gaps, overlaps, EF warnings) |
| `GET` | `/api/intelligence/purchase-gaps/{business_id}` | Smart Purchase Gap Detector |
| `GET` | `/api/intelligence/double-counting/{business_id}` | Extended Double-Counting Prevention Engine |
| `GET` | `/api/intelligence/history/{business_id}` | Monthly scope & intensity trends + spike flags |
| `GET` | `/api/passport/{business_id}` | Business-specific Carbon Passport (`is_certified: false`) |
| `POST` | `/api/passport/share` | Create scoped revocable opaque `share_token` |
| `GET` | `/api/passport/shares/{business_id}` | List active/revoked buyer shares |
| `GET` | `/api/passport/shared/{share_token}` | Read-only buyer view (`403` revoked, `404` unknown) |
| `PUT` | `/api/passport/shares/{share_id}/revoke` | Revoke buyer share access |
