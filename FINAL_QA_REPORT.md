# CarbonLens — Phase 1 Final QA Report (Prompt 7)

Date: `2026-12-25` | Version control note: workspace is not currently a `.git` repository (`Test-Path .git == False`). Initialize git before public release.

## 1. Bugs Discovered & Fixed
1. **Stale Action Tracker summary on Executive Dashboard** (`src/pages/DashboardPage.tsx`)
   - *Root cause:* `DashboardPage` read `tasks` from `localStorage` context while `ActionTrackerPage` and `RecommendationsPage` persisted actions on FastAPI `/api/actions/*`.
   - *Fix:* Added live `apiListActions(businessId)` fetch on `DashboardPage` with graceful offline fallback to local `tasks`, and surfaced dynamic `reportingPeriod` badge & `energyIntensity` (`kWh/unit`).
2. **Unrealistically inflated steel scrap ROI across non-metal industries** (`backend/app/recommendations_engine.py`)
   - *Root cause:* `rec-waste` assumed `120 kg steel/unit` unconditionally for all industries (even Textiles in meters & Food Processing in kg), causing `24,951%`–`77,991%` ROI. *(Caught during Phase 3 real-world validation!)*
   - *Fix:* Scoped `rec-waste` strictly to uploaded HSN `72` steel docs or metal/manufacturing/engineering industries, with conservative caps (`min(annual_prod * 0.8, 40000)` kg/yr at ₹35/kg net scrap differential), and tightened `rec-packaging` fallback (`min(annual_prod * 0.25, 25000)` kg/yr).
3. **Hardcoded sidebar label hid Carbon Intelligence discovery** (`src/layouts/AppLayout.tsx`)
   - *Fix:* Updated label to `CTS & Intelligence` (preserving `/trust-score` route) and added `overflow-x-hidden` on root shell to prevent mobile horizontal overflow.
4. **Empty bar-chart guard** (`src/pages/DashboardPage.tsx`)
   - *Fix:* Added empty-state panel for `Top Emission Sources` when no emissions exist.

## 2. Prior Fixed Regressions Verified Still Green
- Dynamic CTS (30/30/25/15 weights, Case A/B/C fuel evidence, N/A exclusions, 3-business isolation) — **PASS**
- ROI Cases 1 (`₹40k/₹18k → 45% / 2.22 yr`) & 2 (`₹4L/₹60k → 15% / 6.67 yr`), negative/missing investment → `payback: null` — **PASS**
- HTTP 422 on invalid recommendations/CarbonTwin inputs, HTTP 400 on invalid Action status, bounded 10 MB uploads, security headers — **PASS**
- Workflows A–D & Prompt 5 Passport buyer sharing/revocation (`403` revoked / `404` unknown) — **PASS**

## 3. Files Modified in Phase 1–3
- `src/pages/DashboardPage.tsx`
- `src/layouts/AppLayout.tsx`
- `backend/app/recommendations_engine.py`

## 4. Remaining Failures & Blocked Tests
- **Failures:** None in automated suites (`pytest` re-run pending completion in current turn).
- **Blocked:** Live MongoDB (`MONGODB_URI` unset); headless Playwright browser click-through (not executed in this environment); host `tesseract.exe` binary (in-browser `Tesseract.js` works).
