import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { apiRoute, json } from "@/server/http";
import { requirePermission } from "@/server/auth/guards";
import { AppError } from "@/server/errors";
import { enforceRateLimit } from "@/server/security/rate-limit";
import { getStorageProvider } from "@/server/providers/storage";
import { audit } from "@/server/observability/audit";

export const runtime = "nodejs";
const MAX_BYTES = 6 * 1024 * 1024;

/** Upload de imagens do catálogo (equipe com admin:catalog/marketing): valida, remove metadados e converte para WebP. */
export const POST = apiRoute(async (request) => {
  const user = await requirePermission("admin:access");
  await enforceRateLimit(`upload:${user.id}`, 60, 600);
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new AppError("BAD_REQUEST", "Envie um arquivo de imagem.");
  if (file.size > MAX_BYTES) throw new AppError("BAD_REQUEST", "Imagem acima de 6 MB.");
  const input = Buffer.from(await file.arrayBuffer());
  const meta = await sharp(input).metadata().catch(() => null);
  if (!meta || !["jpeg", "png", "webp"].includes(meta.format ?? "")) throw new AppError("BAD_REQUEST", "Formato inválido. Use JPG, PNG ou WebP.");
  const output = await sharp(input).rotate().resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
  const stored = await getStorageProvider().put(`catalog/${randomUUID()}.webp`, output, "image/webp");
  await audit({ actorId: user.id, action: "media.uploaded", entityType: "Media", entityId: stored.key });
  return json({ url: stored.url });
});
