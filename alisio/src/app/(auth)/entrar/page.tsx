import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/guards";
import { safeRedirectPath } from "@/features/auth/schemas";
import { LoginForm } from "@/features/auth/components/auth-forms";
import { GoogleButton } from "@/features/auth/components/google-button";
import { privateMetadata } from "@/lib/seo";

export const metadata: Metadata = privateMetadata("Entrar");

type Props = { searchParams: Promise<{ redirect?: string; erro?: string }> };

export default async function LoginPage({ searchParams }: Props) {
  const { redirect: to, erro } = await searchParams;
  const safe = safeRedirectPath(to, "/");
  if (await getCurrentUser()) redirect(safe);
  return (
    <div className="rounded-panel border border-line bg-surface p-6 shadow-card sm:p-8">
      <h1 className="text-2xl font-display font-semibold text-brand-950">Entre na sua conta</h1>
      <p className="mt-1 mb-6 text-sm text-fg-muted">Acompanhe suas viagens, salve viajantes e reserve mais rápido.</p>
      <GoogleButton redirect={safe} error={erro} />
      <LoginForm redirect={safe} />
      <p className="mt-6 text-center text-sm text-fg-muted">
        Primeira vez na Alísio?{" "}
        <Link href={`/cadastro${to ? `?redirect=${encodeURIComponent(safe)}` : ""}`} className="font-semibold text-brand-700 hover:underline">
          Crie sua conta
        </Link>
      </p>
    </div>
  );
}
