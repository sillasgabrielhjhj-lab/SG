import Link from "next/link";
import { confirmNewsletter } from "@/features/marketing/campaigns";

export const metadata = { title: "Inscrição na newsletter", robots: { index: false } };

export default async function ConfirmNewsletter({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  const ok = token && token.length <= 100 ? await confirmNewsletter(token) : false;
  return <div className="container-page py-20 text-center"><h1 className="font-display text-3xl font-semibold">{ok ? "Inscrição confirmada!" : "Link inválido ou expirado"}</h1><p className="mt-2 text-fg-muted">{ok ? "Você vai receber nossas ofertas e inspirações. Pode cancelar quando quiser." : "Inscreva-se novamente pelo rodapé do site."}</p><Link href="/" className="mt-4 inline-block font-semibold text-brand-700 underline">Ir para o início</Link></div>;
}
