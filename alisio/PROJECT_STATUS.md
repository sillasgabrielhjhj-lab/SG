# Alísio — status do projeto
> Leia primeiro em novas sessões. Última atualização: 2026-11-27.

## Concluído
- Fundação: Next.js 16 + React 19 + TS estrito + Tailwind 4 + Prisma 7 + PostgreSQL 16; schema com 45+ entidades, CHECK constraints, índices trigram; env validado por ambiente (development/staging/production) com bloqueio de modos demo em produção.
- Infra: auth própria (sessões, scrypt, bloqueio), Google OAuth (PKCE), RBAC (6 papéis), auditoria, rate limit, CSRF, logger com redação, criptografia AES-GCM, cache (Redis ou Postgres), fila Postgres (SKIP LOCKED) com worker/cron, câmbio PTAX.
- Fornecedores: contrato `TravelProvider`; conectores demo (8 verticais), inventário próprio (hotéis/passeios), Duffel, Hotelbeds; catálogo de integrações contratuais; credenciais criptografadas por fornecedor; logs de operações.
- Busca agregada, filtros/ordenação, datas flexíveis, alertas de preço; páginas de 10 serviços + pacotes, destinos, ofertas, hotel e passeio próprios.
- Carrinho, cupons, regras de pacote, taxas, parcelamento; checkout em 7 etapas com revalidação; pagamentos dev/Stripe/Mercado Pago com webhooks idempotentes; emissão assíncrona; reembolsos automáticos e manuais; expiração; estorno de pagamento tardio; cancelamento por política do fornecedor.
- Conta do cliente completa, Minhas viagens com voucher/comprovante, atendimento com chamados, fidelidade (desligada por padrão), notificações por e-mail (console/Resend/SMTP) e WhatsApp.
- Painel admin completo (dashboard, reservas, clientes, produtos, cupons/pacotes, financeiro + CSV, marketing, atendimento, fornecedores, configurações + LGPD, auditoria, fila).
- SEO técnico, consentimento LGPD, páginas legais (modelos), PWA manifest, CSP.
- Qualidade: typecheck e lint sem erros; 49 testes unitários; 4 de integração (banco real); 4 E2E (compra completa PIX, acesso admin, validação mobile); `next build` OK.

## Pendências reais para operação comercial
1. **Contratos e credenciais**: gateway (Stripe ou Mercado Pago em modo produção, com PIX habilitado); Duffel (conta verificada + saldo); Hotelbeds (contrato + certificação); Content API Hotelbeds para fotos/descrições; locadoras, passeios, seguradora (corretora SUSEP), rodoviárias, cruzeiros — conectores a implementar após acesso à documentação.
2. **Homologação** dos adapters Duffel, Hotelbeds, Stripe e Mercado Pago contra os ambientes de teste reais (implementados conforme documentação, ainda não exercitados contra as APIs nesta sessão — rede externa bloqueada).
3. **Empresa**: razão social, CNPJ, Cadastur (obrigatório para agências), endereço, encarregado de dados; revisão jurídica de termos, privacidade e cancelamento.
4. **Conteúdo**: fotos licenciadas de destinos/hotéis (hoje há ilustrações geradas), textos de SEO por destino, templates WhatsApp aprovados pela Meta.
5. **Operação**: domínio, e-mail transacional com SPF/DKIM, observabilidade externa (Sentry/Logtail), backups/PITR do banco, plano Vercel Pro para crons por minuto, Redis gerenciado (Upstash) para alto tráfego.
6. Evoluções: seleção de assentos (Duffel seat maps), Expedia Rapid após aprovação, boleto/débito/carteiras conforme gateway, nota fiscal de serviço, conciliação com extrato do gateway.

## Ambiente local desta sessão
PostgreSQL 16 (`pg_ctlcluster 16 main start`), bancos `alisio` (seed demo) e `alisio_test`. Contas demo com senha `Alisio@2026`.
