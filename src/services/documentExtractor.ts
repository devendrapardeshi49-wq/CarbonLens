import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { createWorker } from 'tesseract.js';
import { DocumentCategory, ExtractedField, ExtractionMethod } from '../types';
import { classifyLineItem } from './lineItemClassifier';
import { findFactorByHsn } from '../data/emissionFactors';

// Configure bundled pdf.js worker for Vite (zero external CDN needed for PDFs)
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ExtractionResult {
  vendorName: string;
  invoiceNumber?: string;
  amountInr: number;
  quantity?: number;
  unit?: string;
  hsnCode?: string;
  reportingPeriod: string;
  lineItemDescription: string;
  classifiedFactorId: string;
  classifierConfidence: number;
  classifierNeedsReview: boolean;
  extractionMethod: ExtractionMethod;
  rawTextSnippet: string;
  qualityTier: 'primary' | 'hybrid' | 'spend_proxy';
  ocrNote: string;
  extractedFields: ExtractedField[];
}

export type ProgressCallback = (percent: number, stage: string) => void;

async function extractTextFromPdf(file: File, onProgress?: ProgressCallback): Promise<string> {
  onProgress?.(15, 'Loading PDF with pdf.js...');
  const arrayBuffer = await file.arrayBuffer();
  const doc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const pageCount = Math.min(doc.numPages, 4);
  const chunks: string[] = [];

  for (let i = 1; i <= pageCount; i++) {
    onProgress?.(15 + Math.round((i / pageCount) * 60), `Reading PDF page ${i} of ${pageCount}...`);
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const pageText = content.items
      .map((it) => ('str' in it ? it.str : ''))
      .join(' ');
    chunks.push(pageText);
  }
  return chunks.join('\n').replace(/\s+/g, ' ').trim();
}

async function extractTextFromImage(
  file: File,
  onProgress?: ProgressCallback
): Promise<{ text: string; meanConfidence: number }> {
  onProgress?.(10, 'Starting Tesseract.js OCR engine...');
  const worker = await createWorker('eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number') {
        onProgress?.(20 + Math.round(m.progress * 65), `Recognizing text (${Math.round(m.progress * 100)}%)...`);
      } else if (m.status) {
        onProgress?.(15, `OCR: ${m.status}...`);
      }
    },
  });

  try {
    const { data } = await worker.recognize(file);
    return {
      text: (data.text || '').replace(/\s+/g, ' ').trim(),
      meanConfidence: Math.round(data.confidence || 0),
    };
  } finally {
    await worker.terminate();
  }
}

function cleanNumber(raw?: string): number | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/[,₹\s]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Parses raw extracted text from Indian utility bills, fuel receipts & GST purchase invoices.
 */
