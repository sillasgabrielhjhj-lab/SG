import Link from "next/link";
import { Compass } from "lucide-react";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-hero px-4 text-center text-white">
      <Compass className="size-14 text-coral-200" aria-hidden />
      <h1 className="font-display text-4xl font-semibold">Rota não encontrada</h1>
      <p className="max-w-md text-white/80">A página que você procura mudou de lugar ou não existe mais.</p>
      <Link href="/" className="mt-2 rounded-full bg-coral-600 px-5 py-2.5 font-semibold">Voltar ao início</Link>
    </main>
  );
}
