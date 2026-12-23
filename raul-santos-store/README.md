# RAUL SANTOS STORE

Plataforma com painel, unidades, pacotes MIX, afiliados, recarga Pix, cartões via emissor autorizado e painel admin.
Backend Node (sem framework) + **PostgreSQL**; front-end estático em `public/`.

## Estrutura atual do site (simplificada)
- **Entrada:** login e cadastro de clientes (cada um com a sua conta, sessão protegida).
- **Cliente:** *Produtos* (vitrine única por categoria, compra com saldo), *Recarga* (valor → QR Code Pix → copiar código → histórico) e *Meus pedidos* (status e conteúdo entregue).
- **Administrador (3 opções):** *Recargas* (pagamentos, saldo dos clientes e a chave Pix), *Produtos* (nome, descrição, preço, categoria e disponibilidade; editar e excluir) e *Pedidos* (compras, entrega manual e cancelamento com reembolso).
- Os outros módulos (afiliados, KYC, cartões do emissor, logs, painel) saíram da tela, mas as rotas e as tabelas do banco continuam, então nenhum dado foi apagado. Os trechos abaixo sobre essas páginas descrevem o que existe no servidor.
- Confirmação **automática** de pagamento exige um provedor (`MP_ACCESS_TOKEN` + `MP_WEBHOOK_SECRET`, Mercado Pago). Sem provedor vale a chave Pix do admin e o admin confirma cada recebimento em *Recargas*.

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

## Pacotes MIX = loja de cartões virtuais e pré-pagos
Cada produto MIX é um cartão (bandeira, categoria, virtual/pré-pago, **código do produto no emissor**), cadastrado/editado/removido no admin (Produtos). Fluxo da compra (`POST /api/mix/orders`):
1. Exige emissor configurado, conta ativa e KYC aprovado — checado **antes** de cobrar. Sem emissor, nada é cobrado (503).
2. Numa transação: cria o pedido "em andamento", baixa o estoque e debita o saldo (`Idempotency-Key` evita cobrança dupla).
3. Chama o emissor (`POST {CARD_ISSUER_URL}/cards`, `Authorization: Bearer`, `Idempotency-Key: order-<id>`, corpo `{external_user_id, holder_name, product, type}`) e espera `{id, last4, brand, exp_month, exp_year}` — o emissor **deve** ser idempotente.
4. Sucesso => pedido "Concluído" + cartão vinculado (e comissão de afiliado). Recusa 4xx => estorno automático + estoque devolvido. 5xx/timeout => segue "em andamento" e é reprocessado sozinho (ao abrir o histórico) ou pelo admin (Pedidos → Reprocessar).
O catálogo recusa números de cartão (Luhn) e a plataforma nunca guarda PAN/CVV. A exibição segura dos dados do cartão ao cliente depende do emissor (página/app hospedado por ele): ajuste `server/providers.js` ao contrato real e ao fluxo de KYC/onboarding dele.

- Limites de tentativas ficam no banco (valem entre instâncias serverless).

## Pedidos com entrega manual (página Unidade)
1. **Comprar** verifica e debita o saldo, baixa o estoque e cria o pedido `PD-000123` com status **Aguardando entrega** (aparece "COMPRA REALIZADA COM SUCESSO" e o aviso de que a entrega depende do administrador). `POST /api/orders` exige `Idempotency-Key`: repetir a mesma chave devolve o mesmo pedido sem cobrar de novo.
2. Status: 🟡 `pending` Aguardando entrega → 🔵 `processing` Em processamento → 🟢 `completed` Entregue ou 🔴 `cancelled` Cancelado. Toda mudança grava `order_events` (quem, de, para, quando) e o log de auditoria.
3. **Minhas compras** (`#/compras`) mostra só os pedidos da própria conta (valor, data, número, status e o conteúdo entregue) e se atualiza sozinha a cada 4 s. Ao processar, entregar ou cancelar, o cliente recebe um aviso automático (`notifications`, lido por polling a cada 8 s).
4. **Admin → Gerenciar pedidos**: número, cliente, produto, valor, data/hora e status, com filtros (pendentes, em processamento, entregues, cancelados). "Abrir" mostra a compra, a identificação do cliente e o histórico, com o campo de entrega e os botões **CONFIRMAR ENTREGA**, *Iniciar processamento* e **CANCELAR PEDIDO**. O conteúdo é obrigatório e a API recusa texto com número de cartão (Luhn): só produto digital legítimo.
5. Cancelar reembolsa o saldo e devolve o estoque uma única vez (índice `ux_led_refund`). A comissão de afiliado só nasce quando o pedido é entregue. O conteúdo entregue nunca vai para o log nem para a notificação. Só o administrador altera status (`PATCH /api/admin/orders/:id`).

