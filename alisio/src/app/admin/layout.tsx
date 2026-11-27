import type { Metadata } from "next";
import Link from "next/link";
import { requirePermissionPage } from "@/server/auth/guards";
import { hasPermission, ROLE_LABELS, type Permission } from "@/server/auth/rbac";
import { Logo } from "@/components/brand/logo";
import { AdminNav, type AdminNavItem } from "@/components/admin/admin-nav";
import { DemoBanner } from "@/components/layout/demo-banner";

export const metadata: Metadata = { title: { default: "Administração", template: "%s | Admin Alísio" }, robots: { index: false, follow: false } };

const NAV: (AdminNavItem & { perm: Permission })[] = [
  { href: "/admin", label: "Dashboard", group: "Visão geral", perm: "admin:dashboard" },
  { href: "/admin/reservas", label: "Reservas", group: "Operação", perm: "admin:bookings" },
  { href: "/admin/atendimento", label: "Atendimento", group: "Operação", perm: "admin:support" },
  { href: "/admin/clientes", label: "Clientes", group: "Operação", perm: "admin:customers" },
  { href: "/admin/fornecedores", label: "Fornecedores", group: "Operação", perm: "admin:suppliers" },
  { href: "/admin/fila", label: "Fila de processamento", group: "Operação", perm: "admin:bookings.manage" },
  { href: "/admin/produtos/destinos", label: "Destinos", group: "Produtos", perm: "admin:catalog" },
  { href: "/admin/produtos/hoteis", label: "Hotéis", group: "Produtos", perm: "admin:catalog" },
  { href: "/admin/produtos/passeios", label: "Passeios e ingressos", group: "Produtos", perm: "admin:catalog" },
  { href: "/admin/produtos/ofertas", label: "Ofertas", group: "Produtos", perm: "admin:catalog" },
  { href: "/admin/promocoes", label: "Cupons e pacotes", group: "Comercial", perm: "admin:promotions" },
  { href: "/admin/marketing", label: "Marketing", group: "Comercial", perm: "admin:marketing" },
  { href: "/admin/financeiro", label: "Financeiro", group: "Comercial", perm: "admin:finance" },
  { href: "/admin/configuracoes", label: "Configurações", group: "Sistema", perm: "admin:settings" },
  { href: "/admin/auditoria", label: "Auditoria", group: "Sistema", perm: "admin:audit" },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePermissionPage("admin:access", "/admin");
  const items = NAV.filter((i) => hasPermission(user.role, i.perm)).map(({ perm: _p, ...i }) => i);
  return (
    <div className="min-h-dvh bg-canvas">
      <DemoBanner />
      <div className="lg:grid lg:grid-cols-[15rem_1fr]">
        <aside className="bg-brand-950 p-4 text-white lg:sticky lg:top-0 lg:h-dvh lg:overflow-y-auto">
          <div className="mb-5 flex items-center justify-between"><Link href="/admin"><Logo inverse /></Link><Link href="/" className="text-xs text-white/70 underline">Ver site</Link></div>
          <p className="mb-4 rounded-field bg-white/10 px-3 py-2 text-xs">{user.name}<br /><span className="text-white/60">{ROLE_LABELS[user.role]}</span></p>
          <details className="lg:hidden"><summary className="cursor-pointer text-sm font-semibold">Menu</summary><div className="mt-3"><AdminNav items={items} /></div></details>
          <div className="hidden lg:block"><AdminNav items={items} /></div>
        </aside>
        <main className="min-w-0 space-y-5 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
