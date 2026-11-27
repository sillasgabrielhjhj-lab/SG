# Alísio — agência de viagens digital

Plataforma full-stack para pesquisar, comparar, reservar, pagar e administrar viagens: passagens aéreas, hospedagens (hotéis, resorts, pousadas, hostels, apartamentos e casas), pacotes dinâmicos, aluguel de carros, passeios, ingressos, seguro viagem, transfers, ônibus e cruzeiros — com carrinho único, checkout em etapas, pagamentos com confirmação pelo gateway, área do cliente, central de atendimento e painel administrativo completo.

> **Ambiente de demonstração**: com `DEMO_SUPPLIERS_ENABLED=true` e `PAYMENT_PROVIDER=dev`, o site exibe uma faixa de aviso, os itens simulados levam o selo **DEMO** e nenhuma cobrança real acontece. Em `APP_ENV=production` esses modos são **bloqueados na inicialização**.

## Sumário
1. [Arquitetura](#arquitetura) · 2. [Funcionalidades](#funcionalidades) · 3. [Integrações](#integrações) · 4. [Executar localmente](#executar-localmente) · 5. [Variáveis de ambiente](#variáveis-de-ambiente) · 6. [Testes](#testes) · 7. [Publicar (Vercel)](#publicar-na-vercel) · 8. [Segurança e LGPD](#segurança-e-lgpd) · 9. [Pendências para operação comercial](#pendências-para-operação-comercial)

## Arquitetura
```
Navegador ─► Next.js 16 (Vercel)
              ├─ Server Components (leitura com guards de autorização)
              ├─ Server Actions (Zod + RBAC + rate limit + auditoria)
              ├─ Route Handlers (/api: autocomplete, webhooks, cron, fila, exportações, uploads)
              └─ proxy.ts (redirecionamento otimista de áreas privadas)
                    │
   ┌────────────────┼──────────────────────────────┐
   ▼                ▼                              ▼
PostgreSQL 16   Conectores de fornecedores      Provedores
(Prisma 7)      demo · direct · duffel ·        pagamentos (dev/Stripe/Mercado Pago)
fila Job,       hotelbeds (+catálogo de         e-mail (console/Resend/SMTP), WhatsApp,
cache, rate     integrações a contratar)        storage (local/Vercel Blob), câmbio PTAX/BCB,
limit, auditoria                                Google OAuth, Google Places
Redis (opcional) — cache compartilhado
```
Detalhes e regras obrigatórias: [`docs/ENGINEERING.md`](docs/ENGINEERING.md). Estado e próximos passos: [`PROJECT_STATUS.md`](PROJECT_STATUS.md).

**Fluxo de compra**: busca agregada em paralelo (timeout + retry por fornecedor) → normalização e conversão para BRL (PTAX) com markup → cache da busca → carrinho (o servidor recupera a oferta; o cliente nunca envia preço) → checkout: passageiros, contato, **revalidação com cada fornecedor** (aceite explícito de preço alterado), cupom, pagamento, revisão → pedido + pagamento idempotentes → **webhook assinado** confirma no provedor → fila emite cada item no fornecedor → itens recusados são reembolsados automaticamente → notificações e vouchers.

## Funcionalidades
- **Busca**: 10 tipos (abas na home), autocomplete de aeroportos/IATA e destinos, datas flexíveis (±3 dias), ida e volta / só ida / múltiplos destinos, passageiros por faixa etária e classe. Filtros na URL (funcionam sem JavaScript): companhia, escalas, horário, duração, preço, bagagem, reembolsável; estrelas, nota, comodidades, tipo de hospedagem, distância, cancelamento grátis; categoria/câmbio/km livre/locadora; etc.
- **Resultados** com preço final (taxas incluídas), por pessoa, regras de tarifa, cancelamento e alteração, bagagem, escalas, selo DEMO e transparência quando um fornecedor falha.
- **Hospedagens**: página própria de cada hotel do inventário (galeria, descrição, mapa OSM, comodidades, tipos de quarto, disponibilidade e preço por datas, regras, horários, avaliações moderadas, JSON-LD) e detalhe de tarifas de fornecedores externos.
- **Pacotes**: montador voo + hotel (+ carro), resumo com desconto de pacote **somente** quando há regra comercial ativa.
- **Carrinho** persistente (convidado e logado, mesclado no login), cupons, descontos combinados, taxas, parcelamento, itens "pagar no destino" e aviso de reservas separadas por fornecedor.
- **Checkout** em 7 etapas, viajantes salvos, validação de idade na data da viagem e de passaporte, PIX (QR + copia e cola + contagem regressiva) e cartão tokenizado no navegador (Stripe Payment Element / Mercado Pago Brick), 3-D Secure, nova tentativa de pagamento, acompanhamento em tempo real.
- **Conta**: resumo, Minhas viagens (próximas/histórico, detalhe com localizador, voucher imprimível, comprovante, regras, cancelamento conforme fornecedor, solicitação de alteração, avaliação pós-viagem), pagamentos e reembolsos, viajantes frequentes (documentos criptografados), alertas de preço, favoritos, cupons, fidelidade (extrato, categorias, resgates), notificações, dados pessoais, segurança (senha e sessões), privacidade (exportação JSON e solicitações LGPD).
- **Atendimento**: central de ajuda (FAQ com dados estruturados), formulário de contato (anti-spam), chamados com conversa e atualização automática, WhatsApp.
- **Admin** (menu filtrado por papel, auditoria em todas as ações): dashboard (faturamento, vendas, reservas, pendentes, pagamentos aprovados/recusados, cancelamentos, reembolsos, clientes, produtos mais vendidos, destinos mais procurados, conversão, ticket médio, gráfico diário); reservas (filtros, itens por fornecedor, resolução de itens sob consulta, cancelamento, reembolso manual, anotações e notificação ao cliente, reprocessamento); clientes (perfil, histórico, bloqueio, papéis); produtos (destinos, hotéis com quartos e disponibilidade por noite, passeios com geração de horários, ofertas com regra "de/por" comprovada, upload de imagens convertidas para WebP); cupons e regras de pacote; financeiro (recebido, taxas, descontos, reembolsos, comissões por fornecedor, CSV); marketing (banners, campanhas de newsletter em lotes, templates de notificação editáveis, moderação de avaliações); atendimento; fornecedores (status, ambiente, markup, comissão, credenciais somente-escrita criptografadas, histórico de erros e latência); configurações (identidade, contatos, redes, formas de pagamento, taxas, parcelamento, fidelidade, políticas, solicitações LGPD com anonimização); auditoria; fila de processamento.
- **Notificações**: cadastro, confirmação de e-mail, pagamento aprovado/recusado, reserva confirmada/não confirmada, alteração, cancelamento, reembolso, lembrete de viagem, alerta de preço, newsletter (dupla confirmação) — e-mail com layout próprio e WhatsApp por templates aprovados.
- **SEO**: URLs em pt-BR, metadata e canonical, Open Graph com imagem gerada, sitemap.xml dinâmico, robots.txt (bloqueia tudo fora de produção), JSON-LD (Hotel, TouristTrip, TouristDestination, FAQPage — sem notas DEMO), páginas de resultados fora do índice.

## Integrações
| Integração | Situação |
|---|---|
| **Fornecedor de demonstração** (todas as verticais) | Funcionando (somente dev/homologação) |
| **Inventário próprio** (hotéis e passeios) | Funcionando — reserva com decremento atômico, confirmação imediata ou sob consulta |
| **Pagamentos dev** (PIX/cartões de teste + webhook assinado) | Funcionando — exercita o mesmo caminho de produção |
| **Câmbio PTAX (Banco Central, API pública)** | Implementado; sem credenciais. Contingência `FX_STATIC_RATES` |
| **Duffel** (voos: busca, revalidação, emissão, cancelamento, webhook) | Implementado; depende de `DUFFEL_ACCESS_TOKEN` (teste gratuito) |
| **Hotelbeds APItude** (hotéis: disponibilidade, checkrates, reserva, cancelamento) | Implementado; depende de chave/segredo |
| **Stripe** / **Mercado Pago** (PIX, cartão, parcelas, webhooks, estornos) | Implementado; depende de credenciais |
| **Resend** / **SMTP** (e-mail) | Implementado; depende de credenciais |
| **WhatsApp Cloud API** | Implementado (templates); depende de conta Meta e templates aprovados |
| **Google OAuth** / **Google Places (New)** | Implementado; depende de credenciais |
| **Vercel Blob** (imagens) | Implementado; depende de token |
| Expedia Rapid, Amadeus Enterprise | Requer contrato (o portal Self-Service da Amadeus foi descontinuado em 17/07/2026) |
| Locadoras, passeios/ingressos de terceiros, seguradoras (SUSEP), rodoviárias, cruzeiros | Requer contrato e documentação privada; catalogados no painel |

## Executar localmente
Pré-requisitos: Node.js ≥ 20.19, PostgreSQL ≥ 14 (extensões `pg_trgm` e `unaccent`).
```bash
cd alisio
cp .env.example .env      # defina DATABASE_URL, AUTH_SECRET, DATA_ENCRYPTION_KEY, CRON_SECRET
npm install               # roda prisma generate
npm run db:deploy         # aplica migrations
npm run db:seed           # SEED_MODE=demo: contas e inventário DEMO
npm run dev               # http://localhost:3000
```
Contas demo (senha `Alisio@2026`): `admin@alisio.dev`, `operacoes@alisio.dev`, `financeiro@alisio.dev`, `atendimento@alisio.dev`, `marketing@alisio.dev`, `cliente@alisio.dev`. Cupom demo: `BEMVINDO10`.
Fila e manutenção locais: `npm run jobs:run` (uma rodada) ou `npm run jobs:run -- --loop`.

## Variáveis de ambiente
Lista completa e comentada em [`.env.example`](.env.example). Obrigatórias: `DATABASE_URL`, `AUTH_SECRET` (≥ 32 caracteres), `DATA_ENCRYPTION_KEY` (base64 de 32 bytes), `APP_URL`/`APP_ENV`, `CRON_SECRET`. Por integração: `DUFFEL_*`, `HOTELBEDS_*`, `PAYMENT_PROVIDER` + `STRIPE_*`/`MERCADOPAGO_*`, `EMAIL_PROVIDER` + `RESEND_API_KEY`/`SMTP_URL`, `WHATSAPP_*`, `GOOGLE_CLIENT_ID/SECRET`, `GOOGLE_MAPS_API_KEY`, `STORAGE_PROVIDER` + `BLOB_READ_WRITE_TOKEN`, `REDIS_URL`, `NEXT_PUBLIC_GA4_ID`/`GTM_ID`/`META_PIXEL_ID`. Credenciais de fornecedores também podem ser gravadas no painel (criptografadas).

## Testes
```bash
npx tsc --noEmit && npm run lint
npm run test:unit                       # 49 testes
npm run test:integration                # banco real (TEST_DATABASE_URL com "test" no nome)
E2E_BASE_URL=http://localhost:3000 npm run test:e2e -- --trace off   # app rodando com seed demo
```

## Publicar na Vercel
1. Crie um projeto com **Root Directory = `alisio`** (o build usa `npm run vercel-build`: generate → migrate deploy → build).
2. Conecte um PostgreSQL gerenciado (Neon/Supabase/Prisma Postgres) e defina `DATABASE_URL` (pooled) e `DIRECT_URL` (direta).
3. Defina `APP_ENV=production`, `APP_URL`, `AUTH_SECRET`, `DATA_ENCRYPTION_KEY`, `CRON_SECRET` e as credenciais dos provedores (gateway real é obrigatório em produção).
4. Rode o seed mínimo uma vez: `SEED_MODE=minimal ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run db:seed`.
5. Configure os webhooks: gateway → `https://SEU_DOMINIO/api/webhooks/payments/{stripe|mercadopago}`; Duffel → `/api/webhooks/suppliers/duffel`.
6. Crons (`vercel.json`): `/api/jobs/run` a cada minuto e `/api/cron/maintenance` a cada 15 min (plano Pro; no Hobby use um agendador externo com `Authorization: Bearer $CRON_SECRET`).
7. Use projetos/ambientes separados para homologação (`APP_ENV=staging`, credenciais de teste) e produção.

## Segurança e LGPD
Sessões em banco com token opaco (hash SHA-256) em cookie `__Host-` httpOnly; senhas scrypt; bloqueio por tentativas; RBAC com 6 papéis; CSRF (same-origin em rotas, nativo em Server Actions); rate limit em PostgreSQL; Zod em todas as entradas; Prisma (sem SQL concatenado); CSP, HSTS e demais cabeçalhos; sem HTML de usuário; criptografia AES-256-GCM de documentos e credenciais; dados de cartão nunca tocam o servidor; logs com redação de campos sensíveis; auditoria; consentimento de cookies registrado; exportação e exclusão/anonimização de dados; políticas de privacidade, termos, cookies e cancelamento (modelos para revisão jurídica).

## Pendências para operação comercial
Ver [`PROJECT_STATUS.md`](PROJECT_STATUS.md) — contratação de fornecedores e gateway, homologações, dados legais da empresa (CNPJ, Cadastur, DPO), revisão jurídica, fotos licenciadas, domínio, observabilidade externa e backups.
