import type { Metadata } from "next";
import { db } from "@/server/db";
import { PackageSearchForm } from "@/features/packages/components/package-form";
import { VerticalLanding } from "@/features/search/components/landing";
import { formatBRL } from "@/lib/money";
import { VERTICAL_LABELS } from "@/features/travel/types";

export const metadata: Metadata = { title: "Pacotes de viagem", description: "Monte seu pacote com voo, hospedagem, carro e passeios no mesmo carrinho e veja o desconto de pacote quando houver.", alternates: { canonical: "/pacotes" } };

export default async function PackagesPage() {
  const rules = await db.bundleRule.findMany({ where: { active: true }, orderBy: { discountBps: "desc" } });
  return (
    <VerticalLanding eyebrow="Pacotes" title="Monte o pacote do seu jeito" subtitle="Voo + hotel, com carro ou passeios, viagem multidestino ou personalizada. Cada item mostra seu preço individual e o total do pacote." form={<PackageSearchForm />} points={["Preço individual de cada serviço e total do pacote", "Desconto de pacote somente quando existe regra comercial ativa", "Reservas emitidas com cada fornecedor e informadas separadamente"]}>
      <section className="container-page space-y-3 pb-8">
        <h2 className="font-display text-2xl font-semibold text-brand-950">Descontos de pacote vigentes</h2>
        {rules.length ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {rules.map((r) => (
              <li key={r.id} className="rounded-panel border border-line bg-surface p-4">
                <p className="font-semibold">{r.name}</p>
                <p className="text-sm text-fg-muted">{(r.discountBps / 100).toLocaleString("pt-BR")}% sobre os itens pagos online{r.maxDiscountCents ? `, até ${formatBRL(r.maxDiscountCents)}` : ""}, ao combinar: {r.requiredVerticals.map((v) => VERTICAL_LABELS[v]).join(" + ")}.</p>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-fg-muted">No momento não há desconto de pacote ativo; você ainda pode combinar serviços e pagar tudo de uma vez.</p>}
        <p className="text-xs text-fg-muted">Para viagens multidestino, use a busca de passagens com “Múltiplos destinos” e adicione as hospedagens de cada cidade ao mesmo carrinho.</p>
      </section>
    </VerticalLanding>
  );
}
