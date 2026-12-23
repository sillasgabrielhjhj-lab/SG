import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT NOT NULL,email TEXT NOT NULL UNIQUE COLLATE NOCASE,password_hash TEXT NOT NULL,
 role TEXT NOT NULL DEFAULT 'user' CHECK(role IN('user','admin')),status TEXT NOT NULL DEFAULT 'active' CHECK(status IN('active','blocked')),
 kyc_status TEXT NOT NULL DEFAULT 'none' CHECK(kyc_status IN('none','pending','approved','rejected')),
 balance_cents INTEGER NOT NULL DEFAULT 0 CHECK(balance_cents>=0),created_at TEXT NOT NULL DEFAULT(datetime('now')));
CREATE TABLE IF NOT EXISTS sessions(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),token_hash TEXT NOT NULL UNIQUE,expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN('unit','mix')),name TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',
 details TEXT NOT NULL DEFAULT '',price_cents INTEGER NOT NULL CHECK(price_cents>0),stock INTEGER CHECK(stock IS NULL OR stock>=0),active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT(datetime('now')));
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),product_id INTEGER NOT NULL REFERENCES products(id),kind TEXT NOT NULL,
 product_name TEXT NOT NULL,qty INTEGER NOT NULL,unit_price_cents INTEGER NOT NULL,total_cents INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN('pending','processing','completed','cancelled')),created_at TEXT NOT NULL DEFAULT(datetime('now')),updated_at TEXT NOT NULL DEFAULT(datetime('now')));
CREATE TABLE IF NOT EXISTS ledger(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL,type TEXT NOT NULL,amount_cents INTEGER NOT NULL,balance_after INTEGER NOT NULL,ref_type TEXT,ref_id INTEGER,created_at TEXT NOT NULL DEFAULT(datetime('now')));
CREATE TABLE IF NOT EXISTS deposits(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),amount_cents INTEGER NOT NULL,provider TEXT NOT NULL,provider_ref TEXT UNIQUE,
 client_key TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','confirmed','failed','review')),qr_code TEXT,qr_code_base64 TEXT,expires_at TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')),confirmed_at TEXT,UNIQUE(user_id,client_key));
CREATE TABLE IF NOT EXISTS affiliates(user_id INTEGER PRIMARY KEY REFERENCES users(id),code TEXT NOT NULL UNIQUE,pix_key TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT(datetime('now')));
CREATE TABLE IF NOT EXISTS referrals(id INTEGER PRIMARY KEY,affiliate_id INTEGER NOT NULL,referred_user_id INTEGER NOT NULL UNIQUE,created_at TEXT NOT NULL DEFAULT(datetime('now')));
CREATE TABLE IF NOT EXISTS commissions(id INTEGER PRIMARY KEY,affiliate_id INTEGER NOT NULL,order_id INTEGER NOT NULL UNIQUE,referred_user_id INTEGER NOT NULL,amount_cents INTEGER NOT NULL,
 rate_percent REAL NOT NULL,status TEXT NOT NULL DEFAULT 'available' CHECK(status IN('available','requested','paid')),payout_id INTEGER,created_at TEXT NOT NULL DEFAULT(datetime('now')));
CREATE TABLE IF NOT EXISTS payouts(id INTEGER PRIMARY KEY,affiliate_id INTEGER NOT NULL,amount_cents INTEGER NOT NULL,pix_key TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN('requested','paid','rejected')),created_at TEXT NOT NULL DEFAULT(datetime('now')),processed_at TEXT);
CREATE TABLE IF NOT EXISTS cards(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),issuer_ref TEXT NOT NULL UNIQUE,brand TEXT,last4 TEXT,exp_month INTEGER,exp_year INTEGER,
 status TEXT NOT NULL DEFAULT 'active',created_at TEXT NOT NULL DEFAULT(datetime('now')));
CREATE TABLE IF NOT EXISTS audit_logs(id INTEGER PRIMARY KEY,user_id INTEGER,action TEXT NOT NULL,details TEXT,ip TEXT,created_at TEXT NOT NULL DEFAULT(datetime('now')));
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_orders_user ON orders(user_id,id);CREATE INDEX IF NOT EXISTS ix_dep_user ON deposits(user_id,id);CREATE INDEX IF NOT EXISTS ix_led_user ON ledger(user_id,id);`;
export function openDb(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON;PRAGMA busy_timeout=5000;');
  db.exec(SCHEMA);
  return db;
}
export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
