import { cn } from "@/lib/utils";

/** Marca Alísio: vela estilizada sobre a linha do horizonte (vento que leva longe). */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={cn("size-9", className)} aria-hidden>
      <defs>
        <linearGradient id="als-sail" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="oklch(0.74 0.16 45)" />
          <stop offset="1" stopColor="oklch(0.62 0.18 32)" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="12" fill="oklch(0.27 0.08 255)" />
      <path d="M20 7c6.5 4.2 9.6 10.7 9.4 19.2H20V7Z" fill="url(#als-sail)" />
      <path d="M18 11.5c-3.9 3.6-6 8.5-6.2 14.7H18V11.5Z" fill="oklch(0.89 0.06 255)" />
      <path d="M8 29.5c4 2.2 8 2.2 12 0s8-2.2 12 0" fill="none" stroke="oklch(0.8 0.095 255)" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ className, inverse }: { className?: string; inverse?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark />
      <span className={cn("font-display text-[1.45rem] leading-none font-semibold tracking-tight", inverse ? "text-white" : "text-brand-900")}>
        alísio<span className="text-coral-600">.</span>
      </span>
    </span>
  );
}
