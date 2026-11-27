"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Minus, Plus, Users } from "lucide-react";
import { useDebounce } from "@/hooks/use-debounce";
import { cn } from "@/lib/utils";

/** Peças compartilhadas pelos formulários de busca (compactas e acessíveis). */
export const boxClass = "flex h-14 w-full items-center gap-2.5 rounded-field border border-line-strong bg-surface px-3 text-left text-sm transition-colors hover:border-fg-subtle focus-within:border-brand-600 focus-within:shadow-focus";

export function SearchField({ label, icon, error, children, className }: { label: string; icon?: ReactNode; error?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <label className={cn(boxClass, error && "border-danger-600")}>
        {icon ? <span className="shrink-0 text-brand-600">{icon}</span> : null}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-2xs font-semibold tracking-wide text-fg-muted uppercase">{label}</span>
          {children}
        </span>
      </label>
      {error ? <p className="mt-1 text-xs font-medium text-danger-700" role="alert">{error}</p> : null}
    </div>
  );
}

export const bareInput = "w-full min-w-0 bg-transparent text-sm font-semibold text-fg placeholder:font-normal placeholder:text-fg-subtle focus:outline-none [color-scheme:light]";

type Option = { value: string; label: string; detail?: string };

/** Campo com sugestões remotas (aeroportos, destinos, endereços) — combobox ARIA. */
export function Autocomplete({ endpoint, value, onChange, placeholder, mapItem, label, icon, error, className, name }: {
  endpoint: string;
  value: { value: string; label: string } | null;
  onChange: (v: { value: string; label: string } | null) => void;
  placeholder: string;
  mapItem: (raw: Record<string, string>) => Option;
  label: string;
  icon?: ReactNode;
  error?: string;
  className?: string;
  name?: string;
}) {
  const id = useId();
  const [text, setText] = useState(value?.label ?? "");
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Option[]>([]);
  const [active, setActive] = useState(0);
  const q = useDebounce(text, 180);
  const wrap = useRef<HTMLDivElement>(null);
  const [prevValue, setPrevValue] = useState(value);
  if (prevValue !== value) {
    setPrevValue(value);
    if (value) setText(value.label);
  }

  useEffect(() => {
    if (!open || q.trim().length < 2) return;
    const ctrl = new AbortController();
    fetch(`${endpoint}?q=${encodeURIComponent(q.trim())}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d: { items: Record<string, string>[] }) => {
        setItems(d.items.map(mapItem));
        setActive(0);
      })
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [q, open, endpoint, mapItem]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => wrap.current && !wrap.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const choose = (o: Option) => {
    onChange({ value: o.value, label: o.label });
    setText(o.label);
    setOpen(false);
  };
  const shown = open && q.trim().length >= 2 ? items : [];

  return (
    <div ref={wrap} className={cn("relative", className)}>
      <SearchField label={label} icon={icon} error={error}>
        <input
          name={name}
          role="combobox"
          aria-expanded={shown.length > 0}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={shown.length ? `${id}-${active}` : undefined}
          className={bareInput}
          placeholder={placeholder}
          value={text}
          autoComplete="off"
          onFocus={(e) => {
            setOpen(true);
            e.currentTarget.select();
          }}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            onChange(e.target.value.trim() ? { value: e.target.value.trim(), label: e.target.value } : null);
          }}
          onKeyDown={(e) => {
            if (!shown.length) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, shown.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              choose(shown[active]!);
            } else if (e.key === "Escape") setOpen(false);
          }}
        />
      </SearchField>
      {shown.length > 0 ? (
        <ul id={`${id}-list`} role="listbox" className="absolute top-full right-0 left-0 z-(--z-overlay) mt-1 max-h-80 animate-scale-in overflow-auto rounded-card border border-line bg-surface p-1 shadow-popover">
          {shown.map((o, i) => (
            <li
              key={`${o.value}-${i}`}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(o);
              }}
              onMouseEnter={() => setActive(i)}
              className={cn("cursor-pointer rounded-field px-3 py-2.5 text-sm", i === active ? "bg-brand-50" : "")}
            >
              <span className="font-semibold text-fg">{o.label}</span>
              {o.detail ? <span className="block text-xs text-fg-muted">{o.detail}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function Stepper({ label, hint, value, min, max, onChange }: { label: string; hint?: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <div>
        <p className="text-sm font-semibold text-fg">{label}</p>
        {hint ? <p className="text-xs text-fg-muted">{hint}</p> : null}
      </div>
      <div className="flex items-center gap-3">
        <button type="button" aria-label={`Diminuir ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)} className="flex size-9 items-center justify-center rounded-full border border-line-strong text-brand-700 hover:bg-brand-50 disabled:opacity-40 focus-ring"><Minus className="size-4" /></button>
        <span className="w-5 text-center text-sm font-bold tabular" aria-live="polite">{value}</span>
        <button type="button" aria-label={`Aumentar ${label}`} disabled={value >= max} onClick={() => onChange(value + 1)} className="flex size-9 items-center justify-center rounded-full border border-line-strong text-brand-700 hover:bg-brand-50 disabled:opacity-40 focus-ring"><Plus className="size-4" /></button>
      </div>
    </div>
  );
}

/** Seletor de viajantes em popover. */
export function TravelersPicker({ summary, error, children, label = "Viajantes" }: { summary: string; error?: string; children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative min-w-0">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={cn(boxClass, "focus-ring", error && "border-danger-600")}>
        <Users className="size-5 shrink-0 text-brand-600" aria-hidden />
        <span className="flex min-w-0 flex-col">
          <span className="text-2xs font-semibold tracking-wide text-fg-muted uppercase">{label}</span>
          <span className="truncate text-sm font-semibold text-fg">{summary}</span>
        </span>
      </button>
      {error ? <p className="mt-1 text-xs font-medium text-danger-700" role="alert">{error}</p> : null}
      {open ? (
        <div className="absolute top-full right-0 z-(--z-overlay) mt-1 w-[min(22rem,calc(100vw-2rem))] animate-scale-in rounded-card border border-line bg-surface p-4 shadow-popover">
          {children}
          <button type="button" onClick={() => setOpen(false)} className="mt-3 h-10 w-full rounded-field bg-brand-700 text-sm font-semibold text-white hover:bg-brand-800">Concluir</button>
        </div>
      ) : null}
    </div>
  );
}

export const airportItem = (r: Record<string, string>): Option => ({ value: r.iata!, label: `${r.city} (${r.iata})`, detail: `${r.name} · ${r.country}` });
export const destinationItem = (r: Record<string, string>): Option => ({ value: r.value!, label: r.label!, detail: r.detail });
