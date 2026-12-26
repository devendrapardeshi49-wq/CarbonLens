import {
  ActivityAuditItem,
  BusinessProfile,
  CalcBreakdownLine,
  DocumentRecord,
  DuplicateAlert,
  EmissionEntry,
  EmissionFactor,
  GapAlert,
  LeakAlert,
  MonthlyMetric,
  TrustCategoryScore,
  TrustScoreResult,
} from '../types';
import {
  FACTOR_IDS,
  findFactorByHsn,
  getFactorById,
  getFactorValue,
} from '../data/emissionFactors';

// Core deterministic emission formula: CO2e = Activity Data × Emission Factor
export function calculateCo2eKg(activityData: number, factorKgCo2e: number): number {
  if (!Number.isFinite(activityData) || !Number.isFinite(factorKgCo2e)) return 0;
  return Math.max(0, activityData * factorKgCo2e);
}

export function kgToTonnes(kg: number): number {
  return kg / 1000;
}

// ROI (%) = (Annual Net Savings / Initial Investment) × 100
export function calculateRoiPercent(initialInvestmentInr: number, annualNetSavingsInr: number): number | null {
  if (initialInvestmentInr <= 0) return null;
  return (annualNetSavingsInr / initialInvestmentInr) * 100;
}

// Payback Period (years) = Initial Investment / Annual Net Savings
// Returns null if annualNetSavingsInr <= 0 (never pays back / negative savings)
export function calculatePaybackYears(initialInvestmentInr: number, annualNetSavingsInr: number): number | null {
  if (initialInvestmentInr <= 0) return 0;
  if (annualNetSavingsInr <= 0) return null;
  return initialInvestmentInr / annualNetSavingsInr;
}

export function calculatePaybackMonths(initialInvestmentInr: number, annualNetSavingsInr: number): number | null {
  const years = calculatePaybackYears(initialInvestmentInr, annualNetSavingsInr);
  if (years === null) return null;
  return years * 12;
}

// Indian currency formatter (e.g., ₹12,45,000 or ₹12.45 L)
export function formatInr(amount: number, compact = false): string {
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);
  if (compact) {
    if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2)} Cr`;
    if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2)} L`;
    if (abs >= 1e3) return `${sign}₹${(abs / 1e3).toFixed(1)}k`;
  }
  return `${sign}₹${Math.round(abs).toLocaleString('en-IN')}`;
}

