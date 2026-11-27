import Link from "next/link";
import { ShieldX } from "lucide-react";

export const metadata = { title: "Acesso negado", robots: { index: false } };

export default function AccessDenied() {
  return <div className="container-page flex flex-col items-center gap-3 py-20 text-center"><ShieldX className="size-12 text-danger-600" aria-hidden /><h1 className="font-display text-3xl font-semibold">Acesso negado</h1><p className="text-fg-muted">Sua conta não tem permissão para esta área.</p><Link href="/" className="font-semibold text-brand-700 underline">Voltar ao início</Link></div>;
}
