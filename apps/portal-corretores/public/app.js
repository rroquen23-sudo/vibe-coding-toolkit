import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, sendPasswordResetEmail, signOut, updateProfile
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, doc, getDoc, setDoc, addDoc, updateDoc, deleteDoc, collection, query, where,
  getDocs, onSnapshot, writeBatch, runTransaction, serverTimestamp, Timestamp
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';
import { EMP_PADRAO, fmtBRL, num, simular, calcComissao, cpfValido, preencherModelo, idLote } from './regras.js';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// ---------- utilitários de tela ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const dados = (form) => Object.fromEntries(new FormData(form));
const hoje = () => new Date().toISOString().slice(0, 10);
const dt = (t) => (t?.toDate ? t.toDate() : t ? new Date(t) : null);
const dtFmt = (t) => (dt(t) ? dt(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '-');
const wa = (tel) => `https://wa.me/${String(tel || '').replace(/\D/g, '')}`;
const STATUS_LOTE = { disponivel: 'Disponível', reservado: 'Reservado', vendido: 'Vendido' };
const STATUS_LEAD = ['novo', 'em_atendimento', 'visita_agendada', 'proposta', 'convertido', 'perdido'];
const rotulo = (s) => String(s || '').replace(/_/g, ' ');

function toast(msg, erro = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = erro ? 'erro' : '';
  t.style.display = 'block';
  clearTimeout(toast.h);
  toast.h = setTimeout(() => (t.style.display = 'none'), 3500);
}
const falha = (e) => {
  console.error(e);
  toast(e.code === 'permission-denied' ? 'Sem permissão para esta ação.' : e.message || 'Erro inesperado', true);
};
function abrirModal(html, aoMontar) {
  const d = $('#modal');
  d.innerHTML = `<div class="box">${html}<p class="linha" style="justify-content:flex-end;margin-top:12px"><button class="sec" data-fechar>Fechar</button></p></div>`;
  $('[data-fechar]', d).onclick = () => d.close();
  d.showModal();
  aoMontar?.(d);
}
const fecharModal = () => $('#modal').close();
async function copiar(txt) {
  try { await navigator.clipboard.writeText(txt); toast('Copiado!'); } catch { toast('Não foi possível copiar', true); }
}

// ---------- estado ----------
const S = { user: null, perfil: null, emps: {}, empId: null, lotes: [], unsub: null, tab: 'lotes' };
const isAdmin = () => S.perfil?.role === 'admin';
const cfg = () => ({ ...EMP_PADRAO['paraiso-prime'], ...(S.emps[S.empId] || {}) });
const meuNome = () => S.perfil?.nome || S.user?.email;

// ---------- autenticação ----------
function telaLogin() {
  $('#app').innerHTML = `
  <div class="card centro">
    <h2>Portal do Corretor</h2>
    <button id="g" style="width:100%">Continuar com Google</button>
    <p class="mut">ou</p>
    <form id="f">
      <label>E-mail<input name="email" type="email" required autocomplete="email"></label>
      <label>Senha<input name="senha" type="password" required minlength="8" autocomplete="current-password"></label>
      <label id="lnome" hidden>Nome completo<input name="nome"></label>
      <button style="width:100%" id="ent">Entrar</button>
    </form>
    <p class="linha" style="justify-content:space-between;margin-top:10px">
      <a href="#" id="tg">Criar conta</a><a href="#" id="rs">Esqueci a senha</a>
    </p>
  </div>`;
  let criando = false;
  $('#g').onclick = () => signInWithPopup(auth, new GoogleAuthProvider()).catch(falha);
  $('#tg').onclick = (e) => {
    e.preventDefault();
    criando = !criando;
    $('#lnome').hidden = !criando;
    $('#ent').textContent = criando ? 'Criar conta' : 'Entrar';
    e.target.textContent = criando ? 'Já tenho conta' : 'Criar conta';
  };
  $('#rs').onclick = async (e) => {
    e.preventDefault();
    const email = $('[name=email]').value;
    if (!email) return toast('Digite seu e-mail acima', true);
    await sendPasswordResetEmail(auth, email).then(() => toast('E-mail de redefinição enviado')).catch(falha);
  };
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const d = dados(e.target);
    try {
      if (criando) {
        const c = await createUserWithEmailAndPassword(auth, d.email, d.senha);
        if (d.nome) await updateProfile(c.user, { displayName: d.nome });
      } else await signInWithEmailAndPassword(auth, d.email, d.senha);
    } catch (err) {
      falha(err);
    }
  };
}

async function carregarPerfil(user) {
  const ref = doc(db, 'users', user.uid);
  let snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, {
      nome: user.displayName || '', email: user.email, telefone: '', creci: '',
      role: 'pendente', ativo: false, criadoEm: serverTimestamp()
    });
    snap = await getDoc(ref);
  }
  return snap.data();
}

const PARCERIAS = [
  ['aguas-do-vale', 'Condomínio Águas do Vale'],
  ['paraiso-prime', 'Condomínio Paraíso Prime'],
  ['alugueis-imoveis', 'Aluguéis / Imóveis']
];
const nomeParceria = (id) => PARCERIAS.find(([k]) => k === id)?.[1] || id;

function telaPendente() {
  const sel = S.perfil.parcerias || [];
  $('#app').innerHTML = `
  <div class="card centro">
    <h2>Cadastro em análise</h2>
    <p>Complete seus dados. A incorporadora vai liberar seu acesso.</p>
    <form id="f" style="text-align:left">
      <label>Nome completo<input name="nome" required value="${esc(S.perfil.nome)}"></label>
      <label>WhatsApp (com DDD)<input name="telefone" required value="${esc(S.perfil.telefone)}"></label>
      <label>CRECI<input name="creci" required value="${esc(S.perfil.creci)}"></label>
      <fieldset><legend>Quero ser parceiro de</legend>
        ${PARCERIAS.map(([k, n]) => `<label><input type="checkbox" style="width:auto" name="parceria" value="${k}" ${sel.includes(k) ? 'checked' : ''}> ${n}</label>`).join('')}
      </fieldset>
      <button>Salvar</button> <button type="button" class="sec" id="sair">Sair</button>
    </form>
  </div>`;
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const parcerias = [...e.target.querySelectorAll('[name=parceria]:checked')].map((c) => c.value);
    if (!parcerias.length) return toast('Selecione ao menos um empreendimento.');
    const { nome, telefone, creci } = dados(e.target);
    await updateDoc(doc(db, 'users', S.user.uid), { nome, telefone, creci, parcerias }).then(() => toast('Dados salvos. Aguarde a liberação.')).catch(falha);
  };
  $('#sair').onclick = () => signOut(auth);
}

