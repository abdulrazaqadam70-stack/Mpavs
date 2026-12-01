const dateFmt = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const numFmt = new Intl.NumberFormat('en-GB');

export const fmtDate = (d: string | Date | null | undefined) => (d ? dateFmt.format(new Date(d)) : '—');
export const fmtDateTime = (d: string | Date | null | undefined) => (d ? dateTimeFmt.format(new Date(d)) : '—');
export const fmtNum = (n: number | null | undefined) => numFmt.format(n ?? 0);

export function timeAgo(d: string | Date) {
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.round(h / 24);
  if (days < 30) return `${days} d ago`;
  return fmtDate(d);
}

export const pct = (part: number, total: number) => (total ? Math.round((part / total) * 1000) / 10 : 0);

/** Strip characters that have meaning in PostgREST filter strings. */
export const safeSearch = (q: string) => q.replace(/[%,()*\\:"']/g, ' ').trim().slice(0, 80);

export const isoDaysAgo = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
};
