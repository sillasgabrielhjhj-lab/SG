// Execução local / servidor próprio (Node). Na Vercel o ponto de entrada é api/index.js.
import http from 'node:http';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { loadConfig, bootstrapAdmin } from './config.js';
const config = loadConfig();
const db = await openDb(config);
await bootstrapAdmin(db, config);
if (!(await db.get("SELECT 1 AS x FROM users WHERE role='admin'"))) console.warn('Sem administrador: defina ADMIN_EMAIL e ADMIN_PASSWORD.');
if (!config.db.databaseUrl) console.warn(`DATABASE_URL ausente: usando Postgres embutido (PGlite) em ${config.db.localPath} — apenas para desenvolvimento.`);
http.createServer(createApp({ db, config })).listen(config.port, () => console.log(`RAUL SANTOS STORE em http://localhost:${config.port}`));