onAuthStateChanged(auth, async (user) => {
  S.unsub?.();
  S.user = user;
  if (!user) return telaLogin();
  try {
    S.perfil = await carregarPerfil(user);
    if (!(S.perfil.ativo && ['corretor', 'admin'].includes(S.perfil.role))) return telaPendente();
    await carregarEmps();
    shell();
  } catch (e) {
    falha(e);
  }
});

// ---------- estrutura ----------
async function carregarEmps() {
  const snap = await getDocs(collection(db, 'empreendimentos'));
  S.emps = {};
  snap.forEach((d) => (S.emps[d.id] = d.data()));
  const ativos = Object.keys(S.emps).filter((k) => S.emps[k].ativo || isAdmin());
  const salvo = localStorage.getItem('emp');
  S.empId = ativos.includes(salvo) ? salvo : ativos.includes('paraiso-prime') ? 'paraiso-prime' : ativos[0] || null;
}

const TABS = [
  ['lotes', 'Disponibilidade'], ['simulador', 'Simulador'], ['reservas', 'Reservas'], ['vendas', 'Vendas'],
  ['leads', 'Leads'], ['agenda', 'Agenda'], ['precad', 'Pré-cadastros'], ['comissoes', 'Comissões']
];

function shell() {
  const tabs = isAdmin() ? [...TABS, ['admin', 'Admin']] : TABS;
  const opts = Object.entries(S.emps)
    .filter(([, e]) => e.ativo || isAdmin())
    .map(([id, e]) => `<option value="${id}" ${id === S.empId ? 'selected' : ''}>${esc(e.nome)}</option>`)
    .join('');
  $('#app').innerHTML = `
  <header><strong>Portal do Corretor</strong>
    <select id="emp" style="width:auto">${opts || '<option>Sem empreendimento</option>'}</select>
    <span>${esc(meuNome())}</span><button class="sec" id="sair">Sair</button></header>
  <nav>${tabs.map(([k, n]) => `<button data-tab="${k}">${n}</button>`).join('')}</nav>
  <main id="view"></main>`;
  $('#sair').onclick = () => signOut(auth);
  $('#emp').onchange = (e) => { S.empId = e.target.value; localStorage.setItem('emp', S.empId); ouvirLotes(); render(); };
  document.querySelectorAll('nav button').forEach((b) => (b.onclick = () => { S.tab = b.dataset.tab; render(); }));
  if (!S.empId && isAdmin()) S.tab = 'admin';
  ouvirLotes();
  render();
}

function ouvirLotes() {
  S.unsub?.();
  S.lotes = [];
  if (!S.empId) return;
  S.unsub = onSnapshot(
    query(collection(db, 'lotes'), where('emp', '==', S.empId)),
    (snap) => {
      S.lotes = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => String(a.quadra).localeCompare(String(b.quadra), 'pt', { numeric: true })
          || String(a.lote).localeCompare(String(b.lote), 'pt', { numeric: true }));
      if (['lotes', 'simulador'].includes(S.tab)) render();
    },
    falha
  );
}

const VIEWS = {};
function render() {
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab));
  const v = $('#view');
  if (!v) return;
  if (!S.empId && S.tab !== 'admin') {
    v.innerHTML = '<div class="card">Nenhum empreendimento ativo ainda.</div>';
    return;
  }
  Promise.resolve(VIEWS[S.tab](v)).catch(falha);
}

const doUsuario = (col) => getDocs(isAdmin()
  ? query(collection(db, col), where('emp', '==', S.empId))
  : query(collection(db, col), where('corretorUid', '==', S.user.uid)));
const lista = async (col, filtroEmp = true) => {
  const snap = await doUsuario(col);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((x) => !filtroEmp || x.emp === S.empId)
    .sort((a, b) => (dt(b.criadoEm) || 0) - (dt(a.criadoEm) || 0));
};
const base = () => ({ emp: S.empId, corretorUid: S.user.uid, corretorNome: meuNome(), criadoEm: serverTimestamp() });

