import { NextResponse } from "next/server";
import { isAuthorizedCron } from "@/server/cron";
import { processJobs } from "@/server/jobs/queue";
import { JOB_HANDLERS } from "@/server/jobs/handlers";
import { errorResponse } from "@/server/http";

export const maxDuration = 300;

/** Processa a fila (chamado por cron frequente ou worker externo). */
export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, ...(await processJobs(JOB_HANDLERS, { limit: 30 })) });
  } catch (error) {
    return errorResponse(error, "jobs.run");
  }
}
