import "server-only";
import { randomInt } from "node:crypto";

const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // sem 0/O/1/I

function token(len: number) {
  let s = "";
  for (let i = 0; i < len; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
}

/** Número público da reserva: ALS-AAMM-XXXXXX (não sequencial). */
export function generateOrderNumber(now = new Date()) {
  const yymm = `${String(now.getUTCFullYear()).slice(2)}${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  return `ALS-${yymm}-${token(6)}`;
}

export const generateTicketNumber = () => `AT-${token(7)}`;
