const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dt = (s) => (s ? new Date(s).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const ST = { pending: 'Pendente', processing: 'Em andamento', completed: 'Concluído', cancelled: 'Cancelado', confirmed: 'Confirmado', failed: 'Falhou', review: 'Em análise', active: 'Ativa', blocked: 'Bloqueada', requested: 'Solicitado', paid: 'Pago', rejected: 'Rejeitado', available: 'Disponível', approved: 'Aprovado', none: 'Não verificado', frozen: 'Congelado' };
const DS = { pending: 'Aguardando pagamento', confirmed: 'Pagamento aprovado', failed: 'Cancelada', review: 'Em análise' }; // status de recarga
const dtag = (s) => `<span class="tag ${esc(s)}">${esc(DS[s] || s)}</span>`;
const rid = (id) => 'RS-' + String(id).padStart(6, '0');
const tag = (s) => `<span class="tag ${esc(s)}">${esc(ST[s] || s)}</span>`;
const OS = { pending: 'Aguardando entrega', processing: 'Em processamento', completed: 'Entregue', cancelled: 'Cancelado' }; // status dos pedidos de unidade (entrega manual)
const otag = (s) => `<span class="tag os ${esc(s)}">${esc(OS[s] || s)}</span>`;
const oid = (id) => 'PD-' + String(id).padStart(6, '0');
let nt, psig = '';
let me = null, poll;

async function api(path, { method = 'GET', body, headers = {} } = {}) {
  const r = await fetch('/api' + path, { method, headers: { ...(body && { 'Content-Type': 'application/json' }), ...headers }, body: body && JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401 && me) { me = null; boot(); } throw new Error(d.error || 'Erro'); }
  return d;
}
function toast(m, err) { const d = document.createElement('div'); if (err) d.className = 'err'; d.textContent = m; $('#toast').append(d); setTimeout(() => d.remove(), 4500); }
const act = (fn) => async (e) => { e.preventDefault?.(); try { await fn(e); } catch (x) { toast(x.message, true); } };
const table = (cols, rows) => rows.length ? `<div class="tw"><table><thead><tr>${cols.map((c) => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${cols.map((c) => `<td data-label="${c[0]}">${c[1](r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nenhum registro ainda.</div>';
const form = (e) => Object.fromEntries(new FormData(e.target));

const PAGES = { painel: ['Painel', painel], unidade: ['Unidade', () => shop('unit')], mix: ['Pacotes MIX', mix], compras: ['Minhas compras', compras], afiliados: ['Afiliados', afiliados], recarga: ['Recarga', recarga], perfil: ['Perfil', perfil] };
async function boot() {
  try { me = await api('/me'); } catch { me = null; }
  if (!me) return authView();
  route(); if (!nt) nt = setInterval(notif, 8000); notif();
}
addEventListener('hashchange', () => me && route());
async function route() {
  clearInterval(poll);
  const key = location.hash.slice(2) || 'painel';
  const pages = { ...PAGES, ...(me.role === 'admin' && { admin: ['Admin', admin] }) };
  const [, fn] = pages[key] || pages.painel; const cur = pages[key] ? key : 'painel';
  $('#app').innerHTML = `<nav><div class="brand"><b>RAUL SANTOS</b> STORE</div><div class="links">${Object.entries(pages).map(([k, [n]]) => `<a href="#/${k}" class="${k === cur ? 'on' : ''}">${n}</a>`).join('')}</div><button class="btn ghost sm" id="out">Sair</button></nav><main id="main"><div class="empty">Carregando…</div></main>`;
  $('#out').onclick = act(async () => { await api('/auth/logout', { method: 'POST' }); me = null; boot(); });
  try { $('#main').innerHTML = await fn(); bind(cur); } catch (e) { $('#main').innerHTML = `<div class="notice">${esc(e.message)}</div>`; }
}

function authView() {
  const ref = new URLSearchParams(location.search).get('ref') || localStorage.getItem('ref') || '';
  if (ref) localStorage.setItem('ref', ref);
  let reg = false;
  const draw = () => {
    $('#app').innerHTML = `<div class="auth card"><div class="brand" style="font-size:1.4rem;margin-bottom:1rem"><b>RAUL SANTOS</b> STORE</div><form id="f">
      ${reg ? '<label>Nome</label><input name="name" required minlength="2">' : ''}<label>E-mail</label><input name="email" type="email" required autocomplete="email">
      <label>Senha${reg ? ' (mín. 10 caracteres)' : ''}</label><input name="password" type="password" required minlength="${reg ? 10 : 1}" autocomplete="${reg ? 'new' : 'current'}-password">
      ${reg && ref ? `<p class="mut">Indicação: <code>${esc(ref)}</code></p>` : ''}<p><button class="btn" style="width:100%">${reg ? 'Criar conta' : 'Entrar'}</button></p></form>
      <a href="#" id="sw">${reg ? 'Já tenho conta' : 'Criar uma conta'}</a></div>`;
    $('#sw').onclick = (e) => { e.preventDefault(); reg = !reg; draw(); };
    $('#f').onsubmit = act(async (e) => { await api(reg ? '/auth/register' : '/auth/login', { method: 'POST', body: { ...form(e), ref } }); location.hash = '#/painel'; boot(); });
  }; draw();
}

async function painel() {
  const d = await api('/dashboard');
  const cols = [['Item', (r) => esc(r.product_name)], ['Qtd', (r) => r.qty], ['Valor', (r) => brl(r.total_cents)], ['Status', (r) => tag(r.status)], ['Data', (r) => dt(r.created_at)]];
  return `<div class="hero"><div><h1>Olá, ${esc(me.name.split(' ')[0])} 👋</h1><p class="mut" style="margin:0">Bem-vindo à RAUL SANTOS STORE. Compre unidades e pacotes MIX com o saldo da sua conta.</p></div><a class="btn" href="#/unidade">Comprar agora</a></div>
  <div class="grid g4"><div class="card kpi"><small>Saldo atual</small><div class="v or">${brl(d.balance_cents)}</div></div><div class="card kpi"><small>Unidades compradas</small><div class="v">${d.units_bought}</div></div>
  <div class="card kpi"><small>Pedidos MIX</small><div class="v ye">${d.mix_orders}</div></div><div class="card kpi"><small>Status da conta</small><div class="v">${tag(d.status)}</div><small>Verificação: ${esc(ST[d.kyc_status])}</small></div></div>
  <div class="grid g2" style="margin-top:1rem"><div class="card"><h3>Compras recentes</h3>${table(cols, d.recent_purchases)}</div><div class="card"><h3>Pedidos MIX</h3>${table(cols, d.recent_mix)}</div></div>`;
}

const BRANDS = ['Visa', 'Mastercard', 'Elo', 'American Express', 'Hipercard'], TP = { virtual: 'Virtual', prepaid: 'Pré-pago' };
const mixRows = async () => { const [a, b] = await Promise.all([api('/orders?kind=mix'), api('/orders?kind=unit')]); return [...a, ...b.filter((o) => o.pack)].sort((x, y) => y.id - x.id); };
const mixHist = (os) => table([['#', (r) => (r.pack ? oid(r.id) : r.id)], ['Produto', (r) => esc(r.product_name)], ['Total', (r) => brl(r.total_cents)],
  ['Status', (r) => (r.pack ? otag(r.status) : tag(r.status) + (r.status === 'cancelled' ? ' <small class="mut">valor estornado</small>' : ''))],
  ['Entrega / cartão', (r) => (r.pack ? (r.status === 'completed' ? '<a href="#/compras">Ver conteúdo</a>' : r.status === 'cancelled' ? 'Reembolsado' : 'Aguardando o administrador') : r.last4 ? `${esc(r.brand || 'Cartão')} •••• ${esc(r.last4)}${r.exp_month ? ` · val. ${String(r.exp_month).padStart(2, '0')}/${r.exp_year}` : ''}` : r.status === 'processing' ? 'Emitindo…' : '—')],
  ['Data', (r) => dt(r.created_at)]], os);

async function mix() {
  me = await api('/me');
  const [ps, os] = await Promise.all([api('/products?kind=mix'), mixRows()]);
  const hasCards = ps.some((p) => !p.manual), ready = me.cards_enabled && me.kyc_status === 'approved';
  const note = hasCards && me.kyc_status !== 'approved' ? `Para comprar cartões é necessária a verificação de identidade (KYC) aprovada. Situação atual: <b>${esc(ST[me.kyc_status])}</b>. <a href="#/perfil">Ir ao Perfil</a>` : '';
  const stock = (p) => `<div><span class="price">${brl(p.price_cents)}</span><br><small class="mut">${p.available ? (p.stock === null ? 'Disponível' : `${p.stock} em estoque`) : 'Indisponível'}</small></div>`;
  const more = (p) => (p.details ? `<details><summary>Detalhes</summary><p class="mut" style="white-space:pre-wrap">${esc(p.details)}</p></details>` : '');
  const items = ps.length ? ps.map((p) => (p.manual
    ? `<article class="card prod"><div class="cc"><span class="c">Pacote digital</span><span class="b">MIX</span></div>
    <h3>${esc(p.name)}</h3><div class="tags"><span class="tag">Entrega digital</span></div><p class="mut">${esc(p.description)}</p>${more(p)}
    <div class="foot">${stock(p)}<button class="btn buy" data-buy="${p.id}" data-k="${crypto.randomUUID()}" ${p.available ? '' : 'disabled'}>Comprar agora</button></div></article>`
    : `<article class="card prod"><div class="cc"><span class="c">${esc(p.category)}</span><span class="b">${esc(p.brand)}</span><span class="n">•••• •••• •••• ••••</span></div>
    <h3>${esc(p.name)}</h3><div class="tags"><span class="tag">${esc(p.brand)}</span><span class="tag cat">${esc(p.category)}</span><span class="tag">${TP[p.card_type] || ''}</span></div>
    <p class="mut">${esc(p.description)}</p>${more(p)}
    <div class="foot">${stock(p)}<button class="btn buy" data-card="${p.id}" data-k="${crypto.randomUUID()}" ${p.available && ready ? '' : 'disabled'}>Comprar agora</button></div></article>`)).join('')
    : `<div class="card empty">Nenhum produto disponível no momento.${me.role === 'admin' ? ' Cadastre em <a href="#/admin">Admin → Produtos</a> com o tipo <b>Pacote MIX</b>.' : ''}</div>`;
  return `<h2>Pacotes MIX</h2><p class="mut">${hasCards ? 'Pacotes digitais e cartões virtuais e pré-pagos emitidos por instituição autorizada.' : 'Pacotes digitais com entrega feita pelo administrador.'} Saldo: <b id="bal">${brl(me.balance_cents)}</b></p>${note ? `<div class="notice">${note}</div>` : ''}
  <div class="grid g3">${items}</div><div class="card" style="margin-top:1rem"><h3>Histórico de compras</h3><p class="mut">Pacotes digitais: a entrega é feita pelo administrador. Acompanhe e veja o conteúdo em <a href="#/compras">Minhas compras</a>.</p><div id="hist">${mixHist(os)}</div></div>`;
}

async function shop(kind) {
  const [ps, os0] = await Promise.all([api('/products?kind=' + kind), api('/orders?kind=' + kind)]), os = os0.filter((o) => !o.pack);
  const cards = ps.length ? ps.map((p) => `<div class="card"><h3>${esc(p.name)}</h3><p class="mut">${esc(p.description)}</p>${p.details ? `<details><summary>Detalhes</summary><p class="mut" style="white-space:pre-wrap">${esc(p.details)}</p></details>` : ''}
    <p><span class="price">${brl(p.price_cents)}</span> · ${p.available ? (p.stock === null ? 'Disponível' : `${p.stock} em estoque`) : '<span class="tag failed">Indisponível</span>'}</p>
    <div class="row"><input type="number" min="1" max="100" value="1" style="width:80px" data-q="${p.id}"><button class="btn" data-buy="${p.id}" data-k="${crypto.randomUUID()}" ${p.available ? '' : 'disabled'}>Comprar</button></div></div>`).join('') : '<div class="card empty">Nenhum item cadastrado pelo administrador ainda.</div>';
  return `<h2>Unidades autorizadas</h2><p class="mut">Saldo: <b>${brl(me.balance_cents)}</b></p><div class="grid g3">${cards}</div>
  <div class="card" style="margin-top:1rem"><h3>Histórico de aquisição</h3><p class="mut">A entrega é feita pelo administrador. Veja o conteúdo em <a href="#/compras">Minhas compras</a>.</p>${table([['#', (r) => r.id], ['Item', (r) => esc(r.product_name)], ['Qtd', (r) => r.qty], ['Total', (r) => brl(r.total_cents)], ['Status', (r) => otag(r.status)], ['Data', (r) => dt(r.created_at)]], os)}</div>`;
}

async function afiliados() {
  const a = await api('/affiliate');
  if (!a.enrolled) return `<div class="card" style="max-width:520px"><h2>Programa de afiliados</h2><p class="mut">Ganhe ${a.commission_percent}% de comissão sobre compras concluídas dos usuários que você indicar.</p><form id="enroll"><label>Chave Pix para recebimento</label><input name="pix_key" required><p><button class="btn">Tornar-me afiliado</button></p></form></div>`;
  const link = `${location.origin}/?ref=${a.code}`;
  return `<div class="grid g4"><div class="card kpi"><small>Indicações</small><div class="v">${a.referrals.length}</div></div><div class="card kpi"><small>Comissão disponível</small><div class="v or">${brl(a.available_cents)}</div></div><div class="card kpi"><small>Taxa</small><div class="v ye">${a.commission_percent}%</div></div></div>
  <div class="card" style="margin:1rem 0"><h3>Seu link individual</h3><div class="row"><code>${esc(link)}</code><button class="btn sm" id="copy" data-l="${esc(link)}">Copiar</button></div>
  <p><button class="btn" id="payout" ${a.available_cents >= a.min_payout_cents ? '' : 'disabled'}>Solicitar saque (mín. ${brl(a.min_payout_cents)})</button> <span class="mut">Pix: ${esc(a.pix_key)}</span></p></div>
  <div class="grid g2"><div class="card"><h3>Indicações</h3>${table([['Usuário', (r) => esc(r.name)], ['Data', (r) => dt(r.created_at)]], a.referrals)}</div>
  <div class="card"><h3>Comissões</h3>${table([['Pedido', (r) => '#' + r.order_id], ['Valor', (r) => brl(r.amount_cents)], ['Status', (r) => tag(r.status)], ['Data', (r) => dt(r.created_at)]], a.commissions)}</div></div>
  <div class="card" style="margin-top:1rem"><h3>Histórico de pagamentos</h3>${table([['#', (r) => r.id], ['Valor', (r) => brl(r.amount_cents)], ['Status', (r) => tag(r.status)], ['Solicitado', (r) => dt(r.created_at)], ['Pago em', (r) => dt(r.processed_at)]], a.payouts)}</div>`;
}

async function recarga() {
  const ds = await api('/deposits');
  return `<div class="grid g2"><div class="card"><h2>Recarga via Pix</h2>${me.payments_enabled ? '' : '<div class="notice">Recarga via Pix ainda não configurada. Fica disponível quando o administrador cadastrar a chave Pix de recebimento.</div>'}
  <p class="mut">Saldo atual: <b id="bal">${brl(me.balance_cents)}</b>. ${me.pix_mode === 'manual' ? 'O saldo é creditado depois que o administrador conferir o recebimento do seu Pix.' : 'O saldo só é creditado após a confirmação do pagamento pelo provedor.'}</p>
  <form id="dep"><label>Quanto deseja adicionar? (R$ 5,00 a R$ 5.000,00)</label><input name="v" type="number" min="5" max="5000" step="0.01" required placeholder="0,00">
  <p class="tags">${[10, 25, 50, 100, 200].map((v) => `<button type="button" class="btn ghost sm" data-q="${v}">R$ ${v}</button>`).join('')}</p><p><button class="btn" ${me.payments_enabled ? '' : 'disabled'}>Gerar QR Code Pix</button></p></form></div>
  <div class="card"><h3>Histórico de recargas</h3>${table([['Pedido', (r) => `<span style="white-space:nowrap">${rid(r.id)}</span>`], ...(me.pix_mode === 'manual' ? [] : [['ID da transação', (r) => esc(r.provider_ref || '—')]]), ['Valor', (r) => brl(r.amount_cents)], ['Método', () => 'Pix'], ['Status', (r) => dtag(r.status)], ['Data', (r) => dt(r.created_at)],
    ['', (r) => (r.status === 'pending' || (r.status === 'review' && r.provider === 'pix_direto') ? `<button class="btn ghost sm" data-pix="${r.id}">Ver Pix</button>` : '')]], ds)}</div></div>`;
}

async function perfil() {
  const c = await api('/cards');
  return `<div class="grid g2"><div class="card"><h2>Perfil</h2><p class="mut">${esc(me.email)} · Conta ${tag(me.status)} · Verificação ${tag(me.kyc_status)} · desde ${dt(me.created_at)}</p>
  <form id="prof"><label>Nome</label><input name="name" value="${esc(me.name)}" required><p><button class="btn">Salvar</button></p></form>
  ${['none', 'rejected'].includes(me.kyc_status) ? '<button class="btn ghost" id="kyc">Solicitar verificação de identidade</button>' : ''}</div>
  <div class="card"><h3>Alterar senha</h3><form id="pw"><label>Senha atual</label><input name="current" type="password" required><label>Nova senha (mín. 10)</label><input name="password" type="password" minlength="10" required><p><button class="btn">Alterar</button></p></form></div></div>
  <div class="card" style="margin-top:1rem"><h3>Cartões virtuais</h3>${c.enabled ? '' : '<div class="notice">Emissor de cartões não configurado. A emissão só ocorre via API de instituição emissora autorizada.</div>'}
  <p class="mut">Emissão exige conta ativa e verificação aprovada. Por segurança, só exibimos bandeira, final e validade.</p>
  ${table([['Bandeira', (r) => esc(r.brand || '—')], ['Final', (r) => '•••• ' + esc(r.last4)], ['Validade', (r) => (r.exp_month ? `${String(r.exp_month).padStart(2, '0')}/${r.exp_year}` : '—')], ['Status', (r) => tag(r.status)]], c.cards)}
  <p><button class="btn" id="newcard" ${c.enabled ? '' : 'disabled'}>Solicitar cartão virtual</button></p></div>`;
}

async function admin() {
  const t = sessionStorage.getItem('at') || 'summary';
  const tabs = ['summary', 'manage', 'users', 'products', 'orders', 'deposits', 'payouts', 'cards', 'logs', 'settings'];
  const N = { summary: 'Resumo', users: 'Usuários', products: 'Produtos', manage: 'Gerenciar pedidos', orders: 'Pedidos MIX', deposits: 'Recargas', payouts: 'Saques', cards: 'Cartões', logs: 'Logs', settings: 'Config' };
  const d = t === 'manage' ? null : await api('/admin/' + t + (t === 'orders' ? '?kind=mix' : '')); let body = '';
  if (t === 'summary') body = `<div class="grid g4">${[['Usuários', d.users], ['Saldos em conta', brl(d.balances)], ['Depósitos confirmados', brl(d.deposits)], ['Vendas', brl(d.sales)], ['MIX em aberto', d.open_mix], ['Saques pendentes', d.open_payouts], ['KYC pendentes', d.kyc_pending]].map(([k, v]) => `<div class="card kpi"><small>${k}</small><div class="v">${v}</div></div>`).join('')}</div>`;
  if (t === 'users') body = table([['#', (r) => r.id], ['Nome', (r) => esc(r.name)], ['E-mail', (r) => esc(r.email)], ['Saldo', (r) => brl(r.balance_cents)], ['Conta', (r) => tag(r.status)], ['KYC', (r) => tag(r.kyc_status)],
    ['', (r) => `<button class="btn ghost sm" data-u="${r.id}" data-b='{"status":"${r.status === 'active' ? 'blocked' : 'active'}"}'>${r.status === 'active' ? 'Bloquear' : 'Ativar'}</button> <button class="btn ghost sm" data-u="${r.id}" data-b='{"kyc_status":"approved"}'>Aprovar KYC</button> <button class="btn ghost sm" data-u="${r.id}" data-b='{"kyc_status":"rejected"}'>Rejeitar</button>`]], d);
  if (t === 'products') body = `<form id="np" class="card grid g3"><input type="hidden" name="pid"><input type="hidden" name="pact" value="1"><div><label>Tipo</label><select name="kind"><option value="pack">Pacote MIX (aparece em Pacotes MIX)</option><option value="unit">Unidade (aparece em Unidade)</option><option value="mix" ${me.cards_enabled ? '' : 'hidden disabled'}>Cartão via emissor (aparece em Pacotes MIX)</option></select></div><div><label>Nome</label><input name="name" required></div><div><label>Preço (R$)</label><input name="price" type="number" step="0.01" min="0.01" required></div>
    <div class="cf"><label>Bandeira</label><select name="brand">${BRANDS.map((b) => `<option>${b}</option>`).join('')}</select></div><div class="cf"><label>Categoria</label><input name="category" maxlength="40" list="cats" placeholder="Ex.: Platinum, Black"><datalist id="cats"><option>Platinum</option><option>Black</option><option>Gold</option><option>Internacional</option></datalist></div>
    <div class="cf"><label>Tipo de cartão</label><select name="card_type"><option value="virtual">Virtual</option><option value="prepaid">Pré-pago</option></select></div><div class="cf"><label>Código do produto no emissor</label><input name="issuer_product" maxlength="80"></div>
    <div><label>Estoque (vazio = ilimitado)</label><input name="stock" type="number" min="0"></div><div><label>Descrição</label><input name="description"></div><div><label>Detalhes</label><input name="details"></div>
    <div><br><button class="btn" id="save">Cadastrar</button> <button type="button" class="btn ghost" id="canc" hidden>Cancelar edição</button></div></form><br>` +
    table([['#', (r) => r.id], ['Tipo · aparece em', (r) => { const cd = r.kind === 'mix' && r.issuer_product, w = !r.active ? 'Desativado' : cd && !me.cards_enabled ? 'Oculto: emissor não configurado' : r.kind === 'mix' ? 'Pacotes MIX' : 'Unidade'; return `${cd ? 'Cartão' : r.kind === 'mix' ? 'Pacote MIX' : 'Unidade'}<br><small class="mut">${w}</small>`; }], ['Nome', (r) => esc(r.name)], ['Bandeira · categoria', (r) => (r.kind === 'mix' && r.issuer_product ? esc(`${r.brand} · ${r.category} · ${TP[r.card_type] || ''}`) : '—')], ['Preço', (r) => brl(r.price_cents)], ['Estoque', (r) => r.stock ?? '∞'], ['Ativo', (r) => tag(r.active ? 'active' : 'blocked')],
      ['', (r) => `<button class="btn ghost sm" data-edit='${esc(JSON.stringify(r))}'>Editar</button> <button class="btn ghost sm" data-p='${esc(JSON.stringify({ ...r, manual: r.kind === 'mix' && !r.issuer_product, active: !r.active }))}'>${r.active ? 'Desativar' : 'Ativar'}</button> <button class="btn ghost sm" data-del="${r.id}">Remover</button>`]], d);
  if (t === 'orders') body = table([['#', (r) => r.id], ['Usuário', (r) => esc(r.email)], ['Item', (r) => esc(r.product_name) + ' ×' + r.qty], ['Total', (r) => brl(r.total_cents)], ['Status', (r) => tag(r.status)], ['Data', (r) => dt(r.created_at)],
    ['', (r) => (r.status === 'processing' ? `<button class="btn sm" data-retry="${r.id}">Reprocessar</button> <button class="btn ghost sm" data-o="${r.id}" data-s="cancelled" data-cf="Cancelar e estornar o cliente? Faça isso só se o emissor NÃO emitiu o cartão.">Cancelar</button>` : '')]], d);
  if (t === 'deposits') {
    const s = await api('/admin/deposit-stats');
    const dup = (r) => d.some((x) => x.id !== r.id && x.user_id === r.user_id && x.amount_cents === r.amount_cents && x.provider === 'pix_direto' && ['pending', 'review', 'confirmed'].includes(x.status) && Date.now() - new Date(x.created_at) < 864e5); // mesmo cliente e valor nas últimas 24 h
    body = `<div class="grid g4">${[['Total recebido', brl(s.received)], ['Recargas aprovadas', s.approved], ['Recargas pendentes', `${s.pending} · ${brl(s.pending_cents)}`], ['Recargas canceladas', s.cancelled], ['Em análise', s.review]].map(([k, v]) => `<div class="card kpi"><small>${k}</small><div class="v">${v}</div></div>`).join('')}</div>`
      + (d.some((r) => r.provider === 'pix_direto' && ['pending', 'review'].includes(r.status)) ? '<div class="notice">Pix direto: antes de confirmar, abra o app do seu banco e confira se o Pix chegou (valor, horário e nome de quem pagou). Só então clique em Confirmar recebimento.</div>' : '')
      + table([['#', (r) => r.id], ['Usuário', (r) => `${esc(r.name || '')}<br><small>${esc(r.email)}</small>`], ['Valor', (r) => brl(r.amount_cents)], ['Método', (r) => 'Pix · ' + (r.provider === 'mercadopago' ? 'Mercado Pago' : r.provider === 'pix_direto' ? 'Chave própria' : esc(r.provider))], ['Status', (r) => dtag(r.status)], ['ID da transação', (r) => esc(r.provider_ref || '—')], ['Criada', (r) => dt(r.created_at)], ['Aprovada', (r) => dt(r.confirmed_at)],
        ['', (r) => (r.provider === 'pix_direto' && ['pending', 'review'].includes(r.status) ? `<button class="btn sm" data-dep="${r.id}" data-s="confirmed" data-m="${esc(brl(r.amount_cents) + ' de ' + (r.name || r.email))}" data-w="${dup(r) ? 1 : ''}">Confirmar recebimento</button> <button class="btn danger sm" data-dep="${r.id}" data-s="failed">Recusar</button>` : '')]], d);
  }
  if (t === 'manage') { // GERENCIAR PEDIDOS: lista com filtros; "Abrir" mostra a compra, o cliente e o campo de entrega
    const f = sessionStorage.getItem('of') || 'pending', oo = sessionStorage.getItem('oo');
    if (oo) { try { body = await orderDetail(+oo); } catch (e) { sessionStorage.removeItem('oo'); throw e; } }
    else {
      const [st, rows] = await Promise.all([api('/admin/order-stats'), api('/admin/orders?kind=unit' + (f === 'all' ? '' : '&status=' + f))]);
      body = `<div class="tabs">${[['pending', 'Pendentes'], ['processing', 'Em processamento'], ['completed', 'Entregues'], ['cancelled', 'Cancelados'], ['all', 'Todos']].map(([k, n]) => `<button class="btn ${k === f ? '' : 'ghost'} sm" data-f="${k}">${n}${k === 'all' ? '' : ' (' + st[k] + ')'}</button>`).join('')}</div>`
        + table([['Pedido', (r) => oid(r.id)], ['Cliente', (r) => `${esc(r.name)}<br><small class="mut">${esc(r.email)}</small>`], ['Produto', (r) => esc(r.product_name) + ' ×' + r.qty], ['Valor pago', (r) => brl(r.total_cents)], ['Data e horário', (r) => dt(r.created_at)], ['Status', (r) => otag(r.status)],
          ['', (r) => `<button class="btn sm" data-open="${r.id}">Abrir</button>`]], rows);
    }
  }
  if (t === 'payouts') body = table([['#', (r) => r.id], ['Afiliado', (r) => esc(r.email)], ['Valor', (r) => brl(r.amount_cents)], ['Pix', (r) => esc(r.pix_key)], ['Status', (r) => tag(r.status)],
    ['', (r) => (r.status === 'requested' ? `<button class="btn sm" data-pay="${r.id}" data-s="paid">Marcar pago</button> <button class="btn ghost sm" data-pay="${r.id}" data-s="rejected">Rejeitar</button>` : dt(r.processed_at))]], d);
  if (t === 'cards') body = table([['#', (r) => r.id], ['Usuário', (r) => esc(r.email)], ['Cartão', (r) => esc(r.brand || '') + ' •••• ' + esc(r.last4)], ['Status', (r) => tag(r.status)],
    ['', (r) => `<button class="btn ghost sm" data-c="${r.id}" data-s="${r.status === 'frozen' ? 'active' : 'frozen'}">${r.status === 'frozen' ? 'Descongelar' : 'Congelar'}</button>`]], d);
  if (t === 'logs') body = table([['Data', (r) => dt(r.created_at)], ['Usuário', (r) => esc(r.email || '—')], ['Ação', (r) => esc(r.action)], ['Detalhes', (r) => `<code>${esc(r.details || '')}</code>`], ['IP', (r) => esc(r.ip || '')]], d);
  if (t === 'settings') body = `<form id="set" class="card" style="max-width:420px"><label>Comissão de afiliados (%)</label><input name="commission_percent" type="number" step="0.5" min="0" max="50" value="${d.commission_percent}"><label>Saque mínimo (centavos)</label><input name="min_payout_cents" type="number" min="0" value="${d.min_payout_cents}"><h3 style="margin-top:1rem">Recebimento Pix (sua chave)</h3><label>Chave Pix</label><input name="pix_key" value="${esc(d.pix_key)}" placeholder="aleatória, e-mail, +55…, CPF ou CNPJ" autocomplete="off"><label>Nome do recebedor (até 25 letras)</label><input name="pix_name" maxlength="25" value="${esc(d.pix_name)}"><label>Cidade (até 15 letras)</label><input name="pix_city" maxlength="15" value="${esc(d.pix_city)}"><p class="mut">Os clientes pagam direto nessa chave. Faça um teste de R$ 5,00 e confira no app do banco o nome do recebedor. Chave vazia desliga a recarga.</p><p><button class="btn">Salvar</button></p></form>`;
  return `<div class="tabs">${tabs.map((k) => `<button class="btn ${k === t ? '' : 'ghost'} sm" data-t="${k}">${N[k]}</button>`).join('')}</div>${body}`;
}

function bind(page) {
  const on = (sel, ev, fn) => document.querySelectorAll(sel).forEach((el) => (el[ev] = act(() => fn(el))));
  const reload = () => route();
  on('[data-card]', 'onclick', async (el) => { // compra de cartão: um clique = uma cobrança (a chave de idempotência acompanha o botão)
    el.disabled = true;
    try {
      const o = await api('/mix/orders', { method: 'POST', body: { product_id: +el.dataset.card }, headers: { 'Idempotency-Key': el.dataset.k } });
      me = await api('/me');
      toast(o.status === 'completed' ? `Cartão emitido: ${o.brand || 'cartão'} •••• ${o.last4}` : o.status === 'cancelled' ? 'O emissor recusou a emissão. O valor foi estornado.' : 'Pagamento recebido. A emissão está em andamento e será confirmada automaticamente.', o.status === 'cancelled');
      reload();
    } catch (x) { el.disabled = false; throw x; }
  });
  on('[data-buy]', 'onclick', async (el) => { // um clique = uma compra (a chave de idempotência acompanha o botão)
    el.disabled = true;
    try { const o = await api('/orders', { method: 'POST', body: { product_id: +el.dataset.buy, qty: +($(`[data-q="${el.dataset.buy}"]`)?.value || 1) }, headers: { 'Idempotency-Key': el.dataset.k } }); me = await api('/me'); orderModal(o); reload(); } catch (x) { el.disabled = false; throw x; }
  });
  on('[data-t]', 'onclick', (el) => { sessionStorage.setItem('at', el.dataset.t); sessionStorage.removeItem('oo'); reload(); });
  on('[data-u]', 'onclick', async (el) => { await api('/admin/users/' + el.dataset.u, { method: 'PATCH', body: JSON.parse(el.dataset.b) }); reload(); });
  on('[data-retry]', 'onclick', async (el) => { await api('/admin/orders/' + el.dataset.retry + '/retry', { method: 'POST' }); reload(); });
  on('[data-o]', 'onclick', async (el) => { if (el.dataset.cf && !confirm(el.dataset.cf)) return; await api('/admin/orders/' + el.dataset.o, { method: 'PATCH', body: { status: el.dataset.s } }); reload(); });
  on('[data-f]', 'onclick', (el) => { sessionStorage.setItem('of', el.dataset.f); reload(); });
  on('[data-open]', 'onclick', (el) => { sessionStorage.setItem('oo', el.dataset.open); reload(); });
  on('[data-back]', 'onclick', () => { sessionStorage.removeItem('oo'); reload(); });
  on('[data-ord]', 'onclick', async (el) => { // gerenciar pedido: confirmar entrega, iniciar processamento ou cancelar (reembolsa)
    const s = el.dataset.s; if (el.dataset.cf && !confirm(el.dataset.cf)) return;
    await api('/admin/orders/' + el.dataset.ord, { method: 'PATCH', body: { status: s, note: s === 'completed' ? $('#dl').value : s === 'cancelled' ? $('#cr').value : '' } });
    toast({ completed: 'Entrega confirmada. O cliente foi notificado.', cancelled: 'Pedido cancelado e valor reembolsado.', processing: 'Pedido em processamento.' }[s]); reload();
  });
  on('[data-dep]', 'onclick', async (el) => { // Pix direto: confirmar (credita uma vez) ou recusar
    const ok = el.dataset.s === 'confirmed';
    if (!confirm(ok ? `Confirmar o Pix de ${el.dataset.m}? Ele precisa já estar na sua conta e o valor será creditado ao cliente.${el.dataset.w ? '\n\nATENÇÃO: este cliente tem outra recarga do mesmo valor nas últimas 24 h (pendente ou já confirmada). Confira se são pagamentos diferentes.' : ''}` : 'Recusar esta recarga?')) return;
    await api('/admin/deposits/' + el.dataset.dep, { method: 'PATCH', body: { status: el.dataset.s } }); toast(ok ? 'Recarga confirmada e creditada' : 'Recarga recusada'); reload();
  });
  on('[data-pay]', 'onclick', async (el) => { await api('/admin/payouts/' + el.dataset.pay, { method: 'PATCH', body: { status: el.dataset.s } }); reload(); });
  on('[data-c]', 'onclick', async (el) => { await api('/admin/cards/' + el.dataset.c, { method: 'PATCH', body: { status: el.dataset.s } }); reload(); });
  on('[data-p]', 'onclick', async (el) => { const p = JSON.parse(el.dataset.p); await api('/admin/products/' + p.id, { method: 'PUT', body: p }); reload(); });
  const sub = (id, fn) => { const f = $(id); if (f) f.onsubmit = act(fn); };
  const np = $('#np'); // formulário de produtos: campos de cartão só aparecem para "Pacote MIX"
  if (np) {
    const sync = () => { const m = np.kind.value === 'mix'; np.querySelectorAll('.cf').forEach((d) => { d.hidden = !m; d.querySelectorAll('input,select').forEach((i) => (i.disabled = !m)); }); np.category.required = np.issuer_product.required = m; };
    np.kind.onchange = sync; sync(); $('#canc').onclick = () => reload();
    on('[data-edit]', 'onclick', (el) => {
      const p = JSON.parse(el.dataset.edit), f = np.elements;
      f.pid.value = p.id; f.pact.value = p.active ? '1' : '0'; const cd = p.kind === 'mix' && !!p.issuer_product, co = f.kind.querySelector('option[value=mix]'); co.hidden = co.disabled = !cd; f.kind.value = p.kind === 'mix' && !cd ? 'pack' : p.kind; f.kind.disabled = cd; /* cartão não muda de tipo; Unidade e Pacote MIX trocam de página */ f.name.value = p.name; f.price.value = (p.price_cents / 100).toFixed(2); f.stock.value = p.stock ?? '';
      f.description.value = p.description; f.details.value = p.details; f.brand.value = p.brand || BRANDS[0]; f.category.value = p.category; f.card_type.value = p.card_type || 'virtual'; f.issuer_product.value = p.issuer_product;
      sync(); $('#save').textContent = 'Salvar alterações'; $('#canc').hidden = false; np.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    on('[data-del]', 'onclick', async (el) => { if (!confirm('Remover este produto? Ele sai do catálogo; o histórico de pedidos é mantido.')) return; await api('/admin/products/' + el.dataset.del, { method: 'DELETE' }); toast('Produto removido'); reload(); });
  }
  sub('#np', async (e) => {
    const f = e.target.elements, id = f.pid.value;
    const body = { kind: f.kind.value === 'pack' ? 'mix' : f.kind.value, manual: f.kind.value === 'pack', name: f.name.value, description: f.description.value, details: f.details.value, price_cents: Math.round(f.price.value * 100), stock: f.stock.value === '' ? null : +f.stock.value, active: f.pact.value !== '0',
      brand: f.brand.value, category: f.category.value, card_type: f.card_type.value, issuer_product: f.issuer_product.value };
    await api('/admin/products' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body }); toast(id ? 'Produto atualizado' : 'Produto cadastrado'); reload();
  });
  sub('#set', async (e) => { const v = form(e); await api('/admin/settings', { method: 'PUT', body: { commission_percent: +v.commission_percent, min_payout_cents: +v.min_payout_cents, pix_key: v.pix_key, pix_name: v.pix_name, pix_city: v.pix_city } }); toast('Salvo'); });
  sub('#enroll', async (e) => { await api('/affiliate', { method: 'POST', body: form(e) }); reload(); });
  sub('#prof', async (e) => { await api('/me', { method: 'PATCH', body: form(e) }); me = await api('/me'); toast('Perfil atualizado'); });
  sub('#pw', async (e) => { await api('/me/password', { method: 'POST', body: form(e) }); e.target.reset(); toast('Senha alterada'); });
  sub('#dep', async (e) => { const d = await api('/deposits', { method: 'POST', body: { amount_cents: Math.round(form(e).v * 100) }, headers: { 'Idempotency-Key': crypto.randomUUID() } }); pixModal(d); });
  on('[data-q]', 'onclick', (el) => { $('#dep [name=v]').value = el.dataset.q; });
  on('[data-pix]', 'onclick', async (el) => pixModal(await api('/deposits/' + el.dataset.pix)));
  if (page === 'mix') poll = setInterval(async () => { // saldo e pedidos atualizam sozinhos (emissão em andamento, recarga confirmada)
    if (document.hidden || !$('#hist')) return;
    try { me = await api('/me'); $('#bal').textContent = brl(me.balance_cents); $('#hist').innerHTML = mixHist(await mixRows()); } catch {}
  }, 6000);
  const bindCp = () => on('[data-cp]', 'onclick', async (el) => { await navigator.clipboard.writeText(el.parentNode.querySelector('pre').textContent); toast('Conteúdo copiado'); });
  bindCp();
  if (page === 'compras') poll = setInterval(async () => { // status e entrega aparecem sozinhos
    if (document.hidden || !$('#pl')) return;
    try { const os = await api('/orders?kind=unit'), j = JSON.stringify(os); if (j !== psig) { psig = j; $('#pl').innerHTML = compraList(os); bindCp(); } } catch {}
  }, 4000);
  const b = (id, fn) => { const el = $(id); if (el) el.onclick = act(fn); };
  b('#copy', async (e) => { await navigator.clipboard.writeText(e.target.dataset.l); toast('Link copiado'); });
  b('#payout', async () => { await api('/affiliate/payouts', { method: 'POST' }); toast('Saque solicitado'); reload(); });
  b('#kyc', async () => { await api('/me/kyc', { method: 'POST' }); me = await api('/me'); reload(); });
  b('#newcard', async () => { await api('/cards', { method: 'POST', headers: { 'Idempotency-Key': crypto.randomUUID() } }); toast('Cartão emitido'); reload(); });
}

const compraInfo = (r) => ({
  pending: '<p class="mut">Aguardando entrega do administrador. Esta página atualiza sozinha.</p>',
  processing: '<p class="mut">O administrador está preparando a sua entrega.</p>',
  completed: `<div class="deliv"><small>ENTREGUE · ${dt(r.delivered_at)}</small><pre>${esc(r.admin_note)}</pre><button class="btn ghost sm" data-cp>Copiar</button></div>`,
  cancelled: `<p class="mut">Pedido cancelado · ${brl(r.total_cents)} reembolsados ao seu saldo.${r.admin_note ? ' Motivo: ' + esc(r.admin_note) : ''}</p>`,
}[r.status] || '');
const compraCard = (r) => `<article class="card pc ${esc(r.status)}"><div class="row" style="justify-content:space-between"><h3>${esc(r.product_name)}${r.qty > 1 ? ' ×' + r.qty : ''}</h3>${otag(r.status)}</div>
  <p class="mut">Pedido <b>${oid(r.id)}</b> · ${dt(r.created_at)} · <span class="price">${brl(r.total_cents)}</span></p>${compraInfo(r)}</article>`;
const compraList = (os) => os.length ? os.map(compraCard).join('') : '<div class="card empty">Você ainda não fez compras. Escolha um produto em <a href="#/unidade">Unidade</a>.</div>';
async function compras() {
  const os = await api('/orders?kind=unit'); psig = JSON.stringify(os);
  return `<h2>Minhas compras</h2><p class="mut">Acompanhe seus pedidos em tempo real · Saldo: <b id="bal">${brl(me.balance_cents)}</b></p><div class="grid g2" id="pl">${compraList(os)}</div>`;
}
async function orderDetail(id) {
  const o = await api('/admin/orders/' + id), open = o.status === 'pending' || o.status === 'processing';
  return `<p><button class="btn ghost sm" data-back>← Voltar aos pedidos</button></p>
  <div class="grid g2"><div class="card"><h3>Pedido ${oid(o.id)} ${otag(o.status)}</h3><p class="mut">Produto</p><p><b>${esc(o.product_name)}</b> ×${o.qty}</p><p class="mut">Valor pago</p><p><span class="price">${brl(o.total_cents)}</span> <span class="mut">(${brl(o.unit_price_cents)} cada)</span></p><p class="mut">Data e horário</p><p>${dt(o.created_at)}</p>${o.delivered_at ? `<p class="mut">Entregue em</p><p>${dt(o.delivered_at)}</p>` : ''}</div>
  <div class="card"><h3>Cliente</h3><p><b>${esc(o.name)}</b><br>${esc(o.email)}</p><p class="mut">ID ${o.user_id} · conta ${esc(ST[o.user_status] || o.user_status)} · cliente desde ${dt(o.user_since)}</p></div></div>
  <div class="card" style="margin-top:1rem"><h3>Entrega</h3>${open ? `<label>Conteúdo da entrega (produto digital legítimo: licença, link de download, instruções de acesso. Nunca entregue números de cartão, senhas bancárias ou credenciais financeiras)</label><textarea id="dl" rows="5" maxlength="4000" placeholder="O cliente verá este texto em Minhas compras"></textarea>
    <label>Motivo do cancelamento (opcional, o cliente verá)</label><input id="cr" maxlength="500">
    <div class="row" style="margin-top:.9rem"><button class="btn" data-ord="${o.id}" data-s="completed">CONFIRMAR ENTREGA</button>${o.status === 'pending' ? `<button class="btn ghost" data-ord="${o.id}" data-s="processing">Iniciar processamento</button>` : ''}<button class="btn danger" data-ord="${o.id}" data-s="cancelled" data-cf="Cancelar o pedido ${oid(o.id)} e reembolsar ${brl(o.total_cents)} ao cliente?">CANCELAR PEDIDO</button></div>`
    : o.status === 'completed' ? `<div class="deliv"><small>CONTEÚDO ENTREGUE</small><pre>${esc(o.admin_note)}</pre></div>` : `<p class="mut">Pedido cancelado e reembolsado.${o.admin_note ? ' Motivo: ' + esc(o.admin_note) : ''}</p>`}</div>
  <div class="card" style="margin-top:1rem"><h3>Histórico de status</h3>${table([['Data', (r) => dt(r.created_at)], ['De', (r) => (r.from_status ? otag(r.from_status) : '—')], ['Para', (r) => otag(r.to_status)], ['Por', (r) => esc(r.actor || 'sistema')]], o.events)}</div>`;
}
function orderModal(o) { // confirmação da compra
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card okc"><div class="okic">✓</div><h3>COMPRA REALIZADA COM SUCESSO</h3><p class="mut">${esc(o.product_name)}${o.qty > 1 ? ' ×' + o.qty : ''} · <b>${brl(o.total_cents)}</b></p><p>Pedido <b>${oid(o.id)}</b> ${otag(o.status)}</p>
    <p class="mut">Seu pedido está aguardando entrega do administrador. Você será avisado assim que for entregue e o conteúdo ficará disponível em Minhas compras.</p><div class="row" style="justify-content:center"><a class="btn" href="#/compras">Ver minhas compras</a><button class="btn ghost" id="x">Fechar</button></div></div>`;
  document.body.append(m); m.onclick = (e) => { if (e.target === m || e.target.id === 'x' || e.target.closest('a')) m.remove(); };
}
async function notif() { // avisos automáticos (entrega, processamento, cancelamento) chegam sem recarregar a página
  if (!me || document.hidden) return;
  try {
    const ns = await api('/notifications'); if (!ns.length) return;
    ns.forEach((n) => toast(`${n.title} — ${n.body}`));
    await api('/notifications/read', { method: 'POST', body: { upto: ns[ns.length - 1].id } });
    me = await api('/me'); if ($('#bal')) $('#bal').textContent = brl(me.balance_cents);
  } catch {}
}

async function qrInto(el, code) { // QR gerado no navegador a partir do código Pix copia e cola
  try { const { default: qr } = await import('/js/qrcode.js'); const q = qr(0, 'M'); q.addData(code); q.make(); el.innerHTML = q.createSvgTag({ cellSize: 4, margin: 8, scalable: true }); }
  catch { el.textContent = 'Use o Pix copia e cola abaixo.'; }
}
function pixModal(d) {
  const man = d.provider === 'pix_direto', rv = d.status === 'review', m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card pix"><div style="display:flex;justify-content:space-between;align-items:center;gap:.6rem"><h3>Pague com Pix · ${brl(d.amount_cents)}</h3><button class="btn ghost sm" id="x">Fechar</button></div><p class="mut">Pedido <b>${rid(d.id)}</b></p><div id="pst" class="stbar wait">${man && rv ? 'EM ANÁLISE' : 'AGUARDANDO PAGAMENTO'}</div>
  <div id="pb">${d.qr_code_base64 ? `<img alt="QR Code Pix" src="data:image/png;base64,${esc(d.qr_code_base64)}">` : man ? '<div class="qr" id="qr" role="img" aria-label="QR Code Pix"></div>' : ''}<p class="mut">Pix copia e cola:</p><code id="pc">${esc(d.qr_code || '')}</code>
  <p><button class="btn" id="cp">COPIAR CÓDIGO PIX</button></p>${man ? `<div id="pf"${rv ? ' hidden' : ''}><p class="mut">Depois de pagar no app do seu banco, toque em <b>JÁ PAGUEI</b> para avisar o administrador.</p><p><button class="btn" id="sp">JÁ PAGUEI</button></p></div><p class="mut" id="pn"${rv ? '' : ' hidden'}>Aviso enviado. O saldo é liberado quando o administrador conferir o recebimento no banco. Você será avisado aqui e nas notificações.</p>` : '<p class="mut">O saldo é liberado automaticamente quando o provedor confirmar o pagamento.</p>'}</div></div>`;
  document.body.append(m);
  if (man) qrInto($('#qr', m), d.qr_code);
  const open = man ? ['pending', 'review'] : ['pending'], t0 = Date.now(), stop = () => { clearInterval(iv); m.remove(); route(); };
  const iv = setInterval(async () => {
    if (Date.now() - t0 > (man ? 36e5 : 12e5)) return clearInterval(iv); // depois disso o histórico e as notificações avisam
    try {
      const s = await api('/deposits/' + d.id); if (open.includes(s.status)) return;
      clearInterval(iv); me = await api('/me'); const ok = s.status === 'confirmed', st = $('#pst', m);
      st.className = 'stbar ' + (ok ? 'ok' : 'no'); st.textContent = ok ? 'PAGAMENTO APROVADO' : s.status === 'review' ? 'EM ANÁLISE' : man ? 'NÃO CONFIRMADO' : 'PAGAMENTO CANCELADO'; $('#pb', m).hidden = true;
      toast(ok ? `Pagamento aprovado! ${brl(s.amount_cents)} adicionados ao saldo.` : 'Pagamento não concluído', !ok); route();
    } catch {}
  }, 4000);
  if (man) $('#sp', m).onclick = async () => {
    try {
      await api(`/deposits/${d.id}/paid`, { method: 'POST' });
      $('#pf', m).hidden = true; $('#pn', m).hidden = false; $('#pst', m).textContent = 'EM ANÁLISE'; toast('Aviso enviado. Aguarde a conferência do administrador.');
    } catch (e) { toast(e.message, true); }
  };
  $('#cp', m).onclick = async () => { try { await navigator.clipboard.writeText(d.qr_code); toast('Código Pix copiado!'); } catch { const r = document.createRange(); r.selectNodeContents($('#pc', m)); getSelection().removeAllRanges(); getSelection().addRange(r); toast('Selecione o código e copie', true); } };
  $('#x', m).onclick = stop;
}
boot();
