import type { Metadata } from "next";
import Link from "next/link";
import { Accordion } from "@/components/ui/accordion";
import { JsonLd } from "@/components/travel/json-ld";

export const metadata: Metadata = { title: "Central de ajuda", description: "Perguntas frequentes sobre reservas, pagamentos, cancelamentos, reembolsos, bagagem e documentos.", alternates: { canonical: "/ajuda" } };

const FAQ: { group: string; items: [string, string][] }[] = [
  { group: "Reservas", items: [
    ["Quando minha reserva está confirmada?", "Somente depois que o pagamento é aprovado pelo gateway e o fornecedor (companhia aérea, hotel, locadora…) confirma o serviço. Você acompanha cada item em Minhas viagens e recebe o localizador e o voucher por e-mail."],
    ["Comprei vários serviços juntos. Eles são uma reserva única?", "Você faz um único pagamento, mas cada serviço é reservado com o respectivo fornecedor. Se um deles não confirmar, o valor daquele item é reembolsado automaticamente e os demais permanecem válidos."],
    ["O preço pode mudar até eu pagar?", "Sim. Tarifas de voos e hotéis mudam a todo momento. Antes do pagamento, confirmamos o preço e a disponibilidade com cada fornecedor; se algo mudar, mostramos o novo valor para você aceitar ou não."],
    ["O que significa “sob consulta”?", "O fornecedor ainda não respondeu à confirmação. Nossa equipe de operações acompanha e você é avisado assim que houver retorno; se não for possível confirmar, o valor é reembolsado."],
  ] },
  { group: "Pagamentos", items: [
    ["Quais formas de pagamento são aceitas?", "PIX e cartão de crédito com parcelamento. Débito, boleto e carteiras digitais ficam disponíveis quando habilitados no meio de pagamento contratado."],
    ["Vocês guardam os dados do meu cartão?", "Não. O cartão é digitado em um formulário seguro do próprio gateway de pagamento; a Alísio recebe apenas um token, a bandeira e os quatro últimos dígitos."],
    ["Quanto tempo tenho para pagar o PIX?", "O QR Code vale por 30 minutos. Depois disso a reserva expira e nenhuma cobrança é feita; se o pagamento cair após o prazo, ele é estornado automaticamente."],
  ] },
  { group: "Cancelamentos e alterações", items: [
    ["Como cancelo um serviço?", "Em Minhas viagens, abra a reserva e use “Cancelar serviço”. O cancelamento segue a política do fornecedor exibida antes da compra; o reembolso, quando houver, é proporcional ao valor devolvido pelo fornecedor."],
    ["Posso alterar datas ou nomes?", "Alterações dependem das regras de cada tarifa e podem ter multa e diferença de preço. Abra uma solicitação pela reserva e nossa equipe verifica as opções com o fornecedor."],
    ["Em quanto tempo recebo o reembolso?", "Processamos o reembolso assim que o fornecedor confirma. No PIX o crédito costuma ser imediato; no cartão, aparece em até duas faturas, conforme o banco emissor."],
  ] },
  { group: "Documentos e bagagem", items: [
    ["Quais documentos preciso para voar?", "Em voos nacionais, documento oficial com foto. Em voos internacionais, passaporte válido e, conforme o destino, visto e comprovantes exigidos pelo país. Confira as exigências do destino antes de viajar."],
    ["A bagagem está incluída?", "Cada tarifa informa a franquia de bagagem de mão e despachada nos resultados da busca. Você pode filtrar por voos com mala incluída."],
  ] },
];

export default function HelpPage() {
  return (
    <div className="container-page max-w-4xl py-8">
      <JsonLd data={{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: FAQ.flatMap((g) => g.items.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } }))) }} />
      <h1 className="font-display text-4xl font-semibold text-brand-950">Central de ajuda</h1>
      <p className="mt-2 text-fg-muted">Respostas rápidas para as dúvidas mais comuns. Não encontrou? <Link href="/atendimento" className="font-semibold text-brand-700 underline">Fale com a gente</Link>.</p>
      <div className="mt-8 space-y-8">
        {FAQ.map((g) => (
          <section key={g.group}>
            <h2 className="mb-3 text-xl font-semibold">{g.group}</h2>
            <Accordion items={g.items.map(([q, a]) => ({ id: q, title: q, content: <p className="text-sm text-fg-muted">{a}</p> }))} />
          </section>
        ))}
      </div>
    </div>
  );
}
