"use client";

import Link from "next/link";
import Script from "next/script";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Cookie } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/checkbox";

/**
 * Gestão de consentimento (LGPD). Rastreamento (GA4/GTM = análise; Meta
 * Pixel/Google Ads = marketing) só é carregado após consentimento explícito.
 * A escolha fica no cookie "als_consent" e é registrada no servidor.
 */
type Consent = { analytics: boolean; marketing: boolean; v: string };
const VERSION = "2026-11";
const COOKIE = "als_consent";
const listeners = new Set<() => void>();

function read(): Consent | null {
  if (typeof document === "undefined") return null;
  const raw = document.cookie.split("; ").find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(raw)) as Consent;
    return parsed.v === VERSION ? parsed : null;
  } catch {
    return null;
  }
}
let snapshot: string | null = null;
const getSnapshot = () => {
  const c = read();
  snapshot = c ? JSON.stringify(c) : "none";
  return snapshot;
};

function save(c: Omit<Consent, "v">) {
  const value: Consent = { ...c, v: VERSION };
  document.cookie = `${COOKIE}=${encodeURIComponent(JSON.stringify(value))}; Path=/; Max-Age=${60 * 60 * 24 * 180}; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  void fetch("/api/consent", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value) }).catch(() => undefined);
  listeners.forEach((l) => l());
}

export function openConsentPreferences() {
  window.dispatchEvent(new Event("als:consent-open"));
}

export function ConsentManager({ gaId, gtmId, pixelId }: { gaId?: string; gtmId?: string; pixelId?: string }) {
  const raw = useSyncExternalStore((cb) => (listeners.add(cb), () => listeners.delete(cb)), getSnapshot, () => "server");
  const consent = raw === "server" || raw === "none" ? null : (JSON.parse(raw) as Consent);
  const [custom, setCustom] = useState(false);
  const [forced, setForced] = useState(false);
  const [prefs, setPrefs] = useState({ analytics: false, marketing: false });

  useEffect(() => {
    const open = () => {
      setForced(true);
      setCustom(true);
    };
    window.addEventListener("als:consent-open", open);
    return () => window.removeEventListener("als:consent-open", open);
  }, []);

  const showBanner = raw !== "server" && (raw === "none" || forced);
  const finish = (c: Omit<Consent, "v">) => {
    save(c);
    setForced(false);
    setCustom(false);
  };

  return (
    <>
      {consent?.analytics && gaId ? (
        <>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${gaId}`} strategy="afterInteractive" />
          <Script id="ga4" strategy="afterInteractive">{`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('consent','default',{ad_storage:'${consent.marketing ? "granted" : "denied"}',analytics_storage:'granted'});gtag('config','${gaId}');`}</Script>
        </>
      ) : null}
      {consent?.analytics && gtmId ? <Script id="gtm" strategy="afterInteractive">{`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s);j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${gtmId}');`}</Script> : null}
      {consent?.marketing && pixelId ? <Script id="meta-pixel" strategy="afterInteractive">{`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${pixelId}');fbq('track','PageView');`}</Script> : null}

      {showBanner ? (
        <div role="dialog" aria-live="polite" aria-label="Preferências de cookies" className="fixed inset-x-3 bottom-3 z-(--z-toast) mx-auto max-w-3xl animate-slide-up rounded-panel border border-line bg-surface p-4 shadow-sheet sm:p-5">
          <div className="flex gap-3">
            <Cookie className="mt-0.5 size-5 shrink-0 text-coral-600" aria-hidden />
            <div className="space-y-3 text-sm">
              <p className="text-fg">
                Usamos cookies essenciais para o site funcionar e, com a sua permissão, cookies de análise e de marketing para melhorar sua experiência. Saiba mais na{" "}
                <Link href="/cookies" className="font-semibold text-brand-700 underline">Política de Cookies</Link>.
              </p>
              {custom ? (
                <div className="space-y-2 rounded-card bg-surface-muted p-3">
                  <Switch label="Essenciais" description="Sessão, carrinho e segurança. Sempre ativos." checked disabled readOnly />
                  <Switch label="Análise" description="Estatísticas de uso anônimas (Google Analytics)." checked={prefs.analytics} onChange={(e) => setPrefs((p) => ({ ...p, analytics: e.currentTarget.checked }))} />
                  <Switch label="Marketing" description="Anúncios relevantes e remarketing (Meta, Google Ads)." checked={prefs.marketing} onChange={(e) => setPrefs((p) => ({ ...p, marketing: e.currentTarget.checked }))} />
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => finish({ analytics: true, marketing: true })}>Aceitar todos</Button>
                <Button size="sm" variant="outline" onClick={() => finish({ analytics: false, marketing: false })}>Somente essenciais</Button>
                {custom ? (
                  <Button size="sm" variant="secondary" onClick={() => finish(prefs)}>Salvar escolhas</Button>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => setCustom(true)}>Personalizar</Button>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
