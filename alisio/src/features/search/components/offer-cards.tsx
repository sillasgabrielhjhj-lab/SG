import Link from "next/link";
import { AlertTriangle, Armchair, BadgeCheck, Briefcase, Clock, Coffee, Fuel, Gauge, Luggage, MapPin, Plane, ShieldCheck, Ship, Star, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatBRL } from "@/lib/money";
import { brDate, dayShift, duration, hhmm, shortDay, stopsLabel } from "@/lib/travel-format";
import { cn } from "@/lib/utils";
import { CABIN_LABELS, CAR_CATEGORY_LABELS, type ActivityOffer, type BusOffer, type CarOffer, type CruiseOffer, type FlightOffer, type HotelOffer, type InsuranceOffer, type Offer, type ProviderOutcome, type TransferOffer } from "@/features/travel/types";
import { HOTEL_AMENITIES, PROPERTY_TYPE_LABELS } from "@/features/search/filters";
import { ACTIVITY_CATEGORY_LABELS } from "@/features/travel/labels";
import { AddToCartButton } from "@/features/search/components/add-to-cart";

export function DemoBadge({ show }: { show: boolean }) {
  return show ? <Badge tone="sun" size="xs">DEMO</Badge> : null;
}

/** Preço final transparente: total com taxas, por pessoa e condição de pagamento. */
export function PriceBlock({ offer, perLabel = "por pessoa" }: { offer: Offer; perLabel?: string }) {
  const showPer = offer.travelers > 1 && offer.price.perTravelerCents;
  return (
    <div className="text-right">
      {showPer ? <p className="text-xs text-fg-muted">{formatBRL(offer.price.perTravelerCents!)} {perLabel}</p> : null}
      <p className="text-2xl font-bold text-brand-950 tabular">{formatBRL(offer.price.totalCents)}</p>
      <p className="text-xs text-fg-muted">
        {offer.travelers > 1 ? `Total para ${offer.travelers} viajantes` : "Total"}
        {offer.price.taxesCents ? ` · inclui ${formatBRL(offer.price.taxesCents)} de taxas` : " · taxas incluídas"}
      </p>
      {offer.paymentModel === "PAY_AT_DESTINATION" ? <p className="mt-1 text-xs font-semibold text-warning-700">Pagamento no destino</p> : null}
    </div>
  );
}

function CardShell({ children, className }: { children: React.ReactNode; className?: string }) {
  return <article className={cn("overflow-hidden rounded-panel border border-line bg-surface shadow-card transition-shadow hover:shadow-raised", className)}>{children}</article>;
}

function Policy({ offer }: { offer: Offer }) {
  return (
    <details className="group text-xs">
      <summary className="cursor-pointer list-none font-semibold text-brand-700 hover:underline">Regras da tarifa e cancelamento</summary>
      <div className="mt-2 space-y-1 rounded-card bg-surface-muted p-3 text-fg-muted">
        <p><strong className="text-fg">Cancelamento:</strong> {offer.cancellationPolicy}</p>
        {offer.changePolicy ? <p><strong className="text-fg">Alteração:</strong> {offer.changePolicy}</p> : null}
        <p><strong className="text-fg">Fornecedor:</strong> {offer.providerName}. Preço cotado agora; confirmado novamente antes do pagamento.</p>
      </div>
    </details>
  );
}

