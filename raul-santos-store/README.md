# RAUL SANTOS STORE

Plataforma com painel, unidades, pacotes MIX, afiliados, recarga Pix, cartões via emissor autorizado e painel admin.
Backend Node (sem framework) + **PostgreSQL**; front-end estático em `public/`.

## Rodar localmente
```bash
npm install
ADMIN_EMAIL=admin@local.dev ADMIN_PASSWORD=uma-senha-longa npm start   # usa Postgres embutido (PGlite) se não houver DATABASE_URL
npm test                                                                # PGlite; TEST_DATABASE_URL=postgres://... usa Postgres real (APAGA o schema public)
```

## Deploy na Vercel
0. A Vercel faz o 1º deploy da *branch de produção* (a principal). Leve este código para ela (merge do PR) ou, em **Settings → Git → Production Branch**, aponte para a branch que o contém.
1. Importe o repositório e defina **Root Directory = `raul-santos-store`** (framework: Other).
2. **Storage → Create → Neon (Postgres)** e conecte ao projeto: isso injeta `DATABASE_URL`. O schema é criado sozinho no 1º acesso.
3. Em **Settings → Environment Variables** (Production): `ADMIN_EMAIL`, `ADMIN_PASSWORD` (apague a senha depois do 1º acesso),
   `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, e opcionalmente `CARD_ISSUER_URL`/`CARD_ISSUER_KEY`, `COMMISSION_PERCENT`, `MIN_PAYOUT_CENTS`.
4. No painel do Mercado Pago, aponte o webhook de *Pagamentos* para `https://SEU-DOMINIO/api/webhooks/mercadopago` e copie a chave secreta para `MP_WEBHOOK_SECRET`.
5. Faça o redeploy. Sem as chaves de pagamento/emissor, recarga e cartões ficam desativados (nada é simulado).

## Observações de segurança
- Dinheiro em centavos (inteiros); toda escrita financeira é transacional com travas de linha; saldo só muda via `ledger`.
- Cartões: apenas referência, bandeira, final e validade — nunca PAN/CVV. O contrato em `server/providers.js` é genérico: adapte à API do emissor contratado.
- Limites de tentativas ficam no banco (valem entre instâncias serverless).
