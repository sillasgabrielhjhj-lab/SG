import { unsubscribeNewsletter } from "@/features/marketing/campaigns";

export const metadata = { title: "Cancelar inscrição", robots: { index: false } };

export default async function Unsubscribe({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  const ok = token && token.length <= 100 ? await unsubscribeNewsletter(token) : false;
  return <div className="container-page py-20 text-center"><h1 className="font-display text-3xl font-semibold">{ok ? "Inscrição cancelada" : "Link inválido"}</h1><p className="mt-2 text-fg-muted">{ok ? "Você não receberá mais e-mails promocionais." : "Se continuar recebendo e-mails, fale com o atendimento."}</p></div>;
}
