import { NextResponse } from "next/server";
import { isAuthorizedCron } from "@/server/cron";
import { runMaintenance } from "@/server/maintenance";
import { errorResponse } from "@/server/http";

export const maxDuration = 300;

export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, ...(await runMaintenance()) });
  } catch (error) {
    return errorResponse(error, "cron.maintenance");
  }
}
