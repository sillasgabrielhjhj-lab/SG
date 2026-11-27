import Link from "next/link";
import type { ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { list } from "@/features/search/filters";

type Raw = Record<string, string | string[] | undefined>;

export type FilterGroup =
  | { kind: "checks"; name: string; title: string; options: { value: string; label: string; count?: number }[] }
  | { kind: "radio"; name: string; title: string; options: { value: string; label: string }[] }
  | { kind: "toggle"; name: string; title: string; label: string }
  | { kind: "number"; name: string; title: string; placeholder: string; suffix?: string };

/**
 * Filtros como formulário GET (funciona sem JavaScript, URL compartilhável).
 * Os parâmetros da busca são preservados em campos ocultos.
 */
export function FiltersForm({ action, searchParams, baseKeys, groups }: { action: string; searchParams: Raw; baseKeys: string[]; groups: FilterGroup[] }) {
  const hidden = baseKeys.flatMap((k) => list(searchParams, k).slice(0, 1).map((v) => <input key={k} type="hidden" name={k} value={v} />));
  const hasFilters = groups.some((g) => list(searchParams, g.name).length > 0);
  const resetHref = `${action}?${new URLSearchParams(baseKeys.flatMap((k) => list(searchParams, k).slice(0, 1).map((v) => [k, v] as [string, string])))}`;
  const body = (
    <form action={action} method="get" className="space-y-5">
      {hidden}
      {list(searchParams, "ordem")[0] ? <input type="hidden" name="ordem" value={list(searchParams, "ordem")[0]} /> : null}
      {groups.map((g) => (
        <fieldset key={g.name} className="space-y-2">
          <legend className="mb-1 text-sm font-semibold text-fg">{g.title}</legend>
          {g.kind === "checks"
            ? g.options.map((o) => (
                <label key={o.value} className="flex items-center gap-2 text-sm text-fg-muted">
                  <input type="checkbox" name={g.name} value={o.value} defaultChecked={list(searchParams, g.name).includes(o.value)} className="size-4 accent-brand-700" />
                  <span className="flex-1">{o.label}</span>
                  {o.count != null ? <span className="text-xs text-fg-subtle tabular">{o.count}</span> : null}
                </label>
              ))
            : null}
          {g.kind === "radio"
            ? [{ value: "", label: "Todos" }, ...g.options].map((o) => (
                <label key={o.value} className="flex items-center gap-2 text-sm text-fg-muted">
                  <input type="radio" name={g.name} value={o.value} defaultChecked={(list(searchParams, g.name)[0] ?? "") === o.value} className="size-4 accent-brand-700" /> {o.label}
                </label>
              ))
            : null}
          {g.kind === "toggle" ? (
            <label className="flex items-center gap-2 text-sm text-fg-muted">
              <input type="checkbox" name={g.name} value="1" defaultChecked={list(searchParams, g.name)[0] === "1"} className="size-4 accent-brand-700" /> {g.label}
            </label>
          ) : null}
          {g.kind === "number" ? (
            <div className="flex items-center gap-2">
              <input type="number" name={g.name} min={0} inputMode="numeric" placeholder={g.placeholder} defaultValue={list(searchParams, g.name)[0] ?? ""} className="h-10 w-full rounded-field border border-line-strong bg-surface px-3 text-sm" />
              {g.suffix ? <span className="text-xs text-fg-muted">{g.suffix}</span> : null}
            </div>
          ) : null}
        </fieldset>
      ))}
      <div className="flex gap-2">
        <button type="submit" className="h-10 flex-1 rounded-field bg-brand-700 text-sm font-semibold text-white hover:bg-brand-800">Aplicar filtros</button>
        {hasFilters ? <Link href={resetHref} className="flex h-10 items-center rounded-field px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50">Limpar</Link> : null}
      </div>
    </form>
  );
  return (
    <>
      <details className="rounded-panel border border-line bg-surface p-4 lg:hidden">
        <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold"><SlidersHorizontal className="size-4" aria-hidden /> Filtros{hasFilters ? " (ativos)" : ""}</summary>
        <div className="mt-4">{body}</div>
      </details>
      <div className="hidden rounded-panel border border-line bg-surface p-5 lg:block">{body}</div>
    </>
  );
}

export function SortBar({ action, searchParams, options, count, label }: { action: string; searchParams: Raw; options: { value: string; label: string }[]; count: number; label: string }) {
  const current = list(searchParams, "ordem")[0] ?? options[0]?.value;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-fg-muted" aria-live="polite"><strong className="text-fg">{count}</strong> {label}</p>
      <form action={action} method="get" className="flex items-center gap-2">
        {Object.entries(searchParams).flatMap(([k, v]) => (k === "ordem" ? [] : (Array.isArray(v) ? v : v ? [v] : []).map((x, i) => <input key={`${k}-${i}`} type="hidden" name={k} value={x} />)))}
        <label htmlFor="ordem" className="text-sm text-fg-muted">Ordenar por</label>
        <select id="ordem" name="ordem" defaultValue={current} className="h-10 rounded-field border border-line-strong bg-surface px-3 text-sm">
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <button type="submit" className="h-10 rounded-field border border-line-strong px-3 text-sm font-semibold hover:border-brand-600">OK</button>
      </form>
    </div>
  );
}

export function ResultsLayout({ summary, filters, children }: { summary: ReactNode; filters?: ReactNode; children: ReactNode }) {
  return (
    <div className="container-page space-y-5 py-6">
      {summary}
      <div className={filters ? "grid gap-5 lg:grid-cols-[17rem_1fr]" : ""}>
        {filters ? <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">{filters}</aside> : null}
        <div className="min-w-0 space-y-4">{children}</div>
      </div>
    </div>
  );
}

export function SearchError({ messages, children }: { messages: Record<string, string>; children?: ReactNode }) {
  return (
    <div className="container-page py-8">
      <div className="rounded-panel border border-warning-600/30 bg-warning-50 p-5 text-sm text-warning-700">
        <p className="font-semibold">Revise os dados da busca:</p>
        <ul className="mt-2 list-disc pl-5">{[...new Set(Object.values(messages))].map((m) => <li key={m}>{m}</li>)}</ul>
      </div>
      {children ? <div className="mt-6">{children}</div> : null}
    </div>
  );
}
