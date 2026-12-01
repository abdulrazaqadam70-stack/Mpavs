import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import type { ReactNode, ThHTMLAttributes, TdHTMLAttributes } from 'react';
import { cx } from './index';

export function TableWrap({ children }: { children: ReactNode }) {
  return (
    <div className="scrollbar-thin overflow-x-auto">
      <table className="w-full min-w-[720px] border-separate border-spacing-0 text-left text-[13.5px]">{children}</table>
    </div>
  );
}

export function Th({ children, className, sortKey, sort, onSort, ...rest }: ThHTMLAttributes<HTMLTableCellElement> & {
  sortKey?: string; sort?: { key: string; asc: boolean }; onSort?: (key: string) => void;
}) {
  const active = sortKey && sort?.key === sortKey;
  return (
    <th scope="col" aria-sort={active ? (sort!.asc ? 'ascending' : 'descending') : undefined}
      className={cx('sticky top-0 z-[1] whitespace-nowrap border-b border-line bg-[#fafbfc] px-4 py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.08em] text-muted first:pl-5 last:pr-5 sm:first:pl-6 sm:last:pr-6', className)} {...rest}>
      {sortKey && onSort ? (
        <button type="button" onClick={() => onSort(sortKey)} className="focus-ring -mx-1 inline-flex items-center gap-1 rounded px-1 hover:text-ink">
          {children}
          {active ? (sort!.asc ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />) : <ArrowUpDown className="size-3 opacity-40" />}
        </button>
      ) : children}
    </th>
  );
}

export function Td({ children, className, ...rest }: TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cx('border-b border-line/70 px-4 py-3 align-middle first:pl-5 last:pr-5 sm:first:pl-6 sm:last:pr-6', className)} {...rest}>{children}</td>;
}

export function Tr({ children, selected, onClick }: { children: ReactNode; selected?: boolean; onClick?: () => void }) {
  return (
    <tr onClick={onClick} className={cx('transition-colors', onClick && 'cursor-pointer', selected ? 'bg-navy-50/70' : 'hover:bg-[#fafbfc]')}>{children}</tr>
  );
}

export function SkeletonRows({ cols, rows = 8 }: { cols: number; rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, i) => (
        <tr key={i}>
          {Array.from({ length: cols }).map((__, j) => (
            <td key={j} className="border-b border-line/70 px-4 py-3.5 first:pl-6"><div className="h-3.5 animate-pulse rounded bg-[#eceff3]" style={{ width: `${50 + ((i * 7 + j * 13) % 40)}%` }} /></td>
          ))}
        </tr>
      ))}
    </>
  );
}

export function FilterBar({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2.5 border-b border-line px-5 py-3.5 sm:px-6">{children}</div>;
}
