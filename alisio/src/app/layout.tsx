import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "@/styles/globals.css";
import { resolveAppUrl } from "@/lib/app-url";
import { ToastProvider } from "@/components/ui/toast";
import { ConsentManager } from "@/components/providers/consent-manager";

const jakarta = localFont({
  src: [
    { path: "../../node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2", style: "normal", weight: "200 800" },
    { path: "../../node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-ext-wght-normal.woff2", style: "normal", weight: "200 800" },
  ],
  variable: "--font-jakarta",
  display: "swap",
  fallback: ["system-ui", "Segoe UI", "Roboto", "Arial"],
});

const fraunces = localFont({
  src: [{ path: "../../node_modules/@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2", style: "normal", weight: "100 900" }],
  variable: "--font-fraunces",
  display: "swap",
  fallback: ["Georgia", "serif"],
});

export const metadata: Metadata = {
  metadataBase: new URL(resolveAppUrl()),
  title: { default: "Alísio — passagens, hotéis e pacotes de viagem", template: "%s | Alísio" },
  description: "Pesquise, compare e reserve passagens aéreas, hospedagens, pacotes, carros, passeios, seguro viagem e muito mais em um só lugar, com pagamento seguro em PIX ou cartão.",
  applicationName: "Alísio",
  openGraph: { type: "website", locale: "pt_BR", siteName: "Alísio" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = { themeColor: "#13294b", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${jakarta.variable} ${fraunces.variable}`}>
      <body className="min-h-dvh antialiased">
        <ToastProvider>
          {children}
          <ConsentManager gaId={process.env.NEXT_PUBLIC_GA4_ID} gtmId={process.env.NEXT_PUBLIC_GTM_ID} pixelId={process.env.NEXT_PUBLIC_META_PIXEL_ID} />
        </ToastProvider>
      </body>
    </html>
  );
}
