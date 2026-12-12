'use client';

import { useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-[18px] border border-[var(--border)] bg-[var(--bg-card)] p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--border-active)] ${className}`}>
      {children}
    </div>
  );
}

/** Card sem hover (formulários/listas longas) */
export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-[18px] border border-[var(--border)] bg-[var(--bg-card)] p-5 ${className}`}>{children}</div>;
}

export function GlassCard({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`glass p-5 ${className}`}>{children}</div>;
}

export function Kicker({ children }: { children: ReactNode }) {
  return <span className="text-[11px] font-medium uppercase tracking-[0.18em] text-[var(--accent)]">{children}</span>;
}

export function PageHeader({ kicker, title, children }: { kicker?: string; title: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        {kicker && <Kicker>{kicker}</Kicker>}
        <h1 className="text-[clamp(24px,3vw,32px)] leading-tight tracking-[-0.02em]">{title}</h1>
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger'; small?: boolean };
export function Button({ variant = 'primary', small, className = '', ...p }: BtnProps) {
  const base = `inline-flex items-center justify-center gap-2 rounded-full font-medium transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-50 ${small ? 'min-h-9 px-4 py-1.5 text-xs' : 'min-h-11 px-5 py-3 text-sm'}`;
  const v = {
    primary: 'bg-[var(--text-primary)] text-[var(--bg-mist)] hover:bg-[var(--accent-hover)]',
    ghost: 'border border-[var(--accent-soft)] bg-[var(--bg-glass)] text-[var(--text-secondary)] hover:bg-[var(--bg-mist)]',
    danger: 'border border-[var(--danger)] text-[var(--danger)] hover:bg-[var(--bg-mist)]',
  }[variant];
  return <button className={`${base} ${v} ${className}`} {...p} />;
}

const inputCls =
  'min-h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg-card)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none transition-colors duration-200 placeholder:text-[var(--text-muted)] focus:border-[var(--border-active)] disabled:cursor-not-allowed disabled:opacity-60';

export function Field({ label, hint, locked, children }: { label: string; hint?: string; locked?: boolean; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
        {locked && <span aria-hidden>🔒</span>}
        {label}
        {locked && <span className="text-[var(--text-muted)]">(não editável)</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-[var(--text-muted)]">{hint}</span>}
    </label>
  );
}
export function Input(p: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={inputCls} {...p} />;
}
export function Select(p: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={inputCls} {...p} />;
}
export function Textarea(p: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`${inputCls} min-h-24`} {...p} />;
}

export function Badge({ children, tone = 'muted' }: { children: ReactNode; tone?: 'success' | 'warning' | 'danger' | 'accent' | 'muted' }) {
  const t = {
    success: 'text-[var(--success)] border-[var(--success)]',
    warning: 'text-[var(--warning)] border-[var(--warning)]',
    danger: 'text-[var(--danger)] border-[var(--danger)]',
    accent: 'text-[var(--accent)] border-[var(--accent-soft)]',
    muted: 'text-[var(--text-muted)] border-[var(--border)]',
  }[tone];
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${t}`}>{children}</span>;
}

export function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: ReactNode; tone?: 'success' | 'danger' }) {
  const color = tone === 'success' ? 'text-[var(--success)]' : tone === 'danger' ? 'text-[var(--danger)]' : 'text-[var(--text-primary)]';
  return (
    <Card>
      <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--text-muted)]">{label}</div>
      <div className={`num mt-1 text-[26px] leading-tight ${color}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-[var(--text-muted)]">{sub}</div>}
    </Card>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warning' | 'danger' | 'success'; children: ReactNode }) {
  const t = { info: 'var(--accent)', warning: 'var(--warning)', danger: 'var(--danger)', success: 'var(--success)' }[tone];
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className="rounded-[12px] border px-4 py-3 text-sm" style={{ borderColor: t, color: 'var(--text-secondary)', background: 'var(--bg-glass)' }}>
      {children}
    </div>
  );
}

export function Spinner() {
  return <div className="py-10 text-center text-sm text-[var(--text-muted)]">Carregando…</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="py-8 text-center text-sm text-[var(--text-muted)]">{children}</div>;
}

/** Modal fecha com ESC e clique fora */
export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="glass max-h-[92vh] w-full max-w-lg overflow-y-auto p-5" style={{ background: 'var(--bg-card)' }} onMouseDown={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg">{title}</h2>
          <button onClick={onClose} aria-label="Fechar" className="min-h-11 min-w-11 rounded-full text-[var(--text-muted)] transition-colors duration-200 hover:bg-[var(--bg-mist)]">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: string }[] }) {
  return (
    <div className="mb-5 flex gap-1 overflow-x-auto rounded-full border border-[var(--border)] bg-[var(--bg-card)] p-1" role="tablist">
      {items.map((i) => (
        <button
          key={i.id}
          role="tab"
          aria-selected={value === i.id}
          onClick={() => onChange(i.id)}
          className={`min-h-9 whitespace-nowrap rounded-full px-4 text-sm transition-colors duration-200 ${value === i.id ? 'bg-[var(--accent-mist)] text-[var(--accent)]' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-mist)]'}`}
        >
          {i.label}
        </button>
      ))}
    </div>
  );
}

export function BarChart({ data, format }: { data: { label: string; value: number }[]; format: (n: number) => string }) {
  const max = Math.max(1, ...data.map((d) => Math.abs(d.value)));
  return (
    <div className="flex h-40 items-end gap-2" role="img" aria-label="Gráfico de barras">
      {data.map((d) => (
        <div key={d.label} className="flex flex-1 flex-col items-center justify-end gap-1">
          <span className="num text-[10px] text-[var(--text-muted)]">{d.value ? format(d.value) : ''}</span>
          <div className="w-full rounded-t-[8px] transition-all duration-200" style={{ height: `${(Math.abs(d.value) / max) * 100}%`, minHeight: d.value ? 4 : 1, background: d.value < 0 ? 'var(--danger)' : 'var(--accent)' }} />
          <span className="text-[11px] text-[var(--text-muted)]">{d.label}</span>
        </div>
      ))}
    </div>
  );
}

export function Progress({ pct }: { pct: number }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-mist)]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-[var(--accent)] transition-all duration-200" style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Tabela no desktop, cards no mobile */
export function DataTable<T extends { id: string }>({ rows, columns, empty }: { rows: T[]; columns: { header: string; cell: (r: T) => ReactNode; className?: string }[]; empty: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--border)] text-[11px] uppercase tracking-[0.12em] text-[var(--text-muted)]">
              {columns.map((c) => <th key={c.header} className="px-3 py-2 font-medium">{c.header}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-[var(--border)] transition-colors duration-200 hover:bg-[var(--bg-mist)]">
                {columns.map((c) => <td key={c.header} className={`px-3 py-2.5 ${c.className ?? ''}`}>{c.cell(r)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="space-y-2 md:hidden">
        {rows.map((r) => (
          <div key={r.id} className="rounded-[12px] border border-[var(--border)] p-3">
            {columns.map((c) => (
              <div key={c.header} className="flex justify-between gap-3 py-0.5 text-sm">
                <span className="text-[var(--text-muted)]">{c.header}</span>
                <span className="text-right">{c.cell(r)}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
