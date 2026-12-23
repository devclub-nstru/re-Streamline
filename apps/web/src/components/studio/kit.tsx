'use client';

import type { ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';

/** "45 min", "3.2 h", "18 h". */
export function minutesText(n: number): string {
  if (n > 0 && n < 1) return '<1 min';
  if (n < 60) return `${Math.round(n)} min`;
  const h = n / 60;
  return h < 10 ? `${h.toFixed(1)} h` : `${Math.round(h)} h`;
}

/** "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago", or a date. */
export function timeAgo(iso: string, now = Date.now()): string {
  const mins = Math.round((now - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d === 1) return 'yesterday';
  if (d < 7) return `${d} days ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/** Sum of the last `n` values and of the `n` before them. */
export function periodChange(values: number[], n: number): { now: number; before: number } {
  const last = values.slice(-n);
  const prev = values.slice(-2 * n, -n);
  const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
  return { now: sum(last), before: sum(prev) };
}

/** Tiny line chart; the last point is marked. Decorative: values are shown as text too. */
export function Sparkline({ values, height = 36 }: { values: number[]; height?: number }) {
  if (values.length < 2 || values.every((v) => v === 0)) return null;
  const max = Math.max(...values, 1);
  const w = 100;
  const pts = values.map((v, i) => [
    (i / (values.length - 1)) * w,
    height - 3 - (v / max) * (height - 6)
  ]);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  const [lx, ly] = pts[pts.length - 1];
  return (
    <svg
      className="sl-spark"
      viewBox={`0 0 ${w} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      style={{ height }}
    >
      <path d={`${line} L${w},${height} L0,${height} Z`} className="sl-spark-fill" />
      <path d={line} className="sl-spark-line" vectorEffect="non-scaling-stroke" />
      <circle cx={lx} cy={ly} r="2.2" className="sl-spark-dot" />
    </svg>
  );
}

/** "+12% vs previous 7 days" (or "No change", or "New" when there was nothing before). */
export function Trend({ now, before, label }: { now: number; before: number; label: string }) {
  if (now === before) {
    return (
      <span className="sl-trend flat">
        <Minus size={13} /> No change {label}
      </span>
    );
  }
  if (before === 0) {
    return (
      <span className="sl-trend up">
        <ArrowUpRight size={13} /> New {label}
      </span>
    );
  }
  const pct = Math.round(((now - before) / before) * 100);
  const up = pct >= 0;
  return (
    <span className={`sl-trend ${up ? 'up' : 'down'}`}>
      {up ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
      {up ? '+' : ''}
      {pct}% {label}
    </span>
  );
}

export function StatTile({
  icon,
  label,
  value,
  foot,
  spark,
  tone
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  foot?: ReactNode;
  spark?: number[];
  tone?: 'live';
}) {
  return (
    <div className={`sl-stile ${tone === 'live' ? 'live' : ''}`}>
      <div className="sl-stile-label">
        {icon}
        {label}
      </div>
      <div className="sl-stile-value">{value}</div>
      {foot && <div className="sl-stile-foot">{foot}</div>}
      {spark && <Sparkline values={spark} />}
    </div>
  );
}

/** Saves rows as a CSV file (quoted where needed; an empty row is a blank line). */
export function downloadCsv(filename: string, rows: (string | number)[][]) {
  const cell = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = rows.map((r) => r.map(cell).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