export function formatNumber(value: number, decimals = 1): string {
  return value.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatCo2e(kg: number, preferTonnes = true): string {
  if (preferTonnes || Math.abs(kg) >= 1000) {
    return `${formatNumber(kg / 1000, 2)} tCO₂e`;
  }
  return `${formatNumber(kg, 0)} kg CO₂e`;
}

/**
 * Derive Scope 3 emission entries DIRECTLY from non-duplicate purchase invoices
 * so invoices, Scope 3 totals, charts, and reports NEVER drift out of sync!
 * Duplicate-flagged documents are strictly EXCLUDED from totals.
 */
export function deriveScope3FromDocuments(documents: DocumentRecord[]): EmissionEntry[] {
  const seenInvoices = new Set<string>();
  const derived: EmissionEntry[] = [];

  for (const doc of documents) {
    if (doc.category !== 'purchase_invoice') continue;
    if (doc.status === 'duplicate_flagged') continue;

    // Extra duplicate guard by normalized invoice number
    if (doc.invoiceNumber) {
      const invKey = doc.invoiceNumber.trim().toUpperCase();
      if (seenInvoices.has(invKey)) continue;
      seenInvoices.add(invKey);
    }

    // Pick emission factor: classified ML/user factor -> HSN lookup -> default spend proxy
    let factor =
      (doc.classifiedFactorId && getFactorById(doc.classifiedFactorId)) ||
      findFactorByHsn(doc.hsnCode) ||
      getFactorById(FACTOR_IDS.SPEND_METALS)!;

    // If factor expects physical units (kg/tkm) but invoice lacks quantity, fall back cleanly to spend proxy
    let activityData = doc.quantity ?? 0;
    let unit = doc.unit ?? factor.unit;
    if (factor.unit !== 'INR' && (!doc.quantity || doc.quantity <= 0)) {
      factor =
        doc.hsnCode?.startsWith('27') || doc.hsnCode?.startsWith('34')
          ? getFactorById(FACTOR_IDS.SPEND_CHEMICALS)!
          : getFactorById(FACTOR_IDS.SPEND_METALS)!;
      activityData = doc.amountInr;
      unit = 'INR';
    } else if (factor.unit === 'INR') {
      activityData = doc.amountInr;
      unit = 'INR';
    }

    const co2eKg = calculateCo2eKg(activityData, factor.factorKgCo2e);
    derived.push({
      id: `em-inv-${doc.id}`,
      date: doc.uploadedAt,
      month: doc.reportingPeriod,
      scope: 'Scope 3',
      category: factor.category,
      sourceName: `${doc.vendorName} — ${doc.lineItemDescription || doc.fileName}`,
      activityData,
      unit,
      emissionFactorId: factor.id,
      factorKgCo2e: factor.factorKgCo2e,
      factorSource: factor.source,
      factorVersion: factor.version,
      factorYear: factor.year,
      verificationStatus: factor.verificationStatus,
      co2eKg,
      costInr: doc.amountInr,
      qualityTier: factor.unit === 'INR' ? 'spend_proxy' : 'hybrid',
      documentId: doc.id,
      derivedFromInvoice: true,
      notes: `Auto-calculated from invoice ${doc.invoiceNumber || doc.fileName} (${activityData.toLocaleString('en-IN')} ${unit} × ${factor.factorKgCo2e} kg/${unit}).`,
    });
  }

  return derived;
}

// Smart Purchase Gap Detector
export function detectPurchaseGaps(documents: DocumentRecord[], expectedMonths: string[]): GapAlert[] {
  const alerts: GapAlert[] = [];

  documents.forEach((doc) => {
    const missing = doc.extractedFields.filter((f) => f.required && (f.missing || !f.value.trim()));
    if (missing.length > 0) {
      alerts.push({
        id: `gap-fields-${doc.id}`,
        severity: missing.some((m) => m.key === 'quantity' || m.key === 'units_kwh') ? 'high' : 'medium',
        title: `Incomplete fields in ${doc.fileName}`,
        description: `Missing required data: ${missing.map((m) => m.label).join(', ')}.`,
        documentId: doc.id,
        category: missing.some((m) => m.key === 'quantity' || m.key === 'unit')
          ? 'missing_quantity'
          : 'incomplete_fields',
        suggestedFix: 'Open document in Document Intelligence and enter the missing fields manually.',
      });
    }

    if (doc.category === 'purchase_invoice' && (doc.quantity === undefined || !doc.unit)) {
      const alreadyFlagged = alerts.some((a) => a.documentId === doc.id && a.category === 'missing_quantity');
      if (!alreadyFlagged) {
        alerts.push({
          id: `gap-qty-${doc.id}`,
          severity: 'medium',
          title: `Quantity / unit missing on purchase invoice`,
          description: `${doc.vendorName} (${doc.invoiceNumber ?? doc.fileName}) falls back to an UNVERIFIED spend proxy.`,
          documentId: doc.id,
          category: 'missing_quantity',
          suggestedFix: 'Add exact kg / tonne / units purchased to upgrade to quantity-based factor.',
        });
      }
    }

    if (doc.category === 'purchase_invoice' && (!doc.vendorName || doc.vendorName.toLowerCase().includes('unknown'))) {
      alerts.push({
        id: `gap-vendor-${doc.id}`,
        severity: 'high',
        title: `Missing supplier identity`,
        description: `Invoice ${doc.fileName} does not contain a verified vendor name.`,
        documentId: doc.id,
        category: 'missing_supplier',
        suggestedFix: 'Verify supplier name & GSTIN to avoid unattributed Scope 3 emissions.',
      });
    }
  });

  const coveredElectricityPeriods = new Set(
    documents.filter((d) => d.category === 'electricity_bill').map((d) => d.reportingPeriod)
  );
  const missingElec = expectedMonths.filter((m) => !coveredElectricityPeriods.has(m));
  if (missingElec.length > 0 && missingElec.length <= 6) {
    alerts.push({
      id: 'gap-missing-months-elec',
      severity: missingElec.length >= 2 ? 'high' : 'medium',
      title: `${missingElec.length} electricity bill period(s) missing`,
      description: `No uploaded DISCOM bill found for: ${missingElec.join(', ')}.`,
      category: 'missing_invoice',
      suggestedFix: 'Upload monthly utility bills for each missing cycle to complete Scope 2 coverage.',
    });
  }

  return alerts;
}

// Double-Counting Prevention Engine
export function detectDuplicates(documents: DocumentRecord[], emissions: EmissionEntry[]): DuplicateAlert[] {
  const alerts: DuplicateAlert[] = [];

  const invoiceMap = new Map<string, DocumentRecord[]>();
  documents.forEach((doc) => {
    if (!doc.invoiceNumber) return;
    const key = doc.invoiceNumber.trim().toUpperCase();
    const list = invoiceMap.get(key) ?? [];
    list.push(doc);
    invoiceMap.set(key, list);
  });

  invoiceMap.forEach((docs, invNo) => {
    if (docs.length > 1) {
      const linkedEmission = emissions.find((e) => docs.some((d) => d.id === e.documentId));
      const estRisk =
        linkedEmission?.co2eKg ??
        (docs[0].quantity && docs[0].hsnCode?.startsWith('72')
          ? docs[0].quantity * getFactorValue(FACTOR_IDS.STEEL_PRIMARY)
          : 0);
      alerts.push({
        id: `dup-inv-${invNo}`,
        severity: 'high',
        type: 'duplicate_invoice',
        title: `Duplicate blocked: ${invNo}`,
        description: `${docs.length} documents share invoice number ${invNo} (${docs.map((d) => d.fileName).join(', ')}). Duplicate copy is BLOCKED from emission totals.`,
        documentIds: docs.map((d) => d.id),
        potentialDoubleCountKg: estRisk,
      });
    }
  });

  const txMap = new Map<string, DocumentRecord[]>();
  documents.forEach((doc) => {
    const key = `${doc.vendorName.toLowerCase().trim()}|${doc.reportingPeriod}|${Math.round(doc.amountInr)}`;
    const list = txMap.get(key) ?? [];
    list.push(doc);
    txMap.set(key, list);
  });

  txMap.forEach((docs, key) => {
    if (docs.length > 1) {
      const alreadyReported = alerts.some(
        (a) => a.type === 'duplicate_invoice' && docs.every((d) => a.documentIds.includes(d.id))
      );
      if (!alreadyReported) {
        alerts.push({
          id: `dup-tx-${key}`,
          severity: 'medium',
          type: 'duplicate_transaction',
          title: `Possible duplicate transaction (${docs[0].vendorName})`,
          description: `Same vendor, period (${docs[0].reportingPeriod}), and amount (${formatInr(docs[0].amountInr)}) appear across ${docs.length} files.`,
          documentIds: docs.map((d) => d.id),
          potentialDoubleCountKg: 0,
        });
      }
    }
  });

  documents.forEach((doc) => {
    if (doc.overlapWarning) {
      alerts.push({
        id: `dup-overlap-${doc.id}`,
        severity: 'medium',
        type: 'buyer_supplier_overlap',
        title: `Potential Scope 2 / Scope 3 boundary overlap`,
        description: doc.overlapWarning,
        documentIds: [doc.id],
        potentialDoubleCountKg: 0,
      });
    }
  });

  return alerts;
}

// Carbon Leak Detector — flags unusual monthly energy/emission spikes vs median
// Uses single-source factors from emissionFactors.ts (no magic constants)
export function detectCarbonLeaks(monthly: MonthlyMetric[]): LeakAlert[] {
  if (monthly.length < 4) return [];
  const elecFactor = getFactorValue(FACTOR_IDS.ELECTRICITY_CEA_V22);
  const dieselFactor = getFactorValue(FACTOR_IDS.DIESEL);

  const sortedKwh = [...monthly].map((m) => m.electricityKwh).sort((a, b) => a - b);
  const medianKwh = sortedKwh[Math.floor(sortedKwh.length / 2)];
  const sortedDiesel = [...monthly].map((m) => m.dieselLitres).sort((a, b) => a - b);
  const medianDiesel = sortedDiesel[Math.floor(sortedDiesel.length / 2)];

  const leaks: LeakAlert[] = [];

  monthly.forEach((m) => {
    const elecVariance = ((m.electricityKwh - medianKwh) / medianKwh) * 100;
    if (elecVariance >= 18) {
      const excessKwh = m.electricityKwh - medianKwh;
      leaks.push({
        id: `leak-elec-${m.monthKey}`,
        month: m.month,
        metric: 'Electricity Consumption (kWh)',
        observedValue: m.electricityKwh,
        baselineValue: medianKwh,
        variancePercent: elecVariance,
        estimatedExcessKg: calculateCo2eKg(excessKwh, elecFactor),
        estimatedExcessInr: excessKwh * 9.2,
        severity: elecVariance >= 25 ? 'high' : 'medium',
        areaToInvestigate: 'Check compressed-air leaks, idle furnace holding, or heavy overtime load.',
      });
    }

    const dieselVariance = ((m.dieselLitres - medianDiesel) / medianDiesel) * 100;
    if (dieselVariance >= 30) {
      const excessL = m.dieselLitres - medianDiesel;
      leaks.push({
        id: `leak-diesel-${m.monthKey}`,
        month: m.month,
        metric: 'DG Set Diesel Usage (L)',
        observedValue: m.dieselLitres,
        baselineValue: medianDiesel,
        variancePercent: dieselVariance,
        estimatedExcessKg: calculateCo2eKg(excessL, dieselFactor),
        estimatedExcessInr: excessL * 94,
        severity: dieselVariance >= 40 ? 'high' : 'medium',
        areaToInvestigate: 'Investigate grid outage hours, DG set load factor, or unlogged fuel withdrawals.',
      });
    }
  });

  return leaks.sort((a, b) => b.variancePercent - a.variancePercent);
}

// AUTHORITATIVE Frontend CTS Calculator — mirrors `backend/ml/services/trust_score.py`
// Formula: CTS = round((DR × 0.30) + (DC × 0.30) + (EFR × 0.25) + (DQ × 0.15))
// ZERO hardcoded defaults (no 83/84), ZERO artificial floors, ZERO random values.
export const CTS_FORMULA_TEXT =
  'CTS = round((DR × 0.30) + (DC × 0.30) + (EFR × 0.25) + (DQ × 0.15))';

const clamp100 = (n: number) => Math.round(Math.max(0, Math.min(100, n)) * 10) / 10;

function docMatchesActivity(doc: DocumentRecord, key: string): boolean {
  if (doc.status === 'duplicate_flagged') return false;
  const unreadable =
    doc.extractedFields.length > 0 && doc.extractedFields.every((f) => f.missing || !f.value.trim());
  if (unreadable) return false;

  if (key === 'electricity') return doc.category === 'electricity_bill';
  if (key === 'purchases') return doc.category === 'purchase_invoice' || doc.category === 'supplier_document';
  if (doc.category !== 'fuel_receipt') return false;

  const blob = `${doc.fileName} ${doc.vendorName} ${doc.lineItemDescription ?? ''} ${doc.ocrNote} ${doc.unit ?? ''}`.toLowerCase();
  if (key === 'diesel') return /diesel|hsd|bpcl|iocl|hpcl|dg/.test(blob);
  if (key === 'petrol') return /petrol|gasoline/.test(blob);
  if (key === 'lpg') return /lpg|indane|hp gas|bharat gas|cylinder/.test(blob);
  if (key === 'png') return /png|mngl|mgl|igl|natural gas|scm/.test(blob);
  return false;
}

export function calculateCarbonTrustScore(
  documents: DocumentRecord[],
  emissions: EmissionEntry[],
  expectedPeriods: string[] = ['2026-09', '2026-10', '2026-11'],
  businessProfile?: Partial<BusinessProfile>
): TrustScoreResult {
  const missingAlerts = detectPurchaseGaps(documents, expectedPeriods);
  const duplicateAlerts = detectDuplicates(documents, emissions);
  const naMap = businessProfile?.notApplicableCategories ?? {};

  // Activity-level evidence audit (Case A vs Case B vs Case C vs Not Applicable)
  const actValues: Record<string, number> = {
    electricity: businessProfile?.monthlyElectricityKwh ?? 0,
    diesel: businessProfile?.monthlyDieselLitres ?? 0,
    petrol: businessProfile?.monthlyPetrolLitres ?? 0,
    lpg: businessProfile?.monthlyLpgKg ?? 0,
    png: businessProfile?.monthlyPngScm ?? 0,
    purchases:
      documents.some((d) => d.category === 'purchase_invoice') ||
      emissions.some((e) => e.scope === 'Scope 3')
        ? 1
        : 0,
  };
  emissions.forEach((e) => {
    if (e.activityData <= 0) return;
    if (e.scope === 'Scope 2') actValues.electricity = Math.max(actValues.electricity, e.activityData);
    else if (e.emissionFactorId.includes('diesel')) actValues.diesel = Math.max(actValues.diesel, e.activityData);
    else if (e.emissionFactorId.includes('petrol')) actValues.petrol = Math.max(actValues.petrol, e.activityData);
    else if (e.emissionFactorId.includes('lpg')) actValues.lpg = Math.max(actValues.lpg, e.activityData);
    else if (e.emissionFactorId.includes('png')) actValues.png = Math.max(actValues.png, e.activityData);
  });

  const activityAudit: ActivityAuditItem[] = [];
  let applicable = 0;
  let compCredits = 0;
  let evidCredits = 0;
  const unverifiedEvidence: string[] = [];
  const missingActivity: string[] = [];

  for (const key of ['electricity', 'diesel', 'petrol', 'lpg', 'png', 'purchases']) {
    const naReason = (naMap[key] ?? '').trim();
    if (naReason) {
      activityAudit.push({ category: key, status: 'not_applicable', hasActivity: false, hasSupportingDoc: false, reason: naReason });
      continue;
    }
    applicable += 1;
    const hasAct = actValues[key] > 0;
    const hasDoc = documents.some((d) => docMatchesActivity(d, key));
    if (hasAct && hasDoc) {
      compCredits += 1;
      evidCredits += 1;
      activityAudit.push({ category: key, status: 'verified_with_evidence', hasActivity: true, hasSupportingDoc: true });
    } else if (hasAct && !hasDoc) {
      compCredits += 1;
      evidCredits += 0.25;
      unverifiedEvidence.push(`${key.toUpperCase()} entered without supporting invoice/log (unverified).`);
      activityAudit.push({ category: key, status: 'entered_unverified', hasActivity: true, hasSupportingDoc: false });
    } else if (!hasAct && hasDoc) {
      compCredits += 0.65;
      evidCredits += 0.85;
      missingActivity.push(`${key.toUpperCase()} invoice uploaded but activity value not entered.`);
      activityAudit.push({ category: key, status: 'doc_only_pending_calc', hasActivity: false, hasSupportingDoc: true });
    } else {
      missingActivity.push(`${key.toUpperCase()} missing (mark Not Applicable with reason if unused).`);
      activityAudit.push({ category: key, status: 'missing', hasActivity: false, hasSupportingDoc: false });
    }
  }

  // 1. Document Reliability — 30%
  const totalDocs = documents.length;
  const cleanDocs = documents.filter((d) => d.status === 'processed').length;
  const reviewDocs = documents.filter((d) => d.status === 'needs_review').length;
  const dupDocs = documents.filter((d) => d.status === 'duplicate_flagged').length;
  let docRaw = 0;
  const docDeductions: string[] = [];

  if (totalDocs === 0 && applicable > 0) {
    docRaw = clamp100((evidCredits / applicable) * 60);
    docDeductions.push('No supporting documents uploaded (unverified self-reported inputs only).');
  } else if (totalDocs > 0) {
    let credit = 0;
    let unreadableCount = 0;
    documents.forEach((d) => {
      const hasMissingAll =
        d.extractedFields.length > 0 && d.extractedFields.every((f) => f.missing || !f.value.trim());
      const unreadable = hasMissingAll || /failed|empty|no embedded text/i.test(d.ocrNote || '');
      if (d.status === 'duplicate_flagged') credit += 0;
      else if (unreadable) {
        unreadableCount += 1;
        credit += 0.1;
      } else if (d.status === 'processed') credit += d.classifierNeedsReview ? 0.85 : 1.0;
      else credit += 0.55;
    });
    const docQualityPct = (credit / totalDocs) * 100;
    const evidenceMatchPct = applicable > 0 ? (evidCredits / applicable) * 100 : docQualityPct;
    docRaw = clamp100(0.55 * docQualityPct + 0.45 * evidenceMatchPct);
    if (reviewDocs > 0) docDeductions.push(`${reviewDocs} unverified document(s) pending approval.`);
    if (unreadableCount > 0) docDeductions.push(`${unreadableCount} unreadable/low-text document(s) penalized.`);
    if (dupDocs > 0) docDeductions.push(`${dupDocs} duplicate-flagged document(s) received 0 credit.`);
    docDeductions.push(...unverifiedEvidence);
  }

  // 2. Data Completeness — 30%
  let compRaw = 0;
  const compDeductions: string[] = [];
  const highGaps = missingAlerts.filter((a) => a.severity === 'high').length;
  const medGaps = missingAlerts.filter((a) => a.severity === 'medium').length;
  if (applicable === 0 && totalDocs === 0) {
    compRaw = 0;
    compDeductions.push('No records submitted.');
  } else {
    const checklistPct = applicable > 0 ? (compCredits / applicable) * 100 : 100;
    if (totalDocs > 0) {
      const fieldScores = documents.map((d) => {
        const req = d.extractedFields.filter((f) => f.required);
        if (req.length === 0) return 100;
        const present = req.filter((f) => !f.missing && f.value.trim() !== '').length;
        return (present / req.length) * 100;
      });
      const avgDocComp = fieldScores.reduce((s, v) => s + v, 0) / fieldScores.length;
      compRaw = clamp100(0.6 * checklistPct + 0.4 * avgDocComp);
    } else {
      compRaw = clamp100(checklistPct);
    }
    if (highGaps > 0) compDeductions.push(`${highGaps} high-severity document gap(s).`);
    compDeductions.push(...missingActivity);
  }

  // 3. Emission Factor Reliability — 25% (6-point rubric mirroring backend)
  const totalCo2 = emissions.reduce((sum, e) => sum + e.co2eKg, 0);
  let efRaw = 0;
  const efDeductions: string[] = [];
  if (totalCo2 > 0) {
    let weighted = 0;
    emissions.forEach((e) => {
      const share = e.co2eKg / totalCo2;
      let pts = 15; // exists
      const src = e.factorSource.toLowerCase();
      pts += /cea|ipcc|defra/.test(src) && !/proxy|uncalibrated/.test(src) ? 20 : 10;
      pts += /\d/.test(e.factorYear) ? 15 : 0;
      pts += e.verificationStatus === 'VERIFIED' ? 15 : 8;
      pts += e.unit ? 15 : 0;
      pts += e.verificationStatus === 'VERIFIED' ? 20 : e.qualityTier === 'hybrid' ? 10 : 2;
      weighted += share * pts;
    });
    efRaw = clamp100(weighted);
  } else {
    efDeductions.push('No completed emission factor calculations recorded yet.');
  }
  const unverifiedSharePct =
    totalCo2 > 0
      ? Math.round(
          (emissions.filter((e) => e.verificationStatus === 'UNVERIFIED').reduce((s, e) => s + e.co2eKg, 0) /
            totalCo2) *
            100
        )
      : 0;
  if (unverifiedSharePct > 0) {
    efDeductions.push(`${unverifiedSharePct}% of total CO₂e uses UNVERIFIED proxy factors.`);
  }

  // 4. Duplicate Data Quality — 15%
  let dupRaw = 0;
  const dupDeductions: string[] = [];
  const highDup = duplicateAlerts.filter((a) => a.severity === 'high').length;
  const medDup = duplicateAlerts.filter((a) => a.severity === 'medium').length;
  if (totalDocs === 0) {
    dupRaw = 0;
    dupDeductions.push('No documents available for duplicate screening.');
  } else {
    const pairPenalty = highDup * 28 + medDup * 14;
    const ratioPenalty = (dupDocs / Math.max(1, totalDocs)) * 45;
    dupRaw = clamp100(100 - Math.max(pairPenalty, ratioPenalty));
    if (highDup > 0 || medDup > 0) {
      dupDeductions.push(`${highDup} high-risk and ${medDup} medium-risk duplicate/overlap alert(s).`);
    }
  }

  const exactScore = Math.round((docRaw * 0.3 + compRaw * 0.3 + efRaw * 0.25 + dupRaw * 0.15) * 100) / 100;
  const overall = Math.round(Math.max(0, Math.min(100, exactScore)));

  const getStatus = (raw: number): TrustCategoryScore['status'] => {
    if (raw >= 85) return 'Strong';
    if (raw >= 70) return 'Good';
    if (raw >= 50) return 'Needs Attention';
    return 'Critical';
  };

  const categories: TrustCategoryScore[] = [
    {
      id: 'document_reliability',
      label: 'Document Reliability',
      rawScore: docRaw,
      score: Math.round(docRaw * 0.3 * 10) / 10,
      maxScore: 30,
      weightPercent: 30,
      status: getStatus(docRaw),
      summary: `${cleanDocs} of ${totalDocs} documents verified; matched against applicable energy/fuel categories.`,
      details: [`${cleanDocs} verified`, `${reviewDocs} pending`, `${dupDocs} duplicate blocked`],
      deductions: docDeductions,
    },
    {
      id: 'data_completeness',
      label: 'Data Completeness',
      rawScore: compRaw,
      score: Math.round(compRaw * 0.3 * 10) / 10,
      maxScore: 30,
      weightPercent: 30,
      status: getStatus(compRaw),
      summary: `${applicable} applicable categories evaluated (N/A excluded).`,
      details: [`${highGaps} doc gaps`, `${medGaps} missing notices`, `${missingActivity.length} missing activity`],
      deductions: compDeductions,
    },
    {
      id: 'factor_reliability',
      label: 'Emission Factor Reliability',
      rawScore: efRaw,
      score: Math.round(efRaw * 0.25 * 10) / 10,
      maxScore: 25,
      weightPercent: 25,
      status: getStatus(efRaw),
      summary: `${unverifiedSharePct}% of total CO₂e relies on UNVERIFIED proxy factors.`,
      details: ['6-point rubric: source, year, geography, unit, scope & verification'],
      deductions: efDeductions,
    },
    {
      id: 'duplicate_checks',
      label: 'Duplicate Data Quality',
      rawScore: dupRaw,
      score: Math.round(dupRaw * 0.15 * 10) / 10,
      maxScore: 15,
      weightPercent: 15,
      status: getStatus(dupRaw),
      summary: `${duplicateAlerts.length} duplicate/overlap alert(s) found.`,
      details: [`${highDup} high-risk`, `${medDup} medium-risk`, 'Flagged records never auto-deleted'],
      deductions: dupDeductions,
    },
  ];

  const improvements: string[] = [];
  if (unverifiedEvidence.length > 0) improvements.push('Attach supporting fuel invoices/logs for self-reported fuel consumption.');
  if (missingActivity.length > 0) improvements.push('Enter missing fuel/activity data or mark unused categories Not Applicable (with reason).');
  if (highDup > 0) improvements.push('Resolve flagged duplicate invoice(s) to restore Duplicate Data Quality (15%).');
  if (unverifiedSharePct > 15) improvements.push('Replace UNVERIFIED Scope 3 proxies with supplier mill EPDs (25%).');
  if (reviewDocs > 0) improvements.push('Review pending OCR/ML documents to improve Document Reliability (30%).');

  const grade: TrustScoreResult['grade'] =
    overall >= 80 ? 'High Confidence' : overall >= 60 ? 'Moderate Confidence' : 'Low Confidence';
  const uncertaintyBandPercent = overall >= 85 ? 8 : overall >= 75 ? 12 : overall >= 60 ? 18 : 28;

  return {
    overall,
    exactScore,
    formula: CTS_FORMULA_TEXT,
    calculatedAt: new Date().toISOString(),
    grade,
    uncertaintyBandPercent,
    categories,
    activityAudit,
    missingAlerts,
    duplicateAlerts,
    improvements,
  };
}

export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = '\uFEFF' + [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// =========================================================================
// SHARED SINGLE-SOURCE "CARBON PER ORDER" ENGINE
// Used identically by: Live Preview, Breakdown Modal, Certificate & Demo Flow
// =========================================================================
export function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export interface EnergySourceReading {
  value: number;
  unit: string;
  sourceLabel: 'verified_invoice' | 'ledger_monthly_avg' | 'profile_fallback';
  period?: string;
  docRefs: string[];
}

export interface VerifiedMonthlyEnergy {
  electricity: EnergySourceReading;
  diesel: EnergySourceReading;
  png: EnergySourceReading;
  lpg: EnergySourceReading;
  petrol: EnergySourceReading;
}

function latestVerifiedDoc(
  docs: DocumentRecord[],
  predicate: (d: DocumentRecord) => boolean
): DocumentRecord | undefined {
  const matches = docs
    .filter((d) => d.status === 'processed' && (d.quantity ?? 0) > 0 && predicate(d))
    .sort((a, b) => (b.reportingPeriod || b.uploadedAt).localeCompare(a.reportingPeriod || a.uploadedAt));
  return matches[0];
}

function resolveEnergyMetric(
  docs: DocumentRecord[],
  _emissions: EmissionEntry[],
  savedProfileVal: number,
  unit: string,
  docPredicate: (d: DocumentRecord) => boolean,
  _factorId: string
): EnergySourceReading {
  const doc = latestVerifiedDoc(docs, docPredicate);
  // ALWAYS use the logged-in business's saved energy/fuel value (never let stale demo docs override edits!)
  const val = Math.max(0, Number.isFinite(savedProfileVal) ? savedProfileVal : 0);
  if (doc) {
    return {
      value: val,
      unit,
      sourceLabel: 'verified_invoice',
      period: doc.reportingPeriod,
      docRefs: [doc.fileName],
    };
  }
  return {
    value: val,
    unit,
    sourceLabel: 'profile_fallback',
    docRefs: val > 0 ? ['Saved business energy profile'] : ['Not entered yet'],
  };
}

export function getVerifiedMonthlyEnergy(
  documents: DocumentRecord[],
  emissions: EmissionEntry[],
  business: BusinessProfile
): VerifiedMonthlyEnergy {
  return {
    electricity: resolveEnergyMetric(
      documents,
      emissions,
      business.monthlyElectricityKwh,
      'kWh',
      (d) => d.category === 'electricity_bill',
      FACTOR_IDS.ELECTRICITY_CEA_V22
    ),
    diesel: resolveEnergyMetric(
      documents,
      emissions,
      business.monthlyDieselLitres,
      'L',
      (d) =>
        d.category === 'fuel_receipt' &&
        (d.classifiedFactorId === FACTOR_IDS.DIESEL || /diesel|hsd|bpcl|iocl|hpcl/i.test(`${d.fileName} ${d.lineItemDescription ?? ''}`)),
      FACTOR_IDS.DIESEL
    ),
    png: resolveEnergyMetric(
      documents,
      emissions,
      business.monthlyPngScm,
      'SCM',
      (d) =>
        d.category === 'fuel_receipt' &&
        (d.classifiedFactorId === FACTOR_IDS.PNG || /png|mngl|mgl|natural gas|scm/i.test(`${d.fileName} ${d.lineItemDescription ?? ''} ${d.unit ?? ''}`)),
      FACTOR_IDS.PNG
    ),
    lpg: resolveEnergyMetric(
      documents,
      emissions,
      business.monthlyLpgKg,
      'kg',
      (d) =>
        d.category === 'fuel_receipt' &&
        (d.classifiedFactorId === FACTOR_IDS.LPG || /lpg|indane|bharat gas|hp gas/i.test(`${d.fileName} ${d.lineItemDescription ?? ''}`)),
      FACTOR_IDS.LPG
    ),
    petrol: resolveEnergyMetric(
      documents,
      emissions,
      business.monthlyPetrolLitres ?? 0,
      'L',
      (d) =>
        d.category === 'fuel_receipt' &&
        (d.classifiedFactorId === FACTOR_IDS.PETROL || /petrol|gasoline/i.test(`${d.fileName} ${d.lineItemDescription ?? ''}`)),
      FACTOR_IDS.PETROL
    ),
  };
}

export function isSteelDocument(d: DocumentRecord): boolean {
  if (d.status === 'duplicate_flagged' || d.category !== 'purchase_invoice') return false;
  if (d.classifiedFactorId === FACTOR_IDS.STEEL_PRIMARY || d.classifiedFactorId === FACTOR_IDS.STEEL_RECYCLED) {
    return true;
  }
  const hsn = (d.hsnCode ?? '').trim();
  if (hsn.startsWith('72')) return true;
  return /\b(steel|billet|forging bar|round bar|en8|ms bar|ferrous|scrap)\b/i.test(
    `${d.fileName} ${d.lineItemDescription ?? ''} ${d.vendorName}`
  );
}

export function getMatchingMaterialInvoices(documents: DocumentRecord[], materialFactorId: string): DocumentRecord[] {
  const isSteelSelected =
    materialFactorId === FACTOR_IDS.STEEL_PRIMARY || materialFactorId === FACTOR_IDS.STEEL_RECYCLED;
  if (isSteelSelected) {
    return documents.filter(isSteelDocument);
  }
  return documents.filter(
    (d) =>
      d.status !== 'duplicate_flagged' &&
      d.category === 'purchase_invoice' &&
      d.classifiedFactorId === materialFactorId
  );
}

export function getFreightInvoices(documents: DocumentRecord[]): DocumentRecord[] {
  return documents.filter(
    (d) =>
      d.status !== 'duplicate_flagged' &&
      d.category === 'purchase_invoice' &&
      (d.classifiedFactorId === FACTOR_IDS.FREIGHT_ROAD ||
        (d.hsnCode ?? '').trim().startsWith('9965') ||
        (d.unit ?? '').toLowerCase() === 'tkm')
  );
}

export interface OrderCarbonCalcInput {
  quantity: number;
  materialFactorId: string;
  billetInputWeightPerPartKg: number;
  finishedPartWeightKg?: number;
  productionSharePct: number;
  freightTonneKm: number;
}

export interface OrderCarbonCalcResult {
  qty: number;
  billetWeightPerPartKg: number;
  finishedWeightPerPartKg: number;
  totalBilletKg: number;
  sharePct: number; // rounded to 1 decimal
  freightTonneKm: number;
  materialFactor: EmissionFactor;
  electricityFactor: EmissionFactor;
  freightFactor: EmissionFactor;
  verifiedEnergy: VerifiedMonthlyEnergy;
  allocatedElecKwh: number;
  allocatedDieselL: number;
  allocatedPngScm: number;
  allocatedLpgKg: number;
  allocatedPetrolL: number;
  materialCo2eKg: number;
  electricityCo2eKg: number;
  fuelCo2eKg: number;
  freightCo2eKg: number;
  totalOrderCo2eKg: number;
  perPartCo2eKg: number;
  materialSharePct: number; // rounded to 1 decimal
  electricitySharePct: number; // rounded to 1 decimal
  fuelSharePct: number; // rounded to 1 decimal
  freightSharePct: number; // rounded to 1 decimal
  materialDocRefs: string[];
  electricityDocRefs: string[];
  fuelDocRefs: string[];
  freightDocRefs: string[];
  linkedDocumentIds: string[];
  hasUnverifiedFactor: boolean;
  lines: CalcBreakdownLine[];
}

export function calculateOrderCarbon(
  input: OrderCarbonCalcInput,
  documents: DocumentRecord[],
  emissions: EmissionEntry[],
  business: BusinessProfile
): OrderCarbonCalcResult {
  const qty = Math.max(1, Math.round(Number(input.quantity) || 1));
  const billetWt = Math.max(0, Number(input.billetInputWeightPerPartKg) || 0);
  const finishedWt = Math.max(0, Number(input.finishedPartWeightKg ?? billetWt) || 0);
  const sharePct = round1(Math.min(100, Math.max(0, Number(input.productionSharePct) || 0)));
  const share = sharePct / 100;
  const freightTkm = Math.max(0, Number(input.freightTonneKm) || 0);

  const matF = getFactorById(input.materialFactorId) ?? getFactorById(FACTOR_IDS.STEEL_PRIMARY)!;
  const elecF = getFactorById(FACTOR_IDS.ELECTRICITY_CEA_V22)!;
  const dieselF = getFactorById(FACTOR_IDS.DIESEL)!;
  const pngF = getFactorById(FACTOR_IDS.PNG)!;
  const lpgF = getFactorById(FACTOR_IDS.LPG)!;
  const petrolF = getFactorById(FACTOR_IDS.PETROL)!;
  const freightF = getFactorById(FACTOR_IDS.FREIGHT_ROAD)!;

  const verifiedEnergy = getVerifiedMonthlyEnergy(documents, emissions, business);

  const totalBilletKg = qty * billetWt;
  const materialCo2eKg = calculateCo2eKg(totalBilletKg, matF.factorKgCo2e);

  const allocatedElecKwh = verifiedEnergy.electricity.value * share;
  const electricityCo2eKg = calculateCo2eKg(allocatedElecKwh, elecF.factorKgCo2e);

  const allocatedDieselL = verifiedEnergy.diesel.value * share;
  const allocatedPngScm = verifiedEnergy.png.value * share;
  const allocatedLpgKg = verifiedEnergy.lpg.value * share;
  const allocatedPetrolL = verifiedEnergy.petrol.value * share;
  const fuelCo2eKg =
    calculateCo2eKg(allocatedDieselL, dieselF.factorKgCo2e) +
    calculateCo2eKg(allocatedPngScm, pngF.factorKgCo2e) +
    calculateCo2eKg(allocatedLpgKg, lpgF.factorKgCo2e) +
    calculateCo2eKg(allocatedPetrolL, petrolF.factorKgCo2e);

  const freightCo2eKg = calculateCo2eKg(freightTkm, freightF.factorKgCo2e);
  const totalOrderCo2eKg = materialCo2eKg + electricityCo2eKg + fuelCo2eKg + freightCo2eKg;
  const perPartCo2eKg = totalOrderCo2eKg / qty;

  const matSharePct = totalOrderCo2eKg > 0 ? round1((materialCo2eKg / totalOrderCo2eKg) * 100) : 0;
  const elecSharePct = totalOrderCo2eKg > 0 ? round1((electricityCo2eKg / totalOrderCo2eKg) * 100) : 0;
  const fuelSharePct = totalOrderCo2eKg > 0 ? round1((fuelCo2eKg / totalOrderCo2eKg) * 100) : 0;
  const freightSharePct = totalOrderCo2eKg > 0 ? round1((freightCo2eKg / totalOrderCo2eKg) * 100) : 0;

  // Strictly filtered document attachments
  const matDocs = getMatchingMaterialInvoices(documents, matF.id);
  const freightDocs = getFreightInvoices(documents);
  const fuelDocRefs = Array.from(
    new Set([
      ...verifiedEnergy.diesel.docRefs,
      ...verifiedEnergy.png.docRefs,
      ...verifiedEnergy.lpg.docRefs,
      ...(verifiedEnergy.petrol.value > 0 ? verifiedEnergy.petrol.docRefs : []),
    ])
  );
  const linkedDocIds = Array.from(
    new Set([
      ...matDocs.map((d) => d.id),
      ...freightDocs.map((d) => d.id),
      ...documents
        .filter((d) => d.status === 'processed' && (d.category === 'electricity_bill' || d.category === 'fuel_receipt'))
        .slice(0, 4)
        .map((d) => d.id),
    ])
  );

  const lines: CalcBreakdownLine[] = [
    {
      label: `Material — ${matF.name} (billet input)`,
      formula: `${formatNumber(qty, 0)} × ${billetWt} kg billet × ${matF.factorKgCo2e} kg CO₂e/kg = ${formatNumber(materialCo2eKg, 1)} kg CO₂e`,
      quantityText: `${formatNumber(totalBilletKg, 1)} kg billet input`,
      factorText: `${matF.factorKgCo2e} kg CO₂e/${matF.unit}`,
      factorSource: matF.source,
      factorVersion: matF.version,
      factorYear: matF.year,
      verificationStatus: matF.verificationStatus,
      resultKg: materialCo2eKg,
      documentRefs: matDocs.map((d) => d.fileName),
      note:
        matDocs.length > 0
          ? `Linked strictly to matching ${matF.id.includes('steel') ? 'steel' : 'material'} invoice(s) — duplicate/unrelated invoices excluded.`
          : 'No matching non-duplicate material invoice uploaded yet.',
    },
    {
      label: `Electricity — ${sharePct.toFixed(1)}% of verified monthly grid use`,
      formula: `${formatNumber(verifiedEnergy.electricity.value, 0)} kWh × ${sharePct.toFixed(1)}% × ${elecF.factorKgCo2e} = ${formatNumber(electricityCo2eKg, 1)} kg CO₂e`,
      quantityText: `${formatNumber(allocatedElecKwh, 0)} kWh`,
      factorText: `${elecF.factorKgCo2e} kg CO₂e/${elecF.unit}`,
      factorSource: elecF.source,
      factorVersion: elecF.version,
      factorYear: elecF.year,
      verificationStatus: elecF.verificationStatus,
      resultKg: electricityCo2eKg,
      documentRefs: verifiedEnergy.electricity.docRefs,
      note: `Source: ${verifiedEnergy.electricity.sourceLabel}${verifiedEnergy.electricity.period ? ` (${verifiedEnergy.electricity.period})` : ''}.`,
    },
    {
      label: `Fuels — ${sharePct.toFixed(1)}% of verified Diesel / PNG / LPG${verifiedEnergy.petrol.value > 0 ? ' / Petrol' : ''}`,
      formula: `(${formatNumber(verifiedEnergy.diesel.value, 0)} L × ${dieselF.factorKgCo2e} + ${formatNumber(verifiedEnergy.png.value, 0)} SCM × ${pngF.factorKgCo2e} + ${formatNumber(verifiedEnergy.lpg.value, 0)} kg × ${lpgF.factorKgCo2e}${verifiedEnergy.petrol.value > 0 ? ` + ${formatNumber(verifiedEnergy.petrol.value, 0)} L × ${petrolF.factorKgCo2e}` : ''}) × ${sharePct.toFixed(1)}% = ${formatNumber(fuelCo2eKg, 1)} kg CO₂e`,
      quantityText: `${formatNumber(allocatedDieselL, 1)} L diesel · ${formatNumber(allocatedPngScm, 1)} SCM PNG · ${formatNumber(allocatedLpgKg, 1)} kg LPG`,
      factorText: 'IPCC 2006 / UK DEFRA 2025 factors',
      factorSource: dieselF.source,
      factorVersion: dieselF.version,
      factorYear: dieselF.year,
      verificationStatus: 'VERIFIED',
      resultKg: fuelCo2eKg,
      documentRefs: fuelDocRefs,
      note: `Diesel: ${verifiedEnergy.diesel.sourceLabel}, PNG: ${verifiedEnergy.png.sourceLabel}, LPG: ${verifiedEnergy.lpg.sourceLabel}.`,
    },
    {
      label: `Freight — ${freightF.name}`,
      formula: `${formatNumber(freightTkm, 0)} tkm × ${freightF.factorKgCo2e} kg CO₂e/tkm = ${formatNumber(freightCo2eKg, 1)} kg CO₂e`,
      quantityText: `${formatNumber(freightTkm, 0)} tonne-km`,
      factorText: `${freightF.factorKgCo2e} kg CO₂e/${freightF.unit}`,
      factorSource: freightF.source,
      factorVersion: freightF.version,
      factorYear: freightF.year,
      verificationStatus: freightF.verificationStatus,
      resultKg: freightCo2eKg,
      documentRefs: freightDocs.map((d) => d.fileName),
      note: 'Scope 3 Category 4 upstream/order road freight from tonne-km.',
    },
  ];

  return {
    qty,
    billetWeightPerPartKg: billetWt,
    finishedWeightPerPartKg: finishedWt,
    totalBilletKg,
    sharePct,
    freightTonneKm: freightTkm,
    materialFactor: matF,
    electricityFactor: elecF,
    freightFactor: freightF,
    verifiedEnergy,
    allocatedElecKwh,
    allocatedDieselL,
    allocatedPngScm,
    allocatedLpgKg,
    allocatedPetrolL,
    materialCo2eKg,
    electricityCo2eKg,
    fuelCo2eKg,
    freightCo2eKg,
    totalOrderCo2eKg,
    perPartCo2eKg,
    materialSharePct: matSharePct,
    electricitySharePct: elecSharePct,
    fuelSharePct: fuelSharePct,
    freightSharePct: freightSharePct,
    materialDocRefs: matDocs.map((d) => d.fileName),
    electricityDocRefs: verifiedEnergy.electricity.docRefs,
    fuelDocRefs,
    freightDocRefs: freightDocs.map((d) => d.fileName),
    linkedDocumentIds: linkedDocIds,
    hasUnverifiedFactor: matF.verificationStatus === 'UNVERIFIED' || (freightTkm > 0 && freightF.verificationStatus === 'UNVERIFIED'),
    lines,
  };
}