// ---------- disponibilidade + mapa ----------
VIEWS.lotes = (v) => {
  const c = { disponivel: 0, reservado: 0, vendido: 0 };
  S.lotes.forEach((l) => c[l.status] !== undefined && c[l.status]++);
  const quadras = {};
  S.lotes.forEach((l) => (quadras[l.quadra] ||= []).push(l));
  const filtro = S.filtroLote || '';
  v.innerHTML = `
  <div class="grid">
    <div class="card"><div class="mut">Disponíveis</div><div class="kpi" style="color:var(--ok)">${c.disponivel}</div></div>
    <div class="card"><div class="mut">Reservados</div><div class="kpi" style="color:var(--warn)">${c.reservado}</div></div>
    <div class="card"><div class="mut">Vendidos</div><div class="kpi" style="color:var(--bad)">${c.vendido}</div></div>
  </div>
  <div class="card mapa"><h2>Mapa de lotes</h2>
    <p class="mut">Toque no lote para reservar, simular, copiar proposta ou enviar venda.</p>
    ${Object.entries(quadras).map(([q, ls]) => `<div class="quadra"><strong>Quadra ${esc(q)}</strong><div class="lotes">
      ${ls.map((l) => `<button class="lt ${l.status}" data-id="${l.id}" title="Q${esc(q)} L${esc(l.lote)} — ${STATUS_LOTE[l.status]}">${esc(l.lote)}</button>`).join('')}
    </div></div>`).join('') || '<p>Nenhum lote cadastrado.</p>'}
  </div>
  <div class="card"><div class="linha" style="justify-content:space-between"><h2>Tabela de preços</h2>
    <select id="fl" style="width:auto"><option value="">Todos</option>
      ${Object.entries(STATUS_LOTE).map(([k, n]) => `<option value="${k}" ${filtro === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    <div class="tab-wrap"><table><tr><th>Quadra</th><th>Lote</th><th>Área m²</th><th>Preço</th><th>Status</th></tr>
    ${S.lotes.filter((l) => !filtro || l.status === filtro).map((l) => `<tr data-id="${l.id}" style="cursor:pointer">
      <td>${esc(l.quadra)}</td><td>${esc(l.lote)}</td><td>${esc(l.area)}</td><td>${fmtBRL(l.preco)}</td>
      <td><span class="tag ${l.status}">${STATUS_LOTE[l.status]}</span>${l.status === 'reservado' ? `<div class="mut">${esc(l.reservaNome)}</div>` : ''}</td></tr>`).join('')}
    </table></div></div>`;
  $('#fl').onchange = (e) => { S.filtroLote = e.target.value; render(); };
  v.querySelectorAll('[data-id]').forEach((el) => (el.onclick = () => modalLote(S.lotes.find((l) => l.id === el.dataset.id))));
};

function modalLote(l) {
  const meu = l.status === 'reservado' && l.reservaPor === S.user.uid;
  abrirModal(`
    <h2>Quadra ${esc(l.quadra)} · Lote ${esc(l.lote)}</h2>
    <p><span class="tag ${l.status}">${STATUS_LOTE[l.status]}</span> ${l.status === 'reservado' ? `por ${esc(l.reservaNome)} até ${dtFmt(l.reservaAte)}` : ''}</p>
    <p>Área: <b>${esc(l.area)} m²</b> · Preço: <b>${fmtBRL(l.preco)}</b></p>
    <div class="linha">
      ${l.status === 'disponivel' ? '<button data-a="reservar">Reservar</button>' : ''}
      ${meu || (isAdmin() && l.status === 'reservado') ? '<button class="perigo" data-a="cancelar">Cancelar reserva</button>' : ''}
      ${meu || (isAdmin() && l.status !== 'vendido') ? '<button data-a="venda">Enviar ficha de venda</button>' : ''}
      <button class="sec" data-a="simular">Simular</button>
      <button class="sec" data-a="proposta">Copiar proposta</button>
      ${l.status !== 'vendido' ? '<button class="sec" data-a="desconto">Solicitar desconto</button>' : ''}
    </div>`, (d) => {
    const acoes = {
      reservar: () => formReserva(l),
      cancelar: () => cancelarReservaDoLote(l),
      venda: () => formVenda(l),
      simular: () => { S.simLote = l.id; S.tab = 'simulador'; fecharModal(); render(); },
      proposta: () => copiar(preencherModelo(cfg().modeloProposta, {
        empreendimento: cfg().nome, quadra: l.quadra, lote: l.lote, area: l.area, preco: fmtBRL(l.preco), corretor: meuNome()
      })),
      desconto: () => formDesconto(l)
    };
    d.querySelectorAll('[data-a]').forEach((b) => (b.onclick = acoes[b.dataset.a]));
  });
}

// ---------- reservas ----------
function formReserva(l) {
  abrirModal(`<h2>Reservar Q${esc(l.quadra)} L${esc(l.lote)}</h2>
    <form id="fr"><label>Nome do cliente<input name="cliente" required></label>
    <label>WhatsApp do cliente<input name="whatsapp"></label>
    <p class="mut">Validade: ${cfg().reservaHoras} horas.</p><button>Confirmar reserva</button></form>`, (d) => {
    $('#fr', d).onsubmit = async (e) => {
      e.preventDefault();
      const f = dados(e.target);
      const ate = Timestamp.fromMillis(Date.now() + cfg().reservaHoras * 3600e3);
      const b = writeBatch(db);
      b.update(doc(db, 'lotes', l.id), { status: 'reservado', reservaPor: S.user.uid, reservaNome: meuNome(), reservaAte: ate });
      b.set(doc(collection(db, 'reservas')), {
        ...base(), loteId: l.id, quadra: l.quadra, lote: l.lote, cliente: f.cliente, whatsapp: f.whatsapp, status: 'ativa', reservaAte: ate
      });
      await b.commit().then(() => { toast('Lote reservado!'); fecharModal(); }).catch(falha);
    };
  });
}

async function cancelarReserva(r) {
  const b = writeBatch(db);
  b.update(doc(db, 'reservas', r.id), { status: 'cancelada', canceladoEm: serverTimestamp() });
  const lote = await getDoc(doc(db, 'lotes', r.loteId));
  if (lote.exists() && lote.data().status === 'reservado' && (lote.data().reservaPor === r.corretorUid)) {
    b.update(doc(db, 'lotes', r.loteId), { status: 'disponivel', reservaPor: null, reservaNome: null, reservaAte: null });
  }
  await b.commit();
}

async function cancelarReservaDoLote(l) {
  if (!confirm('Cancelar esta reserva e liberar o lote?')) return;
  try {
    const snap = await getDocs(isAdmin()
      ? query(collection(db, 'reservas'), where('loteId', '==', l.id))
      : query(collection(db, 'reservas'), where('corretorUid', '==', S.user.uid)));
    const r = snap.docs.map((d) => ({ id: d.id, ...d.data() })).find((x) => x.loteId === l.id && x.status === 'ativa');
    if (r) await cancelarReserva(r);
    else await updateDoc(doc(db, 'lotes', l.id), { status: 'disponivel', reservaPor: null, reservaNome: null, reservaAte: null });
    toast('Reserva cancelada');
    fecharModal();
  } catch (e) { falha(e); }
}

VIEWS.reservas = async (v) => {
  const rs = await lista('reservas');
  const agora = Date.now();
  v.innerHTML = `<div class="card"><h2>Reservas</h2><div class="tab-wrap"><table>
    <tr><th>Lote</th><th>Cliente</th>${isAdmin() ? '<th>Corretor</th>' : ''}<th>Validade</th><th>Status</th><th></th></tr>
    ${rs.map((r) => {
      const vencida = r.status === 'ativa' && dt(r.reservaAte) < agora;
      return `<tr><td>Q${esc(r.quadra)} L${esc(r.lote)}</td><td>${esc(r.cliente)}<div class="mut">${esc(r.whatsapp)}</div></td>
      ${isAdmin() ? `<td>${esc(r.corretorNome)}</td>` : ''}<td>${dtFmt(r.reservaAte)}</td>
      <td>${rotulo(r.status)}${vencida ? ' <span class="tag vendido">vencida</span>' : ''}</td>
      <td>${r.status === 'ativa' ? `<button class="perigo" data-c="${r.id}">Cancelar</button>` : ''}</td></tr>`;
    }).join('') || '<tr><td colspan="6">Nenhuma reserva.</td></tr>'}</table></div>
    ${isAdmin() ? '<p><button class="sec" id="venc">Liberar todas as reservas vencidas</button></p>' : ''}</div>`;
  v.querySelectorAll('[data-c]').forEach((b) => (b.onclick = async () => {
    if (!confirm('Cancelar reserva?')) return;
    await cancelarReserva(rs.find((r) => r.id === b.dataset.c)).then(() => { toast('Cancelada'); render(); }).catch(falha);
  }));
  if ($('#venc')) $('#venc').onclick = async () => {
    const venc = rs.filter((r) => r.status === 'ativa' && dt(r.reservaAte) < agora);
    try { for (const r of venc) await cancelarReserva(r); toast(`${venc.length} reserva(s) liberada(s)`); render(); } catch (e) { falha(e); }
  };
};

// ---------- desconto ----------
function formDesconto(l) {
  abrirModal(`<h2>Solicitar desconto · Q${esc(l.quadra)} L${esc(l.lote)}</h2>
    <form id="fd"><div class="grid"><label>Tipo<select name="tipoDesconto"><option value="pct">%</option><option value="valor">R$</option></select></label>
    <label>Desconto<input name="desconto" required inputmode="decimal"></label></div>
    <label>Cliente<input name="cliente"></label><label>Justificativa<textarea name="motivo" required></textarea></label>
    <button>Enviar solicitação</button></form>`, (d) => {
    $('#fd', d).onsubmit = async (e) => {
      e.preventDefault();
      const f = dados(e.target);
      await addDoc(collection(db, 'solicitacoes'), {
        ...base(), tipo: 'desconto', loteId: l.id, quadra: l.quadra, lote: l.lote, preco: l.preco,
        tipoDesconto: f.tipoDesconto, desconto: num(f.desconto), cliente: f.cliente, motivo: f.motivo, status: 'pendente'
      }).then(() => { toast('Solicitação enviada à equipe'); fecharModal(); }).catch(falha);
    };
  });
}

// ---------- simulador ----------
VIEWS.simulador = (v) => {
  const c = cfg();
  const disp = S.lotes.filter((l) => l.status !== 'vendido');
  v.innerHTML = `<div class="card"><h2>Simulador · ${esc(c.nome)}</h2>
  <form id="fs"><div class="grid">
    <label>Lote<select name="lote"><option value="">Valor manual</option>
      ${disp.map((l) => `<option value="${l.id}" ${S.simLote === l.id ? 'selected' : ''}>Q${esc(l.quadra)} L${esc(l.lote)} — ${fmtBRL(l.preco)}</option>`).join('')}</select></label>
    <label>Valor do lote (R$)<input name="preco" inputmode="decimal"></label>
    <label>Desconto %<input name="descontoPct" inputmode="decimal" value="0"></label>
    <label>Desconto R$<input name="descontoValor" inputmode="decimal" value="0"></label>
    <label>Plano<select name="plano"><option value="parcelado">À vista parcelado (até ${c.parcelasSemJurosMax}x sem juros)</option>
      <option value="financiado">Financiado</option><option value="avista">À vista</option></select></label>
    <label>Entrada (R$)<input name="entrada" inputmode="decimal"></label>
    <label>Nº de parcelas<input name="parcelas" type="number" min="1" value="${c.parcelasSemJurosMax}"></label>
  </div></form><div id="res"></div></div>`;
  const f = $('#fs');
  const calc = () => {
    const d = dados(f);
    const l = S.lotes.find((x) => x.id === d.lote);
    if (l && document.activeElement !== f.preco) f.preco.value = l.preco;
    let parcelas = num(d.parcelas);
    if (d.plano === 'parcelado') parcelas = Math.min(parcelas || c.parcelasSemJurosMax, c.parcelasSemJurosMax);
    const r = simular({ ...d, preco: f.preco.value, parcelas, cfg: c });
    const txt = `Simulação ${c.nome}${l ? ` — Q${l.quadra} L${l.lote}` : ''}
Valor final: ${fmtBRL(r.valorFinal)}
Entrada: ${fmtBRL(r.entrada)} (mínimo ${c.entradaMinPct}% = ${fmtBRL(r.entradaMin)})
${r.parcelas ? `Saldo: ${fmtBRL(r.saldo)} em ${r.parcelas}x de ${fmtBRL(r.parcela)}` : 'Pagamento à vista'}
Total: ${fmtBRL(r.total)}
*Simulação sujeita à aprovação da incorporadora.`;
    $('#res').innerHTML = `${r.entradaOk ? '' : `<p class="tag vendido">Entrada abaixo do mínimo de ${c.entradaMinPct}% (${fmtBRL(r.entradaMin)})</p>`}
      <pre>${esc(txt)}</pre><button class="sec" id="cp">Copiar para o cliente</button>`;
    $('#cp').onclick = () => copiar(txt);
  };
  f.oninput = calc;
  calc();
};

// ---------- vendas ----------
function formVenda(l) {
  const c = cfg();
  abrirModal(`<h2>Ficha de venda · Q${esc(l.quadra)} L${esc(l.lote)}</h2>
  <form id="fv">
    <h3>Cliente</h3><div class="grid">
      <label>Nome completo<input name="clienteNome" required></label>
      <label>CPF<input name="cpf" required inputmode="numeric"></label>
      <label>WhatsApp<input name="whatsapp" required inputmode="tel"></label>
      <label>E-mail<input name="email" type="email"></label>
      <label>Data da venda<input name="dataVenda" type="date" required value="${hoje()}"></label></div>
    <h3>Valores</h3><div class="grid">
      <label>Valor de tabela<input name="valorTabela" value="${esc(l.preco)}" readonly></label>
      <label>Tipo de desconto<select name="tipoDesconto"><option value="">Sem desconto</option><option value="pct">%</option><option value="valor">R$</option></select></label>
      <label>Desconto<input name="desconto" inputmode="decimal" value="0"></label>
      <label>Valor vendido (R$)<input name="valorVendido" required inputmode="decimal"></label></div>
    <h3>Pagamento</h3><div class="grid">
      <label>Plano<select name="plano"><option value="avista">À vista</option>
        <option value="parcelado">À vista parcelado (entrada + até ${c.parcelasSemJurosMax}x)</option><option value="financiado">Financiado</option></select></label>
      <label>Entrada/sinal pago (R$)<input name="entrada" inputmode="decimal" required></label>
      <label>Origem da entrada<select name="origemEntrada"><option>PIX/transferência</option><option>Dinheiro</option><option>Cartão</option>
        <option>Crédito de distrato de outro lote</option><option>Permuta</option><option>Outro</option></select></label>
      <label>Entrada parcelada?<select name="entradaParcelada"><option value="nao">Não</option><option value="sim">Sim</option></select></label>
      <label>Nº parcelas da entrada<input name="entradaParcelas" type="number" min="0" value="0"></label>
      <label>Nº parcelas do saldo<input name="parcelasSaldo" type="number" min="0" value="0"></label>
      <label>Lote de origem (se distrato)<input name="distratoLote" placeholder="Ex.: Águas do Vale Q3 L10"></label></div>
    <label>Observações / exceções combinadas<textarea name="obs"></textarea></label>
    <label><input type="checkbox" required style="width:auto"> Confirmo que os dados foram conferidos com o cliente e que ele autorizou o uso para esta compra (LGPD).</label>
    <button>Enviar para aprovação</button></form>`, (d) => {
    $('#fv', d).onsubmit = async (e) => {
      e.preventDefault();
      const f = dados(e.target);
      if (!cpfValido(f.cpf)) return toast('CPF inválido', true);
      const entrada = num(f.entrada);
      const vv = num(f.valorVendido);
      if (f.plano !== 'avista' && entrada < (vv * c.entradaMinPct) / 100 && !f.obs.trim()) {
        return toast(`Entrada abaixo de ${c.entradaMinPct}%: explique a exceção nas observações`, true);
      }
      await addDoc(collection(db, 'vendas'), {
        ...base(), ...f, loteId: l.id, quadra: l.quadra, lote: l.lote, valorTabela: num(l.preco),
        desconto: num(f.desconto), valorVendido: vv, entrada, cpf: f.cpf.replace(/\D/g, ''), status: 'em_analise'
      }).then(() => { toast('Ficha enviada para aprovação!'); fecharModal(); }).catch(falha);
    };
  });
}

VIEWS.vendas = async (v) => {
  const vs = await lista('vendas');
  const meus = S.lotes.filter((l) => l.status === 'reservado' && (l.reservaPor === S.user.uid || isAdmin()));
  v.innerHTML = `<div class="card"><h2>Nova ficha de venda</h2>
    ${meus.length ? `<div class="linha"><select id="lv" style="width:auto">${meus.map((l) => `<option value="${l.id}">Q${esc(l.quadra)} L${esc(l.lote)} — ${esc(l.reservaNome)}</option>`).join('')}</select>
    <button id="nv">Preencher ficha</button></div>` : '<p class="mut">Reserve um lote primeiro (aba Disponibilidade).</p>'}</div>
  <div class="card"><h2>Fichas enviadas</h2><div class="tab-wrap"><table>
    <tr><th>Data</th><th>Lote</th><th>Cliente</th>${isAdmin() ? '<th>Corretor</th>' : ''}<th>Valor</th><th>Plano</th><th>Status</th></tr>
    ${vs.map((x) => `<tr><td>${esc(x.dataVenda)}</td><td>Q${esc(x.quadra)} L${esc(x.lote)}</td><td>${esc(x.clienteNome)}</td>
      ${isAdmin() ? `<td>${esc(x.corretorNome)}</td>` : ''}<td>${fmtBRL(x.valorVendido)}</td><td>${rotulo(x.plano)}</td>
      <td>${rotulo(x.status)}${x.resposta ? `<div class="mut">${esc(x.resposta)}</div>` : ''}</td></tr>`).join('') || '<tr><td colspan="7">Nenhuma ficha.</td></tr>'}
  </table></div></div>`;
  if ($('#nv')) $('#nv').onclick = () => formVenda(S.lotes.find((l) => l.id === $('#lv').value));
};

// ---------- leads ----------
VIEWS.leads = async (v) => {
  const ls = await lista('leads');
  const filtro = S.filtroLead || 'ativos';
  const vis = ls.filter((l) => filtro === 'todos' || (filtro === 'convertido' ? l.status === 'convertido'
    : filtro === 'novo' ? l.status === 'novo' : !['convertido', 'perdido'].includes(l.status)));
  v.innerHTML = `<div class="card"><div class="linha" style="justify-content:space-between"><h2>Leads</h2>
    <select id="flt" style="width:auto">${[['ativos', 'Em andamento'], ['novo', 'Novos'], ['convertido', 'Convertidos'], ['todos', 'Todos']]
      .map(([k, n]) => `<option value="${k}" ${k === filtro ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    <p class="mut">Novos: ${ls.filter((l) => l.status === 'novo').length} · Convertidos: ${ls.filter((l) => l.status === 'convertido').length} · Total: ${ls.length}</p>
    <div class="tab-wrap"><table><tr><th>Recebido</th><th>Cliente</th><th>Interesse</th>${isAdmin() ? '<th>Corretor</th>' : ''}<th>Status</th><th>Notas</th></tr>
    ${vis.map((l) => `<tr><td>${dtFmt(l.criadoEm)}</td>
      <td>${esc(l.nome)}<div><a href="${wa(l.telefone)}" target="_blank" rel="noopener">WhatsApp ${esc(l.telefone)}</a></div><div class="mut">${esc(l.origem)}</div></td>
      <td>${esc(l.interesse)}<div class="mut">${esc(l.obs)}</div></td>${isAdmin() ? `<td>${esc(l.corretorNome || '—')}</td>` : ''}
      <td><select data-st="${l.id}">${STATUS_LEAD.map((s) => `<option value="${s}" ${s === l.status ? 'selected' : ''}>${rotulo(s)}</option>`).join('')}</select></td>
      <td><textarea data-nt="${l.id}" style="min-height:40px">${esc(l.notas)}</textarea></td></tr>`).join('') || '<tr><td colspan="6">Nenhum lead.</td></tr>'}
    </table></div></div>`;
  $('#flt').onchange = (e) => { S.filtroLead = e.target.value; render(); };
  const salvar = (id, campo, valor) => updateDoc(doc(db, 'leads', id), { [campo]: valor, atualizadoEm: serverTimestamp() })
    .then(() => toast('Lead atualizado')).catch(falha);
  v.querySelectorAll('[data-st]').forEach((s) => (s.onchange = () => salvar(s.dataset.st, 'status', s.value)));
  v.querySelectorAll('[data-nt]').forEach((t) => (t.onchange = () => salvar(t.dataset.nt, 'notas', t.value)));
};

// ---------- agenda ----------
VIEWS.agenda = async (v) => {
  const ev = (await lista('agenda')).sort((a, b) => `${a.data}${a.hora}`.localeCompare(`${b.data}${b.hora}`));
  v.innerHTML = `<div class="card"><h2>Novo compromisso</h2><form id="fa"><div class="grid">
    <label>Data<input name="data" type="date" required value="${hoje()}"></label><label>Hora<input name="hora" type="time" required></label>
    <label>Tipo<select name="tipo"><option>Visita ao condomínio</option><option>Ligação</option><option>Reunião</option><option>Assinatura</option></select></label>
    <label>Cliente<input name="cliente" required></label></div><label>Observação<input name="obs"></label><button>Adicionar</button></form></div>
  <div class="card"><h2>Próximos compromissos</h2><table>
    ${ev.filter((e) => e.data >= hoje()).map((e) => `<tr><td>${esc(e.data.split('-').reverse().join('/'))} ${esc(e.hora)}</td><td><b>${esc(e.tipo)}</b> — ${esc(e.cliente)}
      <div class="mut">${esc(e.obs)}${isAdmin() ? ` · ${esc(e.corretorNome)}` : ''}</div></td><td><button class="sec" data-del="${e.id}">Excluir</button></td></tr>`).join('') || '<tr><td>Nada agendado.</td></tr>'}
  </table></div>`;
  $('#fa').onsubmit = async (e) => {
    e.preventDefault();
    await addDoc(collection(db, 'agenda'), { ...base(), ...dados(e.target) }).then(() => { toast('Agendado'); render(); }).catch(falha);
  };
  v.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => deleteDoc(doc(db, 'agenda', b.dataset.del)).then(render).catch(falha)));
};

// ---------- pré-cadastros ----------
VIEWS.precad = async (v) => {
  const ps = await lista('precadastros');
  v.innerHTML = `<div class="card"><h2>Novo pré-cadastro de cliente</h2><form id="fp"><div class="grid">
    <label>Nome completo<input name="nome" required></label><label>CPF<input name="cpf"></label>
    <label>WhatsApp<input name="whatsapp" required></label><label>E-mail<input name="email" type="email"></label>
    <label>Renda familiar aprox.<input name="renda"></label></div><label>Observação<textarea name="obs"></textarea></label>
    <label><input type="checkbox" required style="width:auto"> O cliente autorizou o uso destes dados (LGPD).</label><button>Salvar</button></form></div>
  <div class="card"><h2>Pré-cadastros</h2><div class="tab-wrap"><table><tr><th>Data</th><th>Cliente</th><th>Contato</th>${isAdmin() ? '<th>Corretor</th>' : ''}<th></th></tr>
    ${ps.map((p) => `<tr><td>${dtFmt(p.criadoEm)}</td><td>${esc(p.nome)}<div class="mut">${esc(p.obs)}</div></td>
      <td><a href="${wa(p.whatsapp)}" target="_blank" rel="noopener">${esc(p.whatsapp)}</a><div class="mut">${esc(p.email)}</div></td>
      ${isAdmin() ? `<td>${esc(p.corretorNome)}</td>` : ''}<td><button class="sec" data-del="${p.id}">Excluir</button></td></tr>`).join('') || '<tr><td colspan="5">Nenhum.</td></tr>'}
  </table></div></div>`;
  $('#fp').onsubmit = async (e) => {
    e.preventDefault();
    const f = dados(e.target);
    if (f.cpf && !cpfValido(f.cpf)) return toast('CPF inválido', true);
    await addDoc(collection(db, 'precadastros'), { ...base(), ...f }).then(() => { toast('Salvo'); render(); }).catch(falha);
  };
  v.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => confirm('Excluir?') && deleteDoc(doc(db, 'precadastros', b.dataset.del)).then(render).catch(falha)));
};