export function parseExtractedText(
  rawText: string,
  fileName: string,
  category: DocumentCategory,
  method: ExtractionMethod,
  baseConfidence: number
): ExtractionResult {
  const text = rawText.trim();

  // Invoice / Bill number (requires explicit label + at least one digit so header words like "Bill" never match)
  const invMatch =
    text.match(/(?:invoice|bill|receipt|statement|inv)\s*(?:no\.?|number|#|ref\.?)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\/\-]*\d[A-Z0-9\/\-]*)/i) ||
    text.match(/(?:invoice|bill|receipt|statement|inv)\s*[:\-]\s*([A-Z0-9][A-Z0-9\/\-]*\d[A-Z0-9\/\-]*)/i);
  const invoiceNumber = invMatch?.[1]?.trim();

  // Billing period YYYY-MM or Month YYYY
  const isoPeriod = text.match(/(20\d{2})[\-\/](0[1-9]|1[0-2])/);
  const monthNameMatch = text.match(
    /(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[\s\-,]*(20\d{2})/i
  );
  const monthMap: Record<string, string> = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
  };
  const reportingPeriod = isoPeriod
    ? `${isoPeriod[1]}-${isoPeriod[2]}`
    : monthNameMatch
    ? `${monthNameMatch[2]}-${monthMap[monthNameMatch[1].slice(0, 3).toLowerCase()]}`
    : new Date().toISOString().slice(0, 7);

  // Total amount (₹ / INR / Rs)
  const amtMatch =
    text.match(/(?:total|net\s*amount|amount\s*due|taxable\s*value|grand\s*total)[^0-9]{0,20}(?:rs\.?|inr|₹)?\s*([0-9][0-9,]{2,12}(?:\.\d{1,2})?)/i) ||
    text.match(/(?:₹|inr|rs\.?)\s*([0-9][0-9,]{2,12}(?:\.\d{1,2})?)/i);
  const amountInr = cleanNumber(amtMatch?.[1]) ?? 0;

  // HSN / SAC code (4-8 digits)
  const hsnMatch = text.match(/(?:hsn|sac)\s*(?:code|:)?\s*([0-9]{4,8})/i);
  const hsnCode = hsnMatch?.[1]?.slice(0, 4);

  // Power factor (electricity bills)
  const pfMatch = text.match(/(?:power\s*factor|pf)\s*(?:avg|:|=)?\s*(0\.\d{2}|1\.00)/i);
  const powerFactor = pfMatch?.[1];

  // Quantity + unit
  let quantity: number | undefined;
  let unit: string | undefined;

  if (category === 'electricity_bill') {
    const kwhMatch =
      text.match(/(?:units?\s*consumed|kwh\s*consumed|energy\s*units|consumption)[^0-9]{0,18}([0-9][0-9,]{1,9}(?:\.\d+)?)\s*(?:kwh|units?)?/i) ||
      text.match(/([0-9][0-9,]{2,9}(?:\.\d+)?)\s*kwh/i);
    quantity = cleanNumber(kwhMatch?.[1]);
    unit = quantity !== undefined ? 'kWh' : undefined;
  } else {
    const qtyMatch =
      text.match(/(?:qty|quantity|net\s*wt|weight|volume|consumption)[^0-9]{0,15}([0-9][0-9,]{0,9}(?:\.\d+)?)\s*(kg|kgs|mt|tonnes?|tons?|litres?|ltrs?|l|scm|sm3|tkm|pcs|nos)?/i) ||
      text.match(/([0-9][0-9,]{1,8}(?:\.\d+)?)\s*(kg|kgs|mt|tonnes?|litres?|ltr|scm|sm3|tkm)\b/i);
    if (qtyMatch) {
      let val = cleanNumber(qtyMatch[1]);
      let u = (qtyMatch[2] || '').toLowerCase();
      if (val !== undefined) {
        if (u === 'mt' || u.startsWith('ton')) {
          val = val * 1000;
          u = 'kg';
        } else if (u === 'kgs') u = 'kg';
        else if (u.startsWith('ltr') || u.startsWith('lit') || u === 'l') u = 'L';
        else if (u === 'sm3' || u === 'scm') u = 'SCM';
        else if (u === 'tkm') u = 'tkm';
        else if (!u) u = category === 'fuel_receipt' ? 'L' : 'kg';
        quantity = val;
        unit = u;
      }
    }
  }

  // Vendor name detection
  const knownDiscom = text.match(/\b(MSEDCL|Mahavitaran|BESCOM|TANGEDCO|TPDDL|Adani\s*Electricity|MGVCL|MNGL|BPCL|IOCL|HPCL)\b/i);
  const vendorField = text.match(/(?:vendor|supplier|seller|from)\s*[:\-]\s*([A-Za-z0-9 &.,()]{3,42})/i);
  const vendorName =
    knownDiscom?.[1] ||
    vendorField?.[1]?.split(/\s{2,}|gstin|invoice|bill/i)[0].trim() ||
    (category === 'electricity_bill' ? 'Unknown DISCOM' : 'Unknown Vendor');

  // Line-item description for ML classification
  const lineMatch = text.match(/(?:item|description|material|particulars)\s*[:\-]\s*([A-Za-z0-9 \-/,().]{5,90})/i);
  const lineItemDescription = (
    lineMatch?.[1]?.trim() ||
    text.slice(0, 140) ||
    fileName.replace(/[_\-.]/g, ' ')
  ).trim();

  // Classify with trained Naive Bayes model (+ cross-check HSN if unambiguous)
  const mlPred = classifyLineItem(`${lineItemDescription} ${hsnCode ? `HSN ${hsnCode}` : ''}`);
  const hsnFactor = findFactorByHsn(hsnCode);
  const classifiedFactorId = mlPred.needsManualReview && hsnFactor ? hsnFactor.id : mlPred.factorId;

  const conf = (found: boolean, boost = 0) =>
    found ? Math.min(99, Math.max(45, baseConfidence + boost)) : 0;

  const extractedFields: ExtractedField[] =
    category === 'electricity_bill'
      ? [
          { key: 'discom', label: 'DISCOM / Utility', value: vendorName === 'Unknown DISCOM' ? '' : vendorName, confidence: conf(vendorName !== 'Unknown DISCOM'), required: true, missing: vendorName === 'Unknown DISCOM' },
          { key: 'invoice_no', label: 'Bill / Invoice No.', value: invoiceNumber || '', confidence: conf(!!invoiceNumber), required: true, missing: !invoiceNumber },
          { key: 'billing_period', label: 'Billing Period', value: reportingPeriod, confidence: conf(!!(isoPeriod || monthNameMatch)), required: true },
          { key: 'units_kwh', label: 'Units Consumed (kWh)', value: quantity !== undefined ? String(quantity) : '', confidence: conf(quantity !== undefined, 2), required: true, missing: quantity === undefined },
          { key: 'power_factor', label: 'Power Factor', value: powerFactor || '', confidence: conf(!!powerFactor), required: false },
          { key: 'net_amount', label: 'Total Amount (₹)', value: amountInr > 0 ? String(amountInr) : '', confidence: conf(amountInr > 0), required: true, missing: amountInr <= 0 },
        ]
      : [
          { key: 'vendor', label: 'Supplier / Vendor', value: vendorName === 'Unknown Vendor' ? '' : vendorName, confidence: conf(vendorName !== 'Unknown Vendor'), required: true, missing: vendorName === 'Unknown Vendor' },
          { key: 'invoice_no', label: 'Invoice / Receipt No.', value: invoiceNumber || '', confidence: conf(!!invoiceNumber), required: true, missing: !invoiceNumber },
          { key: 'hsn_code', label: 'HSN / SAC Code', value: hsnCode || '', confidence: conf(!!hsnCode), required: category === 'purchase_invoice', missing: category === 'purchase_invoice' && !hsnCode },
          { key: 'quantity', label: 'Quantity', value: quantity !== undefined ? String(quantity) : '', confidence: conf(quantity !== undefined, 2), required: true, missing: quantity === undefined },
          { key: 'unit', label: 'Unit', value: unit || '', confidence: conf(!!unit), required: true, missing: !unit },
          { key: 'net_amount', label: 'Taxable / Total Value (₹)', value: amountInr > 0 ? String(amountInr) : '', confidence: conf(amountInr > 0), required: true, missing: amountInr <= 0 },
        ];

  const qualityTier =
    category === 'electricity_bill' || category === 'fuel_receipt'
      ? 'primary'
      : quantity !== undefined
      ? 'hybrid'
      : 'spend_proxy';

  const methodLabel =
    method === 'pdf_text'
      ? 'Real pdf.js text extraction'
      : method === 'image_ocr'
      ? `Real Tesseract.js OCR (avg ${baseConfidence}% conf.)`
      : method === 'csv_text'
      ? 'Direct text/CSV read'
      : 'Built-in sample parsed through real regex + ML pipeline';

  const mlNote = mlPred.needsManualReview
    ? `ML classifier low confidence (${mlPred.confidencePct}%) — routed to manual review.`
    : `ML classifier matched "${mlPred.factorName}" (${mlPred.confidencePct}% conf.).`;

  return {
    vendorName,
    invoiceNumber,
    amountInr,
    quantity,
    unit,
    hsnCode,
    reportingPeriod,
    lineItemDescription,
    classifiedFactorId,
    classifierConfidence: mlPred.confidencePct,
    classifierNeedsReview: mlPred.needsManualReview,
    extractionMethod: method,
    rawTextSnippet: text.slice(0, 320),
    qualityTier,
    ocrNote: `${methodLabel}. ${mlNote}`,
    extractedFields,
  };
}

/**
 * Main entry point: runs real pdf.js for PDFs, real Tesseract.js OCR for images,
 * and plain text parsing for CSV/TXT files.
 */
export async function extractDocument(
  file: File,
  category: DocumentCategory,
  onProgress?: ProgressCallback
): Promise<ExtractionResult> {
  const lowerName = file.name.toLowerCase();
  const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf');
  const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(lowerName);

  if (isPdf) {
    const rawText = await extractTextFromPdf(file, onProgress);
    onProgress?.(90, 'Parsing fields & classifying line items...');
    if (rawText.length < 10) {
      // Scanned PDF with no embedded text layer — transparently tell the user
      return parseExtractedText('', file.name, category, 'pdf_text', 0);
    }
    return parseExtractedText(rawText, file.name, category, 'pdf_text', 92);
  }

  if (isImage) {
    const { text, meanConfidence } = await extractTextFromImage(file, onProgress);
    onProgress?.(92, 'Parsing OCR text & classifying line items...');
    return parseExtractedText(text, file.name, category, 'image_ocr', meanConfidence);
  }

  onProgress?.(40, 'Reading text / CSV document...');
  const rawText = await file.text();
  onProgress?.(85, 'Parsing fields & classifying line items...');
  return parseExtractedText(rawText, file.name, category, 'csv_text', 95);
}

/**
 * Creates sample Indian MSME bill text for the one-click "Load Demo" pipeline.
 */
export const DEMO_BILL_TEXT = {
  electricity: `MSEDCL (Mahavitaran) Industrial Electricity Bill
Bill No: MH-EL-2026-12901
Billing Period: 2026-12
Description: HT grid electricity consumption demand kVA units consumed kWh
Units Consumed: 25800 kWh
Power Factor: 0.94
Total Amount: Rs. 237360`,
  steelInvoice: `Tax Invoice
Vendor: Bharat Specialty Steels Ltd.
Invoice No: BSS/26-27/9104
Billing Period: 2026-12
HSN Code: 7214
Item: MS forging round bar 40mm EN8 alloy steel billet
Quantity: 18500 kg
Taxable Value: ₹ 1239500`,
};
