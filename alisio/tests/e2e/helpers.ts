import { expect, type Page } from "@playwright/test";

export const DEMO_PASSWORD = "Alisio@2026";

/** Aceita o banner de cookies (LGPD) para não cobrir os elementos. */
export async function acceptCookies(page: Page) {
  await page.addLocatorHandler(page.getByRole("dialog", { name: "Preferências de cookies" }), async (dialog) => {
    await dialog.getByRole("button", { name: "Somente essenciais" }).click();
  });
}

export async function login(page: Page, email: string, redirect = "/") {
  await acceptCookies(page);
  await page.goto(`/entrar?redirect=${encodeURIComponent(redirect)}`);
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[autocomplete="current-password"]').fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).not.toHaveURL(/\/entrar/);
}

export function trackPageErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return () => expect(errors, "erros de JavaScript na página").toEqual([]);
}

export const isoIn = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