// ---------- comissões ----------
VIEWS.comissoes = async (v) => {
  const c = cfg();
  const vs = (await lista('vendas')).filter((x) => x.status === 'aprovada');
  const porCorretor = {};
  vs.forEach((x) => (porCorretor[x.corretorUid] ||= { nome: x.corretorNome, vendas: [] }).vendas.push(x));
  if (!isAdmin()) porCorretor[S.user.uid] ||= { nome: meuNome(), vendas: [] };
  const linhas = Object.values(porCorretor).map((p) => ({ ...p, r: calcComissao(p.vendas, c) }));
  const eu = linhas.find((p) => !isAdmin()) || null;
  const proxima = c.faixasComissao.find((f) => eu && f.min > eu.r.qtd);
  v.innerHTML = `<div class="card"><h2>Comissões do mês · ${esc(c.nome)}</h2>
    <p class="mut">Faixas (validade mensal, a partir do dia 1): ${c.faixasComissao.map((f) => `${f.min}+ lotes = ${f.pct}%`).join(' · ')}</p>
    ${eu ? `<div class="grid">
      <div class="card"><div class="mut">Lotes aprovados no mês</div><div class="kpi">${eu.r.qtd}</div></div>
      <div class="card"><div class="mut">Faixa atual</div><div class="kpi">${eu.r.pct}%</div>${proxima ? `<div class="mut">Faltam ${proxima.min - eu.r.qtd} para ${proxima.pct}%</div>` : ''}</div>
      <div class="card"><div class="mut">Comissão estimada</div><div class="kpi">${fmtBRL(eu.r.comissao)}</div><div class="mut">sobre ${fmtBRL(eu.r.total)}</div></div>
      ${c.superMetaLotes ? `<div class="card"><div class="mut">Super meta (${c.superMetaLotes} lotes até dia ${c.superMetaDias})</div><div class="kpi">${eu.r.superMeta}/${c.superMetaLotes}</div></div>` : ''}
    </div>` : `<div class="tab-wrap"><table><tr><th>Corretor</th><th>Lotes</th><th>Faixa</th><th>VGV</th><th>Comissão</th><th>Super meta</th></tr>
      ${linhas.map((p) => `<tr><td>${esc(p.nome)}</td><td>${p.r.qtd}</td><td>${p.r.pct}%</td><td>${fmtBRL(p.r.total)}</td><td>${fmtBRL(p.r.comissao)}</td><td>${p.r.superMeta}/${c.superMetaLotes}</td></tr>`).join('') || '<tr><td colspan="6">Sem vendas aprovadas.</td></tr>'}
    </table></div>`}
    <p class="mut">Valores estimados; o fechamento oficial é feito pela incorporadora.</p></div>`;
};

