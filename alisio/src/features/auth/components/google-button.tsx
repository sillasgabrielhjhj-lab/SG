import { isGoogleLoginEnabled } from "@/features/auth/google.server";

/** Botão de login social (somente quando GOOGLE_CLIENT_ID/SECRET estiverem configurados). */
export function GoogleButton({ redirect, error }: { redirect: string; error?: string }) {
  if (!isGoogleLoginEnabled()) return null;
  return (
    <div className="mb-5 space-y-3">
      {error === "google" ? <p role="alert" className="rounded-card bg-danger-50 p-3 text-sm text-danger-700">Não foi possível entrar com o Google. Tente novamente ou use e-mail e senha.</p> : null}
      <a href={`/api/auth/google?redirect=${encodeURIComponent(redirect)}`} className="flex h-11 items-center justify-center gap-2 rounded-field border border-line-strong bg-surface text-sm font-semibold hover:border-brand-600 focus-ring">
        <svg viewBox="0 0 24 24" className="size-5" aria-hidden><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7Z" /><path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.6-4.9h-4v3.1A12 12 0 0 0 12 24Z" /><path fill="#FBBC05" d="M5.4 14.4a7.2 7.2 0 0 1 0-4.7V6.6h-4a12 12 0 0 0 0 10.9l4-3.1Z" /><path fill="#EA4335" d="M12 4.8c1.7 0 3.3.6 4.5 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8Z" /></svg>
        Continuar com Google
      </a>
      <p className="text-center text-xs text-fg-subtle">ou</p>
    </div>
  );
}