function SliceRow({ slice }: { slice: FlightOffer["details"]["slices"][number] }) {
  const shift = dayShift(slice.departAt, slice.arriveAt);
  const via = slice.segments.slice(0, -1).map((s) => s.destination).join(", ");
  return (
    <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3 sm:gap-5">
      <div>
        <p className="text-lg font-bold tabular">{hhmm(slice.departAt)}</p>
        <p className="text-xs font-semibold text-fg-muted">{slice.origin}</p>
      </div>
      <div className="text-center">
        <p className="text-xs text-fg-muted">{duration(slice.durationMinutes)}</p>
        <div className="relative my-1 h-px bg-line-strong">
          <Plane className="absolute top-1/2 right-0 size-3.5 -translate-y-1/2 text-brand-600" aria-hidden />
          {slice.segments.slice(0, -1).map((_, i) => <span key={i} className="absolute top-1/2 size-2 -translate-y-1/2 rounded-full border-2 border-coral-600 bg-surface" style={{ left: `${((i + 1) / slice.segments.length) * 100}%` }} />)}
        </div>
        <p className={cn("text-xs font-semibold", slice.stops ? "text-coral-700" : "text-success-700")}>{stopsLabel(slice.stops)}{via ? ` · ${via}` : ""}</p>
      </div>
      <div className="text-right">
        <p className="text-lg font-bold tabular">{hhmm(slice.arriveAt)}{shift > 0 ? <sup className="ml-0.5 text-xs text-coral-700">+{shift}</sup> : null}</p>
        <p className="text-xs font-semibold text-fg-muted">{slice.destination}</p>
      </div>
    </div>
  );
}

export function FlightOfferCard({ offer, searchId }: { offer: FlightOffer; searchId: string }) {
  const d = offer.details;
  return (
    <CardShell>
      <div className="grid gap-4 p-4 sm:p-5 md:grid-cols-[1fr_14rem]">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex -space-x-2">
              {d.carriers.map((c) => (
                <span key={c.code} className="flex size-8 items-center justify-center overflow-hidden rounded-full border border-line bg-white text-2xs font-bold text-brand-800" title={c.name}>
                  {c.logoUrl ? <img src={c.logoUrl} alt={c.name} className="size-6 object-contain" loading="lazy" /> : c.code}
                </span>
              ))}
            </div>
            <span className="text-sm font-semibold">{d.carriers.map((c) => c.name).join(" + ")}</span>
            <DemoBadge show={offer.isDemo} />
            <Badge tone="neutral" size="xs">{CABIN_LABELS[d.cabin]}{d.fareBrand ? ` · ${d.fareBrand}` : ""}</Badge>
          </div>
          {d.slices.map((s, i) => (
            <div key={i}>
              <p className="mb-1 text-2xs font-semibold tracking-wide text-fg-subtle uppercase">{d.slices.length === 2 ? (i === 0 ? "Ida" : "Volta") : `Trecho ${i + 1}`} · {shortDay(s.departAt)}</p>
              <SliceRow slice={s} />
            </div>
          ))}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted">
            <span className="flex items-center gap-1"><Briefcase className="size-3.5" aria-hidden /> {d.baggage.carryOn} bagagem de mão</span>
            <span className={cn("flex items-center gap-1", d.baggage.checked ? "text-success-700" : "")}><Luggage className="size-3.5" aria-hidden /> {d.baggage.checked ? `${d.baggage.checked} mala despachada incluída` : "Sem mala despachada"}</span>
            {offer.refundable ? <span className="flex items-center gap-1 text-success-700"><BadgeCheck className="size-3.5" aria-hidden /> Reembolsável</span> : null}
            {d.seatSelection ? <span className="flex items-center gap-1"><Armchair className="size-3.5" aria-hidden /> Assento marcado após a emissão (quando a companhia permitir)</span> : null}
          </div>
          <details className="text-xs">
            <summary className="cursor-pointer font-semibold text-brand-700 hover:underline">Detalhes dos voos</summary>
            <ul className="mt-2 space-y-1.5 rounded-card bg-surface-muted p-3 text-fg-muted">
              {d.slices.flatMap((s) => s.segments).map((g, i) => (
                <li key={i}>
                  <strong className="text-fg">{g.flightNumber}</strong> · {g.origin} {hhmm(g.departAt)} → {g.destination} {hhmm(g.arriveAt)} ({duration(g.durationMinutes)}){g.aircraft ? ` · ${g.aircraft}` : ""}
                  {g.operatingCarrierName && g.operatingCarrierName !== g.carrierName ? ` · operado por ${g.operatingCarrierName}` : ""}
                </li>
              ))}
            </ul>
          </details>
          <Policy offer={offer} />
        </div>
        <div className="flex flex-col justify-between gap-3 border-t border-line pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-5">
          <PriceBlock offer={offer} perLabel="por adulto (média)" />
          <AddToCartButton searchId={searchId} offerId={offer.id} fullWidth />
        </div>
      </div>
    </CardShell>
  );
}

