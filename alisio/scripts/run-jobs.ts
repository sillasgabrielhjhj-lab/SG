/**
 * Worker da fila para ambientes com processo contínuo (VPS/container) ou
 * execução manual: `npm run jobs:run` (uma rodada) ou `npm run jobs:run -- --loop`.
 * Na Vercel, a fila é processada pelo cron /api/jobs/run e logo após os webhooks.
 */
import "dotenv/config";
import { processJobs } from "../src/server/jobs/queue";
import { JOB_HANDLERS } from "../src/server/jobs/handlers";
import { runMaintenance } from "../src/server/maintenance";

const loop = process.argv.includes("--loop");

async function tick() {
  const r = await processJobs(JOB_HANDLERS, { limit: 50 });
  if (r.claimed) console.info(`[jobs] processadas ${r.claimed} (ok ${r.done}, falhas ${r.failed})`);
}

async function main() {
  if (!loop) {
    console.info("[jobs] manutenção:", await runMaintenance());
    return;
  }
  let last = 0;
  for (;;) {
    await tick().catch((e) => console.error("[jobs] erro", e));
    if (Date.now() - last > 15 * 60_000) {
      last = Date.now();
      await runMaintenance().catch((e) => console.error("[jobs] manutenção falhou", e));
    }
    await new Promise((r) => setTimeout(r, 5_000));
  }
}

main().then(() => process.exit(0), (e) => (console.error(e), process.exit(1)));
