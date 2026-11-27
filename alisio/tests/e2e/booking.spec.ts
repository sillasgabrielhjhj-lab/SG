import { expect, test } from "@playwright/test";
import { acceptCookies, isoIn, login, trackPageErrors } from "./helpers";

/**
 * Fluxo completo com fornecedores de DEMONSTRAÇÃO e gateway dev:
 * busca de voo + hotel → carrinho (desconto de pacote) → checkout com
 * revalidação → PIX → aprovação por webhook assinado → emissão assíncrona →
 * reserva confirmada em Minhas viagens → consulta no painel administrativo.
 */
test("compra completa de voo + hotel com PIX e confirmação", async ({ page }) => {
  const assertNoErrors = trackPageErrors(page);
  await login(page, "cliente@alisio.dev");

  // Limpa o carrinho de execuções anteriores.
  await page.goto("/carrinho");
  while (await page.getByRole("button", { name: "Remover" }).count()) {
    await page.getByRole("button", { name: "Remover" }).first().click();
    await page.waitForTimeout(400);
  }

  const ida = isoIn(40);
  const volta = isoIn(45);
  await page.goto(`/passagens/resultados?tipo=ida-volta&origem=GRU&destino=SSA&ida=${ida}&volta=${volta}&adultos=1&classe=economica`);
  await expect(page.getByText(/voos encontrados/)).toBeVisible();
  await page.getByRole("button", { name: "Selecionar" }).first().click();
  await expect(page.getByText("Adicionado ao carrinho de viagem.")).toBeVisible();

  await page.goto(`/hospedagens/solar-do-pelourinho?entrada=${ida}&saida=${volta}&quartos=1&adultos=1`);
  await page.getByRole("button", { name: "Reservar" }).first().click();
  await expect(page.getByText("Adicionado ao carrinho de viagem.")).toBeVisible();

  await page.goto("/carrinho");
  await expect(page.getByText("Pacote voo + hospedagem")).toBeVisible();
  await page.getByRole("link", { name: "Continuar para o pagamento" }).click();
  await expect(page).toHaveURL(/\/checkout$/);

  // Passageiro
  await page.getByLabel("Nome", { exact: true }).fill("Carla");
  await page.getByLabel("Sobrenome").fill("Cliente");
  await page.getByLabel("Data de nascimento").fill("1990-05-10");
  await page.getByLabel("Número do documento").fill("529.982.247-25");
  await page.getByRole("button", { name: "Continuar" }).click();
  // Contato (pré-preenchido pela conta)
  await page.getByRole("button", { name: "Continuar" }).click();
  // Conferência com os fornecedores
  await page.getByRole("button", { name: "Confirmar preços com os fornecedores" }).click();
  await expect(page.getByRole("status").filter({ hasText: /confirmados|atualizado/ })).toBeVisible();
  const accept = page.getByLabel("Aceito os novos valores");
  if (await accept.count()) await accept.check();
  await page.getByRole("button", { name: "Continuar" }).click();
  // Cupom
  await page.getByRole("button", { name: /Continuar/ }).click();
  // Pagamento: PIX
  await page.getByRole("radio", { name: /PIX/ }).click();
  await page.getByRole("button", { name: "Revisar compra" }).click();
  // Revisão
  await page.getByRole("checkbox", { name: /Li e aceito/ }).check();
  await page.getByRole("button", { name: /Confirmar e pagar/ }).click();

  await expect(page).toHaveURL(/\/checkout\/pagamento\/ALS-/);
  await expect(page.getByAltText("QR Code PIX")).toBeVisible();
  const orderNumber = page.url().split("/").pop()!;

  // Simula o banco: webhook assinado processado pelo mesmo caminho de produção.
  await page.getByRole("button", { name: "Aprovar pagamento" }).click();
  await expect(page.getByRole("heading", { name: /Reserva confirmada|emitindo/ })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("heading", { name: /Reserva confirmada/ })).toBeVisible({ timeout: 30_000 });

  await page.goto(`/minhas-viagens/${orderNumber}`);
  await expect(page.getByText("Confirmada", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Voucher" }).first()).toBeVisible();
  assertNoErrors();
});

test("controle de acesso: cliente não acessa o admin; admin acessa", async ({ page, context }) => {
  await login(page, "cliente@alisio.dev");
  await page.goto("/admin");
  await expect(page).toHaveURL(/acesso-negado/);
  await context.clearCookies();
  await login(page, "admin@alisio.dev", "/admin");
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  for (const path of ["/admin/reservas", "/admin/fornecedores", "/admin/financeiro", "/admin/configuracoes", "/admin/produtos/hoteis", "/admin/promocoes", "/admin/marketing", "/admin/atendimento", "/admin/auditoria", "/admin/fila"]) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBe(200);
  }
});

test("busca com validação de formulário @mobile", async ({ page }) => {
  await acceptCookies(page);
  await page.goto("/passagens/resultados?tipo=ida&origem=GRU&destino=GRU&ida=2020-01-01&adultos=1");
  await expect(page.getByText("Revise os dados da busca:")).toBeVisible();
  await expect(page.getByText("Origem e destino devem ser diferentes")).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("tablist", { name: "Tipo de busca" })).toBeVisible();
});
