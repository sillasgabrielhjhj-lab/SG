import type { Metadata } from "next";

/** Metadados de páginas privadas/transacionais (fora dos buscadores). */
export function privateMetadata(title: string): Metadata {
  return { title, robots: { index: false, follow: false } };
}