export function Stars({ n }: { n: number }) {
  return (
    <span className="flex text-sun-500" aria-label={`${n} estrelas`}>
      {Array.from({ length: n }, (_, i) => <Star key={i} className="size-3.5 fill-current" aria-hidden />)}
    </span>
  );
}

export function HotelOfferCard({ offer, searchId, options = 1, detailHref }: { offer: HotelOffer; searchId: string; options?: number; detailHref: string }) {
  const d = offer.details;
  return (
    <CardShell className="grid md:grid-cols-[16rem_1fr]">
      <Link href={detailHref} className="relative block aspect-[16/10] bg-brand-100 md:aspect-auto">
        {d.images[0] ? <img src={d.images[0]} alt={d.name} className="size-full object-cover" loading="lazy" /> : <div className="flex size-full items-center justify-center bg-gradient-to-br from-brand-100 to-brand-200 font-display text-3xl text-brand-700">{d.name.slice(0, 1)}</div>}
        <span className="absolute top-3 left-3 rounded-full bg-white/95 px-2.5 py-1 text-2xs font-bold text-brand-800">{PROPERTY_TYPE_LABELS[d.propertyType] ?? d.propertyType}</span>
      </Link>
      <div className="grid gap-4 p-4 sm:grid-cols-[1fr_13rem] sm:p-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2"><Stars n={d.stars} /><DemoBadge show={offer.isDemo} /></div>
          <h3 className="font-display text-xl font-semibold text-brand-950"><Link href={detailHref} className="hover:underline">{d.name}</Link></h3>
          <p className="flex items-start gap-1 text-xs text-fg-muted"><MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {d.address}{d.distanceCenterKm != null ? ` · ${d.distanceCenterKm.toFixed(1).replace(".", ",")} km do centro` : ""}</p>
          {d.rating ? <p className="text-sm"><span className="rounded-md bg-brand-800 px-1.5 py-0.5 text-xs font-bold text-white tabular">{d.rating.toFixed(1).replace(".", ",")}</span> <span className="text-xs text-fg-muted">{d.ratingCount} avaliações</span></p> : null}
          <p className="text-sm font-medium">{d.room.name} · {d.room.beds}</p>
          <div className="flex flex-wrap gap-1.5">
            {d.room.breakfast ? <Badge tone="success" size="xs" icon={<Coffee className="size-3" />}>Café da manhã</Badge> : null}
            {offer.refundable ? <Badge tone="success" size="xs">Cancelamento grátis{d.freeCancellationUntil ? ` até ${brDate(d.freeCancellationUntil)}` : ""}</Badge> : <Badge tone="neutral" size="xs">Não reembolsável</Badge>}
            {d.amenities.filter((a) => a !== "breakfast").slice(0, 4).map((a) => <Badge key={a} tone="neutral" size="xs">{HOTEL_AMENITIES[a] ?? a}</Badge>)}
          </div>
          {options > 1 ? <p className="text-xs text-brand-700">+{options - 1} outras opções de quarto/tarifa</p> : null}
        </div>
        <div className="flex flex-col justify-between gap-3">
          <div className="text-right text-xs text-fg-muted">{d.nights} {d.nights === 1 ? "noite" : "noites"} · {d.rooms} {d.rooms === 1 ? "quarto" : "quartos"}</div>
          <PriceBlock offer={offer} perLabel="por hóspede" />
          <div className="grid gap-2">
            <Link href={detailHref} className="flex h-10 items-center justify-center rounded-field border border-line-strong text-sm font-semibold hover:border-brand-600">Ver detalhes</Link>
            <AddToCartButton searchId={searchId} offerId={offer.id} label="Reservar" size="sm" />
          </div>
        </div>
      </div>
    </CardShell>
  );
}

