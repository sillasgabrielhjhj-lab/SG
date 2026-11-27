import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/layout/legal-page";

export const metadata: Metadata = { title: "Política de privacidade", alternates: { canonical: "/privacidade" } };

export default function PrivacyPolicy() {
  return (
    <LegalPage title="Política de privacidade" updated="26/11/2026">
      <p>Esta política explica como tratamos dados pessoais conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018 — LGPD).</p>
      <h2>1. Dados que coletamos</h2>
      <ul><li><strong>Cadastro:</strong> nome, e-mail, telefone, CPF e data de nascimento (opcionais quando não exigidos pela reserva).</li><li><strong>Viajantes:</strong> nome, data de nascimento, sexo, nacionalidade e documento (CPF, RG ou passaporte), exigidos pelos fornecedores para emitir reservas. Números de documento são armazenados criptografados.</li><li><strong>Pagamento:</strong> não armazenamos número de cartão; recebemos do gateway apenas token, bandeira e últimos dígitos.</li><li><strong>Navegação:</strong> cookies essenciais (sessão, carrinho, segurança) e, mediante consentimento, cookies de análise e marketing.</li></ul>
      <h2>2. Finalidades e bases legais</h2>
      <ul><li>Executar o contrato de intermediação de viagens (emitir, alterar e cancelar reservas) — execução de contrato.</li><li>Cumprir obrigações legais, fiscais e regulatórias (inclusive guarda de registros) — obrigação legal.</li><li>Prevenir fraudes e proteger a conta — legítimo interesse.</li><li>Enviar ofertas e newsletter — consentimento, revogável a qualquer momento.</li></ul>
      <h2>3. Compartilhamento</h2>
      <p>Compartilhamos os dados estritamente necessários com companhias aéreas, hotéis, locadoras, operadores de passeios, seguradoras e consolidadores que prestam o serviço contratado; com o gateway de pagamento; e com provedores de infraestrutura (hospedagem, e-mail). Alguns fornecedores estão fora do Brasil, e a transferência internacional ocorre para executar o contrato solicitado por você (art. 33, V, LGPD).</p>
      <h2>4. Retenção</h2>
      <p>Mantemos dados de reservas e pagamentos pelo prazo exigido em lei e para defesa em processos; dados de marketing até a revogação do consentimento.</p>
      <h2>5. Seus direitos</h2>
      <p>Você pode solicitar confirmação, acesso, portabilidade, correção, anonimização, exclusão e revogação de consentimento em <Link href="/minha-conta/privacidade" className="font-semibold text-brand-700 underline">Minha conta → Privacidade</Link> ou pelo <Link href="/atendimento" className="font-semibold text-brand-700 underline">atendimento</Link>. Respondemos em até 15 dias.</p>
      <h2>6. Segurança</h2>
      <p>Usamos HTTPS, criptografia de dados sensíveis, senhas com hash forte, controle de acesso por função, registros de auditoria e limitação de tentativas.</p>
      <h2>7. Encarregado (DPO)</h2>
      <p>Contato do encarregado: a definir pela empresa operadora, informado nesta página antes do início da operação.</p>
    </LegalPage>
  );
}
