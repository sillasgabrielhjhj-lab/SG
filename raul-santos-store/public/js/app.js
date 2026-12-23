const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dt = (s) => (s ? new Date(s).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const DS = { pending: 'Aguardando pagamento', confirmed: 'Pago', failed: 'Cancelado', review: 'Em análise' }; // recargas
const OS = { pending: 'Aguardando entrega', processing: 'Em preparo', completed: 'Entregue', cancelled: 'Cancelado' }; // pedidos
const tag = (m, s) => `<span class="tag ${esc(s)}">${esc(m[s] || s)}</span>`;
const rid = (id) => 'RS-' + String(id).padStart(6, '0'), oid = (id) => 'PD-' + String(id).padStart(6, '0');
let me, poll, nt;

async function api(path, { method = 'GET', body, headers = {} } = {}) {
  const r = await fetch('/api' + path, { method, headers: { ...(body && { 'Content-Type': 'application/json' }), ...headers }, body: body && JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401 && me) { me = null; boot(); } throw new Error(d.error || 'Erro'); }
  return d;
}
function toast(m, err) { const d = document.createElement('div'); if (err) d.className = 'err'; d.textContent = m; $('#toast').append(d); setTimeout(() => d.remove(), 5000); }
const act = (fn) => async (e) => { e.preventDefault?.(); try { await fn(e); } catch (x) { toast(x.message, true); } };
const on = (root, sel, fn) => root.querySelectorAll(sel).forEach((el) => (el.onclick = act(() => fn(el))));
const form = (e) => Object.fromEntries(new FormData(e.target));
const table = (cols, rows) => rows.length ? `<div class="tw"><table><thead><tr>${cols.map((c) => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${cols.map((c) => `<td data-label="${c[0]}">${c[1](r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<div class="card empty">Nada por aqui ainda.</div>';
const watch = (fn, ms) => { poll = setInterval(() => { if (!document.hidden) fn().catch(() => {}); }, ms); }; // atualiza a tela sozinha

// ---------- entrada ----------
async function boot() {
  try { me = await api('/me'); } catch { me = null; }
  if (!me) return authView();
  route(); if (!nt) nt = setInterval(notif, 8000); notif();
}
addEventListener('hashchange', () => me && route());

function authView() {
  let reg = false;
  const draw = () => {
    $('#app').innerHTML = `<div class="auth"><h1 class="brand"><b>RAUL SANTOS</b> STORE</h1><form id="f" class="card"><h2>${reg ? 'Criar conta' : 'Entrar'}</h2>
      ${reg ? '<label>Nome</label><input name="name" required minlength="2" autocomplete="name">' : ''}<label>E-mail</label><input name="email" type="email" required autocomplete="email">
      <label>Senha${reg ? ' (mínimo 10 caracteres)' : ''}</label><input name="password" type="password" required minlength="${reg ? 10 : 1}" autocomplete="${reg ? 'new' : 'current'}-password">
      <button class="btn big">${reg ? 'CRIAR CONTA' : 'ENTRAR'}</button></form><p class="center"><a href="#" id="sw">${reg ? 'Já tenho conta. Entrar' : 'Não tenho conta. Criar agora'}</a></p></div>`;
    $('#sw').onclick = (e) => { e.preventDefault(); reg = !reg; draw(); };
    $('#f').onsubmit = act(async (e) => { await api(reg ? '/auth/register' : '/auth/login', { method: 'POST', body: form(e) }); location.hash = ''; boot(); });
  };
  draw();
}

// cliente: Produtos · Recarga · Meus pedidos | administrador: Recargas · Produtos · Pedidos
const CT = [['produtos', 'Produtos', produtos], ['recarga', 'Recarga', recarga], ['pedidos', 'Meus pedidos', pedidos]];
const AT = [['recargas', 'Recargas', aRecargas], ['produtos', 'Produtos', aProdutos], ['pedidos', 'Pedidos', aPedidos]];
async function route() {
  clearInterval(poll);
  try { me = await api('/me'); } catch { return; }
  const adm = me.role === 'admin', [a, b, c] = location.hash.slice(2).split('/'), tabs = adm ? AT : CT, key = adm ? (a === 'admin' ? b : '') : a, cur = tabs.find((t) => t[0] === key) || tabs[adm ? 2 : 0];
  let n = 0; if (adm) try { const s = await api('/admin/order-stats'); n = s.pending + s.processing; } catch {}
  $('#app').innerHTML = `<header><div class="top"><span class="brand"><b>RAUL SANTOS</b> STORE</span>${adm ? '' : `<span class="bal">Saldo <b id="bal">${brl(me.balance_cents)}</b></span>`}<button class="btn ghost sm" id="out">Sair</button></div>
    <nav>${tabs.map(([k, t]) => `<a href="#/${adm ? 'admin/' : ''}${k}"${k === cur[0] ? ' class="on"' : ''}>${t}${adm && k === 'pedidos' && n ? `<i>${n}</i>` : ''}</a>`).join('')}</nav></header><main id="main"><div class="empty">Carregando…</div></main>`;
  $('#out').onclick = act(async () => { await api('/auth/logout', { method: 'POST' }); me = null; boot(); });
  const m = $('#main'); try { await cur[2](m, adm ? c : b); } catch (e) { m.innerHTML = `<div class="notice">${esc(e.message)}</div>`; }
}
async function notif() { // avisos (entrega, cancelamento, recarga aprovada) chegam sem recarregar a página
  if (!me || document.hidden) return;
  try {
    const ns = await api('/notifications'); if (!ns.length) return;
    ns.forEach((n) => toast(`${n.title} — ${n.body}`));
    await api('/notifications/read', { method: 'POST', body: { upto: ns[ns.length - 1].id } });
    me = await api('/me'); if ($('#bal')) $('#bal').textContent = brl(me.balance_cents);
  } catch {}
}

// ---------- cliente ----------
async function produtos(m) {
  const ps = await api('/products'), g = {};
  ps.forEach((p) => (g[p.category || ''] ||= []).push(p));
  const cats = Object.keys(g).sort((x, y) => (x === '' ? 1 : y === '' ? -1 : x.localeCompare(y, 'pt-BR')));
  const card = (p) => `<article class="card"><h3>${esc(p.name)}</h3><p class="mut">${esc(p.description)}</p>${p.details ? `<p class="mut pre">${esc(p.details)}</p>` : ''}
    <div class="foot"><span class="price">${brl(p.price_cents)}</span><button class="btn" data-buy="${p.id}" data-k="${crypto.randomUUID()}" ${p.available ? '' : 'disabled'}>${p.available ? 'COMPRAR AGORA' : 'INDISPONÍVEL'}</button></div>
    ${p.available && me.balance_cents < p.price_cents ? '<p class="mut">Saldo insuficiente. <a href="#/recarga">Fazer recarga</a></p>' : ''}</article>`;
  m.innerHTML = `<h2>Produtos</h2>${ps.length ? cats.map((k) => `${cats.length > 1 || k ? `<h3 class="cat">${esc(k || 'Outros')}</h3>` : ''}<div class="grid">${g[k].map(card).join('')}</div>`).join('') : '<div class="card empty">Nenhum produto disponível no momento.</div>'}`;
  on(m, '[data-buy]', async (el) => { // um clique = uma compra (a chave de idempotência acompanha o botão)
    const p = ps.find((x) => x.id === +el.dataset.buy);
    if (!confirm(`Comprar "${p.name}" por ${brl(p.price_cents)}? O valor será descontado do seu saldo.`)) return;
    el.disabled = true;
    try { const o = await api('/orders', { method: 'POST', body: { product_id: p.id, qty: 1 }, headers: { 'Idempotency-Key': el.dataset.k } }); orderModal(o); route(); } catch (x) { el.disabled = false; throw x; }
  });
}
function orderModal(o) { // confirmação da compra
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card okc"><div class="okic">✓</div><h3>COMPRA REALIZADA COM SUCESSO</h3><p class="mut">${esc(o.product_name)} · <b>${brl(o.total_cents)}</b></p><p>Pedido <b>${oid(o.id)}</b> ${tag(OS, o.status)}</p>
    <p class="mut">O administrador fará a entrega. Você será avisado e o conteúdo ficará em Meus pedidos.</p><a class="btn big" href="#/pedidos">VER MEUS PEDIDOS</a><button class="btn ghost big" id="x">Fechar</button></div>`;
  document.body.append(m); m.onclick = (e) => { if (e.target === m || e.target.id === 'x' || e.target.closest('a')) m.remove(); };
}

async function recarga(m) {
  const ds = await api('/deposits'), man = me.pix_mode === 'manual';
  const hist = (r) => table([['Data', (x) => dt(x.created_at)], ['Valor', (x) => brl(x.amount_cents)], ['Status', (x) => tag(DS, x.status)],
    ['', (x) => (x.status === 'pending' || (x.status === 'review' && x.provider === 'pix_direto') ? `<button class="btn ghost sm" data-pix="${x.id}">Ver Pix</button>` : '')]], r);
  m.innerHTML = `<h2>Recarga</h2><form id="dep" class="card">${me.payments_enabled ? '' : '<div class="notice">A recarga ainda não está disponível: o administrador precisa cadastrar a chave Pix.</div>'}
    <label>Quanto você quer adicionar? (R$ 5,00 a R$ 5.000,00)</label><input name="v" type="number" inputmode="decimal" min="5" max="5000" step="0.01" required placeholder="0,00">
    <button class="btn big" ${me.payments_enabled ? '' : 'disabled'}>GERAR QR CODE PIX</button>
    <p class="mut">${man ? 'O saldo é liberado quando o administrador confirmar o recebimento do seu Pix.' : 'O saldo é liberado automaticamente quando o pagamento for confirmado.'}</p></form>
    <h3>Histórico de recargas</h3><div id="rh">${hist(ds)}</div>`;
  $('#dep').onsubmit = act(async (e) => { const d = await api('/deposits', { method: 'POST', body: { amount_cents: Math.round(form(e).v * 100) }, headers: { 'Idempotency-Key': crypto.randomUUID() } }); pixModal(d); });
  const bind = () => on($('#rh'), '[data-pix]', async (el) => pixModal(await api('/deposits/' + el.dataset.pix))); bind();
  let sig = JSON.stringify(ds);
  watch(async () => { const n = await api('/deposits'), j = JSON.stringify(n); if (j !== sig && $('#rh')) { sig = j; $('#rh').innerHTML = hist(n); bind(); } }, 8000);
}
async function qrInto(el, code) { // QR gerado no navegador a partir do código Pix copia e cola
  try { const { default: qr } = await import('/js/qrcode.js'); const q = qr(0, 'M'); q.addData(code); q.make(); el.innerHTML = q.createSvgTag({ cellSize: 4, margin: 8, scalable: true }); }
  catch { el.textContent = 'Use o Pix copia e cola abaixo.'; }
}
function pixModal(d) {
  const man = d.provider === 'pix_direto', rv = d.status === 'review', m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card pix"><div class="row between"><h3>Pague com Pix · ${brl(d.amount_cents)}</h3><button class="btn ghost sm" id="x">Fechar</button></div><p class="mut">Recarga ${rid(d.id)}</p><div id="pst" class="stbar wait">${man && rv ? 'EM ANÁLISE' : 'AGUARDANDO PAGAMENTO'}</div>
  <div id="pb">${d.qr_code_base64 ? `<img alt="QR Code Pix" src="data:image/png;base64,${esc(d.qr_code_base64)}">` : man ? '<div class="qr" id="qr" role="img" aria-label="QR Code Pix"></div>' : ''}<p class="mut">Pix copia e cola:</p><code id="pc">${esc(d.qr_code || '')}</code>
  <button class="btn big" id="cp">COPIAR CÓDIGO PIX</button>${man ? `<div id="pf"${rv ? ' hidden' : ''}><p class="mut">Depois de pagar no app do seu banco, toque em <b>JÁ PAGUEI</b> para avisar o administrador.</p><button class="btn big" id="sp">JÁ PAGUEI</button></div><p class="mut" id="pn"${rv ? '' : ' hidden'}>Aviso enviado. O saldo é liberado quando o administrador conferir o recebimento. Você será avisado aqui.</p>` : '<p class="mut">O saldo é liberado automaticamente quando o pagamento for confirmado.</p>'}</div></div>`;
  document.body.append(m);
  if (man) qrInto($('#qr', m), d.qr_code);
  const open = man ? ['pending', 'review'] : ['pending'], t0 = Date.now(), stop = () => { clearInterval(iv); m.remove(); route(); };
  const iv = setInterval(async () => {
    if (Date.now() - t0 > (man ? 36e5 : 12e5)) return clearInterval(iv); // depois disso o histórico e os avisos informam
    try {
      const s = await api('/deposits/' + d.id); if (open.includes(s.status)) return;
      clearInterval(iv); me = await api('/me'); const ok = s.status === 'confirmed', st = $('#pst', m);
      st.className = 'stbar ' + (ok ? 'ok' : 'no'); st.textContent = ok ? 'PAGAMENTO APROVADO' : s.status === 'review' ? 'EM ANÁLISE' : man ? 'NÃO CONFIRMADO' : 'PAGAMENTO CANCELADO'; $('#pb', m).hidden = true;
      toast(ok ? `Pagamento aprovado! ${brl(s.amount_cents)} adicionados ao saldo.` : 'Pagamento não concluído', !ok); if ($('#bal')) $('#bal').textContent = brl(me.balance_cents);
    } catch {}
  }, 4000);
  if (man) $('#sp', m).onclick = act(async () => { await api(`/deposits/${d.id}/paid`, { method: 'POST' }); $('#pf', m).hidden = true; $('#pn', m).hidden = false; $('#pst', m).textContent = 'EM ANÁLISE'; toast('Aviso enviado. Aguarde a conferência do administrador.'); });
  $('#cp', m).onclick = async () => { try { await navigator.clipboard.writeText(d.qr_code); toast('Código Pix copiado!'); } catch { const r = document.createRange(); r.selectNodeContents($('#pc', m)); getSelection().removeAllRanges(); getSelection().addRange(r); toast('Selecione o código e copie', true); } };
  $('#x', m).onclick = stop;
}

const info = (r) => ({
  pending: '<p class="mut">Aguardando a entrega do administrador. Esta página atualiza sozinha.</p>',
  processing: '<p class="mut">O administrador está preparando a sua entrega.</p>',
  completed: `<div class="deliv"><small>ENTREGUE · ${dt(r.delivered_at)}</small><pre>${esc(r.admin_note)}</pre><button class="btn ghost sm" data-cp>Copiar</button></div>`,
  cancelled: `<p class="mut">Pedido cancelado. ${brl(r.total_cents)} voltaram ao seu saldo.${r.admin_note ? ' Motivo: ' + esc(r.admin_note) : ''}</p>`,
}[r.status] || '');
const plist = (os) => os.length ? os.map((r) => `<article class="card"><div class="row between"><h3>${esc(r.product_name)}${r.qty > 1 ? ' ×' + r.qty : ''}</h3>${tag(OS, r.status)}</div>
  <p class="mut">Pedido ${oid(r.id)} · ${dt(r.created_at)} · <b>${brl(r.total_cents)}</b></p>${info(r)}</article>`).join('') : '<div class="card empty">Você ainda não fez compras. Veja os <a href="#/produtos">produtos</a>.</div>';
async function pedidos(m) {
  const os = await api('/orders?kind=unit'); let sig = JSON.stringify(os);
  m.innerHTML = `<h2>Meus pedidos</h2><div class="grid" id="pl">${plist(os)}</div>`;
  const cp = () => on(m, '[data-cp]', async (el) => { await navigator.clipboard.writeText(el.parentNode.querySelector('pre').textContent); toast('Conteúdo copiado'); }); cp();
  watch(async () => { const n = await api('/orders?kind=unit'), j = JSON.stringify(n); if (j !== sig && $('#pl')) { sig = j; $('#pl').innerHTML = plist(n); cp(); } }, 4000);
}

// ---------- administrador ----------
async function aRecargas(m) {
  const [ds0, us, cfg] = await Promise.all([api('/admin/deposits'), api('/admin/users'), api('/admin/settings')]); let ds = ds0;
  const man = (r) => r.provider === 'pix_direto' && ['pending', 'review'].includes(r.status);
  const dup = (r) => ds.some((x) => x.id !== r.id && x.user_id === r.user_id && x.amount_cents === r.amount_cents && x.provider === 'pix_direto' && ['pending', 'review', 'confirmed'].includes(x.status) && Date.now() - new Date(x.created_at) < 864e5); // mesmo cliente e valor nas últimas 24 h
  const pay = (r) => table([['Cliente', (x) => `${esc(x.name)}<br><small class="mut">${esc(x.email)}</small>`], ['Valor', (x) => brl(x.amount_cents)], ['Status', (x) => tag(DS, x.status)], ['Data', (x) => dt(x.created_at)],
    ['', (x) => (man(x) ? `<button class="btn sm" data-dep="${x.id}" data-s="confirmed" data-m="${esc(brl(x.amount_cents) + ' de ' + (x.name || x.email))}" data-w="${dup(x) ? 1 : ''}">Confirmar</button><button class="btn danger sm" data-dep="${x.id}" data-s="failed">Recusar</button>` : '')]], r);
  m.innerHTML = `<h2>Recargas</h2>${me.pix_mode === 'auto' ? '<div class="notice">Os pagamentos são confirmados automaticamente pelo provedor de pagamento.</div>'
    : `<form id="pk" class="card"><h3>Chave Pix de recebimento</h3><label>Sua chave Pix (aleatória, e-mail, celular, CPF ou CNPJ)</label><input name="k" value="${esc(cfg.pix_key)}" autocomplete="off" placeholder="Cole aqui a sua chave Pix"><button class="btn big">SALVAR CHAVE PIX</button>
    <p class="mut">Os clientes pagam direto nessa chave. Você confirma cada pagamento abaixo depois de conferir no app do banco. Chave vazia desliga a recarga.</p></form>`}
  <h3>Pagamentos</h3><div id="dp">${pay(ds)}</div><h3>Saldo dos clientes</h3>${table([['Cliente', (u) => `${esc(u.name)}<br><small class="mut">${esc(u.email)}</small>`], ['Saldo', (u) => `<b>${brl(u.balance_cents)}</b>`]], us.filter((u) => u.role !== 'admin').sort((x, y) => y.balance_cents - x.balance_cents))}`;
  if ($('#pk')) $('#pk').onsubmit = act(async (e) => { await api('/admin/settings', { method: 'PUT', body: { pix_key: form(e).k } }); toast('Chave Pix salva'); route(); });
  const bind = () => on($('#dp'), '[data-dep]', async (el) => {
    const ok = el.dataset.s === 'confirmed';
    if (!confirm(ok ? `Confirmar o Pix de ${el.dataset.m}?${el.dataset.w ? '\n\nATENÇÃO: este cliente tem outra recarga do mesmo valor nas últimas 24 h. Confirme só se forem pagamentos diferentes.' : ''}\n\nSó confirme depois de ver o valor na conta do seu banco.` : 'Recusar esta recarga? Nenhum saldo será liberado.')) return;
    await api('/admin/deposits/' + el.dataset.dep, { method: 'PATCH', body: { status: el.dataset.s } }); toast(ok ? 'Recarga confirmada. Saldo liberado ao cliente.' : 'Recarga recusada.'); route();
  }); bind();
  let sig = JSON.stringify(ds);
  watch(async () => { const n = await api('/admin/deposits'), j = JSON.stringify(n); if (j === sig || !$('#dp')) return; sig = j; ds = n; $('#dp').innerHTML = pay(n); bind(); }, 8000);
}

async function aProdutos(m) {
  const ps = await api('/admin/products'); let ed = null;
  m.innerHTML = `<h2>Produtos</h2><form id="np" class="card"><h3 id="nt">Novo produto</h3><label>Nome do produto</label><input name="name" required maxlength="120"><label>Descrição</label><textarea name="description" rows="3" maxlength="500"></textarea>
    <div class="two"><div><label>Preço (R$)</label><input name="price" type="number" inputmode="decimal" step="0.01" min="0.01" required></div><div><label>Categoria</label><input name="category" maxlength="40" list="cats"><datalist id="cats">${[...new Set(ps.map((p) => p.category).filter(Boolean))].map((c) => `<option value="${esc(c)}">`).join('')}</datalist></div></div>
    <label>Disponibilidade</label><select name="active"><option value="1">Disponível</option><option value="0">Indisponível</option></select>
    <button class="btn big" id="save">CADASTRAR PRODUTO</button><button type="button" class="btn ghost big" id="canc" hidden>Cancelar edição</button></form>
    <h3>Produtos cadastrados</h3>${table([['Produto', (p) => `<b>${esc(p.name)}</b><br><small class="mut">${esc(p.description)}</small>`], ['Categoria', (p) => esc(p.category) || '—'], ['Preço', (p) => brl(p.price_cents)],
      ['Disponibilidade', (p) => (p.issuer_product ? '<span class="tag no">Cartão antigo: fora da loja</span><br><small class="mut">Edite o texto para virar produto digital ou exclua</small>' : p.active ? '<span class="tag ok">Disponível</span>' : '<span class="tag no">Indisponível</span>')],
      ['', (p) => `<button class="btn ghost sm" data-edit="${p.id}">Editar</button><button class="btn danger sm" data-del="${p.id}">Excluir</button>`]], ps)}`;
  const f = $('#np').elements;
  on(m, '[data-edit]', (el) => {
    ed = ps.find((p) => p.id === +el.dataset.edit); f.name.value = ed.name; f.description.value = ed.description; f.price.value = (ed.price_cents / 100).toFixed(2); f.category.value = ed.category; f.active.value = ed.active ? '1' : '0';
    $('#nt').textContent = 'Editar produto'; $('#save').textContent = 'SALVAR ALTERAÇÕES'; $('#canc').hidden = false; $('#np').scrollIntoView(); f.name.focus();
  });
  on(m, '[data-del]', async (el) => {
    const p = ps.find((x) => x.id === +el.dataset.del); if (!confirm(`Excluir "${p.name}"? Ele sai da loja. Os pedidos já feitos continuam no histórico.`)) return;
    await api('/admin/products/' + p.id, { method: 'DELETE' }); toast('Produto excluído'); route();
  });
  $('#canc').onclick = () => route();
  $('#np').onsubmit = act(async () => { // editar mantém o estoque e os detalhes que o produto já tinha
    const body = { kind: 'unit', name: f.name.value, description: f.description.value, details: ed ? ed.details : '', price_cents: Math.round(f.price.value * 100), category: f.category.value, active: f.active.value === '1', stock: ed ? ed.stock : null };
    await api('/admin/products' + (ed ? '/' + ed.id : ''), { method: ed ? 'PUT' : 'POST', body }); toast(ed ? 'Produto atualizado' : 'Produto cadastrado'); route();
  });
}

async function aPedidos(m, id) {
  if (id) return aPedido(m, +id);
  const open = (r) => r.status === 'pending' || r.status === 'processing', F = [['pending', 'Aguardando entrega', open], ['completed', 'Entregues', (r) => r.status === 'completed'], ['cancelled', 'Cancelados', (r) => r.status === 'cancelled'], ['all', 'Todos', () => true]];
  let all = await api('/admin/orders?kind=unit'), f = sessionStorage.getItem('of') || 'pending';
  m.innerHTML = '<h2>Pedidos</h2><div id="ol"></div>';
  const draw = () => {
    const rows = all.filter(F.find((x) => x[0] === f)[2]);
    $('#ol').innerHTML = `<div class="chips">${F.map(([k, n, t]) => `<button class="btn ${k === f ? '' : 'ghost'} sm" data-f="${k}">${n} (${all.filter(t).length})</button>`).join('')}</div>`
      + table([['Pedido', (r) => oid(r.id)], ['Cliente', (r) => `${esc(r.name)}<br><small class="mut">${esc(r.email)}</small>`], ['Produto', (r) => esc(r.product_name) + (r.qty > 1 ? ' ×' + r.qty : '')], ['Valor', (r) => brl(r.total_cents)], ['Data', (r) => dt(r.created_at)], ['Status', (r) => tag(OS, r.status)],
        ['', (r) => `<a class="btn sm" href="#/admin/pedidos/${r.id}">Abrir</a>`]], rows);
    on($('#ol'), '[data-f]', (el) => { f = el.dataset.f; sessionStorage.setItem('of', f); draw(); });
  };
  draw();
  watch(async () => { const n = await api('/admin/orders?kind=unit'); if (JSON.stringify(n) === JSON.stringify(all) || !$('#ol')) return; const was = all.filter(open).length; all = n; if (n.filter(open).length !== was) route(); else draw(); }, 6000); // pedido novo aparece sozinho e atualiza o contador do menu
}
async function aPedido(m, id) {
  const o = await api('/admin/orders/' + id), open = o.status === 'pending' || o.status === 'processing';
  m.innerHTML = `<p><a class="btn ghost sm" href="#/admin/pedidos">← Voltar</a></p><h2>Pedido ${oid(o.id)} ${tag(OS, o.status)}</h2>
  <div class="card"><p><span class="mut">Produto</span><br><b>${esc(o.product_name)}</b>${o.qty > 1 ? ' ×' + o.qty : ''}</p><p><span class="mut">Valor pago</span><br><span class="price">${brl(o.total_cents)}</span></p><p><span class="mut">Cliente</span><br><b>${esc(o.name)}</b> · ${esc(o.email)}</p><p><span class="mut">Data</span><br>${dt(o.created_at)}</p></div>
  <div class="card"><h3>Entrega</h3>${open ? `<label>Conteúdo da entrega (licença, link de download ou instruções de acesso)</label><textarea id="dl" rows="6" maxlength="4000" placeholder="O cliente verá este texto em Meus pedidos"></textarea>
    <p class="mut">Entregue só produto digital legítimo. Nunca envie números de cartão, senhas bancárias ou credenciais financeiras.</p><button class="btn big" data-ord="completed">CONFIRMAR ENTREGA</button>
    <label>Motivo do cancelamento (opcional, o cliente verá)</label><input id="cr" maxlength="500"><button class="btn danger big" data-ord="cancelled">CANCELAR E REEMBOLSAR</button>`
    : o.status === 'completed' ? `<small class="mut">ENTREGUE · ${dt(o.delivered_at)}</small><pre>${esc(o.admin_note)}</pre>` : `<p class="mut">Pedido cancelado e reembolsado.${o.admin_note ? ' Motivo: ' + esc(o.admin_note) : ''}</p>`}</div>`;
  on(m, '[data-ord]', async (el) => {
    const s = el.dataset.ord; if (s === 'cancelled' && !confirm(`Cancelar o pedido ${oid(o.id)} e reembolsar ${brl(o.total_cents)} ao cliente?`)) return;
    await api('/admin/orders/' + o.id, { method: 'PATCH', body: { status: s, note: s === 'completed' ? $('#dl').value : $('#cr').value } });
    toast(s === 'completed' ? 'Entrega confirmada. O cliente foi avisado.' : 'Pedido cancelado e valor reembolsado.'); location.hash = '#/admin/pedidos';
  });
}
boot();
