import Link from "next/link";
import { runSearch } from "@/features/search/service";
import { addDaysISO, diffDays, flightParamsToQuery, todayISO, type FlightSearchParams } from "@/features/travel/search-params";
import { formatBRL } from "@/lib/money";
import { shortDay } from "@/lib/travel-format";
import { cn } from "@/lib/utils";

/** Datas flexíveis: menor preço para ±3 dias na ida (mantendo a duração da viagem). */
export async function FlexibleDates({ params }: { params: FlightSearchParams }) {
  const base = params.slices[0]!.date;
  const stay = params.slices[1] ? diffDays(base, params.slices[1].date) : 0;
  const days = [-3, -2, -1, 0, 1, 2, 3].map((d) => addDaysISO(base, d)).filter((d) => d >= todayISO());
  const results = await Promise.all(
    days.map(async (date) => {
      const p: FlightSearchParams = { ...params, flexible: false, slices: params.slices.map((s, i) => ({ ...s, date: i === 0 ? date : addDaysISO(date, stay) })) };
      const r = await runSearch("FLIGHT", p).catch(() => null);
      return { date, price: r?.offers[0]?.price.totalCents ?? null, href: `/passagens/resultados?${flightParamsToQuery({ ...p, flexible: true })}` };
    }),
  );
  const min = Math.min(...results.map((r) => r.price ?? Infinity));
  return (
    <nav aria-label="Datas flexíveis" className="grid grid-cols-3 gap-2 sm:grid-cols-7">
      {results.map((r) => (
        <Link key={r.date} href={r.href} aria-current={r.date === base ? "date" : undefined} className={cn("rounded-card border p-2 text-center text-xs transition-colors focus-ring", r.date === base ? "border-brand-600 bg-brand-50" : "border-line bg-surface hover:border-brand-400")}>
          <span className="block font-semibold text-fg">{shortDay(r.date)}</span>
          <span className={cn("block tabular", r.price === min ? "font-bold text-success-700" : "text-fg-muted")}>{r.price ? formatBRL(r.price) : "—"}</span>
        </Link>
      ))}
    </nav>
  );
}
