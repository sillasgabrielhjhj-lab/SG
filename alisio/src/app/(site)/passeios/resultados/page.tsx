import type { Metadata } from "next";
import { ActivityResults } from "@/features/search/components/activity-results";

export const metadata: Metadata = { title: "Resultados de passeios", robots: { index: false } };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <ActivityResults sp={await searchParams} tickets={false} />;
}
