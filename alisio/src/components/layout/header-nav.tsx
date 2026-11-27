"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Briefcase, ChevronDown, LayoutDashboard, LifeBuoy, LogOut, Menu, ShoppingBag, User, X } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { PRODUCT_NAV } from "@/components/layout/nav-items";
import { logoutAction } from "@/features/auth/actions";
import { cn } from "@/lib/utils";

type Props = { user: { name: string; isStaff: boolean } | null; cartCount: number };

function useClickOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && close();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);
  return ref;
}

function Dropdown({ label, children, align = "left" }: { label: React.ReactNode; children: React.ReactNode; align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const ref = useClickOutside(open, () => setOpen(false));
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((v) => !v)} className="flex h-10 items-center gap-1 rounded-full px-3 text-sm font-medium text-white/90 transition-colors hover:bg-white/10 hover:text-white focus-ring">
        {label} <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open ? (
        <div role="menu" onClick={() => setOpen(false)} className={cn("absolute top-full z-(--z-overlay) mt-2 min-w-56 animate-scale-in rounded-card border border-line bg-surface p-1.5 text-fg shadow-popover", align === "right" ? "right-0" : "left-0")}>
          {children}
        </div>
      ) : null}
    </div>
  );
}

const itemClass = "flex items-center gap-3 rounded-field px-3 py-2.5 text-sm hover:bg-surface-muted focus-ring";

