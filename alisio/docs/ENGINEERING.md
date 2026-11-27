# Alísio — Guia de engenharia

## Stack
Next.js 16 (App Router, Server Components, Server Actions, `src/proxy.ts`), React 19, TypeScript estrito (`noUncheckedIndexedAccess`), Tailwind CSS 4 (tokens em `src/styles/globals.css`), PostgreSQL 16 + Prisma 7 (adapter-pg, client em `src/generated/prisma`), Zod 4, lucide-react, Vitest e Playwright. Redis opcional (`REDIS_URL`) para cache.

## Camadas
```
src/app/                 rotas finas (pt-BR): (site) público e conta, (auth), checkout, admin, api
src/features/<domínio>/  regras de negócio: service.ts (servidor), actions.ts ("use server"), schemas.ts (Zod), components/
src/server/              infraestrutura: env, db, auth (sessões, RBAC, guards), crypto, cache, fx, jobs, observability,
                         security (rate limit, CSRF), providers (pagamentos, e-mail, storage, WhatsApp), suppliers (conectores)
src/lib/                 utilitários isomórficos (dinheiro em centavos, formatação, validadores BR)
prisma/                  schema, migrations (com CHECK constraints) e seed (aeroportos/destinos reais + modo demo)
```

## Fornecedores (conectores)
Contrato único em `src/server/suppliers/types.ts` (`TravelProvider`: `search`, `revalidate`, `book`, `cancel`). Conectores em `src/server/suppliers/connectors/`:
- `demo` — inventário simulado determinístico (dev/homologação). Bloqueado em `APP_ENV=production`.
- `direct` — inventário próprio (hotéis com allotment por noite, passeios com capacidade por horário), administrado no painel.
- `duffel` — voos (Duffel API v2). `hotelbeds` — hotéis (APItude Booking API 1.0).
O registro (`registry.ts`) combina a tabela `Supplier` (status, ambiente, markup, comissão, credenciais criptografadas) com as variáveis de ambiente. Integrações sem conector (Expedia Rapid, Amadeus Enterprise, locadoras, seguradoras, rodoviárias, cruzeiros) estão catalogadas em `catalog.ts` com o que precisa ser contratado. Para adicionar um conector: implemente `TravelProvider`, registre em `CONNECTORS` e no catálogo, e cubra com teste.

## Regras inegociáveis
1. Dinheiro em centavos inteiros (BRL). Preço nunca vem do cliente: ofertas são guardadas no cache da busca (`features/search/service.ts`) e recuperadas pelo servidor ao adicionar ao carrinho; checkout recalcula tudo e exige que o total aceito seja igual ao calculado.
2. Revalidar com o fornecedor antes de pagar (`revalidateCart`) e novamente no momento da emissão (Duffel).
3. Pagamento aprovado somente via gateway (webhook assinado ou consulta ao provedor) em `features/payments/service.ts` (`applyPaymentStatus`). Estados finais não regridem; webhooks são idempotentes (`WebhookEvent`).
4. Emissão assíncrona pela fila (`booking.fulfill`). Falha de comunicação durante a emissão vira "sob consulta" (nunca re-tentar às cegas: risco de reserva duplicada). Itens recusados são reembolsados automaticamente.
5. Documentos de viajantes e credenciais de fornecedores são criptografados (AES-256-GCM, `server/crypto.ts`). Nunca logar dados sensíveis (o logger redige chaves sensíveis).
6. Autorização no servidor: `requireUser`/`requirePermission` em actions e rotas; `requireUserPage`/`requirePermissionPage` em páginas. Permissões em `server/auth/rbac.ts` (CUSTOMER, SUPPORT, OPERATIONS, FINANCE, MARKETING, ADMIN).
7. Toda ação administrativa gera `audit()`.
8. Dados de demonstração (`isDemo`) são sinalizados (selo DEMO + faixa de ambiente) e excluídos de produção, faturamento e dados estruturados.
9. "Economia" de pacote só existe via `BundleRule` ativa; preço "de/por" exige evidência registrada (CHECK no banco).
10. Textos ao usuário em pt-BR; código em inglês; acessibilidade (labels, foco visível, alvos ≥ 44px, `prefers-reduced-motion`).

## Fila assíncrona
`server/jobs/queue.ts`: tabela `Job` com `FOR UPDATE SKIP LOCKED`, retry exponencial e deduplicação. Tipos: `booking.fulfill`, `booking.cancel_item`, `order.expire`, `notification.send`, `price_alert.check`, `campaign.send`. Processada por `/api/jobs/run` (cron), logo após webhooks (`after()`), e por `npm run jobs:run -- --loop` em servidores próprios. `/api/cron/maintenance` expira reservas, concilia pagamentos, agenda alertas e lembretes e limpa caches.

## Testes
- Unitários: `tests/unit` (motor de preços, parâmetros de busca, filtros, regras de viajantes, fidelidade, assinaturas de webhook, criptografia, gateways).
- Integração (banco real `TEST_DATABASE_URL`): `tests/integration` — reserva completa, idempotência, divergência de preço, corrida por allotment, cancelamento com reembolso, expiração e estorno tardio.
- E2E: `tests/e2e` — compra completa com PIX, controle de acesso ao admin, validação de busca (desktop e mobile).
