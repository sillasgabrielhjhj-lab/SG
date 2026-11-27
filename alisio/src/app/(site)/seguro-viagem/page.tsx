import type { Metadata } from "next";
import { InsuranceSearchForm } from "@/features/search/components/search-forms";
import { VerticalLanding } from "@/features/search/components/landing";

export const metadata: Metadata = { title: "Seguro viagem", description: "Compare planos de seguro viagem: cobertura médica, odontológica, bagagem, cancelamento e assistência 24h.", alternates: { canonical: "/seguro-viagem" } };

export default function InsurancePage() {
  return (
    <VerticalLanding eyebrow="Seguro viagem" title="Viaje protegido do embarque ao retorno" subtitle="Compare coberturas médicas, odontológicas, de bagagem e de cancelamento lado a lado. Para a Europa, o seguro com cobertura mínima de €30 mil é exigido no Espaço Schengen." form={<InsuranceSearchForm />} points={["Comparação lado a lado dos limites de cobertura", "Contratação somente por seguradoras e corretoras autorizadas", "Apólice e contatos de assistência em Minhas viagens"]}>
      <section className="container-page pb-8 text-sm text-fg-muted">
        <p className="rounded-panel border border-line bg-surface p-4">O seguro viagem é comercializado por seguradoras autorizadas pela SUSEP. Leia as condições gerais do plano antes de contratar; as coberturas valem conforme os limites e exclusões da apólice.</p>
      </section>
    </VerticalLanding>
  );
}
