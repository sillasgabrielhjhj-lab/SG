// Função serverless da Vercel: recebe todas as rotas /api/* (ver rewrites em vercel.json).
import { openDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { loadConfig, bootstrapAdmin } from '../server/config.js';

let app; // reaproveitado entre invocações da mesma instância
async function init() {
  const config = loadConfig();
  if (!config.db.databaseUrl) throw new Error('DATABASE_URL/POSTGRES_URL não configurada');
  const db = await openDb(config);
  await bootstrapAdmin(db, config);
  return createApp({ db, config });
}
export default async function handler(req, res) {
  try { app ??= init(); await (await app)(req, res); }
  catch (e) {
    app = undefined; console.error('init/handler', e.message);
    if (!res.headersSent) { res.statusCode = 500; res.setHeader('Content-Type', 'application/json'); res.end('{"error":"Serviço indisponível"}'); }
  }
}
