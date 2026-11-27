import type { Metadata } from "next";
import { LegalPage } from "@/components/layout/legal-page";
import { CookiePreferencesLink } from "@/components/layout/cookie-preferences-link";

export const metadata: Metadata = { title: "Política de cookies", alternates: { canonical: "/cookies" } };

export default function CookiesPage() {
  return (
    <LegalPage title="Política de cookies" updated="26/11/2026">
      <h2>Essenciais (sempre ativos)</h2>
      <ul><li><strong>als_session</strong> — mantém você conectado (30 dias).</li><li><strong>als_cart</strong> — guarda o carrinho de quem não entrou na conta (30 dias).</li><li><strong>als_consent</strong> — registra suas escolhas de cookies (6 meses).</li></ul>
      <h2>Análise (com consentimento)</h2>
      <p>Google Analytics 4 / Google Tag Manager, para entender o uso do site de forma agregada.</p>
      <h2>Marketing (com consentimento)</h2>
      <p>Meta Pixel e Google Ads, para medir campanhas e exibir anúncios relevantes.</p>
      <p className="pt-2"><span className="font-semibold text-fg">Alterar escolhas: </span><span className="text-brand-700 underline"><CookiePreferencesLink /></span></p>
    </LegalPage>
  );
}
