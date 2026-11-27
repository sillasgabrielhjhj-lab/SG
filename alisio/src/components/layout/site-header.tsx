import { getCurrentUser } from "@/server/auth/guards";
import { hasPermission } from "@/server/auth/rbac";
import { getCartCount } from "@/features/cart/service";
import { HeaderNav } from "@/components/layout/header-nav";
import { DemoBanner } from "@/components/layout/demo-banner";

export async function SiteHeader() {
  const [user, cartCount] = await Promise.all([getCurrentUser(), getCartCount()]);
  return (
    <header className="sticky top-0 z-(--z-header) bg-brand-950/95 text-white backdrop-blur supports-[backdrop-filter]:bg-brand-950/85">
      <DemoBanner />
      <HeaderNav user={user ? { name: user.name, isStaff: hasPermission(user.role, "admin:access") } : null} cartCount={cartCount} />
    </header>
  );
}