// ---------- admin ----------
VIEWS.admin = async (v) => {
  const [us, vendas, sols, rod] = await Promise.all([
    getDocs(collection(db, 'users')),
    S.empId ? getDocs(query(collection(db, 'vendas'), where('status', '==', 'em_analise'))) : { docs: [] },
    S.empId ? getDocs(query(collection(db, 'solicitacoes'), where('status', '==', 'pendente'))) : { docs: [] },
    S.empId ? getDoc(doc(db, 'config', `rodizio_${S.empId}`)) : null
  ]);
  const users = us.docs.map((d) => ({ id: d.id, ...d.data() }));
  const corretores = users.filter((u) => u.role !== 'pendente' && u.ativo);
  const fila = rod?.exists() ? rod.data().corretores || [] : [];
  const vs = vendas.docs.map((d) => ({ id: d.id, ...d.data() })).filter((x) => x.emp === S.empId);
  const ss = sols.docs.map((d) => ({ id: d.id, ...d.data() })).filter((x) => x.emp === S.empId);
  const c = cfg();
  v.innerHTML = `
  ${!Object.keys(S.emps).length ? '<div class="card"><h2>Primeiro acesso</h2><button id="seed">Criar empreendimentos padrão (Paraíso Prime e Águas do Vale)</button></div>' : ''}
  <div class="card"><h2>Aprovações pendentes (${vs.length + ss.length})</h2>
    ${vs.map((x) => `<div class="card"><b>Venda</b> Q${esc(x.quadra)} L${esc(x.lote)} — ${esc(x.clienteNome)} (CPF ${esc(x.cpf)}) · ${esc(x.corretorNome)}
      <div class="mut">${esc(x.dataVenda)} · ${fmtBRL(x.valorVendido)} (tabela ${fmtBRL(x.valorTabela)}) · ${rotulo(x.plano)} · entrada ${fmtBRL(x.entrada)} via ${esc(x.origemEntrada)}
      ${x.entradaParcelada === 'sim' ? ` em ${esc(x.entradaParcelas)}x` : ''} · saldo ${esc(x.parcelasSaldo)}x ${x.distratoLote ? `· distrato: ${esc(x.distratoLote)}` : ''}</div>
      <div class="mut">${esc(x.obs)}</div>
      <div class="linha"><button data-va="${x.id}">Aprovar e marcar vendido</button><button class="perigo" data-vr="${x.id}">Recusar</button></div></div>`).join('')}
    ${ss.map((x) => `<div class="card"><b>Desconto</b> Q${esc(x.quadra)} L${esc(x.lote)} — ${x.tipoDesconto === 'pct' ? `${x.desconto}%` : fmtBRL(x.desconto)} sobre ${fmtBRL(x.preco)} · ${esc(x.corretorNome)}
      <div class="mut">${esc(x.cliente)} — ${esc(x.motivo)}</div>
      <div class="linha"><button data-sa="${x.id}">Aprovar</button><button class="perigo" data-sr="${x.id}">Recusar</button></div></div>`).join('') || (vs.length ? '' : '<p class="mut">Nada pendente.</p>')}
  </div>
  <div class="card"><h2>Distribuir lead (rodízio)</h2><form id="fl"><div class="grid">
    <label>Nome<input name="nome" required></label><label>WhatsApp<input name="telefone" required></label>
    <label>Origem<input name="origem" value="TRÁFEGO PAGO"></label><label>Interesse<input name="interesse"></label></div>
    <label>Observação<input name="obs"></label>
    <label>Corretor<select name="corretor"><option value="">Próximo do rodízio</option>${corretores.map((u) => `<option value="${u.id}">${esc(u.nome || u.email)}</option>`).join('')}</select></label>
    <button>Criar e distribuir</button></form>
    <h3>Corretores no rodízio de ${esc(c.nome)}</h3>
    ${corretores.map((u) => `<label><input type="checkbox" style="width:auto" data-rod="${u.id}" ${fila.includes(u.id) ? 'checked' : ''}> ${esc(u.nome || u.email)}</label>`).join('') || '<p class="mut">Nenhum corretor ativo.</p>'}
  </div>
  <div class="card"><h2>Corretores</h2><div class="tab-wrap"><table><tr><th>Nome</th><th>Contato</th><th>CRECI</th><th>Parceria</th><th>Situação</th><th></th></tr>
    ${users.map((u) => `<tr><td>${esc(u.nome)}</td><td>${esc(u.email)}<div class="mut">${esc(u.telefone)}</div></td><td>${esc(u.creci)}</td>
      <td>${(u.parcerias || []).map((p) => esc(nomeParceria(p))).join('<br>') || '<span class="mut">—</span>'}</td>
      <td>${u.role === 'pendente' ? '<span class="tag reservado">pendente</span>' : u.ativo ? `<span class="tag disponivel">${esc(u.role)}</span>` : '<span class="tag vendido">inativo</span>'}</td>
      <td>${u.id === S.user.uid ? '' : u.ativo ? `<button class="perigo" data-off="${u.id}">Desativar</button>` : `<button data-on="${u.id}">Aprovar</button>`}</td></tr>`).join('')}
  </table></div></div>
  ${S.empId ? `<div class="card"><h2>Importar / atualizar lotes</h2>
    <p class="mut">Uma linha por lote: <code>quadra;lote;area;preco;status</code> (status: disponivel, reservado ou vendido). Pode colar direto do Google Sheets (colunas separadas por tab).</p>
    <textarea id="csv" placeholder="A;1;360;89900;disponivel"></textarea><button id="imp">Importar</button></div>
  <div class="card"><h2>Regras do empreendimento</h2><form id="fc"><div class="grid">
    <label>Nome<input name="nome" value="${esc(c.nome)}"></label>
    <label>Visível aos corretores<select name="ativo"><option value="true" ${c.ativo ? 'selected' : ''}>Sim</option><option value="false" ${c.ativo ? '' : 'selected'}>Não</option></select></label>
    <label>Entrada mínima %<input name="entradaMinPct" value="${c.entradaMinPct}"></label>
    <label>Máx. parcelas sem juros<input name="parcelasSemJurosMax" value="${c.parcelasSemJurosMax}"></label>
    <label>Meses do financiamento<input name="financiamentoMeses" value="${c.financiamentoMeses}"></label>
    <label>Juros a.m. financiamento %<input name="taxaMensal" value="${c.taxaMensal}"></label>
    <label>Validade da reserva (h)<input name="reservaHoras" value="${c.reservaHoras}"></label>
    <label>Super meta (lotes)<input name="superMetaLotes" value="${c.superMetaLotes}"></label>
    <label>Super meta (dias)<input name="superMetaDias" value="${c.superMetaDias}"></label></div>
    <label>Faixas de comissão (min:%, separadas por vírgula)<input name="faixas" value="${c.faixasComissao.map((f) => `${f.min}:${f.pct}`).join(', ')}"></label>
    <label>Modelo de proposta (use {quadra} {lote} {area} {preco} {corretor} {empreendimento})<textarea name="modeloProposta">${esc(c.modeloProposta)}</textarea></label>
    <button>Salvar regras</button></form></div>` : ''}`;

  const on = (sel, fn) => v.querySelectorAll(sel).forEach((el) => (el.onclick = () => fn(el).catch(falha)));
  if ($('#seed')) $('#seed').onclick = async () => {
    const b = writeBatch(db);
    Object.entries(EMP_PADRAO).forEach(([id, e]) => b.set(doc(db, 'empreendimentos', id), e));
    await b.commit().catch(falha);
    await carregarEmps(); shell();
  };
  on('[data-on]', (b) => updateDoc(doc(db, 'users', b.dataset.on), { role: 'corretor', ativo: true }).then(render));
  on('[data-off]', (b) => confirm('Desativar este acesso?') ? updateDoc(doc(db, 'users', b.dataset.off), { ativo: false }).then(render) : Promise.resolve());
  on('[data-va]', async (b) => {
    const x = vs.find((y) => y.id === b.dataset.va);
    const bt = writeBatch(db);
    bt.update(doc(db, 'vendas', x.id), { status: 'aprovada', aprovadoEm: serverTimestamp(), aprovadoPor: S.user.uid });
    bt.update(doc(db, 'lotes', x.loteId), { status: 'vendido', reservaAte: null });
    await bt.commit(); toast('Venda aprovada'); render();
  });
  const recusar = (col, id) => {
    const resposta = prompt('Motivo da recusa (o corretor verá):') ?? '';
    return updateDoc(doc(db, col, id), { status: 'recusada', resposta }).then(() => { toast('Recusada'); render(); });
  };
  on('[data-vr]', (b) => recusar('vendas', b.dataset.vr));
  on('[data-sr]', (b) => recusar('solicitacoes', b.dataset.sr));
  on('[data-sa]', (b) => updateDoc(doc(db, 'solicitacoes', b.dataset.sa), { status: 'aprovada', resposta: 'Aprovado' }).then(() => { toast('Desconto aprovado'); render(); }));
  v.querySelectorAll('[data-rod]').forEach((cb) => (cb.onchange = () => {
    const nova = [...v.querySelectorAll('[data-rod]:checked')].map((x) => x.dataset.rod);
    setDoc(doc(db, 'config', `rodizio_${S.empId}`), { corretores: nova }, { merge: true }).then(() => toast('Rodízio atualizado')).catch(falha);
  }));
  if ($('#fl')) $('#fl').onsubmit = async (e) => {
    e.preventDefault();
    const f = dados(e.target);
    try {
      const nomeDe = (id) => { const u = users.find((x) => x.id === id); return u ? u.nome || u.email : ''; };
      let corretorUid = f.corretor;
      if (!corretorUid) {
        corretorUid = await runTransaction(db, async (t) => {
          const ref = doc(db, 'config', `rodizio_${S.empId}`);
          const r = await t.get(ref);
          const lista2 = (r.data()?.corretores || []).filter((id) => corretores.some((u) => u.id === id));
          if (!lista2.length) throw new Error('Marque ao menos um corretor no rodízio');
          const i = ((r.data()?.indice ?? -1) + 1) % lista2.length;
          t.set(ref, { indice: i }, { merge: true });
          return lista2[i];
        });
      }
      await addDoc(collection(db, 'leads'), {
        emp: S.empId, nome: f.nome, telefone: f.telefone.replace(/\D/g, ''), origem: f.origem, interesse: f.interesse, obs: f.obs,
        status: 'novo', notas: '', corretorUid, corretorNome: nomeDe(corretorUid), criadoEm: serverTimestamp()
      });
      toast(`Lead enviado para ${nomeDe(corretorUid)}`);
      e.target.reset();
    } catch (err) { falha(err); }
  };
  if ($('#imp')) $('#imp').onclick = async () => {
    const linhas = $('#csv').value.split('\n').map((l) => l.split(/[;\t]/).map((x) => x.trim())).filter((l) => l[0] && l[1]);
    const validos = ['disponivel', 'reservado', 'vendido'];
    try {
      for (let i = 0; i < linhas.length; i += 400) {
        const b = writeBatch(db);
        linhas.slice(i, i + 400).forEach(([quadra, lote, area, preco, status]) => {
          const st = validos.includes(String(status).toLowerCase()) ? String(status).toLowerCase() : 'disponivel';
          b.set(doc(db, 'lotes', idLote(S.empId, quadra, lote)), {
            emp: S.empId, quadra: quadra.toUpperCase(), lote: lote.toUpperCase(), area: num(area), preco: num(preco), status: st
          }, { merge: true });
        });
        await b.commit();
      }
      toast(`${linhas.length} lote(s) importado(s)`);
      $('#csv').value = '';
    } catch (err) { falha(err); }
  };
  if ($('#fc')) $('#fc').onsubmit = async (e) => {
    e.preventDefault();
    const f = dados(e.target);
    const faixas = f.faixas.split(',').map((p) => p.split(':').map(num)).filter(([m, p]) => m > 0 && p > 0).map(([min, pct]) => ({ min, pct }));
    const novo = {
      nome: f.nome, ativo: f.ativo === 'true', modeloProposta: f.modeloProposta, faixasComissao: faixas,
      ...Object.fromEntries(['entradaMinPct', 'parcelasSemJurosMax', 'financiamentoMeses', 'taxaMensal', 'reservaHoras', 'superMetaLotes', 'superMetaDias'].map((k) => [k, num(f[k])]))
    };
    await setDoc(doc(db, 'empreendimentos', S.empId), novo, { merge: true }).catch(falha);
    S.emps[S.empId] = { ...S.emps[S.empId], ...novo };
    toast('Regras salvas');
  };
};