export function HeaderNav({ user, cartCount }: Props) {
  const pathname = usePathname();
  const [mobile, setMobile] = useState(false);
  const [prevPath, setPrevPath] = useState(pathname);
  if (prevPath !== pathname) {
    setPrevPath(pathname);
    setMobile(false);
  }
  useEffect(() => {
    document.body.style.overflow = mobile ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobile]);
  const active = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const more = PRODUCT_NAV.filter((i) => !i.primary);

  return (
    <>
      <div className="container-page flex h-16 items-center gap-3">
        <button type="button" className="-ml-2 flex size-11 items-center justify-center rounded-full text-white hover:bg-white/10 lg:hidden focus-ring" aria-label="Abrir menu" onClick={() => setMobile(true)}>
          <Menu className="size-6" />
        </button>
        <Link href="/" aria-label="Alísio — página inicial" className="shrink-0 focus-ring rounded-field">
          <Logo inverse />
        </Link>
        <nav aria-label="Produtos" className="ml-4 hidden items-center gap-0.5 lg:flex">
          {PRODUCT_NAV.filter((i) => i.primary && i.href !== "/ofertas").map((i) => (
            <Link key={i.href} href={i.href} aria-current={active(i.href) ? "page" : undefined} className={cn("flex h-10 items-center rounded-full px-3 text-sm font-medium transition-colors focus-ring", active(i.href) ? "bg-white/15 text-white" : "text-white/85 hover:bg-white/10 hover:text-white")}>
              {i.label}
            </Link>
          ))}
          <Dropdown label="Mais serviços">
            {more.map((i) => (
              <Link key={i.href} href={i.href} role="menuitem" className={itemClass}>
                <i.icon className="size-4 text-brand-600" aria-hidden /> {i.label}
              </Link>
            ))}
          </Dropdown>
          <Link href="/ofertas" className="ml-1 flex h-9 items-center rounded-full bg-coral-600 px-3.5 text-sm font-semibold text-white hover:bg-coral-700 focus-ring">
            Ofertas
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <Link href="/ajuda" className="hidden h-10 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-white/85 hover:bg-white/10 hover:text-white xl:flex focus-ring">
            <LifeBuoy className="size-4" aria-hidden /> Ajuda
          </Link>
          <Link href="/minhas-viagens" className="hidden h-10 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-white/85 hover:bg-white/10 hover:text-white md:flex focus-ring">
            <Briefcase className="size-4" aria-hidden /> Minhas viagens
          </Link>
          {user ? (
            <Dropdown align="right" label={<span className="flex items-center gap-1.5"><User className="size-4" aria-hidden /><span className="hidden max-w-28 truncate sm:inline">{user.name.split(" ")[0]}</span></span>}>
              <Link href="/minha-conta" role="menuitem" className={itemClass}><User className="size-4 text-brand-600" aria-hidden /> Minha conta</Link>
              <Link href="/minhas-viagens" role="menuitem" className={itemClass}><Briefcase className="size-4 text-brand-600" aria-hidden /> Minhas viagens</Link>
              {user.isStaff ? <Link href="/admin" role="menuitem" className={itemClass}><LayoutDashboard className="size-4 text-brand-600" aria-hidden /> Painel administrativo</Link> : null}
              <form action={logoutAction}>
                <button type="submit" role="menuitem" className={cn(itemClass, "w-full text-danger-700")}><LogOut className="size-4" aria-hidden /> Sair</button>
              </form>
            </Dropdown>
          ) : (
            <Link href="/entrar" className="flex h-10 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-white hover:bg-white/10 focus-ring">
              <User className="size-4" aria-hidden /> <span className="hidden sm:inline">Entrar</span>
            </Link>
          )}
          <Link href="/carrinho" aria-label={`Carrinho de viagem, ${cartCount} ${cartCount === 1 ? "item" : "itens"}`} className="relative flex size-11 items-center justify-center rounded-full text-white hover:bg-white/10 focus-ring">
            <ShoppingBag className="size-5" aria-hidden />
            {cartCount > 0 ? <span className="absolute top-1 right-1 flex min-w-5 animate-pop items-center justify-center rounded-full bg-coral-600 px-1 text-2xs font-bold text-white tabular">{cartCount}</span> : null}
          </Link>
        </div>
      </div>

      {mobile ? (
        <div className="fixed inset-0 z-(--z-modal) lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 animate-fade-in bg-black/50" onClick={() => setMobile(false)} />
          <div className="absolute inset-y-0 left-0 flex w-[86%] max-w-sm animate-drawer-left flex-col bg-surface text-fg shadow-sheet">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <Logo />
              <button type="button" className="flex size-11 items-center justify-center rounded-full hover:bg-surface-muted focus-ring" aria-label="Fechar menu" onClick={() => setMobile(false)}>
                <X className="size-6" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3" aria-label="Menu principal">
              <p className="px-3 pt-1 pb-2 text-2xs font-semibold tracking-wider text-fg-subtle uppercase">Viaje com a gente</p>
              <div className="grid grid-cols-2 gap-2">
                {PRODUCT_NAV.map((i) => (
                  <Link key={i.href} href={i.href} className={cn("flex min-h-14 items-center gap-2.5 rounded-card border px-3 text-sm font-medium focus-ring", active(i.href) ? "border-brand-300 bg-brand-50 text-brand-800" : "border-line hover:bg-surface-muted")}>
                    <i.icon className="size-5 shrink-0 text-brand-600" aria-hidden /> {i.label}
                  </Link>
                ))}
              </div>
              <p className="px-3 pt-5 pb-2 text-2xs font-semibold tracking-wider text-fg-subtle uppercase">Sua conta</p>
              <Link href="/minhas-viagens" className={itemClass}><Briefcase className="size-4 text-brand-600" aria-hidden /> Minhas viagens</Link>
              <Link href="/minha-conta" className={itemClass}><User className="size-4 text-brand-600" aria-hidden /> Minha conta</Link>
              <Link href="/ajuda" className={itemClass}><LifeBuoy className="size-4 text-brand-600" aria-hidden /> Ajuda e atendimento</Link>
              {user?.isStaff ? <Link href="/admin" className={itemClass}><LayoutDashboard className="size-4 text-brand-600" aria-hidden /> Painel administrativo</Link> : null}
            </nav>
            <div className="border-t border-line p-3">
              {user ? (
                <form action={logoutAction}><button type="submit" className={cn(itemClass, "w-full text-danger-700")}><LogOut className="size-4" aria-hidden /> Sair</button></form>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Link href="/entrar" className="flex h-11 items-center justify-center rounded-field border border-line-strong text-sm font-semibold">Entrar</Link>
                  <Link href="/cadastro" className="flex h-11 items-center justify-center rounded-field bg-brand-700 text-sm font-semibold text-white">Criar conta</Link>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
