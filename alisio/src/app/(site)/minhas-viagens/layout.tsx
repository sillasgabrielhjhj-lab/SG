import { requireUserPage } from "@/server/auth/guards";
import { AccountShell } from "@/components/layout/account-shell";

export default async function TripsLayout({ children }: { children: React.ReactNode }) {
  await requireUserPage("/minhas-viagens");
  return <AccountShell>{children}</AccountShell>;
}