export function CarOfferCard({ offer, searchId }: { offer: CarOffer; searchId: string }) {
  const d = offer.details;
  return (
    <CardShell>
      <div className="grid gap-4 p-4 sm:grid-cols-[1fr_13rem] sm:p-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2"><Badge tone="brand" size="xs">{CAR_CATEGORY_LABELS[d.category]}</Badge><DemoBadge show={offer.isDemo} /><span className="text-xs text-fg-muted">{d.company}</span></div>
          <h3 className="text-lg font-semibold">{d.vehicle}</h3>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted">
            <span className="flex items-center gap-1"><Users className="size-3.5" aria-hidden /> {d.seats} lugares</span>
            <span className="flex items-center gap-1"><Luggage className="size-3.5" aria-hidden /> {d.bags} malas</span>
            <span className="flex items-center gap-1"><Gauge className="size-3.5" aria-hidden /> {d.transmission === "AUTOMATIC" ? "Automático" : "Manual"}</span>
            <span>{d.airConditioning ? "Ar-condicionado" : "Sem ar"}</span>
            <span>{d.mileage === "UNLIMITED" ? "Quilometragem livre" : `Até ${d.mileageLimitKm} km`}</span>
            <span className="flex items-center gap-1"><Fuel className="size-3.5" aria-hidden /> {d.fuelPolicy}</span>
          </div>
          <p className="text-xs text-fg-muted"><ShieldCheck className="mr-1 inline size-3.5" aria-hidden />{d.insurance} · Franquia {formatBRL(d.deductibleCents)} · Motorista a partir de {d.driverMinAge} anos</p>
          <p className="text-xs text-fg-muted">Retirada: {d.pickup.location}, {brDate(d.pickup.at)} {d.pickup.at.slice(11, 16)} · Devolução: {d.dropoff.location}, {brDate(d.dropoff.at)} {d.dropoff.at.slice(11, 16)}</p>
          <Policy offer={offer} />
        </div>
        <div className="flex flex-col justify-between gap-3">
          <p className="text-right text-xs text-fg-muted">{d.days} {d.days === 1 ? "diária" : "diárias"}</p>
          <PriceBlock offer={offer} />
          <AddToCartButton searchId={searchId} offerId={offer.id} fullWidth />
        </div>
      </div>
    </CardShell>
  );
}

export function ActivityOfferCard({ offer, searchId, detailHref }: { offer: ActivityOffer; searchId: string; detailHref?: string }) {
  const d = offer.details;
  return (
    <CardShell>
      <div className="grid gap-4 p-4 sm:grid-cols-[1fr_13rem] sm:p-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2"><Badge tone="brand" size="xs">{ACTIVITY_CATEGORY_LABELS[d.category] ?? d.category}</Badge><DemoBadge show={offer.isDemo} />{d.instantConfirmation ? <Badge tone="success" size="xs">Confirmação imediata</Badge> : <Badge tone="warning" size="xs">Sob confirmação</Badge>}</div>
          <h3 className="text-lg font-semibold">{detailHref ? <Link href={detailHref} className="hover:underline">{offer.title}</Link> : offer.title}</h3>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted">
            <span className="flex items-center gap-1"><Clock className="size-3.5" aria-hidden /> {duration(d.durationMinutes)}</span>
            <span className="flex items-center gap-1"><MapPin className="size-3.5" aria-hidden /> {d.location}</span>
            <span>{shortDay(d.startsAt)} às {hhmm(d.startsAt)}</span>
            {d.remaining != null && d.remaining <= 8 ? <span className="font-semibold text-coral-700">Restam {d.remaining} vagas</span> : null}
          </div>
          {d.rating ? <p className="text-xs text-fg-muted"><Star className="mr-1 inline size-3.5 fill-sun-500 text-sun-500" aria-hidden />{d.rating.toFixed(1).replace(".", ",")} ({d.ratingCount} avaliações)</p> : null}
          <Policy offer={offer} />
        </div>
        <div className="flex flex-col justify-between gap-3">
          <PriceBlock offer={offer} />
          {detailHref ? <Link href={detailHref} className="flex h-10 items-center justify-center rounded-field border border-line-strong text-sm font-semibold hover:border-brand-600">Ver horários</Link> : null}
          <AddToCartButton searchId={searchId} offerId={offer.id} fullWidth size="sm" />
        </div>
      </div>
    </CardShell>
  );
}

