import type { ReactNode } from "react";
import { CheckCircle2 } from "lucide-react";

/** Topo das páginas de cada serviço: título, formulário e pontos de confiança. */
export function VerticalLanding({ eyebrow, title, subtitle, form, points, children }: { eyebrow: string; title: string; subtitle: string; form: ReactNode; points: string[]; children?: ReactNode }) {
  return (
    <>
      <section className="bg-hero pb-8 text-white">
        <div className="container-page pt-10 pb-6">
          <p className="text-xs font-semibold tracking-[0.22em] text-coral-200 uppercase">{eyebrow}</p>
          <h1 className="mt-2 max-w-3xl font-display text-4xl font-semibold text-balance sm:text-5xl">{title}</h1>
          <p className="mt-3 max-w-2xl text-white/80">{subtitle}</p>
        </div>
        <div className="container-page"><div className="rounded-panel bg-surface p-4 text-fg shadow-glow sm:p-5">{form}</div></div>
      </section>
      <section className="container-page grid gap-3 py-8 sm:grid-cols-3">
        {points.map((p) => (
          <p key={p} className="flex gap-2 rounded-panel border border-line bg-surface p-4 text-sm"><CheckCircle2 className="size-5 shrink-0 text-success-600" aria-hidden /> {p}</p>
        ))}
      </section>
      {children}
    </>
  );
}

/** Barra de resumo da busca com o formulário recolhível para modificar. */
export function SearchSummary({ title, detail, form }: { title: string; detail: string; form: ReactNode }) {
  return (
    <details className="group rounded-panel border border-line bg-surface shadow-card">
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 p-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-brand-950 sm:text-2xl">{title}</h1>
          <p className="text-sm text-fg-muted">{detail}</p>
        </div>
        <span className="rounded-full border border-line-strong px-4 py-2 text-sm font-semibold text-brand-700 group-open:bg-brand-50">Modificar busca</span>
      </summary>
      <div className="border-t border-line p-4">{form}</div>
    </details>
  );
}