## Recarga via Pix (Mercado Pago)
Cliente informa o valor (R$ 5 a 5.000) → `POST /api/deposits` (com `Idempotency-Key`) cria a cobrança no provedor → a tela mostra **QR Code**, **copia e cola**, botão *Copiar código Pix*, pedido `RS-000123` e **AGUARDANDO PAGAMENTO** → o provedor avisa o webhook → **PAGAMENTO APROVADO**, saldo creditado e notificação na tela.
- **Saldo só após confirmação legítima.** O webhook (assinatura HMAC `x-signature` + `MP_WEBHOOK_SECRET`) é só um gatilho: o servidor consulta o pagamento na API do provedor e confere status `approved` e valor idêntico ao do pedido (valor diferente => "Em análise", sem crédito). Abrir o QR, dizer que pagou ou consultar o status não credita. Como rede de segurança, abrir a página Recarga reconfere até 3 recargas pendentes.
- **Crédito único.** `pending → confirmed` com trava de linha e índice único no `ledger` (`ux_led_dep`): o banco recusa um 2º crédito do mesmo pedido, mesmo com webhooks repetidos ou simultâneos.
- **Para onde vai o dinheiro (a sua chave Pix do Nubank).** O Nubank não tem API pública de cobrança Pix com confirmação automática; por isso a cobrança é emitida por um provedor autorizado (Mercado Pago) e o valor entra na conta *dele*. Para chegar ao Nubank, transfira o saldo do provedor para essa chave (app/painel do provedor; veja se há repasse automático). `PIX_KEY` é opcional e é a chave **da conta do provedor**: se definida, todo código devolvido é conferido (CRC16, valor e chave) antes de aparecer e é recusado se a chave for outra (log `deposit.invalid_code`, campo `key_in_code` mostra a chave que o provedor usou). Não use a chave do Nubank em `PIX_KEY`.
- **Estorno depois de aprovado** gera o log `deposit.refund_alert`; o saldo não é revertido sozinho (decisão do admin).
- Admin → **Recargas**: total recebido, aprovadas, pendentes (qtd e valor), canceladas, em análise e histórico completo. Todo crédito fica no `ledger` e nos Logs.
- Configurar: Mercado Pago → *Suas integrações* → copie o **Access Token de produção** (`MP_ACCESS_TOKEN`) → *Webhooks*: URL `https://SEU-DOMINIO/api/webhooks/mercadopago`, evento **Pagamentos**, copie a chave secreta (`MP_WEBHOOK_SECRET`).
- Testes de ponta a ponta (provedor simulado, só nos testes): `npm test`.

## Pix direto na sua chave (sem provedor)
Sem `MP_ACCESS_TOKEN`, a recarga usa a **chave Pix do dono**, cadastrada em Admin → **Config** → *Recebimento Pix* (aleatória, e-mail, +55 celular, CPF ou CNPJ; fica no banco, não no código). Chave vazia desliga a recarga. Com o Mercado Pago configurado, ele tem prioridade.
- O servidor gera o **BR Code** (QR + copia e cola) com a chave, o valor e o pedido `RS-000123`. O QR é desenhado no navegador (`public/js/qrcode.js`, biblioteca *qrcode-generator*, MIT).
- **Não existe confirmação automática**: conta pessoal não tem API/webhook de recebimento. Por isso nada é creditado por abrir o QR ou dizer que pagou. O cliente paga e toca em **Já paguei** (só avisa o admin: a recarga vai para *Em análise*; sem tocar, ela continua *Aguardando*). O admin confere o Pix no app do banco (valor, horário e nome de quem pagou) e clica **Confirmar recebimento** (ou **Recusar**) em Admin → Recargas, que avisa se o mesmo cliente tem outra recarga do mesmo valor nas últimas 24 h. O crédito é único (`ux_led_dep`) e o cliente é avisado por notificação.
- Teste uma recarga de R$ 5,00 e confira, no app do banco, o nome do recebedor mostrado antes de pagar.

## Pacotes MIX digitais (entrega manual)
A página **Pacotes MIX** lista os produtos disponíveis para compra com o saldo. Em Admin → Produtos, o tipo **Pacote MIX** (padrão do formulário) cria um pacote sem código de emissor (a coluna *aparece em* mostra onde cada produto está; Unidade e Pacote MIX podem trocar de página pela edição): a compra segue o mesmo fluxo da Unidade (pedido *Aguardando entrega* em Gerenciar pedidos → o admin insere o conteúdo e confirma a entrega → o cliente é avisado e vê o conteúdo em Minhas compras; cancelar reembolsa).
- **Cartões continuam só pelo emissor autorizado**: produtos do tipo *Pacote MIX (cartão)* só aparecem para o cliente quando `CARD_ISSUER_URL`/`CARD_ISSUER_KEY` estão configurados e nunca passam pela entrega manual (`POST /api/orders` os recusa).
- Produto de entrega manual (Unidade ou Pacote MIX) não pode anunciar cartão bancário, limite ou credencial financeira (o cadastro recusa), e a entrega recusa número de cartão (Luhn).
