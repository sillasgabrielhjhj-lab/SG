import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * Ilustração vetorial gerada por destino (estilo pôster de viagem) usada
 * quando ainda não há foto licenciada cadastrada no painel.
 */
const PALETTES = [
  ["#ffcf9f", "#ff8a65", "#5b3f8c"],
  ["#bfe3ff", "#6fb1ff", "#1f4e9c"],
  ["#ffe2b8", "#ffb26b", "#d4566b"],
  ["#c6f0e8", "#69c7c0", "#1d6f8a"],
  ["#ffd6e0", "#f59fb8", "#6b4c9a"],
];

function seed(s: string) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return Math.abs(h);
}

export function DestinationArt({ slug, theme, className }: { slug: string; theme: string; className?: string }) {
  const h = seed(slug);
  const [top, mid, deep] = PALETTES[h % PALETTES.length]!;
  const sunX = 60 + (h % 220);
  const id = `g${h}`;
  const layer = () => {
    switch (theme) {
      case "city":
        return (
          <g fill={deep}>
            {Array.from({ length: 14 }, (_, i) => {
              const w = 18 + ((h >> i) % 14);
              const ht = 40 + ((h >> (i + 3)) % 90);
              return <rect key={i} x={i * 29 - 6} y={200 - ht} width={w} height={ht} rx="2" opacity={0.75 + (i % 3) * 0.08} />;
            })}
            <rect y="196" width="400" height="30" />
          </g>
        );
      case "mountain":
      case "snow":
        return (
          <g>
            <path d="M0 200 L70 95 L130 160 L210 70 L290 150 L340 110 L400 170 V225 H0Z" fill={deep} opacity="0.85" />
            {theme === "snow" ? <path d="M190 98 L210 70 L232 100 L220 95 L210 104 L200 94Z M58 112 L70 95 L84 116 L72 110Z" fill="#fff" /> : null}
            <path d="M0 215 Q100 170 200 205 T400 195 V225 H0Z" fill={theme === "snow" ? "#e8f0ff" : "#2f6b4f"} />
          </g>
        );
      case "nature":
        return (
          <g>
            <path d="M0 160 Q90 120 180 150 T400 140 V225 H0Z" fill="#2f6b4f" opacity="0.9" />
            <rect x="250" y="120" width="26" height="80" fill="#cfefff" opacity="0.9" />
            <path d="M0 190 Q110 165 220 190 T400 182 V225 H0Z" fill="#1f4f3a" />
          </g>
        );
      case "desert":
        return (
          <g>
            <path d="M0 175 Q80 130 170 170 T400 160 V225 H0Z" fill="#e7b36a" />
            <path d="M0 200 Q120 165 230 198 T400 190 V225 H0Z" fill="#c98d45" />
            <path d="M0 215 H400 V225 H0Z" fill={deep} opacity="0.5" />
          </g>
        );
      default:
        return (
          <g>
            <path d="M0 165 Q50 158 100 165 T200 165 T300 165 T400 165 V225 H0Z" fill={deep} opacity="0.85" />
            <path d="M0 185 Q50 178 100 185 T200 185 T300 185 T400 185 V225 H0Z" fill={deep} />
            <path d="M0 205 Q120 192 240 205 T400 200 V225 H0Z" fill="#f3d9a4" />
            <g fill="#1d3b2a" transform={`translate(${300 - (h % 200)} 0)`}>
              <path d="M52 205 Q60 150 72 118 L76 120 Q66 152 60 205Z" />
              <path d="M74 118 q-30 -6 -44 10 q22 -6 44 -6Z M74 118 q30 -10 46 4 q-24 -4 -46 0Z M74 118 q-8 -26 -30 -30 q18 14 26 32Z M74 118 q14 -24 38 -24 q-22 8 -34 26Z" />
            </g>
          </g>
        );
    }
  };
  return (
    <svg viewBox="0 0 400 225" preserveAspectRatio="xMidYMid slice" className={cn("size-full", className)} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={top} />
          <stop offset="1" stopColor={mid} />
        </linearGradient>
      </defs>
      <rect width="400" height="225" fill={`url(#${id})`} />
      <circle cx={sunX} cy="78" r="30" fill="#fff6e0" opacity="0.9" />
      {layer()}
    </svg>
  );
}

/** Foto cadastrada (quando houver) ou arte gerada. */
export function DestinationVisual({ slug, theme, imageUrl, alt, sizes, priority, className }: { slug: string; theme: string; imageUrl?: string | null; alt: string; sizes: string; priority?: boolean; className?: string }) {
  if (imageUrl && (imageUrl.startsWith("/uploads/") || /^https:\/\/[^/]+\.public\.blob\.vercel-storage\.com\//.test(imageUrl))) {
    return <Image src={imageUrl} alt={alt} fill sizes={sizes} priority={priority} className={cn("object-cover", className)} />;
  }
  // eslint-disable-next-line @next/next/no-img-element -- URL externa cadastrada no painel (domínio arbitrário)
  if (imageUrl) return <img src={imageUrl} alt={alt} loading={priority ? "eager" : "lazy"} className={cn("absolute inset-0 size-full object-cover", className)} />;
  return <DestinationArt slug={slug} theme={theme} className={className} />;
}
