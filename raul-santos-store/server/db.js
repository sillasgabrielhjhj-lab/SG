// Camada de banco: PostgreSQL em produção (pg + Neon/Vercel) e PGlite (Postgres embutido) só para dev/teste sem DATABASE_URL.
import pg from 'pg';
pg.types.setTypeParser(20, Number); // int8 -> number (ids, contagens, centavos)
pg.types.setTypeParser(1700, Number); // numeric -> number

const SCHEMA_VERSION = '5';
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,name TEXT NOT NULL,email TEXT NOT NULL UNIQUE,password_hash TEXT NOT NULL,
 role TEXT NOT NULL DEFAULT 'user' CHECK(role IN('user','admin')),status TEXT NOT NULL DEFAULT 'active' CHECK(status IN('active','blocked')),
 kyc_status TEXT NOT NULL DEFAULT 'none' CHECK(kyc_status IN('none','pending','approved','rejected')),
 balance_cents BIGINT NOT NULL DEFAULT 0 CHECK(balance_cents>=0),created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS sessions(id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,user_id BIGINT NOT NULL REFERENCES users(id),token_hash TEXT NOT NULL UNIQUE,expires_at BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS products(id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN('unit','mix')),name TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',
 details TEXT NOT NULL DEFAULT '',price_cents BIGINT NOT NULL CHECK(price_cents>0),stock INTEGER CHECK(stock IS NULL OR stock>=0),active INTEGER NOT NULL DEFAULT 1,created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS orders(id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,user_id BIGINT NOT NULL REFERENCES users(id),product_id BIGINT NOT NULL REFERENCES products(id),kind TEXT NOT NULL,
 product_name TEXT NOT NULL,qty INTEGER NOT NULL,unit_price_cents BIGINT NOT NULL,total_cents BIGINT NOT NULL,
 status TEXT NOT NULL CHECK(status IN('pending','processing','completed','cancelled')),created_at TIMESTAMPTZ NOT NULL DEFAULT now(),updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS ledger(id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,user_id BIGINT NOT NULL,type TEXT NOT NULL,amount_cents BIGINT NOT NULL,balance_after BIGINT NOT NULL,ref_type TEXT,ref_id BIGINT,created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS deposits(id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,user_id BIGINT NOT NULL REFERENCES users(id),amount_cents BIGINT NOT NULL,provider TEXT NOT NULL,provider_ref TEXT UNIQUE,
 client_key TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','confirmed','failed','review')),qr_code TEXT,qr_code_base64 TEXT,expires_at TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),confirmed_at TIMESTAMPTZ,UNIQUE(user_id,client_key));
CREATE TABLE IF NOT EXISTS affiliates(user_id BIGINT PRIMARY KEY REFERENCES users(id),code TEXT NOT NULL UNIQUE,pix_key TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS referrals(id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,affiliate_id BIGINT NOT NULL,referred_user_id BIGINT NOT NULL UNIQUE,created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS commissions(id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,affiliate_id BIGINT NOT NULL,order_id BIGINT NOT NULL UNIQUE,referred_user_id BIGINT NOT NULL,amount_cents BIGINT NOT NULL,
 rate_percent DOUBLE PRECISION NOT NULL,status TEXT NOT NULL DEFAULT 'available' CHECK(status IN('available','requested','paid')),payout_id BIGINT,created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS payouts(id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,affiliate_id BIGINT NOT NULL,amount_cents BIGINT NOT NULL,pix_key TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN('requested','paid','rejected')),created_at TIMESTAMPTZ NOT NULL DEFAULT now(),processed_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS cards(id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,user_id BIGINT NOT NULL REFERENCES users(id),issuer_ref TEXT NOT NULL UNIQUE,brand TEXT,last4 TEXT,exp_month INTEGER,exp_year INTEGER,
 status TEXT NOT NULL DEFAULT 'active',created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS audit_logs(id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,user_id BIGINT,action TEXT NOT NULL,details TEXT,ip TEXT,created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS rate_limits(id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,key TEXT NOT NULL,at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_orders_user ON orders(user_id,id);CREATE INDEX IF NOT EXISTS ix_dep_user ON deposits(user_id,id);CREATE INDEX IF NOT EXISTS ix_led_user ON ledger(user_id,id);
CREATE INDEX IF NOT EXISTS ix_rate ON rate_limits(key,at);CREATE INDEX IF NOT EXISTS ix_comm_aff ON commissions(affiliate_id,status);
ALTER TABLE products ADD COLUMN IF NOT EXISTS brand TEXT NOT NULL DEFAULT '',ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT '',ADD COLUMN IF NOT EXISTS card_type TEXT NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS issuer_product TEXT NOT NULL DEFAULT '',ADD COLUMN IF NOT EXISTS deleted INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS client_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS ux_orders_key ON orders(user_id,client_key);
CREATE UNIQUE INDEX IF NOT EXISTS ux_led_dep ON ledger(ref_id) WHERE type='deposit';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS admin_note TEXT,ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS ux_led_refund ON ledger(ref_id) WHERE type='refund' AND ref_type='order';
CREATE TABLE IF NOT EXISTS order_events(id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,order_id BIGINT NOT NULL REFERENCES orders(id),actor_id BIGINT,from_status TEXT,to_status TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_oev_order ON order_events(order_id,id);
CREATE TABLE IF NOT EXISTS notifications(id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,user_id BIGINT NOT NULL REFERENCES users(id),title TEXT NOT NULL,body TEXT NOT NULL,ref_id BIGINT,created_at TIMESTAMPTZ NOT NULL DEFAULT now(),read_at TIMESTAMPTZ);
CREATE INDEX IF NOT EXISTS ix_not_user ON notifications(user_id,id) WHERE read_at IS NULL;
ALTER TABLE cards ADD COLUMN IF NOT EXISTS order_id BIGINT UNIQUE REFERENCES orders(id);`;

const toPg = (sql) => { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); }; // mantém SQL com "?" e converte para $1..$n
function wrap(query) {
  return {
    all: async (sql, p = []) => (await query(toPg(sql), p)).rows,
    get: async (sql, p = []) => (await query(toPg(sql), p)).rows[0],
    run: async (sql, p = []) => { const r = await query(toPg(sql), p); return { changes: r.rowCount ?? r.affectedRows ?? 0, rows: r.rows }; },
    exec: (sql) => query.exec(sql),
  };
}
const rawPg = (c) => Object.assign((s, p) => c.query(s, p), { exec: (s) => c.query(s) });
const rawLite = (t) => Object.assign((s, p) => t.query(s, p), { exec: (s) => t.exec(s) });

async function driver({ databaseUrl, localPath }) {
  if (databaseUrl) {
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 5, idleTimeoutMillis: 10000, connectionTimeoutMillis: 8000 });
    pool.on('error', (e) => console.error('pg pool', e.message));
    return {
      raw: rawPg(pool), close: () => pool.end(),
      async tx(fn) {
        const c = await pool.connect();
        try { await c.query('BEGIN'); const r = await fn(rawPg(c)); await c.query('COMMIT'); return r; }
        catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
        finally { c.release(); }
      },
    };
  }
  // Dev/teste: Postgres embutido (PGlite). Import com especificador dinâmico para não entrar no bundle da Vercel.
  const mod = '@electric-sql/pglite';
  const { PGlite } = await import(mod);
  const lite = new PGlite(localPath && localPath !== 'memory://' ? localPath : undefined);
  await lite.waitReady;
  return { raw: rawLite(lite), close: () => lite.close(), tx: (fn) => lite.transaction((t) => fn(rawLite(t))) };
}

export async function openDb(config) {
  const drv = await driver(config.db);
  const db = wrap(drv.raw);
  // tx(fn): fn recebe um handle transacional (mesma API); tx aninhado reaproveita a transação.
  db.tx = (fn) => drv.tx((q) => { const t = wrap(q); t.tx = (f) => f(t); return fn(t); });
  db.close = drv.close;
  const reg = await db.get("SELECT to_regclass('public.settings') IS NOT NULL AS ok");
  const v = reg.ok ? (await db.get("SELECT value FROM settings WHERE key='schema_version'"))?.value : null;
  if (v !== SCHEMA_VERSION) {
    await db.tx(async (t) => { // lock transacional: cold starts simultâneos não colidem no DDL
      await t.run('SELECT pg_advisory_xact_lock(727401)');
      await t.exec(SCHEMA);
      await t.run("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", ['schema_version', SCHEMA_VERSION]);
    });
  }
  return db;
}
