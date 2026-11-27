import type { Metadata } from "next";
import { LegalPage } from "@/components/layout/legal-page";
import { getSiteSettings } from "@/features/settings/queries";

export const metadata: Metadata = { title: "Política de cancelamento e reembolso", alternates: { canonical: "/politica-de-cancelamento" } };

export default async function CancellationPolicy() {
  const s = await getSiteSettings();
  return (
    <LegalPage title="Política de cancelamento e reembolso" updated="26/11/2026">
      {s.cancellationPolicyText ? <p className="whitespace-pre-line">{s.cancellationPolicyText}</p> : null}
      <h2>Regra geral</h2>
      <p>Cada serviço tem a sua regra, definida pelo fornecedor e exibida nos resultados, no carrinho, no checkout e na reserva. O que for informado ali prevalece.</p>
      <h2>Passagens aéreas</h2>
      <ul><li>Você pode desistir sem custo em até 24 horas após a compra, desde que feita com antecedência mínima de 7 dias do embarque (Resolução ANAC nº 400/2016).</li><li>Fora desse prazo, aplicam-se as multas da tarifa; taxas de embarque são sempre reembolsáveis quando o bilhete não é utilizado.</li></ul>
      <h2>Hospedagens, passeios, carros e transfers</h2>
      <ul><li>Tarifas com “cancelamento grátis” podem ser canceladas sem custo até a data indicada.</li><li>Tarifas não reembolsáveis não geram devolução, salvo exigência legal.</li></ul>
      <h2>Ônibus</h2>
      <p>Em viagens interestaduais, o passageiro pode desistir até 3 horas antes do embarque, com retenção de até 5% do valor (Resolução ANTT nº 978/2023 e normas vigentes).</p>
      <h2>Seguro viagem</h2>
      <p>Pode ser cancelado com reembolso integral antes do início da vigência, conforme as condições gerais da seguradora.</p>
      <h2>Como solicitar e prazos de reembolso</h2>
      <p>Use a área Minhas viagens. O reembolso é proporcional ao valor devolvido pelo fornecedor e processado pelo mesmo meio de pagamento: no PIX, em geral imediato após a confirmação; no cartão, em até duas faturas, conforme o emissor.</p>
      {s.serviceFeeBps || s.serviceFeeFixedCents ? <p>A taxa de serviço da agência é reembolsada apenas quando nenhum serviço puder ser emitido.</p> : null}
    </LegalPage>
  );
}
