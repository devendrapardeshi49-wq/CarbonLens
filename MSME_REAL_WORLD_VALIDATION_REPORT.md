# CarbonLens — Phase 3 Real-World MSME Validation Report (Prompt 9)

**Transparency Notice:** All four profiles below are **SYNTHETIC illustrative test businesses** created for controlled software validation (`validate_4_industries.py`). They are **NOT** real company records or industry survey averages.

## 1. Cross-Industry Calculation Summary (Single-Month Period `2026-11`)
| Test ID | Industry | S1 (kg) | S2 (kg) | S3 Partial (kg) | Total (kg CO₂e) | Incomplete Calcs | Energy Intensity | Carbon Intensity* | CTS | Active Recs | Top ROI Lever |
|---|---|---:|---:|---:|---:|---:|---|---|---:|---:|---|
| `VAL-MFG-01` | Manufacturing | 1,608.0 | 43,875.0 | 9,060.0 | **54,543.0** | 1 | `8.12 kWh/units` | `6.82 kg/units` | **51** | 9 | Packaging (`240.0%`) |
| `VAL-TEX-02` | Textiles | 2,144.0 | 64,125.0 | 1,020.0 | **67,289.0** | 1 | `3.80 kWh/meters` | `2.69 kg/meters` | **50** | 8 | Packaging (`250.0%`) |
| `VAL-FOOD-03` | Food Processing | 2,708.0 | 28,350.0 | 828.0 | **31,886.0** | 1 | `2.33 kWh/kg` | `1.77 kg/kg` | **51** | 8 | Packaging (`250.0%`) |
| `VAL-ENG-04` | Engineering Works | 536.0 | 14,850.0 | 5,375.0 | **20,761.0** | 1 | `6.88 kWh/units` | `6.49 kg/units` | **49** | 8 | LED Lighting (`154.92%`) |

*\*Functional units differ (`units`, `meters`, `kg`) and Scope 3 coverage is partial; do NOT rank industries directly by sustainability from these totals.*

## 2. Emission Factor Validation Table
| Activity | Industry | Activity Unit | Factor Value | Factor Unit | Source / Year | Geo | Status |
|---|---|---|---:|---|---|---|---|
| Grid Electricity | All | `kWh` | `0.675` | `kWh` | CEA v22.0 (FY 2025–26) | India | **VERIFIED** |
| Diesel (DG / Machinery) | All | `L` | `2.68` | `L` | IPCC 2006 / DEFRA 2025 | Global/India | **VERIFIED** |
| LPG | Food Proc. | `kg` | `2.95` | `kg` | IPCC 2006 / DEFRA 2025 | Global/India | **VERIFIED** |
| Hot-Rolled Steel | Mfg / Eng | `kg` | `2.15` | `kg` | Worldsteel proxy (2025) | India proxy | **UNVERIFIED** |
| Corrugated Packaging | Mfg / Food | `kg` | `0.92` | `kg` | DEFRA proxy (2025) | Global proxy | **UNVERIFIED** |
| Industrial Chemicals | Textiles | `INR` | `0.0085` | `INR` | EXIOBASE 3 placeholder (2024) | India | **UNVERIFIED** |
| Electronic Components | Mfg | `kg` | — | `INR` (`ef-spend-metals`) | Unit mismatch | India | **FLAGGED INCOMPLETE** |
| Fabric / Yarn | Textiles | `kg` | — | *(missing)* | No verified factor in DB | — | **FLAGGED INCOMPLETE (NOT INVENTED)** |
| Raw Agro Produce | Food Proc. | `kg` | — | *(missing)* | No verified factor in DB | — | **FLAGGED INCOMPLETE (NOT INVENTED)** |
| Welding Consumables | Eng | `kg` | — | *(missing)* | No verified factor in DB | — | **FLAGGED INCOMPLETE (NOT INVENTED)** |

## 3. Critical Validation Bug Caught & Fixed
- **Initial run:** `rec-waste` assumed `120 kg steel/unit` across *all* industries, producing absurd **`24,951%`–`77,991%` ROI** and suggesting steel scrap cuts to **Textiles** and **Food Processing**.
- **Fix applied** (`backend/app/recommendations_engine.py`): Scoped `rec-waste` strictly to HSN `72` steel docs or metal/manufacturing/engineering industries, with conservative caps (`min(annual_prod * 0.8, 40000)` kg/yr at ₹35/kg net scrap differential), and tightened `rec-packaging` fallback (`min(annual_prod * 0.25, 25000)` kg/yr).
- **Re-test result:** **PASS** — Textiles & Food no longer receive steel scrap recommendations, and all top ROIs fell into realistic SME ranges (`154.92%`–`250.0%`).

## 4. Missing Factors & Future Industry Extensions
- Dedicated physical-mass emission factors needed for: **cotton/synthetic yarn & fabric**, **Indian agro/food raw produce**, **electronic/machined components**, and **welding rods/shielding gas**.
- Refrigeration efficiency and process-boiler-specific recommendation templates are not yet separately parameterized (handled generally via VFD/machinery/fuel rules).
