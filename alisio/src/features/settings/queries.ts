import "server-only";
import { db } from "@/server/db";
import { memoize } from "@/server/memo";

const settings = memoize(30_000, async () => (await db.siteSettings.findUnique({ where: { id: "default" } })) ?? db.siteSettings.create({ data: { id: "default" } }));

/** Configurações singleton da agência (cache por instância, 30s). */
export const getSiteSettings = () => settings.get();
export const clearSiteSettingsCache = () => settings.clear();
export type SiteSettingsData = Awaited<ReturnType<typeof getSiteSettings>>;
