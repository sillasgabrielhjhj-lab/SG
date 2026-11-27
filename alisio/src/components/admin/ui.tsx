import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function AdminTitle({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-2xl font-bold text-brand-950">{title}</h1>{description ? <p className="text-sm text-fg-muted">{description}</p> : null}</div>
      {action}
    </div>
  );
}

export function Panel({ title, children, className, action }: { title?: string; children: ReactNode; className?: string; action?: ReactNode }) {
  return (
    <section className={cn("rounded-panel border border-line bg-surface p-4 sm:p-5", className)}>
      {title ? <div className="mb-3 flex items-center justify-between gap-2"><h2 className="font-semibold">{title}</h2>{action}</div> : null}
      {children}
    </section>
  );
}

/** Tabela simples e responsiva (rolagem horizontal no mobile). */
export function DataTable<T>({ rows, columns, empty = "Nenhum registro.", rowKey }: { rows: T[]; columns: { header: string; cell: (row: T) => ReactNode; className?: string }[]; empty?: string; rowKey: (row: T) => string }) {
  return (
    <div className="overflow-x-auto rounded-panel border border-line bg-surface">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="bg-surface-muted text-left text-xs font-semibold text-fg-muted uppercase"><tr>{columns.map((c) => <th key={c.header} className={cn("px-4 py-3", c.className)}>{c.header}</th>)}</tr></thead>
        <tbody className="divide-y divide-line">{rows.map((r) => <tr key={rowKey(r)} className="hover:bg-surface-muted/60">{columns.map((c) => <td key={c.header} className={cn("px-4 py-3 align-top", c.className)}>{c.cell(r)}</td>)}</tr>)}</tbody>
      </table>
      {!rows.length ? <p className="p-5 text-sm text-fg-muted">{empty}</p> : null}
    </div>
  );
}

/** Filtros GET simples (busca + selects). */
export function FilterBar({ action, q, selects = [] }: { action: string; q?: string; selects?: { name: string; value?: string; options: [string, string][] }[] }) {
  return (
    <form action={action} method="get" className="flex flex-wrap gap-2">
      <input name="q" defaultValue={q} placeholder="Buscar…" className="h-10 min-w-48 flex-1 rounded-field border border-line-strong bg-surface px-3 text-sm" />
      {selects.map((s) => <select key={s.name} name={s.name} defaultValue={s.value ?? ""} className="h-10 rounded-field border border-line-strong bg-surface px-3 text-sm"><option value="">Todos</option>{s.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>)}
      <button className="h-10 rounded-field bg-brand-700 px-4 text-sm font-semibold text-white">Filtrar</button>
    </form>
  );
}

export function Pager({ page, total, perPage, href }: { page: number; total: number; perPage: number; href: (p: number) => string }) {
  const pages = Math.max(1, Math.ceil(total / perPage));
  if (pages <= 1) return null;
  return (
    <nav className="flex items-center justify-between text-sm" aria-label="Paginação">
      <span className="text-fg-muted">Página {page} de {pages} · {total} registros</span>
      <span className="flex gap-2">{page > 1 ? <Link href={href(page - 1)} className="rounded-field border border-line-strong px-3 py-1.5">Anterior</Link> : null}{page < pages ? <Link href={href(page + 1)} className="rounded-field border border-line-strong px-3 py-1.5">Próxima</Link> : null}</span>
    </nav>
  );
}

export const pageOf = (v?: string) => Math.max(1, Number(v) || 1);
