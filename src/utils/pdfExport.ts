/**
 * Pure TypeScript zero-dependency PDF 1.4 generator for CarbonLens ROI Reports.
 * Generates a real downloadable binary `.pdf` directly via Blob + <a download>
 * with NO window.open(), NO browser print popup, and NO external packages.
 */
import type { RoiReportDto } from '../services/api';

function pdfEscape(input: string): string {
  // Replace non-ASCII characters cleanly for standard Helvetica Type1 WinAnsi encoding
  return input
    .replace(/₹/g, 'INR ')
    .replace(/CO₂e?/g, 'CO2e')
    .replace(/–|—/g, '-')
    .replace(/·/g, '|')
    .replace(/÷/g, '/')
    .replace(/×/g, 'x')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function truncate(s: string, maxLen: number): string {
  const clean = s.trim();
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 3)}...` : clean;
}

function inrAscii(val: number): string {
  return `INR ${Math.round(val).toLocaleString('en-IN')}`;
}

export function buildRoiReportPdfBytes(
  report: RoiReportDto,
  businessName: string,
  location: string,
  isDemo: boolean
): Uint8Array {
  // A4 portrait in PDF points (595 x 842)
  const W = 595;
  const H = 842;
  const cmds: string[] = [];

  const fillRect = (x: number, y: number, w: number, h: number, r: number, g: number, b: number) => {
    cmds.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`);
    cmds.push(`${x} ${y} ${w} ${h} re f`);
  };
  const strokeRect = (x: number, y: number, w: number, h: number, r: number, g: number, b: number, lw = 0.6) => {
    cmds.push(`${lw} w ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG`);
    cmds.push(`${x} ${y} ${w} ${h} re S`);
  };
  const text = (x: number, y: number, str: string, size: number, bold = false, r = 0.12, g = 0.16, b = 0.22) => {
    cmds.push('BT');
    cmds.push(`/${bold ? 'F2' : 'F1'} ${size} Tf`);
    cmds.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`);
    cmds.push(`${x} ${y} Td (${pdfEscape(str)}) Tj`);
    cmds.push('ET');
  };

  // Header Banner (Forest Green #0B2F24)
  fillRect(0, H - 86, W, 86, 0.043, 0.184, 0.141);
  // Accent Strip (Teal #00A676)
  fillRect(0, H - 91, W, 5, 0.0, 0.651, 0.463);

  text(36, H - 40, 'CarbonLens', 20, true, 1, 1, 1);
  text(36, H - 58, 'ROI-Based Carbon Reduction Report', 11, false, 0.655, 0.953, 0.816);
  text(36, H - 74, `Generated: ${new Date(report.created_at).toLocaleString('en-IN')}`, 8.5, false, 0.86, 0.91, 0.89);

  if (isDemo) {
    fillRect(W - 134, H - 54, 98, 22, 0.831, 0.686, 0.216);
    text(W - 122, H - 40, 'DEMO DATA', 9.5, true, 0.043, 0.184, 0.141);
  }

  // Business Metadata Block
  let y = H - 122;
  text(36, y, truncate(report.title || 'ROI Reduction Report', 68), 14, true, 0.043, 0.184, 0.141);
  y -= 17;
  text(36, y, `Business: ${truncate(businessName || 'MSME Business', 50)}   |   Location: ${truncate(location || 'India', 32)}`, 9.5, false, 0.278, 0.333, 0.412);
  y -= 13;
  text(36, y, `Company ID: ${report.business_id || '-'}   |   Report ID: ${report.id || 'preview'}   |   Source: ${report.source}`, 8.5, false, 0.39, 0.45, 0.55);

  // 4 KPI Summary Cards
  y -= 74;
  const cardW = 126;
  const gap = 8;
  const kpis = [
    { k: 'INITIAL INVESTMENT', v: inrAscii(report.initial_investment_inr) },
    { k: 'ANNUAL NET SAVINGS', v: `${inrAscii(report.annual_net_savings_inr)}/yr` },
    {
      k: 'ROI (%) / PAYBACK',
      v: `${report.roi_percent === null ? 'N/A' : `${report.roi_percent.toFixed(1)}%`} | ${
        report.payback_months === null ? 'No payback' : `${report.payback_months.toFixed(1)} mo`
      }`,
    },
    { k: 'EMISSION REDUCTION', v: `${(report.annual_reduction_kg / 1000).toFixed(2)} tCO2e/yr` },
  ];
  kpis.forEach((item, idx) => {
    const cx = 36 + idx * (cardW + gap);
    if (idx === 2) {
      fillRect(cx, y, cardW, 56, 0.043, 0.184, 0.141);
      text(cx + 8, y + 39, item.k, 6.8, true, 0.655, 0.953, 0.816);
      text(cx + 8, y + 18, truncate(item.v, 22), 10.5, true, 1, 1, 1);
    } else {
      fillRect(cx, y, cardW, 56, 0.973, 0.98, 0.969);
      strokeRect(cx, y, cardW, 56, 0.82, 0.835, 0.859);
      text(cx + 8, y + 39, item.k, 6.8, true, 0.278, 0.333, 0.412);
      text(cx + 8, y + 18, truncate(item.v, 22), 10.5, true, 0.043, 0.184, 0.141);
    }
  });

  // 5-Year Net Cumulative Strip
  y -= 30;
  fillRect(36, y, W - 72, 22, 1.0, 0.969, 0.902);
  strokeRect(36, y, W - 72, 22, 0.937, 0.882, 0.745);
  text(46, y + 7, `5-Year Cumulative Net Savings (after CapEx): ${inrAscii(report.five_year_cumulative_savings_inr)}`, 8.8, true, 0.604, 0.357, 0.043);

  // Actions / Breakdown Table
  y -= 32;
  text(36, y, report.items.length > 0 ? 'Selected Reduction Initiatives' : 'Financial Breakdown (Quick Calculator)', 11, true, 0.043, 0.184, 0.141);
  y -= 20;

  if (report.items.length > 0) {
    // Table Header
    fillRect(36, y, W - 72, 20, 0.043, 0.184, 0.141);
    text(42, y + 6, 'Initiative', 8, true, 1, 1, 1);
    text(252, y + 6, 'Investment', 8, true, 1, 1, 1);
    text(324, y + 6, 'Savings/yr', 8, true, 1, 1, 1);
    text(398, y + 6, 'ROI %', 8, true, 1, 1, 1);
    text(446, y + 6, 'Payback', 8, true, 1, 1, 1);
    text(505, y + 6, 'CO2e Cut', 8, true, 1, 1, 1);

    const maxRows = Math.min(report.items.length, 16);
    for (let i = 0; i < maxRows; i++) {
      const row = report.items[i];
      y -= 24;
      if (i % 2 === 1) {
        fillRect(36, y, W - 72, 24, 0.973, 0.98, 0.969);
      }
      strokeRect(36, y, W - 72, 24, 0.898, 0.906, 0.922, 0.4);
      text(42, y + 12, truncate(row.name, 38), 7.8, true, 0.043, 0.184, 0.141);
      text(42, y + 3.5, truncate(row.category || '-', 24), 6.5, false, 0.39, 0.45, 0.55);
      text(252, y + 8, inrAscii(row.initial_investment_inr), 7.6);
      text(324, y + 8, inrAscii(row.annual_net_savings_inr), 7.6, false, 0.0, 0.52, 0.37);
      text(398, y + 8, row.roi_percent === null ? 'N/A' : `${row.roi_percent.toFixed(1)}%`, 7.6, true);
      text(446, y + 8, row.payback_months === null ? 'None' : `${row.payback_months.toFixed(1)} mo`, 7.6);
      text(505, y + 8, `${(row.annual_reduction_kg / 1000).toFixed(2)} t`, 7.6);
    }
  } else {
    const breakdownRows = [
      ['Initial Capital Investment', inrAscii(report.initial_investment_inr)],
      ['Annual Electricity Savings', inrAscii(report.annual_electricity_savings_inr)],
      ['Annual Fuel Savings', inrAscii(report.annual_fuel_savings_inr)],
      ['Annual O&M / Maintenance Cost', inrAscii(report.annual_maintenance_cost_inr)],
      ['Annual Net Savings', inrAscii(report.annual_net_savings_inr)],
      ['Return on Investment (ROI %)', report.roi_percent === null ? 'N/A' : `${report.roi_percent.toFixed(2)}%`],
      ['Simple Payback Period', report.payback_years === null ? 'No positive payback' : `${report.payback_years.toFixed(2)} yr (${report.payback_months} mo)`],
    ];
    breakdownRows.forEach(([label, val], i) => {
      y -= 22;
      if (i % 2 === 0) fillRect(36, y, W - 72, 22, 0.973, 0.98, 0.969);
      strokeRect(36, y, W - 72, 22, 0.898, 0.906, 0.922, 0.4);
      text(44, y + 7, label, 8.5, i === 4, 0.12, 0.16, 0.22);
      text(360, y + 7, val, 8.5, true, 0.043, 0.184, 0.141);
    });
  }

  // Notes
  if (report.notes && y > 110) {
    y -= 28;
    text(36, y, 'Notes / Assumptions:', 8.5, true, 0.043, 0.184, 0.141);
    y -= 13;
    text(36, y, truncate(report.notes, 100), 8, false, 0.278, 0.333, 0.412);
  }

  // Footer Disclaimer
  fillRect(36, 48, W - 72, 0.8, 0.82, 0.835, 0.859);
  text(36, 36, 'Formula: ROI (%) = (Annual Net Savings / Initial Investment) x 100 | Payback = Initial Investment / Annual Net Savings.', 7.2, false, 0.39, 0.45, 0.55);
  text(36, 25, 'Disclaimer: Estimates generated from submitted inputs & benchmark factors. Not an audited financial or third-party GHG guarantee.', 7.2, false, 0.39, 0.45, 0.55);

  // Assemble valid PDF 1.4 binary
  const contentStream = cmds.join('\n');
  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n`,
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
    `6 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}\nendstream\nendobj\n`,
  ];

  let body = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(body.length);
    body += obj;
  }
  const xrefStart = body.length;
  body += `xref\n0 ${objects.length + 1}\n`;
  body += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    body += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  const bytes = new Uint8Array(body.length);
  for (let i = 0; i < body.length; i++) {
    bytes[i] = body.charCodeAt(i) & 0xff;
  }
  return bytes;
}

export function triggerRoiPdfDownload(
  report: RoiReportDto,
  businessName: string,
  location: string,
  isDemo: boolean
): void {
  const bytes = buildRoiReportPdfBytes(report, businessName, location, isDemo);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const safeName = (report.title || 'roi-report')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  const a = document.createElement('a');
  a.href = url;
  a.download = `carbonlens-${safeName || 'roi-report'}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
