import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  Eye,
  FileSearch,
  FileText,
  Loader2,
  Save,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { useCarbonLens } from '../context/CarbonLensContext';
import { DocumentCategory, DocumentRecord, ExtractedField, ExtractionMethod } from '../types';
import { Badge, PageHeader, QualityTierBadge } from '../components/ui/Badges';
import { extractDocument } from '../services/documentExtractor';
import { apiReviewDocument, apiUploadDocument } from '../services/api';
import { MODEL_METADATA, classifyLineItem } from '../services/lineItemClassifier';
import { EMISSION_FACTORS, getFactorById } from '../data/emissionFactors';
import { formatInr } from '../utils/calculations';

const CATEGORY_LABELS: Record<DocumentCategory, string> = {
  electricity_bill: 'Electricity Bill',
  fuel_receipt: 'Fuel Receipt',
  purchase_invoice: 'Purchase Invoice',
  supplier_document: 'Supplier Document',
};

export const DocumentsPage: React.FC = () => {
  const {
    user,
    isDemoAccount,
    business,
    documents,
    addDocument,
    updateDocument,
    deleteDocument,
    resolveDuplicateDocument,
    backendHealth,
    notify,
  } = useCarbonLens();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadCategory, setUploadCategory] = useState<DocumentCategory>('purchase_invoice');
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState<{ pct: number; stage: string }>({ pct: 0, stage: '' });
  const [filterCat, setFilterCat] = useState<'all' | DocumentCategory>('all');
  const [selectedDocId, setSelectedDocId] = useState<string | null>(documents[0]?.id ?? null);
  const [editedFields, setEditedFields] = useState<Record<string, string>>({});
  const [editedFactorId, setEditedFactorId] = useState<string>('');

  // Quick interactive ML classifier test box
  const [testText, setTestText] = useState('MS forging round bar 40mm EN8');
  const testResult = classifyLineItem(testText);

  const selectedDoc = documents.find((d) => d.id === selectedDocId) ?? null;

  const filteredDocs =
    filterCat === 'all' ? documents : documents.filter((d) => d.category === filterCat);

  const handleManualElectricityEntry = () => {
    const todayPeriod = new Date().toISOString().slice(0, 7);
    const manualDoc: DocumentRecord = {
      id: `doc-manual-${Date.now()}`,
      fileName: `Manual_Electricity_Bill_${todayPeriod}.manual`,
      fileSizeKb: 0,
      fileType: 'manual/entry',
      category: 'electricity_bill',
      uploadedAt: new Date().toISOString().slice(0, 10),
      reportingPeriod: todayPeriod,
      vendorName: '',
      invoiceNumber: '',
      amountInr: 0,
      quantity: undefined,
      unit: 'kWh',
      classifiedFactorId: 'ef-cea-v22',
      extractionMethod: 'manual',
      status: 'needs_review',
      qualityTier: 'primary',
      ocrNote: 'Manual entry created — fill units (kWh), amount (₹), and billing month, then click Confirm & Verify.',
      extractedFields: [
        { key: 'vendor_name', label: 'Supplier / Utility', value: '', confidence: 100, required: true, missing: true },
        { key: 'invoice_number', label: 'Invoice / Bill No.', value: '', confidence: 100, required: true, missing: true },
        { key: 'reporting_period', label: 'Billing Month (YYYY-MM)', value: todayPeriod, confidence: 100, required: true, missing: false },
        { key: 'quantity', label: 'Units Consumed (kWh)', value: '', confidence: 100, required: true, missing: true },
        { key: 'unit', label: 'Unit of Measurement', value: 'kWh', confidence: 100, required: true, missing: false },
        { key: 'amount_inr', label: 'Amount (INR)', value: '', confidence: 100, required: true, missing: true },
      ],
    };
    addDocument(manualDoc);
    openDoc(manualDoc);
    notify('info', 'Manual electricity entry added', 'Marked "Manual". Confirm values to feed Carbon per Order & Trust Score.');
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    const maxBytes = 10 * 1024 * 1024;
    if (file.size > maxBytes) {
      notify('error', 'File too large', `Maximum allowed size is 10 MB (${(file.size / 1024 / 1024).toFixed(1)} MB selected).`);
      return;
    }
    setIsProcessing(true);
    setProgress({ pct: 5, stage: 'Preparing document...' });

    try {
      let backendDocId: string | undefined;
      let backendUp: Awaited<ReturnType<typeof apiUploadDocument>> | null = null;
      if (user && !isDemoAccount) {
        try {
          setProgress({
            pct: 18,
            stage:
              uploadCategory === 'electricity_bill' && backendHealth?.ocr?.vision_api_configured
                ? `Extracting via server Vision API (${backendHealth.ocr.vision_provider})...`
                : 'Uploading file to server storage & running OCR...',
          });
          backendUp = await apiUploadDocument(file, uploadCategory, business.businessId || user.business_id || '');
          backendDocId = String(backendUp.document.id || '');
        } catch (upErr) {
          notify(
            'warning',
            'Server extraction unavailable',
            upErr instanceof Error ? upErr.message : 'Falling back to local extraction / manual entry.'
          );
        }
      }

      const previewUrl = file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined;
      const bDoc = backendUp?.document as Record<string, unknown> | undefined;
      const bExt = backendUp?.extracted_record as Record<string, unknown> | undefined;
      const bMethod = String(bDoc?.extraction_method || '');
      const bHasServerVision = bMethod === 'vision_api_gemini' || bMethod === 'vision_api_openai';

      // Prefer server-side Vision API result for electricity bills when present
      if (uploadCategory === 'electricity_bill' && bHasServerVision && bDoc && bExt) {
        const bFields = (Array.isArray(bExt.fields) ? bExt.fields : []) as ExtractedField[];
        const invNo = bDoc.invoice_number ? String(bDoc.invoice_number) : undefined;
        const isDuplicate = Boolean(backendUp?.duplicate_detected) || !!(
          invNo &&
          documents.some((d) => d.invoiceNumber && d.invoiceNumber.trim().toUpperCase() === invNo.trim().toUpperCase())
        );

        const visionDoc: DocumentRecord = {
          id: backendDocId || `doc-${Date.now()}`,
          fileName: file.name,
          fileSizeKb: Math.max(1, Math.round(file.size / 1024)),
          fileType: file.type || 'application/octet-stream',
          category: 'electricity_bill',
          uploadedAt: new Date().toISOString().slice(0, 10),
          reportingPeriod: String(bDoc.reporting_period || ''),
          vendorName: String(bDoc.vendor_name || ''),
          invoiceNumber: invNo,
          amountInr: Number(bDoc.amount_inr || 0),
          quantity: bDoc.quantity !== null && bDoc.quantity !== undefined ? Number(bDoc.quantity) : undefined,
          unit: String(bDoc.unit || 'kWh'),
          classifiedFactorId: 'ef-cea-v22',
          extractionMethod: bMethod as ExtractionMethod,
          rawTextSnippet: String(bExt.raw_text_snippet || ''),
          // ALWAYS require explicit user confirmation before feeding Carbon per Order & CTS!
          status: isDuplicate ? 'duplicate_flagged' : 'needs_review',
          qualityTier: 'primary',
          ocrNote: isDuplicate
            ? `BLOCKED duplicate bill ${invNo}. Excluded from totals.`
            : `Extracted via server ${bMethod === 'vision_api_gemini' ? 'Gemini Vision' : 'OpenAI Vision'} API. Edit & confirm values before they feed Carbon per Order and Trust Score.`,
          extractedFields: bFields,
          previewUrl,
        };
        addDocument(visionDoc);
        openDoc(visionDoc);
        notify(
          isDuplicate ? 'error' : 'info',
          isDuplicate ? 'Duplicate blocked' : 'Review & confirm extracted values',
          'Only confirmed electricity bills feed Carbon per Order and Trust Score.'
        );
        return;
      }

      // Fallback: client-side extraction (pdf.js / Tesseract.js)
      let result: Awaited<ReturnType<typeof extractDocument>> | null = null;
      try {
        result = await extractDocument(file, uploadCategory, (pct, stage) => {
          setProgress({ pct, stage });
        });
      } catch {
        result = null;
      }

      // If extraction failed completely on an electricity bill, open Manual entry record cleanly
      if (!result && uploadCategory === 'electricity_bill') {
        const todayPeriod = new Date().toISOString().slice(0, 7);
        const manualFallback: DocumentRecord = {
          id: backendDocId || `doc-manual-${Date.now()}`,
          fileName: file.name,
          fileSizeKb: Math.max(1, Math.round(file.size / 1024)),
          fileType: file.type || 'application/octet-stream',
          category: 'electricity_bill',
          uploadedAt: new Date().toISOString().slice(0, 10),
          reportingPeriod: todayPeriod,
          vendorName: '',
          invoiceNumber: '',
          amountInr: 0,
          quantity: undefined,
          unit: 'kWh',
          classifiedFactorId: 'ef-cea-v22',
          extractionMethod: 'manual',
          status: 'needs_review',
          qualityTier: 'primary',
          ocrNote: 'Automated extraction failed — enter units (kWh), amount (₹), and billing month manually. Marked as "Manual".',
          extractedFields: [
            { key: 'vendor_name', label: 'Supplier / Utility', value: '', confidence: 0, required: true, missing: true },
            { key: 'invoice_number', label: 'Invoice / Bill No.', value: '', confidence: 0, required: true, missing: true },
            { key: 'reporting_period', label: 'Billing Month (YYYY-MM)', value: todayPeriod, confidence: 0, required: true, missing: false },
            { key: 'quantity', label: 'Units Consumed (kWh)', value: '', confidence: 0, required: true, missing: true },
            { key: 'unit', label: 'Unit of Measurement', value: 'kWh', confidence: 0, required: true, missing: false },
            { key: 'amount_inr', label: 'Amount (INR)', value: '', confidence: 0, required: true, missing: true },
          ],
          previewUrl,
        };
        addDocument(manualFallback);
        openDoc(manualFallback);
        notify('warning', 'Extraction failed — Manual mode', 'Enter bill values manually and click Confirm & Verify.');
        return;
      }
      if (!result) throw new Error('Could not read this file.');

      const isDuplicate = !!(
        result.invoiceNumber &&
        documents.some(
          (d) =>
            d.invoiceNumber &&
            d.invoiceNumber.trim().toUpperCase() === result.invoiceNumber!.trim().toUpperCase()
        )
      );
      const hasMissing = result.extractedFields.some((f) => f.required && (f.missing || !f.value));
      // Electricity bills ALWAYS wait for user confirmation before entering Carbon per Order / CTS
      const requireConfirmation = uploadCategory === 'electricity_bill';
      const failedElecQty = requireConfirmation && (!result.quantity || result.quantity <= 0);

      const newDoc: DocumentRecord = {
        id: backendDocId || `doc-${Date.now()}`,
        fileName: file.name,
        fileSizeKb: Math.max(1, Math.round(file.size / 1024)),
        fileType: file.type || 'application/octet-stream',
        category: uploadCategory,
        uploadedAt: new Date().toISOString().slice(0, 10),
        reportingPeriod: result.reportingPeriod,
        vendorName: result.vendorName,
        invoiceNumber: result.invoiceNumber,
        amountInr: result.amountInr,
        quantity: result.quantity,
        unit: result.unit,
        hsnCode: result.hsnCode,
        lineItemDescription: result.lineItemDescription,
        classifiedFactorId: result.classifiedFactorId,
        classifierConfidence: result.classifierConfidence,
        classifierNeedsReview: result.classifierNeedsReview,
        extractionMethod: failedElecQty ? 'manual' : result.extractionMethod,
        rawTextSnippet: result.rawTextSnippet,
        status: isDuplicate
          ? 'duplicate_flagged'
          : requireConfirmation || hasMissing || result.classifierNeedsReview
          ? 'needs_review'
          : 'processed',
        qualityTier: result.qualityTier,
        ocrNote: isDuplicate
          ? `BLOCKED duplicate invoice ${result.invoiceNumber}. Excluded from totals.`
          : failedElecQty
          ? 'Could not detect kWh units — please enter manually and confirm (marked "Manual").'
          : requireConfirmation
          ? `${result.ocrNote} Edit & click Confirm & Verify before it feeds Carbon per Order and Trust Score.`
          : result.ocrNote,
        extractedFields: result.extractedFields,
        previewUrl,
      };

      addDocument(newDoc);
      openDoc(newDoc);
      notify(
        isDuplicate ? 'error' : requireConfirmation || hasMissing || result.classifierNeedsReview ? 'warning' : 'success',
        isDuplicate
          ? 'Duplicate blocked from totals'
          : failedElecQty
          ? 'Manual entry required'
          : requireConfirmation
          ? 'Confirm extracted bill values'
          : 'Real extraction complete',
        failedElecQty
          ? 'Marked "Manual". Fill kWh, amount & billing month, then confirm.'
          : requireConfirmation
          ? 'Only confirmed electricity bills feed Carbon per Order and Trust Score.'
          : `${file.name} parsed and classified.`
      );
    } catch (err) {
      notify(
        'error',
        'Extraction failed',
        err instanceof Error ? err.message : 'Could not read this file.'
      );
    } finally {
      setIsProcessing(false);
      setProgress({ pct: 0, stage: '' });
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const openDoc = (doc: DocumentRecord) => {
    setSelectedDocId(doc.id);
    const initial: Record<string, string> = {};
    doc.extractedFields.forEach((f) => {
      initial[f.key] = f.value;
    });
    setEditedFields(initial);
    setEditedFactorId(doc.classifiedFactorId || '');
  };

  const saveCorrections = () => {
    if (!selectedDoc) return;
    const updatedFields: ExtractedField[] = selectedDoc.extractedFields.map((f) => {
      const nextVal = editedFields[f.key] ?? f.value;
      return {
        ...f,
        value: nextVal,
        missing: f.required && !nextVal.trim(),
        confidence: nextVal !== f.value ? 100 : f.confidence,
      };
    });

    const qtyField = updatedFields.find((f) => f.key === 'quantity' || f.key === 'units_kwh');
    const unitField = updatedFields.find((f) => f.key === 'unit');
    const amtField = updatedFields.find((f) => f.key === 'net_amount' || f.key === 'amount_inr');
    const invField = updatedFields.find((f) => f.key === 'invoice_no' || f.key === 'invoice_number');
    const vendorField = updatedFields.find((f) => f.key === 'vendor' || f.key === 'discom' || f.key === 'vendor_name');
    const periodField = updatedFields.find((f) => f.key === 'billing_period' || f.key === 'reporting_period');

    const stillMissing = updatedFields.some((f) => f.required && (f.missing || !f.value.trim()));
    const parsedQty = qtyField?.value ? Number(qtyField.value) : selectedDoc.quantity;
    const wasManual = selectedDoc.extractionMethod === 'manual';

    const nextVendor = vendorField?.value || selectedDoc.vendorName;
    const nextInv = invField?.value || selectedDoc.invoiceNumber;
    const nextAmt = amtField?.value ? Number(amtField.value) : selectedDoc.amountInr;
    const nextUnit = unitField?.value || selectedDoc.unit;
    const nextPeriod = periodField?.value || selectedDoc.reportingPeriod;

    updateDocument(selectedDoc.id, {
      extractedFields: updatedFields,
      vendorName: nextVendor,
      invoiceNumber: nextInv,
      reportingPeriod: nextPeriod,
      amountInr: nextAmt,
      quantity: Number.isFinite(parsedQty) ? parsedQty : selectedDoc.quantity,
      unit: nextUnit,
      classifiedFactorId: editedFactorId || selectedDoc.classifiedFactorId,
      classifierNeedsReview: false,
      extractionMethod: wasManual ? 'manual' : selectedDoc.extractionMethod,
      status: stillMissing ? 'needs_review' : 'processed',
      qualityTier:
        selectedDoc.category === 'purchase_invoice' && parsedQty
          ? 'hybrid'
          : selectedDoc.qualityTier,
      ocrNote: stillMissing
        ? selectedDoc.ocrNote
        : wasManual
        ? 'Manual entry confirmed & verified. Synced with Carbon per Order and Carbon Trust Score.'
        : 'Confirmed & verified. Synced with Carbon per Order, Scope 3, and Carbon Trust Score.',
    });

    if (user && !isDemoAccount && !selectedDoc.id.startsWith('doc-manual-')) {
      apiReviewDocument(selectedDoc.id, {
        review_status: stillMissing ? 'needs_manual_review' : 'approved',
        vendor_name: nextVendor,
        invoice_number: nextInv,
        reporting_period: nextPeriod,
        amount_inr: Number.isFinite(nextAmt) ? nextAmt : 0,
        quantity: Number.isFinite(parsedQty) ? parsedQty : selectedDoc.quantity,
        unit: nextUnit,
        emission_factor_id: editedFactorId || selectedDoc.classifiedFactorId,
      }).catch(() => {});
    }

    notify(
      stillMissing ? 'warning' : 'success',
      stillMissing ? 'Some required fields missing' : 'Confirmed & verified',
      stillMissing
        ? 'Fill all required fields before this bill feeds calculations.'
        : 'Confirmed values now feed Carbon per Order and Carbon Trust Score.'
    );
  };

  return (
    <div>
      <PageHeader
        title="Document Intelligence"
        subtitle="Real electricity bill extraction via server-side Vision API (Gemini/OpenAI — keys kept strictly on the server), pdf.js, and Tesseract.js OCR. Only confirmed values feed Carbon per Order and Trust Score."
        badge={backendHealth?.ocr?.vision_api_configured ? `Vision API: ${backendHealth.ocr.vision_provider}` : 'pdf.js + Tesseract.js'}
        actions={
          <button onClick={handleManualElectricityEntry} className="cl-btn-secondary text-xs">
            + Manual Electricity Bill
          </button>
        }
      />

      {/* Upload Dropzone */}
      <div className="cl-card p-5 mb-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
          <div className="lg:w-64 shrink-0">
            <label className="cl-label">Document Category</label>
            <select
              className="cl-input"
              value={uploadCategory}
              onChange={(e) => setUploadCategory(e.target.value as DocumentCategory)}
            >
              <option value="electricity_bill">Electricity Bill (DISCOM)</option>
              <option value="fuel_receipt">Fuel Receipt (Diesel/LPG/PNG)</option>
              <option value="purchase_invoice">Purchase Invoice (GST / HSN)</option>
              <option value="supplier_document">Supplier Carbon Document</option>
            </select>
            <p className="mt-1.5 text-[11px] text-[#64748B]">
              Text PDFs use <strong>pdf.js</strong>; JPG/PNG photos run real <strong>Tesseract.js</strong> OCR in-browser.
            </p>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleFiles(e.dataTransfer.files);
            }}
            onClick={() => !isProcessing && fileInputRef.current?.click()}
            className={`flex flex-1 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-7 text-center transition-colors ${
              isDragging
                ? 'border-[#00A676] bg-[#ECFDF5]'
                : 'border-[#D1D5DB] bg-[#F8FAF7] hover:border-[#00A676] hover:bg-[#ECFDF5]/40'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.csv"
              className="hidden"
              onChange={(e) => handleFiles(e.target.files)}
            />
            {isProcessing ? (
              <div className="w-full max-w-sm space-y-2">
                <div className="flex items-center justify-center gap-2 text-sm font-semibold text-[#155E3B]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{progress.stage}</span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#E5E7EB] overflow-hidden">
                  <div
                    className="h-full bg-[#00A676] transition-all duration-200"
                    style={{ width: `${progress.pct}%` }}
                  />
                </div>
              </div>
            ) : (
              <>
                <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-[#E6F7F1] text-[#155E3B]">
                  <UploadCloud className="h-5 w-5" />
                </div>
                <div className="text-sm font-semibold text-[#0B2F24]">
                  Drag &amp; drop a bill or invoice, or <span className="text-[#00A676] underline">browse</span>
                </div>
                <div className="mt-1 text-xs text-[#475569]">
                  PDF (pdf.js) · JPG/PNG/WEBP (Tesseract.js OCR) · TXT/CSV
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* ML Line-Item Classifier Card (real trained Naive Bayes model) */}
      <div className="cl-card p-5 mb-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0B2F24] text-[#A7F3D0]">
              <Brain className="h-4 w-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-[#0B2F24]">{MODEL_METADATA.modelName}</h2>
                <Badge variant="gold">SYNTHETIC DATASET</Badge>
                <Badge variant="teal">
                  Test Acc: {MODEL_METADATA.testAccuracyPct}% ({MODEL_METADATA.correctOnTest}/{MODEL_METADATA.testCount})
                </Badge>
              </div>
              <p className="text-[11px] text-[#475569] mt-0.5">
                {MODEL_METADATA.algorithm} · Trained on {MODEL_METADATA.trainCount} / tested on {MODEL_METADATA.testCount} held-out <strong>synthetic</strong> samples (Macro F1: {MODEL_METADATA.macroF1Pct}%). Predictions below {MODEL_METADATA.thresholdPct}% confidence are routed to manual review.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-12 items-center">
          <div className="sm:col-span-6">
            <input
              className="cl-input text-xs"
              value={testText}
              onChange={(e) => setTestText(e.target.value)}
              placeholder="Try typing any invoice line item..."
            />
          </div>
          <div className="sm:col-span-6 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[#64748B]">Predicted:</span>
            <strong className="text-[#0B2F24]">{testResult.factorName}</strong>
            <Badge variant={testResult.needsManualReview ? 'amber' : 'teal'}>
              {testResult.confidencePct}% conf.
            </Badge>
            {testResult.needsManualReview && (
              <Badge variant="red">→ Manual Review</Badge>
            )}
          </div>
        </div>
      </div>

      {/* Main Split View */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="cl-card p-5 lg:col-span-7 flex flex-col">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#0B2F24]">
              Uploaded Records ({filteredDocs.length})
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {(['all', 'electricity_bill', 'fuel_receipt', 'purchase_invoice'] as const).map((cat) => (
                <button
                  key={cat}
                  onClick={() => setFilterCat(cat)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                    filterCat === cat
                      ? 'bg-[#155E3B] text-white'
                      : 'bg-[#F1F5F9] text-[#475569] hover:text-[#0B2F24]'
                  }`}
                >
                  {cat === 'all' ? 'All' : CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5 overflow-y-auto max-h-[620px] pr-1">
            {filteredDocs.map((doc) => {
              const active = doc.id === selectedDocId;
              const methodText =
                doc.extractionMethod === 'vision_api_gemini'
                  ? 'Gemini Vision'
                  : doc.extractionMethod === 'vision_api_openai'
                  ? 'OpenAI Vision'
                  : doc.extractionMethod === 'manual'
                  ? 'Manual'
                  : doc.extractionMethod === 'pdf_text' || doc.extractionMethod === 'pypdf_text'
                  ? 'pdf.js / pypdf'
                  : doc.extractionMethod === 'image_ocr' || doc.extractionMethod === 'pytesseract_ocr'
                  ? 'Tesseract OCR'
                  : doc.extractionMethod === 'csv_text'
                  ? 'CSV/Text'
                  : 'Demo Sample';

              return (
                <div
                  key={doc.id}
                  onClick={() => openDoc(doc)}
                  className={`cursor-pointer rounded-xl border p-4 transition-all ${
                    active
                      ? 'border-[#155E3B] bg-[#ECFDF5]/60 shadow-sm'
                      : 'border-[#E2E8E4] bg-white hover:border-[#00A676]/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0B2F24] text-[#A7F3D0]">
                        <FileText className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-[#0B2F24]">{doc.fileName}</div>
                        <div className="mt-0.5 text-xs text-[#475569]">
                          {doc.vendorName} · {CATEGORY_LABELS[doc.category]} · {doc.reportingPeriod}
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {doc.status === 'processed' && (
                            <Badge variant="teal">
                              <CheckCircle2 className="h-3 w-3" /> Verified
                            </Badge>
                          )}
                          {doc.status === 'needs_review' && (
                            <Badge variant="amber">
                              <AlertTriangle className="h-3 w-3" /> Needs Review
                            </Badge>
                          )}
                          {doc.status === 'duplicate_flagged' && (
                            <Badge variant="red">
                              <AlertTriangle className="h-3 w-3" /> Blocked Duplicate
                            </Badge>
                          )}
                          <QualityTierBadge tier={doc.qualityTier} />
                          <Badge variant={doc.extractionMethod === 'manual' ? 'amber' : 'slate'}>{methodText}</Badge>
                          {doc.classifierConfidence !== undefined && (
                            <Badge variant={doc.classifierNeedsReview ? 'amber' : 'mint'}>
                              ML {doc.classifierConfidence}%
                            </Badge>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-mono text-sm font-bold text-[#0B2F24]">
                        {doc.amountInr > 0 ? formatInr(doc.amountInr, true) : '—'}
                      </div>
                      {doc.quantity ? (
                        <div className="text-[11px] text-[#475569]">
                          {doc.quantity.toLocaleString('en-IN')} {doc.unit}
                        </div>
                      ) : (
                        <div className="text-[11px] font-semibold text-[#B45309]">Qty missing</div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Inspector */}
        <div className="cl-card p-5 lg:col-span-5">
          {!selectedDoc ? (
            <div className="flex flex-col items-center justify-center py-16 text-center text-[#475569]">
              <FileSearch className="h-10 w-10 text-[#94A3B8] mb-3" />
              <div className="text-sm font-semibold text-[#0B2F24]">Select a document to inspect</div>
              <p className="text-xs mt-1">Review confidence, correct fields, or override ML category.</p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2 border-b border-[#E2E8E4] pb-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[#00A676]">
                    Extracted Data Inspector
                  </div>
                  <h3 className="truncate text-base font-bold text-[#0B2F24]">
                    {selectedDoc.fileName}
                  </h3>
                </div>
                <button
                  onClick={() => setSelectedDocId(null)}
                  className="rounded p-1 text-[#94A3B8] hover:text-[#1F2937]"
                  aria-label="Close preview"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {selectedDoc.previewUrl ? (
                <img
                  src={selectedDoc.previewUrl}
                  alt={selectedDoc.fileName}
                  className="h-40 w-full rounded-lg border border-[#E2E8E4] object-cover"
                />
              ) : (
                <div className="flex items-center justify-between rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] px-3.5 py-3 text-xs">
                  <span className="flex items-center gap-2 font-medium text-[#475569]">
                    <Eye className="h-4 w-4 text-[#155E3B]" />
                    {selectedDoc.fileType} · {selectedDoc.fileSizeKb} KB
                  </span>
                  <span className="text-[#64748B]">{selectedDoc.uploadedAt}</span>
                </div>
              )}

              {selectedDoc.status === 'duplicate_flagged' && (
                <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5" /> Duplicate BLOCKED from Emission Totals
                  </div>
                  <p className="mt-1">{selectedDoc.ocrNote}</p>
                  <button
                    onClick={() => {
                      resolveDuplicateDocument(selectedDoc.id);
                      setSelectedDocId(null);
                    }}
                    className="mt-2.5 inline-flex items-center gap-1.5 rounded-md bg-[#991B1B] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#7F1D1D]"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete Duplicate Copy (+CTS)
                  </button>
                </div>
              )}

              <div className="rounded-lg border border-[#EFE1BE] bg-[#FFF7E6] px-3 py-2 text-[11px] text-[#9A5B0B] space-y-1">
                <div>{selectedDoc.ocrNote}</div>
                <div className="font-semibold">
                  Note: OCR confidence reflects text parsing only and does NOT prove the document is authentic.
                </div>
              </div>

              {selectedDoc.category === 'purchase_invoice' && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-[#475569]">
                      Emission Factor Category (ML-suggested)
                    </label>
                    {selectedDoc.classifierNeedsReview && (
                      <Badge variant="red">Low conf. — Verify</Badge>
                    )}
                  </div>
                  <select
                    className="cl-input py-2 text-xs"
                    value={editedFactorId || selectedDoc.classifiedFactorId || ''}
                    onChange={(e) => setEditedFactorId(e.target.value)}
                  >
                    {EMISSION_FACTORS.filter((f) => f.scope === 'Scope 3').map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} ({f.factorKgCo2e} kg/{f.unit}) [{f.verificationStatus}]
                      </option>
                    ))}
                  </select>
                  {selectedDoc.classifiedFactorId && (
                    <div className="mt-1 text-[10px] text-[#64748B]">
                      Current: {getFactorById(selectedDoc.classifiedFactorId)?.name}
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2.5">
                {selectedDoc.extractedFields.map((field) => {
                  const currentVal =
                    editedFields[field.key] !== undefined ? editedFields[field.key] : field.value;
                  const isMissing = field.required && !currentVal.trim();
                  return (
                    <div key={field.key}>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-semibold text-[#475569]">
                          {field.label} {field.required && <span className="text-[#B91C1B]">*</span>}
                        </label>
                        {isMissing ? (
                          <span className="text-[10px] font-bold text-[#B91C1B]">Missing Field</span>
                        ) : (
                          <span className="font-mono text-[10px] text-[#00A676]">
                            {field.confidence}% conf.
                          </span>
                        )}
                      </div>
                      <input
                        className={`cl-input py-2 text-xs ${
                          isMissing ? 'border-[#FCA5A5] bg-[#FEF2F2]/40' : ''
                        }`}
                        value={currentVal}
                        onChange={(e) =>
                          setEditedFields((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        placeholder={isMissing ? `Enter ${field.label.toLowerCase()}...` : ''}
                      />
                    </div>
                  );
                })}
              </div>

              {selectedDoc.rawTextSnippet && (
                <details className="rounded-lg border border-[#E2E8E4] bg-[#F8FAF7] px-3 py-2 text-[11px]">
                  <summary className="cursor-pointer font-semibold text-[#475569]">
                    View raw extracted text snippet
                  </summary>
                  <p className="mt-2 font-mono text-[10px] text-[#475569] whitespace-pre-wrap break-words">
                    {selectedDoc.rawTextSnippet}
                  </p>
                </details>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8E4] pt-4">
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => {
                      deleteDocument(selectedDoc.id);
                      setSelectedDocId(null);
                      notify('info', 'Document deleted', `${selectedDoc.fileName} removed.`);
                    }}
                    className="cl-btn-ghost text-xs text-[#B91C1B] hover:bg-[#FEF2F2] px-2.5"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </button>
                  <button
                    onClick={async () => {
                      updateDocument(selectedDoc.id, {
                        status: 'needs_review',
                        ocrNote: 'Marked for manual review by user.',
                      });
                      if (user && !isDemoAccount && !selectedDoc.id.startsWith('doc-manual-')) {
                        apiReviewDocument(selectedDoc.id, { review_status: 'needs_manual_review' }).catch(() => {});
                      }
                      notify('warning', 'Marked for manual review', selectedDoc.fileName);
                    }}
                    className="cl-btn-secondary py-1.5 px-2.5 text-[11px]"
                  >
                    Flag Review
                  </button>
                </div>
                <button
                  onClick={saveCorrections}
                  className="cl-btn-primary text-xs"
                >
                  <Save className="h-3.5 w-3.5" /> Confirm &amp; Verify
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
