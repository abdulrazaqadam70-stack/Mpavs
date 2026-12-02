// Spreadsheet import / export helpers. All parsing happens in the browser; every row
// is validated again on the server before anything is stored.

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_UPLOAD_ROWS = 10000;
export const TEMPLATE_COLUMNS = ['service_number', 'full_name', 'rank', 'status'] as const;

export interface ParsedRow { _row: number; service_number: string; full_name: string; rank: string; status: string; service: string }

const HEADER_ALIASES: Record<string, keyof Omit<ParsedRow, '_row'>> = {
  service_number: 'service_number', 'service number': 'service_number', 'service no': 'service_number', 'service no.': 'service_number', svc_no: 'service_number', number: 'service_number',
  full_name: 'full_name', 'full name': 'full_name', name: 'full_name', 'names': 'full_name',
  rank: 'rank',
  status: 'status',
  service: 'service', branch: 'service',
};

/** Neutralise spreadsheet formula injection in exported cells. */
export function safeCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

function normaliseRows(matrix: unknown[][]): { rows: ParsedRow[]; missing: string[] } {
  const header = (matrix[0] ?? []).map((h) => String(h ?? '').trim().toLowerCase().replace(/\s+/g, ' '));
  const map = header.map((h) => HEADER_ALIASES[h] ?? HEADER_ALIASES[h.replace(/ /g, '_')]);
  const missing = (['service_number', 'full_name', 'rank'] as const).filter((k) => !map.includes(k));
  const rows: ParsedRow[] = [];
  for (let i = 1; i < matrix.length; i++) {
    const r = matrix[i] ?? [];
    if (r.every((c) => c === null || c === undefined || String(c).trim() === '')) continue;
    const o: ParsedRow = { _row: i + 1, service_number: '', full_name: '', rank: '', status: '', service: '' };
    map.forEach((k, j) => { if (k) o[k] = String(r[j] ?? '').trim().slice(0, 200); });
    rows.push(o);
  }
  return { rows, missing };
}

export async function parseUpload(file: File): Promise<{ rows: ParsedRow[]; missing: string[] }> {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error('The file is larger than 5 MB. Split it into smaller files.');
  const ext = file.name.toLowerCase().split('.').pop();
  if (ext === 'csv') {
    const Papa = (await import('papaparse')).default;
    const text = await file.text();
    const res = Papa.parse<string[]>(text, { skipEmptyLines: 'greedy' });
    return normaliseRows(res.data);
  }
  if (ext === 'xlsx') {
    const readXlsx = (await import('read-excel-file/browser')).default;
    const sheets = await readXlsx(file);
    const matrix = (sheets[0]?.data ?? []) as unknown[][];
    return normaliseRows(matrix.map((r) => r.map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : c))));
  }
  throw new Error('Upload a .csv or .xlsx file. Older .xls files are not accepted.');
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  const esc = (v: unknown) => {
    const s = safeCell(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\r\n');
}

export async function downloadXlsx(name: string, sheetName: string, headers: string[], rows: unknown[][]) {
  const writeXlsxFile = (await import('write-excel-file/browser')).default;
  const data = [
    headers.map((h) => ({ value: h, fontWeight: 'bold' as const, backgroundColor: '#E3E9F3' })),
    ...rows.map((r) => r.map((v) => (typeof v === 'number' ? { value: v, type: Number } : { value: safeCell(v), type: String }))),
  ];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const blob: Blob = await (writeXlsxFile as any)(data, { sheet: sheetName.slice(0, 31), columns: headers.map(() => ({ width: 22 })) }).toBlob();
  downloadBlob(blob, name);
}

export async function downloadTemplate(kind: 'csv' | 'xlsx') {
  const sample = [
    ['TST-NA/90001', 'Sample Person One', 'Corporal', 'Active'],
    ['TST-NA/90002', 'Sample Person Two', 'Captain', 'Active'],
  ];
  if (kind === 'csv') downloadBlob(new Blob([toCsv([...TEMPLATE_COLUMNS], sample)], { type: 'text/csv;charset=utf-8' }), 'mpavs-personnel-template.csv');
  else await downloadXlsx('mpavs-personnel-template.xlsx', 'Personnel', [...TEMPLATE_COLUMNS], sample);
}

export async function downloadPdf(opts: { title: string; subtitle: string; headers: string[]; rows: (string | number)[][]; fileName: string }) {
  const [{ jsPDF }, autoTable] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: opts.headers.length > 5 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  const w = doc.internal.pageSize.getWidth();
  doc.setFillColor(11, 26, 51); doc.rect(0, 0, w, 64, 'F');
  doc.setTextColor(207, 168, 80); doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.text('MPAVS · DEFENCE HEADQUARTERS', 36, 26);
  doc.setTextColor(255, 255, 255); doc.setFontSize(15); doc.text(opts.title, 36, 46);
  doc.setTextColor(91, 101, 119); doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.text(opts.subtitle, 36, 84);
  autoTable.default(doc, {
    startY: 96, head: [opts.headers], body: opts.rows.map((r) => r.map((c) => String(c ?? ''))),
    styles: { fontSize: 8, cellPadding: 4, textColor: [14, 23, 38], lineColor: [228, 231, 236], lineWidth: 0.5 },
    headStyles: { fillColor: [227, 233, 243], textColor: [11, 26, 51], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [250, 251, 252] },
    margin: { left: 36, right: 36 },
    didDrawPage: () => {
      const h = doc.internal.pageSize.getHeight();
      doc.setFontSize(7.5); doc.setTextColor(120, 128, 140);
      doc.text(`Generated ${new Date().toLocaleString('en-GB')} · RESTRICTED · Page ${doc.getNumberOfPages()}`, 36, h - 20);
    },
  });
  doc.save(opts.fileName);
}
