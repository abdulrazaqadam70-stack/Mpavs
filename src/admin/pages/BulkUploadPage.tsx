import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Download, FileSpreadsheet, FileUp, History, RefreshCw, UploadCloud, XCircle } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { usePermissions } from '../../auth/AuthProvider';
import {
  Alert, AnimatedNumber, Badge, Button, Checkbox, EmptyState, Field, Modal, PageHeader, Panel, PanelHeader, Segmented, Select, ServiceChip, cx, useToast,
} from '../../components/ui';
import { TableWrap, Td, Th, Tr } from '../../components/ui/table';
import { SERVICES } from '../../lib/constants';
import { MAX_UPLOAD_ROWS, downloadBlob, downloadTemplate, parseUpload, toCsv, type ParsedRow } from '../../lib/files';
import { fmtDateTime, fmtNum } from '../../lib/format';
import { friendlyError, supabase } from '../../lib/supabase';
import type { ServiceCode, UploadBatch } from '../../lib/types';

export function BulkUploadPage() {
  const perm = usePermissions();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [service, setService] = useState<ServiceCode>(perm.scope ?? 'NA');
  const [mode, setMode] = useState<'insert_only' | 'upsert'>('insert_only');
  const [isTest, setIsTest] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<ParsedRow[] | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<UploadBatch | null>(null);
  const [history, setHistory] = useState<UploadBatch[]>([]);
  const [viewing, setViewing] = useState<UploadBatch | null>(null);

  const loadHistory = useCallback(async () => {
    const { data } = await supabase.from('upload_batches').select('*').order('created_at', { ascending: false }).limit(20);
    setHistory((data as UploadBatch[]) ?? []);
  }, []);
  useEffect(() => { loadHistory(); }, [loadHistory]);

  async function pick(f: File | undefined | null) {
    if (!f) return;
    setResult(null); setParseError(null); setRows(null); setFile(f);
    try {
      const { rows: parsed, missing } = await parseUpload(f);
      if (missing.length) { setParseError(`The file is missing required column(s): ${missing.join(', ')}. Use the template.`); return; }
      if (parsed.length === 0) { setParseError('The file has no data rows.'); return; }
      if (parsed.length > MAX_UPLOAD_ROWS) { setParseError(`The file has ${fmtNum(parsed.length)} rows. Upload at most ${fmtNum(MAX_UPLOAD_ROWS)} rows at a time.`); return; }
      setRows(parsed);
    } catch (e) {
      setParseError(e instanceof Error ? e.message : 'The file could not be read.');
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault(); setDragging(false);
    pick(e.dataTransfer.files?.[0]);
  }

  async function submit() {
    if (!rows || !file) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('admin_bulk_import', {
      p_service: service, p_file_name: file.name, p_mode: mode, p_rows: rows, p_is_test_data: isTest,
    });
    setBusy(false);
    if (error) { toast({ tone: 'bad', title: 'Upload failed', body: friendlyError(error) }); return; }
    setResult(data as UploadBatch);
    setRows(null); setFile(null);
    if (inputRef.current) inputRef.current.value = '';
    loadHistory();
  }

  const reset = () => { setResult(null); setRows(null); setFile(null); setParseError(null); if (inputRef.current) inputRef.current.value = ''; };

  return (
    <div>
      <PageHeader eyebrow="Module A · Data management" title="Bulk personnel upload"
        description="Upload serving personnel records from an Excel (.xlsx) or CSV file. Every row is validated on the server, and you get a summary of accepted and rejected records."
        actions={<>
          <Button variant="secondary" icon={<Download className="size-4" />} onClick={() => downloadTemplate('xlsx')}>Excel template</Button>
          <Button variant="secondary" icon={<Download className="size-4" />} onClick={() => downloadTemplate('csv')}>CSV template</Button>
        </>} />

      <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
        <Panel>
          <PanelHeader title="1. Choose upload options" />
          <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
            <Field label="Service" htmlFor="bu-svc" hint={perm.scope ? 'You can upload records for your own Service only.' : undefined}>
              <Select id="bu-svc" value={service} disabled={perm.scope !== null} onChange={(e) => setService(e.target.value as ServiceCode)}>
                {SERVICES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
              </Select>
            </Field>
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-semibold text-ink">When a service number already exists</span>
              <Segmented value={mode} onChange={setMode} options={[{ value: 'insert_only', label: 'Reject as duplicate' }, { value: 'upsert', label: 'Update the record' }]} />
            </div>
            <label className="flex items-start gap-3 rounded-xl border border-dashed border-gold-500/40 bg-gold-50/60 px-3.5 py-3 sm:col-span-2">
              <Checkbox label="Mark uploaded records as test data" checked={isTest} onChange={setIsTest} />
              <span className="text-[13px] text-ink/80"><b className="font-semibold text-ink">Mark new records as test data.</b> Do not upload genuine personnel information until hosting and security arrangements are approved.</span>
            </label>
          </div>

          <PanelHeader title="2. Select a file" />
          <div className="p-5 sm:p-6">
            <div onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={onDrop}
              className={cx('relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors',
                dragging ? 'border-navy-500 bg-navy-50' : 'border-line bg-paper/60 hover:border-navy-200')}>
              <motion.div animate={dragging ? { y: -4, scale: 1.05 } : { y: 0, scale: 1 }} className="mb-3 grid size-12 place-items-center rounded-2xl bg-white text-navy-600 shadow-card">
                <UploadCloud className="size-6" />
              </motion.div>
              <div className="text-[14.5px] font-semibold text-ink">Drag and drop your file here</div>
              <div className="mt-1 text-[13px] text-muted">.xlsx or .csv · up to 5 MB · up to {fmtNum(MAX_UPLOAD_ROWS)} rows</div>
              <Button variant="secondary" size="sm" className="mt-4" icon={<FileUp className="size-4" />} onClick={() => inputRef.current?.click()}>Browse files</Button>
              <input ref={inputRef} type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only"
                onChange={(e) => pick(e.target.files?.[0])} aria-label="Choose file" />
            </div>
            <p className="mt-3 text-[12.5px] text-muted">Required columns: <code className="font-mono">service_number</code>, <code className="font-mono">full_name</code>, <code className="font-mono">rank</code>. Optional: <code className="font-mono">status</code> (Active, Inactive or Suspended) and <code className="font-mono">service</code>.</p>
            {parseError && <Alert tone="bad" className="mt-4" title={file?.name}>{parseError}</Alert>}
          </div>

          <AnimatePresence>
            {rows && file && (
              <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                <PanelHeader title="3. Review and upload" description={`${file.name} · ${fmtNum(rows.length)} data rows found. Showing the first 8.`} />
                <div className="mt-4 border-y border-line">
                  <TableWrap>
                    <thead><tr><Th>Row</Th><Th>Service no.</Th><Th>Full name</Th><Th>Rank</Th><Th>Status</Th></tr></thead>
                    <tbody>
                      {rows.slice(0, 8).map((r) => (
                        <Tr key={r._row}><Td className="tabular text-muted">{r._row}</Td><Td className="font-mono text-[12.5px]">{r.service_number || <span className="text-bad">missing</span>}</Td><Td>{r.full_name || <span className="text-bad">missing</span>}</Td><Td>{r.rank || <span className="text-bad">missing</span>}</Td><Td>{r.status || 'Active'}</Td></Tr>
                      ))}
                    </tbody>
                  </TableWrap>
                </div>
                <div className="flex flex-wrap justify-end gap-2 p-5 sm:px-6">
                  <Button variant="secondary" onClick={reset}>Cancel</Button>
                  <Button loading={busy} icon={<UploadCloud className="size-4" />} onClick={submit}>Upload {fmtNum(rows.length)} rows to {SERVICES.find((s) => s.code === service)?.short}</Button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </Panel>

        <div className="space-y-5">
          <AnimatePresence>
            {result && (
              <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                <ImportSummary batch={result} onAgain={reset} onView={() => setViewing(result)} />
              </motion.div>
            )}
          </AnimatePresence>

          <Panel>
            <PanelHeader title="Upload history" description="Recent uploads within your scope" actions={<Button variant="quiet" size="sm" onClick={loadHistory} icon={<RefreshCw className="size-3.5" />} aria-label="Refresh" />} />
            <ul className="divide-y divide-line px-5 pb-2 pt-3 sm:px-6">
              {history.length === 0 && <EmptyState icon={<History className="size-5" />} title="No uploads yet" />}
              {history.map((b) => (
                <li key={b.id}>
                  <button onClick={() => setViewing(b)} className="focus-ring -mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-3 text-left hover:bg-paper">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-navy-50 text-navy-600"><FileSpreadsheet className="size-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-semibold text-ink">{b.file_name}</span>
                      <span className="block text-[12px] text-muted">{fmtDateTime(b.created_at)} · {fmtNum(b.total_rows)} rows</span>
                    </span>
                    <span className="flex flex-col items-end gap-1">
                      <ServiceChip code={b.service} />
                      {b.rejected_rows > 0 ? <Badge tone="warn">{fmtNum(b.rejected_rows)} rejected</Badge> : <Badge tone="ok">All accepted</Badge>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>

      <Modal open={!!viewing} onClose={() => setViewing(null)} size="xl" title="Import summary" description={viewing ? `${viewing.file_name} · ${fmtDateTime(viewing.created_at)}` : ''}
        footer={viewing && viewing.rejections.length > 0 ? (
          <Button variant="secondary" icon={<Download className="size-4" />} onClick={() => downloadBlob(new Blob([toCsv(['row', 'service_number', 'full_name', 'reason'], viewing.rejections.map((r) => [r.row, r.service_number, r.full_name, r.reason]))], { type: 'text/csv' }), `rejected-rows-${viewing.file_name}.csv`)}>
            Download rejected rows
          </Button>
        ) : undefined}>
        {viewing && <BatchDetail batch={viewing} />}
      </Modal>
    </div>
  );
}

function ImportSummary({ batch, onAgain, onView }: { batch: UploadBatch; onAgain: () => void; onView: () => void }) {
  return (
    <Panel className="overflow-hidden">
      <div className={cx('flex items-center gap-3 px-5 py-4 sm:px-6', batch.rejected_rows ? 'bg-warn-soft' : 'bg-ok-soft')}>
        {batch.rejected_rows ? <XCircle className="size-5 text-warn" /> : <CheckCircle2 className="size-5 text-ok" />}
        <div>
          <div className="font-display text-[15px] font-bold text-ink">Upload complete</div>
          <div className="text-[12.5px] text-ink/70">{batch.file_name}</div>
        </div>
      </div>
      <div className="grid grid-cols-3 divide-x divide-line border-b border-line">
        {[['Added', batch.inserted_rows, 'text-ok'], ['Updated', batch.updated_rows, 'text-info'], ['Rejected', batch.rejected_rows, batch.rejected_rows ? 'text-bad' : 'text-ink']].map(([l, n, c]) => (
          <div key={l as string} className="px-4 py-4 text-center">
            <div className={cx('font-display text-[26px] font-extrabold', c as string)}><AnimatedNumber value={n as number} /></div>
            <div className="text-[12px] font-medium text-muted">{l}</div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 p-4 sm:px-6">
        {batch.rejected_rows > 0 && <Button size="sm" onClick={onView}>Review rejected rows</Button>}
        <Button size="sm" variant="secondary" onClick={onAgain}>Upload another file</Button>
      </div>
    </Panel>
  );
}

function BatchDetail({ batch }: { batch: UploadBatch }) {
  return (
    <div>
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[['Total rows', batch.total_rows], ['Added', batch.inserted_rows], ['Updated', batch.updated_rows], ['Rejected', batch.rejected_rows]].map(([l, n]) => (
          <div key={l as string} className="rounded-xl bg-paper px-4 py-3"><div className="text-[12px] text-muted">{l}</div><div className="font-display text-[20px] font-bold tabular">{fmtNum(n as number)}</div></div>
        ))}
      </div>
      {batch.rejections.length === 0 ? <Alert tone="ok">Every row was accepted.</Alert> : (
        <div className="overflow-hidden rounded-xl border border-line">
          <TableWrap>
            <thead><tr><Th>Row</Th><Th>Service no.</Th><Th>Full name</Th><Th>Reason for rejection</Th></tr></thead>
            <tbody>
              {batch.rejections.map((r, i) => (
                <Tr key={i}><Td className="tabular text-muted">{r.row}</Td><Td className="font-mono text-[12.5px]">{r.service_number || '—'}</Td><Td>{r.full_name || '—'}</Td><Td className="text-bad">{r.reason}</Td></Tr>
              ))}
            </tbody>
          </TableWrap>
        </div>
      )}
    </div>
  );
}
