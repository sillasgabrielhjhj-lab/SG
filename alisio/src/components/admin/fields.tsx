import type { ReactNode } from "react";
import { inputClass, labelClass } from "@/components/forms/action-form";
import { cn } from "@/lib/utils";

type Base = { name: string; label: string; className?: string; hint?: string };

export const T = ({ name, label, value, required, type = "text", className, hint, placeholder }: Base & { value?: string | number | null; required?: boolean; type?: string; placeholder?: string }) => (
  <label className={cn(labelClass, className)}>{label}<input name={name} type={type} defaultValue={value ?? ""} required={required} placeholder={placeholder} step={type === "number" ? "any" : undefined} className={inputClass} />{hint ? <span className="font-normal text-fg-muted">{hint}</span> : null}</label>
);

export const A = ({ name, label, value, rows = 4, className, hint, required }: Base & { value?: string | null; rows?: number; required?: boolean }) => (
  <label className={cn(labelClass, className)}>{label}<textarea name={name} rows={rows} defaultValue={value ?? ""} required={required} className={`${inputClass} h-auto py-2`} />{hint ? <span className="font-normal text-fg-muted">{hint}</span> : null}</label>
);

export const S = ({ name, label, value, options, className }: Base & { value?: string | null; options: [string, string][] }) => (
  <label className={cn(labelClass, className)}>{label}<select name={name} defaultValue={value ?? ""} className={inputClass}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
);

export const C = ({ name, label, checked, value }: { name: string; label: string; checked?: boolean; value?: string }) => (
  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name={name} value={value ?? "on"} defaultChecked={checked} className="size-4 accent-brand-700" /> {label}</label>
);

export const Multi = ({ name, label, options, selected }: { name: string; label: string; options: [string, string][]; selected: string[] }) => (
  <fieldset><legend className={labelClass}>{label}</legend><div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">{options.map(([v, l]) => <C key={v} name={name} value={v} label={l} checked={selected.includes(v)} />)}</div></fieldset>
);

export const Grid = ({ children, cols = 2 }: { children: ReactNode; cols?: 2 | 3 | 4 }) => <div className={cn("grid gap-3", cols === 2 ? "sm:grid-cols-2" : cols === 3 ? "sm:grid-cols-3" : "sm:grid-cols-4")}>{children}</div>;

export const cents = (v?: number | null) => (v == null ? "" : (v / 100).toFixed(2).replace(".", ","));
export const dateInput = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
