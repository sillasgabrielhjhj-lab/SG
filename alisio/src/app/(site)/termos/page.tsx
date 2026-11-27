import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/layout/legal-page";

export const metadata: Metadata = { title: "Termos de uso", alternates: { canonical: "/termos" } };

export default function TermsPage() {
  return (
    <LegalPage title="Termos de uso" updated="26/11/2026">
      <h2>1. O que fazemos</h2>
      <p>A Alísio é uma agência de viagens digital que intermedeia a contratação de serviços turísticos prestados por terceiros (companhias aéreas, meios de hospedagem, locadoras, operadores, seguradoras e transportadoras). Cada serviço é regido também pelas condições do respectivo fornecedor, exibidas antes da compra.</p>
      <h2>2. Conta</h2>
      <p>Você é responsável pela veracidade dos dados informados, inclusive dos viajantes, e pela guarda da sua senha. Dados incorretos podem impedir o embarque ou o check-in, e eventuais correções seguem as regras do fornecedor.</p>
      <h2>3. Preços e disponibilidade</h2>
      <p>Preços e disponibilidade são informados pelos fornecedores em tempo real e podem mudar até a confirmação. Antes do pagamento revalidamos cada item; a reserva só é considerada confirmada após a aprovação do pagamento e a confirmação do fornecedor.</p>
      <h2>4. Pagamento</h2>
      <p>O pagamento é processado por gateway autorizado. Em compras com vários serviços, o pagamento é único, mas cada reserva é emitida separadamente; itens não confirmados são reembolsados automaticamente. Itens marcados como “pagamento no destino” são cobrados diretamente pelo fornecedor.</p>
      <h2>5. Cancelamentos, alterações e reembolsos</h2>
      <p>Seguem a <Link href="/politica-de-cancelamento" className="font-semibold text-brand-700 underline">Política de cancelamento</Link> e as regras tarifárias de cada serviço, observado o Código de Defesa do Consumidor e as normas da ANAC e da ANTT quando aplicáveis.</p>
      <h2>6. Documentação de viagem</h2>
      <p>É responsabilidade do viajante possuir documentos válidos, vistos, vacinas e autorizações exigidos pelo destino e pelos transportadores, inclusive para menores de idade.</p>
      <h2>7. Responsabilidades</h2>
      <p>Respondemos pela correta intermediação e pelas informações prestadas. A execução do serviço é de responsabilidade do fornecedor, sem prejuízo dos direitos do consumidor previstos em lei.</p>
      <h2>8. Foro</h2>
      <p>Fica eleito o foro do domicílio do consumidor.</p>
    </LegalPage>
  );
}
