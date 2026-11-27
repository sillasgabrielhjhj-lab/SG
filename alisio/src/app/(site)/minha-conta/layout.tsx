import { requireUserPage } from "@/server/auth/guards";
import { AccountShell } from "@/components/layout/account-shell";

export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  await requireUserPage("/minha-conta");
  return <AccountShell>{children}</AccountShell>;
}