export function InsuranceCompare({ offers, searchId }: { offers: InsuranceOffer[]; searchId: string }) {
  const rows: [string, (o: InsuranceOffer) => React.ReactNode][] = [
    ["Despesas médicas e hospitalares", (o) => formatBRL(o.details.medicalCoverageCents)],
    ["Despesas odontológicas", (o) => formatBRL(o.details.dentalCoverageCents)],
    ["Extravio de bagagem", (o) => formatBRL(o.details.baggageCoverageCents)],
    ["Cancelamento de viagem", (o) => (o.details.cancellationCoverageCents ? formatBRL(o.details.cancellationCoverageCents) : "—")],
    ["Prática esportiva", (o) => (o.details.sportsCoverage ? "Incluída" : "—")],
    ["Assistência 24h", (o) => (o.details.assistance24h ? "Sim" : "—")],
    ["Valor por viajante", (o) => <strong>{formatBRL(o.details.perTravelerCents)}</strong>],
  ];
  return (
    <div className="overflow-x-auto rounded-panel border border-line bg-surface shadow-card">
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="border-b border-line">
            <th className="p-4 text-left text-xs font-semibold text-fg-muted uppercase">Coberturas (limites)</th>
            {offers.map((o) => (
              <th key={o.id} className="p-4 text-left align-top">
                <p className="font-display text-lg font-semibold text-brand-950">{o.details.planName}</p>
                <p className="text-xs font-normal text-fg-muted">{o.details.insurer} <DemoBadge show={o.isDemo} /></p>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map(([label, render]) => (
            <tr key={label}>
              <td className="p-4 text-fg-muted">{label}</td>
              {offers.map((o) => <td key={o.id} className="p-4 tabular">{render(o)}</td>)}
            </tr>
          ))}
          <tr>
            <td className="p-4 text-xs text-fg-muted">Total para {offers[0]?.travelers ?? 1} viajante(s), {offers[0]?.details.days} dias</td>
            {offers.map((o) => (
              <td key={o.id} className="space-y-2 p-4">
                <p className="text-xl font-bold tabular">{formatBRL(o.price.totalCents)}</p>
                <AddToCartButton searchId={searchId} offerId={o.id} label="Contratar" size="sm" fullWidth />
                <p className="text-2xs text-fg-subtle">{o.details.conditions}</p>
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function TransferOfferCard({ offer, searchId }: { offer: TransferOffer; searchId: string }) {
  const d = offer.details;
  return (
    <CardShell>
      <div className="grid gap-4 p-4 sm:grid-cols-[1fr_13rem] sm:p-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2"><Badge tone={d.kind === "PRIVATE" ? "brand" : "neutral"} size="xs">{d.kind === "PRIVATE" ? "Privativo" : "Compartilhado"}</Badge><DemoBadge show={offer.isDemo} /><span className="text-xs text-fg-muted">{d.company}</span></div>
          <h3 className="text-lg font-semibold">{d.vehicle}</h3>
          <p className="text-sm text-fg-muted">{d.from} → {d.to}</p>
          <p className="text-xs text-fg-muted">{shortDay(d.at)} às {hhmm(d.at)} · ~{duration(d.durationMinutes)} · até {d.maxPassengers} passageiros e {d.bags} malas</p>
          <Policy offer={offer} />
        </div>
        <div className="flex flex-col justify-between gap-3"><PriceBlock offer={offer} /><AddToCartButton searchId={searchId} offerId={offer.id} fullWidth /></div>
      </div>
    </CardShell>
  );
}

export function BusOfferCard({ offer, searchId }: { offer: BusOffer; searchId: string }) {
  const d = offer.details;
  return (
    <CardShell>
      <div className="grid gap-4 p-4 sm:grid-cols-[1fr_13rem] sm:p-5">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold">{d.company}</span><Badge tone="brand" size="xs">{d.seatClass.charAt(0) + d.seatClass.slice(1).toLowerCase()}</Badge><DemoBadge show={offer.isDemo} />{d.seatsAvailable <= 5 ? <span className="text-xs font-semibold text-coral-700">{d.seatsAvailable} assentos livres</span> : null}</div>
          <div className="grid grid-cols-[auto_1fr_auto] items-center gap-4">
            <div><p className="text-lg font-bold tabular">{hhmm(d.departAt)}</p><p className="text-xs text-fg-muted">{d.origin}</p></div>
            <div className="text-center text-xs text-fg-muted">{duration(d.durationMinutes)}<div className="my-1 h-px bg-line-strong" /></div>
            <div className="text-right"><p className="text-lg font-bold tabular">{hhmm(d.arriveAt)}{dayShift(d.departAt, d.arriveAt) > 0 ? <sup className="text-xs text-coral-700">+1</sup> : null}</p><p className="text-xs text-fg-muted">{d.destination}</p></div>
          </div>
          <p className="text-xs text-fg-muted">Bagagem: {d.baggage}</p>
          <Policy offer={offer} />
        </div>
        <div className="flex flex-col justify-between gap-3"><PriceBlock offer={offer} /><AddToCartButton searchId={searchId} offerId={offer.id} fullWidth /></div>
      </div>
    </CardShell>
  );
}

const CABIN_CATEGORY: Record<string, string> = { INTERNA: "Cabine interna", EXTERNA: "Cabine externa", VARANDA: "Cabine com varanda", SUITE: "Suíte" };

export function CruiseOfferCard({ offer, searchId }: { offer: CruiseOffer; searchId: string }) {
  const d = offer.details;
  return (
    <CardShell>
      <div className="grid gap-4 p-4 sm:grid-cols-[1fr_13rem] sm:p-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2"><Ship className="size-4 text-brand-600" aria-hidden /><span className="text-sm font-semibold">{d.ship}</span><span className="text-xs text-fg-muted">{d.cruiseLine}</span><DemoBadge show={offer.isDemo} /></div>
          <h3 className="text-lg font-semibold">{d.nights} noites saindo de {d.embarkPort} · {shortDay(d.departDate)}</h3>
          <p className="text-sm">{CABIN_CATEGORY[d.cabin.category]} para {d.cabin.occupancy} · {d.meals}</p>
          <p className="text-xs text-fg-muted">Roteiro: {d.itinerary.map((s) => s.port).join(" → ")}</p>
          {d.availableCabins <= 5 ? <p className="flex items-center gap-1 text-xs font-semibold text-coral-700"><AlertTriangle className="size-3.5" aria-hidden /> Poucas cabines nesta categoria</p> : null}
          <Policy offer={offer} />
        </div>
        <div className="flex flex-col justify-between gap-3"><PriceBlock offer={offer} perLabel="por hóspede" /><AddToCartButton searchId={searchId} offerId={offer.id} fullWidth /></div>
      </div>
    </CardShell>
  );
}

/** Situação dos fornecedores consultados (transparência: falhas e ausência de integração). */
export function ProviderNotice({ providers }: { providers: ProviderOutcome[] }) {
  const failed = providers.filter((p) => !p.ok);
  if (providers.length === 0)
    return (
      <div className="rounded-panel border border-warning-600/30 bg-warning-50 p-4 text-sm text-warning-700">
        Nenhum fornecedor está habilitado para este serviço no momento. A equipe da agência pode ativar integrações em Admin → Fornecedores.
      </div>
    );
  if (!failed.length) return null;
  return <p className="text-xs text-fg-muted">Alguns fornecedores não responderam a tempo ({failed.map((f) => f.name).join(", ")}). Os resultados podem estar incompletos.</p>;
}
