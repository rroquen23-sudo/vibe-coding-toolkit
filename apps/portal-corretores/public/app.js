import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, sendPasswordResetEmail, signOut, updateProfile
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, doc, getDoc, setDoc, addDoc, updateDoc, collection, query, where,
  getDocs, onSnapshot, writeBatch, runTransaction, serverTimestamp, Timestamp, orderBy, limit
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { initializeAppCheck, ReCaptchaV3Provider } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-check.js';
import { firebaseConfig } from './firebase-config.js';
import { areaDescritiva, temMedidas, NOTA_MEDIDAS } from './medidas.js';
import { EMP_PADRAO, fmtBRL, num, calcComissao, cpfValido, preencherModelo, idLote } from './regras.js';
import { esc, lotesVisiveis, cardLote, situacaoLote, rodapeReajuste, lerTabelaVendas } from './lotes-view.js';
import { svgMapa, pngMapa, planejarTabelaPP } from './mapa-pp.js';
import { planosDoLote, descontoLiberado, calcularSimulacao, degrausDoPlano, entradaMinima } from './simulador.js';
import { EMP_ALUGUEIS, TIPOS_IMOVEL, STATUS_IMOVEL, PUBLICACAO, podeArquivarImovel, validarImovel, filtrarImoveis, faltaParaPublicar, vitrineDoImovel, precoAluguel } from './alugueis.js';
import { ORIGENS, origemAtual, qualificado, diasSemContato, lerPlanilhaCRM, painelTrafego, configCRM, statusEfetivo, emAndamento, perdidoPorPrazo, rotuloStatus, slug, lerFunil, etapasEmUso } from './crm.js';
const LOGOS = {
  'paraiso-prime': ['img/logo-paraiso-prime.webp', 'Condomínio Paraíso Prime', 480, 291],
  'aguas-do-vale': ['img/logo-aguas-do-vale.jpg', 'Condomínio Águas do Vale', 560, 276]
};

const app = initializeApp(firebaseConfig);
// App Check (reCAPTCHA v3): só ativa quando `appCheckSiteKey` estiver preenchida em firebase-config.js.
// Sem a chave o portal funciona como antes; o enforcement é ligado depois, no Console (veja o README).
if (firebaseConfig.appCheckSiteKey) {
  initializeAppCheck(app, { provider: new ReCaptchaV3Provider(firebaseConfig.appCheckSiteKey), isTokenAutoRefreshEnabled: true });
}
const auth = getAuth(app);
const db = getFirestore(app);

// ---------- utilitários de tela ----------
const $ = (s, el = document) => el.querySelector(s);
const dados = (form) => Object.fromEntries(new FormData(form));
const hoje = () => new Date().toISOString().slice(0, 10);
const dt = (t) => (t?.toDate ? t.toDate() : t ? new Date(t) : null);
const dtFmt = (t) => (dt(t) ? dt(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '-');
const wa = (tel) => `https://wa.me/${String(tel || '').replace(/\D/g, '')}`;
const STATUS_LOTE = { disponivel: 'Disponível', reservado: 'Reservado', vendido: 'Vendido' };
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
const norm = (t) => String(t ?? '').trim().toLowerCase();
// Confirmação padrão de ações destrutivas (substitui confirm/prompt nativos). Devolve os campos preenchidos, ou null se cancelou.
// motivo: 'obrigatorio' | 'opcional' | null. digitar: texto que a pessoa precisa digitar. protocolo: pede o nº do pedido do titular.
function confirmar({ titulo, texto = '', botao = 'Confirmar', motivo = null, digitar = null, protocolo = false, perigo = true }) {
  return new Promise((resolve) => {
    const d = $('#modal');
    if (d.open) d.close();
    let resultado = null;
    abrirModal(`<h2>${esc(titulo)}</h2>${texto ? `<p>${esc(texto)}</p>` : ''}
      <form id="fconf">
      ${motivo ? `<label>Motivo${motivo === 'obrigatorio' ? '' : ' (opcional)'}<input name="motivo" ${motivo === 'obrigatorio' ? 'required' : ''} autocomplete="off"></label>` : ''}
      ${protocolo ? '<label>Protocolo do pedido do titular<input name="protocolo" required autocomplete="off"></label>' : ''}
      ${digitar ? `<label>Para confirmar, digite: <b>${esc(digitar)}</b><input name="digitado" required autocomplete="off"></label>` : ''}
      <p id="conf-erro" role="alert" style="color:var(--erro);margin:6px 0"></p>
      <div class="linha"><button class="${perigo ? 'perigo' : ''}">${esc(botao)}</button></div></form>`, (dlg) => {
      const aoFechar = () => { if (dlg.open) return; dlg.removeEventListener('close', aoFechar); resolve(resultado); };
      dlg.addEventListener('close', aoFechar);
      $('#fconf', dlg).onsubmit = (e) => {
        e.preventDefault();
        const f = dados(e.target);
        if (digitar && norm(f.digitado) !== norm(digitar)) { $('#conf-erro', dlg).textContent = 'O texto digitado não confere.'; return; }
        resultado = f;
        dlg.close();
      };
    });
  });
}
// Registro de auditoria (só inserção; leitura só admin). Nunca coloque dado pessoal do cliente em `antes`.
function auditar(b, { acao, colecao, docId, antes = {}, motivo = '', protocolo = '' }) {
  b.set(doc(collection(db, 'auditoria')), {
    acao, colecao, docId, uid: S.user.uid, nome: S.perfil?.nome || '', em: serverTimestamp(), antes, motivo: motivo || '',
    ...(protocolo ? { protocolo } : {})
  });
}
async function copiar(txt) {
  try { await navigator.clipboard.writeText(txt); toast('Copiado!'); } catch { toast('Não foi possível copiar', true); }
}

// ---------- estado ----------
const S = { user: null, perfil: null, emps: {}, empId: null, lotes: [], unsub: null, tab: 'lotes' };
const isAdmin = () => S.perfil?.role === 'admin';
// Equipe interna (time comercial/backoffice): usa o CRM; corretores parceiros não veem o CRM.
const isEquipe = () => ['equipe', 'admin'].includes(S.perfil?.role);
const podeAlugueis = () => isEquipe() || (S.perfil?.parcerias || []).includes('alugueis-imoveis');
const PAPEIS = [['corretor', 'Corretor parceiro'], ['equipe', 'Equipe interna'], ['admin', 'Administrador']];
const cfg = () => ({ ...(EMP_PADRAO[S.empId] || EMP_PADRAO['paraiso-prime']), ...(S.emps[S.empId] || {}) });
const precoTxt = (p) => (num(p) > 0 ? fmtBRL(p) : 'Preço a confirmar');
const INTENCOES = ['Moradia', 'Investimento', 'Lazer', 'Outros'];
const meuNome = () => S.perfil?.nome || S.user?.email;

// ---------- autenticação ----------
const PARCERIAS = [
  ['aguas-do-vale', 'Condomínio Águas do Vale'],
  ['paraiso-prime', 'Condomínio Paraíso Prime'],
  ['alugueis-imoveis', 'Aluguéis / Imóveis']
];
const nomeParceria = (id) => PARCERIAS.find(([k]) => k === id)?.[1] || id;
const caixasParceria = (sel = []) => `<fieldset><legend>Quero ser parceiro de (marque um ou mais)</legend>
  ${PARCERIAS.map(([k, n]) => `<label><input type="checkbox" style="width:auto" name="parceria" value="${k}" ${sel.includes(k) ? 'checked' : ''}> ${n}</label>`).join('')}
</fieldset>`;
const parceriasMarcadas = (form) => [...form.querySelectorAll('[name=parceria]:checked')].map((c) => c.value);
let parceriasCadastro = [];

// Telas de entrada: identidade do site institucional (azul rio + amarelo sol), nunca a cor do condomínio.
function telaEntrada(html) {
  document.body.className = 'tela-login';
  $('#app').innerHTML = `<div class="cartao-login">
    <img class="logo" src="img/logo-aguas-do-vale.jpg" alt="Águas do Vale Empreendimentos" width="560" height="276">${html}</div>`;
}

function telaLogin() {
  telaEntrada(`
    <h2>Portal de Corretores</h2>
    <p class="sub">Acesse a tabela de vendas, reservas e simulações.</p>
    <button id="g" class="btn-google">Continuar com Google</button>
    <p class="ou">ou</p>
    <form id="f">
      <label>E-mail<input name="email" type="email" required autocomplete="email"></label>
      <label>Senha<input name="senha" type="password" required minlength="8" autocomplete="current-password"></label>
      <div id="lnovo" hidden>
        <label>Nome completo<input name="nome"></label>
        ${caixasParceria()}
      </div>
      <button class="btn-cta" id="ent">Entrar</button>
    </form>
    <p class="links">
      <a href="#" id="tg">Criar conta</a><a href="#" id="rs">Esqueci a senha</a>
    </p>`);
  let criando = false;
  $('#g').onclick = () => signInWithPopup(auth, new GoogleAuthProvider()).catch(falha);
  $('#tg').onclick = (e) => {
    e.preventDefault();
    criando = !criando;
    $('#lnovo').hidden = !criando;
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
        parceriasCadastro = parceriasMarcadas(e.target);
        if (!parceriasCadastro.length) return toast('Selecione ao menos um empreendimento.', true);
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
      role: 'pendente', ativo: false,
      ...(parceriasCadastro.length ? { parcerias: parceriasCadastro } : {}), criadoEm: serverTimestamp()
    });
    snap = await getDoc(ref);
  }
  return snap.data();
}

function telaPendente() {
  const sel = S.perfil.parcerias || [];
  telaEntrada(`
    <h2>Cadastro em análise</h2>
    <p class="sub">Complete seus dados. A incorporadora vai liberar seu acesso.</p>
    <form id="f">
      <label>Nome completo<input name="nome" required value="${esc(S.perfil.nome)}"></label>
      <label>WhatsApp (com DDD)<input name="telefone" required value="${esc(S.perfil.telefone)}"></label>
      <label>CRECI<input name="creci" required value="${esc(S.perfil.creci)}"></label>
      ${caixasParceria(sel)}
      <button class="btn-cta">Salvar</button>
      <p class="links"><button type="button" class="link" id="sair">Sair</button></p>
    </form>`);
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const parcerias = parceriasMarcadas(e.target);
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
    if (!(S.perfil.ativo && ['corretor', 'equipe', 'admin'].includes(S.perfil.role))) return telaPendente();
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
  ['leads', 'Leads (CRM)'], ['alugueis', 'Aluguéis'], ['agenda', 'Agenda'], ['precad', 'Pré-cadastros'], ['comissoes', 'Comissões']
];

function shell() {
  const base = TABS.filter(([k]) => (k !== 'leads' || isEquipe()) && (k !== 'alugueis' || podeAlugueis()));
  const tabs = isAdmin() ? [...base, ['admin', 'Admin']] : base;
  if (S.tab === 'leads' && !isEquipe()) S.tab = 'lotes';
  if (S.tab === 'alugueis' && !podeAlugueis()) S.tab = 'lotes';
  const opts = Object.entries(S.emps)
    .filter(([, e]) => e.ativo || isAdmin())
    .map(([id, e]) => `<option value="${id}" ${id === S.empId ? 'selected' : ''}>${esc(e.nome)}</option>`)
    .join('');
  // Tema interno segue o condomínio ativo: roxo no Paraíso Prime, azul no Águas do Vale.
  document.body.className = `interno ${S.empId === 'aguas-do-vale' ? 'emp-av' : 'emp-pp'}`;
  $('#app').innerHTML = `<div class="layout">
  <nav class="menu" aria-label="Menu principal">
    <p class="marca-emp">${LOGOS[S.empId] ? `<img src="${LOGOS[S.empId][0]}" alt="${LOGOS[S.empId][1]}" width="${LOGOS[S.empId][2]}" height="${LOGOS[S.empId][3]}">` : esc(cfg().nome)}</p>
    <label class="sel-emp">Empreendimento<select id="emp">${opts || '<option>Sem empreendimento</option>'}</select></label>
    <div class="itens">${tabs.map(([k, n]) => `<button type="button" data-tab="${k}">${n}</button>`).join('')}</div>
    <div class="quem"><span>${esc(meuNome())}</span><button type="button" id="sair">Sair</button></div>
  </nav>
  <main><p class="faixa-emp">${esc(cfg().nome)}</p><div id="view"></div></main></div>`;
  $('#sair').onclick = () => signOut(auth);
  $('#emp').onchange = (e) => { S.empId = e.target.value; localStorage.setItem('emp', S.empId); shell(); };
  document.querySelectorAll('.menu .itens button').forEach((b) => (b.onclick = () => { S.tab = b.dataset.tab; render(); }));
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
  document.querySelectorAll('.menu .itens button').forEach((b) => {
    b.classList.toggle('ativo', b.dataset.tab === S.tab);
    b.toggleAttribute('aria-current', b.dataset.tab === S.tab);
  });
  if (S.tab !== 'leads' && S.filtroCRM) { S.filtroCRM.semDono = false; S.filtroCRM.arquivados = false; } // o filtro não vaza para outras visitas ao CRM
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
  const c = cfg();
  const visiveis = lotesVisiveis(S.lotes, { emp: S.empId, admin: isAdmin() });
  const n = (st) => visiveis.filter((l) => l.status === st).length;
  const quadras = [...new Set(visiveis.map((l) => String(l.quadra)))];
  const situacoes = isAdmin() ? Object.keys(STATUS_LOTE) : ['disponivel', 'reservado'];
  S.visao ||= localStorage.getItem('visao') || 'cartoes';
  v.innerHTML = `
  <h1 class="tit-pag">Tabela de vendas</h1>
  <div class="grid kpis">
    <div class="card"><div class="mut">Disponíveis</div><div class="kpi" style="color:var(--ok)">${n('disponivel')}</div></div>
    <div class="card"><div class="mut">Reservados</div><div class="kpi" style="color:var(--alerta)">${n('reservado')}</div></div>
    ${isAdmin() ? `<div class="card"><div class="mut">Vendidos</div><div class="kpi" style="color:var(--erro)">${n('vendido')}</div></div>` : ''}
  </div>
  ${S.empId === 'paraiso-prime' ? `<div class="card">
    <div class="linha" style="justify-content:space-between"><h2>Mapa do condomínio · fases 1 e 2</h2>
      <button type="button" class="sec" id="baixar-mapa">Baixar mapa com disponíveis</button></div>
    <p class="mut legenda-mapa"><span class="lg disp"></span> Disponível <span class="lg indisp"></span> Indisponível <span class="lg meu"></span> Reservado para você · toque no lote para ver detalhes</p>
    <div class="mapa-wrap">${svgMapa(S.lotes.filter((l) => l.emp === S.empId), S.user.uid)}</div>
  </div>` : ''}
  <div class="card">
    <div class="linha filtros-topo">
      <label class="busca">Buscar<input id="quadra" type="search" placeholder="Quadra ou lote (ex.: A9)" value="${esc(S.busca || '')}"></label>
      <label>Situação<select id="fl"><option value="">Todas</option>
        ${situacoes.map((k) => `<option value="${k}" ${S.filtroLote === k ? 'selected' : ''}>${STATUS_LOTE[k]}</option>`).join('')}</select></label>
      <div class="seg" role="group" aria-label="Visualização">
        <button type="button" data-visao="cartoes" aria-pressed="${S.visao === 'cartoes'}">Cartões</button>
        <button type="button" data-visao="tabela" aria-pressed="${S.visao === 'tabela'}">Tabela</button>
      </div>
    </div>
    <div class="filtros" role="group" aria-label="Quadras">
      ${['', ...quadras].map((q) => `<button type="button" data-q="${esc(q)}" class="${(S.filtroQuadra || '') === q ? 'ativo' : ''}">${q ? `Quadra ${esc(q)}` : 'Todas'}</button>`).join('')}
    </div>
    <div id="lista"></div>
    <p class="nota-reajuste">${rodapeReajuste(c)}</p>
  </div>`;
  const desenhar = () => {
    const termo = (S.busca || '').trim().toUpperCase().replace(/\s+/g, '');
    const ls = visiveis.filter((l) => (!S.filtroLote || l.status === S.filtroLote)
      && (!S.filtroQuadra || String(l.quadra) === S.filtroQuadra)
      && (!termo || `${l.quadra}${l.lote}`.toUpperCase().includes(termo) || `${l.quadra}-${l.lote}`.toUpperCase().includes(termo)));
    $('#lista').innerHTML = !ls.length ? '<p class="mut">Nenhum lote encontrado.</p>'
      : S.visao === 'cartoes' ? `<div class="lotes">${ls.map((l) => cardLote(l, c, S.user.uid)).join('')}</div>`
        : `<div class="tab-wrap"><table><tr><th>Quadra</th><th>Lote</th><th>Área m²</th><th>Preço</th><th>Situação</th></tr>
      ${ls.map((l) => { const [cls, txt] = situacaoLote(l, S.user.uid); return `<tr data-id="${l.id}" style="cursor:pointer">
        <td>${esc(l.quadra)}</td><td>${esc(l.lote)}</td><td>${esc(areaDescritiva(l).replace(/ m²/, ''))}</td><td>${precoTxt(l.preco)}</td>
        <td><span class="sitl ${cls}">${txt}</span>${isAdmin() && l.reservaNome ? `<div class="mut">${esc(l.reservaNome)}</div>` : ''}</td></tr>`; }).join('')}
      </table></div>`;
    $('#lista').querySelectorAll('[data-id]').forEach((el) => (el.onclick = () => modalLote(S.lotes.find((l) => l.id === el.dataset.id))));
  };
  v.querySelectorAll('.mapa-pp [data-id]').forEach((el) => {
    const abrir = () => {
      const l = S.lotes.find((x) => x.id === el.dataset.id);
      if (l && (isAdmin() || l.status !== 'vendido')) modalLote(l); else toast('Lote indisponível');
    };
    el.onclick = abrir;
    el.onkeydown = (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), abrir());
  });
  if ($('#baixar-mapa')) $('#baixar-mapa').onclick = async () => {
    try {
      const blob = await pngMapa(S.lotes.filter((l) => l.emp === S.empId), `${c.nome} — unidades disponíveis`);
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `mapa-paraiso-prime-${hoje()}.jpg` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) { falha(e); }
  };
  $('#quadra').oninput = (e) => { S.busca = e.target.value; desenhar(); };
  $('#fl').onchange = (e) => { S.filtroLote = e.target.value; desenhar(); };
  v.querySelectorAll('[data-q]').forEach((b) => (b.onclick = () => { S.filtroQuadra = b.dataset.q; render(); }));
  v.querySelectorAll('[data-visao]').forEach((b) => (b.onclick = () => {
    S.visao = b.dataset.visao;
    try { localStorage.setItem('visao', S.visao); } catch { /* sem armazenamento: só não lembra */ }
    render();
  }));
  desenhar();
};

function modalLote(l) {
  const meu = l.status === 'reservado' && l.reservaPor === S.user.uid;
  abrirModal(`
    <h2>Quadra ${esc(l.quadra)} · Lote ${esc(l.lote)}</h2>
    <p><span class="sitl ${situacaoLote(l, S.user.uid)[0]}">${situacaoLote(l, S.user.uid)[1]}</span>
      ${meu || isAdmin() ? (l.status === 'reservado' ? ` até ${dtFmt(l.reservaAte)}${isAdmin() && l.reservaNome ? ` · ${esc(l.reservaNome)}` : ''}` : '') : ''}</p>
    <p>Área: <b>${esc(areaDescritiva(l))}</b> · Preço: <b>${precoTxt(l.preco)}</b></p>
    ${temMedidas(l) ? `<p class="mut">${esc(NOTA_MEDIDAS)}</p>` : ''}
    <div class="linha">
      ${l.status === 'disponivel' ? '<button data-a="reservar">Reservar</button>' : ''}
      ${meu || (isAdmin() && l.status === 'reservado') ? '<button class="perigo" data-a="cancelar">Cancelar reserva</button>' : ''}
      ${meu || (isAdmin() && l.status !== 'vendido') ? '<button data-a="venda">Enviar ficha de venda</button>' : ''}
      <button class="sec" data-a="simular">Simular</button>
      <button class="sec" data-a="proposta">Copiar proposta</button>
      ${l.status !== 'vendido' ? '<button class="sec" data-a="desconto">Solicitar desconto</button>' : ''}
      ${isAdmin() ? '<button class="sec" data-a="editar">Editar lote</button>' : ''}
    </div>`, (d) => {
    const acoes = {
      reservar: () => formReserva(l),
      cancelar: () => cancelarReservaDoLote(l),
      venda: () => formVenda(l),
      simular: () => { S.simLote = l.id; S.tab = 'simulador'; fecharModal(); render(); },
      proposta: () => copiar(preencherModelo(cfg().modeloProposta, {
        empreendimento: cfg().nome, quadra: l.quadra, lote: l.lote, area: l.area, preco: precoTxt(l.preco), corretor: meuNome()
      }) + (cfg().notaReajuste ? `\n${cfg().notaReajuste}` : '')),
      desconto: () => formDesconto(l),
      editar: () => formEditarLote(l)
    };
    d.querySelectorAll('[data-a]').forEach((b) => (b.onclick = acoes[b.dataset.a]));
  });
}

// ---------- reservas ----------
function formReserva(l) {
  abrirModal(`<h2>Reservar Q${esc(l.quadra)} L${esc(l.lote)}</h2>
    <form id="fr">
    <label>Nome do corretor<input name="corretorNome" required value="${esc(meuNome())}"></label>
    <label>WhatsApp do corretor (com DDD)<input name="corretorWhatsapp" required inputmode="tel" value="${esc(S.perfil.telefone)}"></label>
    <label>Nome do cliente<input name="cliente" required></label>
    <label>Intenção do cliente<select name="intencao" required><option value="">Selecione</option>
      ${INTENCOES.map((x) => `<option>${x}</option>`).join('')}</select></label>
    <p class="mut">Validade: ${cfg().reservaHoras} horas.</p><button>Confirmar reserva</button></form>`, (d) => {
    $('#fr', d).onsubmit = async (e) => {
      e.preventDefault();
      const f = dados(e.target);
      const ate = Timestamp.fromMillis(Date.now() + cfg().reservaHoras * 3600e3);
      const b = writeBatch(db);
      // O lote guarda só quem reservou (uid): os outros corretores veem "Reservado", sem nome nem cliente.
      b.update(doc(db, 'lotes', l.id), { status: 'reservado', reservaPor: S.user.uid, reservaAte: ate });
      b.set(doc(collection(db, 'reservas')), {
        ...base(), corretorNome: f.corretorNome, corretorWhatsapp: f.corretorWhatsapp.replace(/\D/g, ''), loteId: l.id, quadra: l.quadra,
        lote: l.lote, cliente: f.cliente, intencao: f.intencao, status: 'ativa', reservaAte: ate
      });
      await b.commit().then(() => { toast('Lote reservado!'); fecharModal(); }).catch(falha);
    };
  });
}

async function cancelarReserva(r, motivo = '') {
  const b = writeBatch(db);
  b.update(doc(db, 'reservas', r.id), { status: 'cancelada', canceladoEm: serverTimestamp() });
  auditar(b, { acao: 'cancelamento', colecao: 'reservas', docId: r.id, antes: { quadra: r.quadra, lote: r.lote, status: r.status }, motivo });
  const lote = await getDoc(doc(db, 'lotes', r.loteId));
  if (lote.exists() && lote.data().status === 'reservado' && (lote.data().reservaPor === r.corretorUid)) {
    b.update(doc(db, 'lotes', r.loteId), { status: 'disponivel', reservaPor: null, reservaNome: null, reservaAte: null });
  }
  await b.commit();
}

async function cancelarReservaDoLote(l) {
  const m = await confirmar({ titulo: `Cancelar a reserva de Q${l.quadra} L${l.lote}?`, texto: 'A reserva é cancelada e o lote volta para Disponível.', botao: 'Cancelar reserva', motivo: isAdmin() ? 'obrigatorio' : 'opcional' });
  if (!m) return;
  try {
    const snap = await getDocs(isAdmin()
      ? query(collection(db, 'reservas'), where('loteId', '==', l.id))
      : query(collection(db, 'reservas'), where('corretorUid', '==', S.user.uid)));
    const r = snap.docs.map((d) => ({ id: d.id, ...d.data() })).find((x) => x.loteId === l.id && x.status === 'ativa');
    if (r) await cancelarReserva(r, m.motivo);
    else {
      const b = writeBatch(db);
      b.update(doc(db, 'lotes', l.id), { status: 'disponivel', reservaPor: null, reservaNome: null, reservaAte: null });
      auditar(b, { acao: 'cancelamento', colecao: 'lotes', docId: l.id, antes: { quadra: l.quadra, lote: l.lote, status: l.status }, motivo: m.motivo });
      await b.commit();
    }
    toast('Reserva cancelada');
    fecharModal();
  } catch (e) { falha(e); }
}

VIEWS.reservas = async (v) => {
  const rs = await lista('reservas');
  const agora = Date.now();
  v.innerHTML = `<div class="card"><h2>Reservas</h2><div class="tab-wrap"><table>
    <tr><th>Lote</th><th>Cliente</th><th>Intenção</th>${isAdmin() ? '<th>Corretor</th>' : ''}<th>Validade</th><th>Status</th><th></th></tr>
    ${rs.map((r) => {
      const vencida = r.status === 'ativa' && dt(r.reservaAte) < agora;
      return `<tr><td>Q${esc(r.quadra)} L${esc(r.lote)}</td><td>${esc(r.cliente)}</td><td>${esc(r.intencao || '-')}</td>
      ${isAdmin() ? `<td>${esc(r.corretorNome)}<div class="mut">${esc(r.corretorWhatsapp)}</div></td>` : ''}<td>${dtFmt(r.reservaAte)}</td>
      <td>${rotulo(r.status)}${vencida ? ' <span class="tag vendido">vencida</span>' : ''}</td>
      <td>${r.status === 'ativa' ? `<button class="perigo" data-c="${r.id}">Cancelar</button>` : ''}</td></tr>`;
    }).join('') || '<tr><td colspan="6">Nenhuma reserva.</td></tr>'}</table></div>
    ${isAdmin() ? '<p><button class="sec" id="venc">Liberar todas as reservas vencidas</button></p>' : ''}</div>`;
  v.querySelectorAll('[data-c]').forEach((b) => (b.onclick = async () => {
    const r = rs.find((x) => x.id === b.dataset.c);
    const m = await confirmar({ titulo: `Cancelar a reserva de Q${r.quadra} L${r.lote}?`, texto: 'A reserva é cancelada e o lote volta para Disponível.', botao: 'Cancelar reserva', motivo: isAdmin() ? 'obrigatorio' : 'opcional' });
    if (!m) return;
    await cancelarReserva(r, m.motivo).then(() => { toast('Cancelada'); render(); }).catch(falha);
  }));
  if ($('#venc')) $('#venc').onclick = async () => {
    const venc = rs.filter((r) => r.status === 'ativa' && dt(r.reservaAte) < agora);
    if (!venc.length) return toast('Nenhuma reserva vencida.');
    const m = await confirmar({ titulo: `Liberar ${venc.length} reserva(s) vencida(s)?`, botao: 'Liberar reservas', perigo: false });
    if (!m) return;
    try { for (const r of venc) await cancelarReserva(r, 'Reserva vencida (liberação em lote)'); toast(`${venc.length} reserva(s) liberada(s)`); render(); } catch (e) { falha(e); }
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
// O corretor escolhe lote (mapa), plano (cartões) e degrau de entrada; o desconto vem da régua do Admin
// ou de uma condição especial aprovada. Nunca há campo livre de desconto.
const nomePlano = (id, c) => id === 'avista' ? 'À vista' : id === 'parcelado' ? `${c.parcelasSemJurosMax}x sem juros` : `${String(id).slice(1)}x`;
const pctTxt = (v) => `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;

function textoProposta(r, l, c) {
  const linhas = [`PROPOSTA — ${c.nome}`, `Quadra ${l.quadra} · Lote ${l.lote} · ${areaDescritiva(l)}`, `Valor de tabela: ${fmtBRL(r.preco)}`];
  if (r.desconto) linhas.push(`Condição: −${pctTxt(r.desconto)} → ${fmtBRL(r.valorFinal)}`);
  linhas.push(`Plano: ${nomePlano(r.plano, c)}`);
  if (r.plano === 'avista') linhas.push(`Pagamento único: ${fmtBRL(r.total)}`);
  else {
    linhas.push(`Entrada: ${fmtBRL(r.entrada)} (${pctTxt(r.entradaPct)})`);
    linhas.push(`${r.parcelas}x de ${fmtBRL(r.parcelaSem)}${r.plano.startsWith('f') ? ' (sem anuais)' : ''}`);
    if (r.parcelaCom) linhas.push(`ou ${r.parcelas}x de ${fmtBRL(r.parcelaCom)} + ${r.nAnuais} anuais de ${fmtBRL(r.anual)}`);
  }
  const validade = new Date(Date.now() + num(c.validadePropostaDias || 3) * 864e5).toLocaleDateString('pt-BR');
  linhas.push(`Corretor: ${meuNome()}`, `Válida até ${validade}. Sujeita à aprovação da incorporadora.`);
  if (temMedidas(l)) linhas.push(NOTA_MEDIDAS);
  if (c.notaReajuste) linhas.push(c.notaReajuste);
  return { texto: linhas.join('\n'), validade };
}

async function imagemProposta(r, l, c) {
  const W = 1080, H = 1350, k = 1;
  const cv = Object.assign(document.createElement('canvas'), { width: W * k, height: H * k });
  const g = cv.getContext('2d');
  const cor = getComputedStyle(document.body).getPropertyValue('--emp-cor-esc').trim() || '#3b2a5a';
  const fonte = (peso, px) => `${peso} ${px}px 'Segoe UI', Arial, sans-serif`;
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  g.fillStyle = cor; g.fillRect(0, 0, W, 230);
  if (LOGOS[S.empId]) {
    try {
      const img = new Image(); img.src = LOGOS[S.empId][0]; await img.decode();
      g.fillStyle = '#fff'; g.beginPath(); g.roundRect(60, 40, 320, 150, 18); g.fill();
      const h = 130, w = Math.min(300, (img.width / img.height) * h); g.drawImage(img, 60 + (320 - w) / 2, 50, w, h);
    } catch { /* sem logo: segue só com texto */ }
  }
  g.fillStyle = '#fff'; g.font = fonte(800, 56); g.textAlign = 'right'; g.fillText('Proposta', W - 60, 110);
  g.font = fonte(600, 30); g.fillText(c.nome, W - 60, 160); g.textAlign = 'left';
  let y = 320;
  g.fillStyle = '#181818'; g.font = fonte(800, 52); g.fillText(`Quadra ${l.quadra} · Lote ${l.lote}`, 60, y);
  g.fillStyle = '#585858'; g.font = fonte(400, 32); g.fillText(`${areaDescritiva(l)} · valor de tabela ${fmtBRL(r.preco)}`, 60, y += 56);
  if (temMedidas(l)) { g.font = fonte(400, 21); g.fillText(NOTA_MEDIDAS, 60, y + 32); }
  if (r.desconto) { g.fillStyle = '#1f7a4d'; g.font = fonte(700, 34); g.fillText(`Condição especial: −${pctTxt(r.desconto)} → ${fmtBRL(r.valorFinal)}`, 60, y += 64); }
  g.fillStyle = cor; g.font = fonte(700, 36); g.fillText(nomePlano(r.plano, c), 60, y += 90);
  g.fillStyle = '#181818';
  if (r.plano === 'avista') { g.font = fonte(800, 88); g.fillText(fmtBRL(r.total), 60, y += 110); } else {
    g.font = fonte(400, 34); g.fillText(`Entrada ${fmtBRL(r.entrada)} (${pctTxt(r.entradaPct)})`, 60, y += 60);
    g.font = fonte(800, 88); g.fillText(`${r.parcelas}x ${fmtBRL(r.parcelaSem)}`, 60, y += 115);
    if (r.plano.startsWith('f')) { g.font = fonte(400, 28); g.fillStyle = '#585858'; g.fillText('sem parcelas anuais', 60, y += 40); }
    if (r.parcelaCom) {
      g.fillStyle = '#181818'; g.font = fonte(700, 44); g.fillText(`ou ${r.parcelas}x ${fmtBRL(r.parcelaCom)}`, 60, y += 80);
      g.font = fonte(400, 30); g.fillStyle = '#585858'; g.fillText(`+ ${r.nAnuais} parcelas anuais de ${fmtBRL(r.anual)}`, 60, y += 44);
    }
  }
  const { validade } = textoProposta(r, l, c);
  const quebrar = (txt, x, y0, larg, alt) => {
    let linha = ''; let yy = y0;
    for (const p of String(txt).split(' ')) {
      if (g.measureText(`${linha}${p} `).width > larg && linha) { g.fillText(linha.trim(), x, yy); linha = ''; yy += alt; }
      linha += `${p} `;
    }
    g.fillText(linha.trim(), x, yy); return yy;
  };
  g.fillStyle = '#f5f7f8'; g.fillRect(0, H - 300, W, 300);
  g.fillStyle = '#181818'; g.font = fonte(700, 30); g.fillText(`Corretor: ${meuNome()}`, 60, H - 240);
  g.font = fonte(400, 26); g.fillStyle = '#585858';
  g.fillText(`Válida até ${validade} · sujeita à aprovação da incorporadora`, 60, H - 196);
  quebrar(c.notaReajuste || '', 60, H - 150, W - 120, 34);
  return new Promise((ok) => cv.toBlob(ok, 'image/png'));
}

async function registrarProposta(r, l) {
  try {
    await addDoc(collection(db, 'propostas'), {
      ...base(), loteId: l.id, quadra: l.quadra, lote: l.lote, plano: r.plano, preco: r.preco, desconto: r.desconto,
      especial: !!r.especial, valorFinal: r.valorFinal, entrada: r.entrada ?? null, parcelas: r.parcelas || 0, parcela: r.parcelaSem || 0
    });
  } catch (e) { console.warn('registro da proposta falhou', e.code); }
}

function formCondicaoEspecial(l, r) {
  abrirModal(`<h2>Condição especial · Q${esc(l.quadra)} L${esc(l.lote)}</h2>
    <p class="mut">A equipe recebe esta simulação (${esc(nomePlano(r.plano, cfg()))}${r.plano === 'avista' ? '' : `, entrada ${pctTxt(r.entradaPct)}`}) e aprova ou recusa. Aprovada, a condição aparece aqui no simulador por ${cfg().validadeCondicaoHoras || 48}h.</p>
    <form id="fe"><label>Desconto total pedido (%)<input name="desconto" required inputmode="decimal" placeholder="${pctTxt(Math.max(r.desconto + 1, 1))}"></label>
    <label>Cliente<input name="cliente" required></label><label>Por que este cliente merece a condição?<textarea name="motivo" required></textarea></label>
    <button>Enviar para aprovação</button></form>`, (d) => {
    $('#fe', d).onsubmit = async (e) => {
      e.preventDefault();
      const f = dados(e.target);
      await addDoc(collection(db, 'solicitacoes'), {
        ...base(), tipo: 'desconto', loteId: l.id, quadra: l.quadra, lote: l.lote, preco: l.preco, tipoDesconto: 'pct', desconto: num(f.desconto),
        cliente: f.cliente, motivo: f.motivo, plano: r.plano, entradaPct: r.entradaPct ?? null, status: 'pendente'
      }).then(() => { toast('Pedido enviado. Você verá a resposta aqui no simulador.'); fecharModal(); }).catch(falha);
    };
  });
}

VIEWS.simulador = async (v) => {
  const c = cfg();
  const sel = S.lotes.filter((l) => l.emp === S.empId && num(l.preco) > 0
    && (l.status === 'disponivel' || (l.status === 'reservado' && (isAdmin() || l.reservaPor === S.user.uid))));
  let especiais = [];
  try {
    const snap = await getDocs(isAdmin() ? query(collection(db, 'solicitacoes'), where('status', '==', 'aprovada'))
      : query(collection(db, 'solicitacoes'), where('corretorUid', '==', S.user.uid)));
    especiais = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .filter((x) => x.status === 'aprovada' && x.emp === S.empId && x.tipoDesconto === 'pct' && dt(x.validoAte) > Date.now());
  } catch (e) { console.warn('condições especiais indisponíveis', e.code); }
  S.sim ||= { plano: null, entradaPct: null, entradaValor: undefined };
  v.innerHTML = `<h1 class="tit-pag">Simulador</h1>
  <div class="card"><div class="linha" style="justify-content:space-between"><h2>1. Escolha o lote</h2>
    <label class="sel-lote">Lote<select id="sim-lote"><option value="">Selecione…</option>
      ${sel.map((l) => `<option value="${l.id}" ${S.simLote === l.id ? 'selected' : ''}>Quadra ${esc(l.quadra)} · Lote ${esc(l.lote)} — ${fmtBRL(l.preco)}</option>`).join('')}</select></label></div>
    ${S.empId === 'paraiso-prime' ? `<p class="mut legenda-mapa"><span class="lg disp"></span> Toque num lote verde para simular</p>
      <div class="mapa-wrap">${svgMapa(S.lotes.filter((l) => l.emp === S.empId), S.user.uid)}</div>` : ''}
  </div><div id="sim-corpo"></div>`;
  const marcar = () => v.querySelectorAll('.mapa-pp [data-id]').forEach((el) => el.classList.toggle('sel', el.dataset.id === S.simLote));
  const escolher = (id) => { S.simLote = id; S.sim.plano = null; $('#sim-lote').value = id || ''; marcar(); desenhar(); };
  $('#sim-lote').onchange = (e) => escolher(e.target.value);
  v.querySelectorAll('.mapa-pp [data-id]').forEach((el) => (el.onclick = () => {
    if (sel.some((l) => l.id === el.dataset.id)) escolher(el.dataset.id);
    else toast('Este lote não está disponível para simulação.');
  }));

  function desenhar() {
    const corpo = $('#sim-corpo');
    const l = sel.find((x) => x.id === S.simLote);
    if (!l) { corpo.innerHTML = '<div class="card"><p class="mut">Escolha um lote no mapa ou na lista para começar.</p></div>'; return; }
    const planos = planosDoLote(l, c);
    if (!planos.some((p) => p.id === S.sim.plano)) S.sim.plano = planos.find((p) => p.id.startsWith('f'))?.id || planos[0].id;
    const esp = especiais.filter((x) => x.loteId === l.id).sort((a, b) => b.desconto - a.desconto)[0];
    const args = { lote: l, cfg: c, especialPct: esp ? num(esp.desconto) : 0 };
    const minAtual = entradaMinima(S.sim.plano, c);
    if (S.sim.entradaPct !== null && S.sim.entradaPct !== undefined && S.sim.entradaPct < minAtual) S.sim.entradaPct = null;
    const pctAtual = S.sim.entradaPct ?? minAtual;
    const entradaArgs = S.sim.entradaValor !== undefined ? { entradaValor: S.sim.entradaValor } : { entradaPct: pctAtual };
    const r = calcularSimulacao({ ...args, plano: S.sim.plano, ...entradaArgs });
    const degraus = degrausDoPlano(S.sim.plano, c);
    const argsDoPlano = (p) => (S.sim.entradaValor !== undefined ? { entradaValor: S.sim.entradaValor } : { entradaPct: Math.max(pctAtual, entradaMinima(p, c)) });
    const cabecalho = (p) => {
      const x = calcularSimulacao({ ...args, plano: p.id, ...argsDoPlano(p.id) });
      return p.id === 'avista' ? fmtBRL(x.total) : `${x.parcelas}x ${fmtBRL(x.parcelaSem)}`;
    };
    const financiados = planos.filter((p) => p.id.startsWith('f')).map((p) => [p, calcularSimulacao({ ...args, plano: p.id, ...entradaArgs })]);
    corpo.innerHTML = `
    <div class="card"><h2>2. Plano · Quadra ${esc(l.quadra)} · Lote ${esc(l.lote)}</h2>
      <p class="mut">${esc(areaDescritiva(l))} · valor de tabela ${fmtBRL(l.preco)}${l.status === 'reservado' ? ' · <span class="sitl meu">Reservado para você</span>' : ''}</p>
      <div class="planos-sim" role="radiogroup" aria-label="Plano">
        ${planos.map((p) => `<button type="button" role="radio" aria-checked="${p.id === S.sim.plano}" class="plano-card" data-plano="${p.id}">
          <span class="pn">${esc(p.nome)}</span><span class="pv">${cabecalho(p)}</span>
          ${descontoLiberado({ plano: p.id, cfg: c }) > 0 ? `<span class="pd">−${pctTxt(descontoLiberado({ plano: p.id, cfg: c }))}${p.id === 'parcelado' ? ` · entrada ${pctTxt(entradaMinima('parcelado', c))}+` : ''}</span>` : ''}
        </button>`).join('')}
      </div>
      ${S.sim.plano !== 'avista' ? `<h3>3. Entrada</h3>
      <div class="filtros degraus" role="radiogroup" aria-label="Entrada">
        ${degraus.map((d) => `<button type="button" role="radio" data-degrau="${d}" class="${S.sim.entradaValor === undefined && pctAtual === d ? 'ativo' : ''}" aria-checked="${S.sim.entradaValor === undefined && pctAtual === d}">${pctTxt(d)}${d === minAtual ? ' (mínimo)' : ''}</button>`).join('')}
        <label class="outro-valor">Outro valor (R$)<input id="sim-outro" inputmode="decimal" value="${S.sim.entradaValor ?? ''}" placeholder="mín. ${fmtBRL(r.entradaMin)}"></label>
      </div>
      ${r.entradaAjustada ? `<p class="aviso">Entrada abaixo do mínimo de ${pctTxt(minAtual)}: ajustada para ${fmtBRL(r.entradaMin)}.</p>` : ''}
      ${S.sim.plano.startsWith('f') ? '<p class="dica">💡 No financiado não há desconto no lote: cada real a mais de entrada reduz o saldo e a parcela é recalculada (Tabela Price, juros do lote).</p>' : ''}` : ''}
    </div>
    <div class="card resultado-sim">
      <div class="linha" style="justify-content:space-between"><h2>Resultado</h2>
        <span class="sitl ${r.oficial ? 'disponivel' : 'reservado'}">${r.oficial ? 'Valores da tabela oficial' : 'Estimativa · sujeita à aprovação'}</span></div>
      ${r.desconto ? `<p class="cond ${r.especial ? 'esp' : ''}">${r.especial ? `Condição especial aprovada: −${pctTxt(r.desconto)} (até ${dtFmt(esp.validoAte)})` : `Condição liberada: −${pctTxt(r.desconto)}`}</p>` : ''}
      <dl class="res-grid">
        <dt>Valor de tabela</dt><dd>${fmtBRL(r.preco)}</dd>
        ${r.desconto ? `<dt>Valor com condição</dt><dd>${fmtBRL(r.valorFinal)}</dd>` : ''}
        ${r.plano === 'avista' ? `<dt>Pagamento único</dt><dd class="big">${fmtBRL(r.total)}</dd>` : `
        <dt>Entrada</dt><dd>${fmtBRL(r.entrada)} <small>(${pctTxt(r.entradaPct)})</small></dd>
        <dt>${r.parcelas}x ${r.plano.startsWith('f') ? 'sem anuais' : ''}</dt><dd class="big">${fmtBRL(r.parcelaSem)}</dd>
        ${r.parcelaCom ? `<dt>${r.parcelas}x com anuais</dt><dd>${fmtBRL(r.parcelaCom)} <small>+ ${r.nAnuais} anuais de ${fmtBRL(r.anual)}</small></dd>` : ''}
        <dt>Total</dt><dd>${fmtBRL(r.total)}${r.totalCom ? ` <small>· com anuais ${fmtBRL(r.totalCom)}</small>` : ''}</dd>`}
      </dl>
      ${financiados.length > 1 && r.plano !== 'avista' ? `<h3>Comparar planos (mesma entrada)</h3><div class="tab-wrap"><table class="comp">
        <tr><th>Plano</th><th>Parcela</th><th>Com anuais</th><th>Total</th></tr>
        ${financiados.map(([p, x]) => `<tr class="${p.id === S.sim.plano ? 'atual' : ''}"><td>${esc(p.nome)}</td><td>${fmtBRL(x.parcelaSem)}</td>
          <td>${x.parcelaCom ? fmtBRL(x.parcelaCom) : '—'}</td><td>${fmtBRL(x.total)}</td></tr>`).join('')}</table></div>` : ''}
      <p class="nota-reajuste">${rodapeReajuste(c)}</p>
      <div class="linha acoes-sim">
        <button type="button" id="sim-img">Enviar proposta (imagem)</button>
        <button type="button" class="sec" id="sim-txt">Copiar texto</button>
        <button type="button" class="sec" id="sim-esp">Pedir condição especial</button>
        ${l.status === 'disponivel' ? '<button type="button" class="sec" id="sim-res">Reservar este lote</button>' : ''}
      </div>
    </div>`;
    corpo.querySelectorAll('[data-plano]').forEach((b) => (b.onclick = () => { S.sim.plano = b.dataset.plano; desenhar(); }));
    corpo.querySelectorAll('[data-degrau]').forEach((b) => (b.onclick = () => { S.sim.entradaPct = Number(b.dataset.degrau); S.sim.entradaValor = undefined; desenhar(); }));
    const outro = $('#sim-outro');
    if (outro) outro.onchange = () => { S.sim.entradaValor = outro.value.trim() ? num(outro.value) : undefined; desenhar(); };
    $('#sim-txt').onclick = () => { copiar(textoProposta(r, l, c).texto); registrarProposta(r, l); };
    $('#sim-esp').onclick = () => formCondicaoEspecial(l, r);
    if ($('#sim-res')) $('#sim-res').onclick = () => formReserva(l);
    $('#sim-img').onclick = async () => {
      try {
        const blob = await imagemProposta(r, l, c);
        const arq = new File([blob], `proposta-Q${l.quadra}-L${l.lote}.png`, { type: 'image/png' });
        registrarProposta(r, l);
        if (navigator.canShare?.({ files: [arq] })) await navigator.share({ files: [arq], text: textoProposta(r, l, c).texto });
        else {
          const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: arq.name });
          a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        }
      } catch (e) { if (e.name !== 'AbortError') falha(e); }
    };
  }
  marcar();
  desenhar();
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
    <tr><th>Data</th><th>Lote</th><th>Cliente</th>${isAdmin() ? '<th>Corretor</th>' : ''}<th>Valor</th><th>Plano</th><th>Status</th>${isAdmin() ? '<th></th>' : ''}</tr>
    ${vs.map((x) => `<tr><td>${esc(x.dataVenda)}</td><td>Q${esc(x.quadra)} L${esc(x.lote)}</td><td>${esc(x.clienteNome)}</td>
      ${isAdmin() ? `<td>${esc(x.corretorNome)}</td>` : ''}<td>${fmtBRL(x.valorVendido)}</td><td>${rotulo(x.plano)}</td>
      <td>${rotulo(x.status)}${x.resposta ? `<div class="mut">${esc(x.resposta)}</div>` : ''}${x.estornoMotivo ? `<div class="mut">Estorno: ${esc(x.estornoMotivo)}</div>` : ''}</td>
      ${isAdmin() ? `<td>${x.status === 'aprovada' ? `<button class="perigo" data-est="${x.id}">Estornar</button>` : ''}</td>` : ''}</tr>`).join('') || '<tr><td colspan="8">Nenhuma ficha.</td></tr>'}
  </table></div></div>`;
  if ($('#nv')) $('#nv').onclick = () => formVenda(S.lotes.find((l) => l.id === $('#lv').value));
  v.querySelectorAll('[data-est]').forEach((b) => (b.onclick = async () => {
    const x = vs.find((y) => y.id === b.dataset.est);
    const m = await confirmar({ titulo: `Estornar a venda de Q${x.quadra} L${x.lote}?`, texto: 'A ficha fica como estornada e o lote volta para Disponível (se ainda estiver como vendido).', botao: 'Estornar venda', motivo: 'obrigatorio' });
    if (!m) return;
    try {
      const bt = writeBatch(db);
      bt.update(doc(db, 'vendas', x.id), { status: 'estornada', estornoMotivo: m.motivo, estornadoPor: S.user.uid, estornadoEm: serverTimestamp() });
      const lt = await getDoc(doc(db, 'lotes', x.loteId));
      if (lt.exists() && lt.data().status === 'vendido') bt.update(doc(db, 'lotes', x.loteId), { status: 'disponivel', reservaPor: null, reservaNome: null, reservaAte: null });
      auditar(bt, { acao: 'estorno', colecao: 'vendas', docId: x.id, antes: { quadra: x.quadra, lote: x.lote, status: x.status }, motivo: m.motivo });
      await bt.commit();
      toast('Venda estornada'); render();
    } catch (e) { falha(e); }
  }));
};

// ---------- leads ----------
// CRM: substitui a planilha. Exclusivo da equipe interna; mostra todos os empreendimentos.
// Listas (status, temperatura, origem, interesse, corretores extras) e o prazo para "perdido" são personalizáveis pelo Admin.
const optSel = (lista, atual, vazio = '—', rotuloFora = atual) => {
  const itens = lista.map((x) => (Array.isArray(x) ? x : [x, x]));
  const fora = atual && !itens.some(([v]) => v === atual); // valor antigo (removido da lista) continua visível e não se perde ao salvar
  return `<option value="">${vazio}</option>${fora ? `<option value="${esc(atual)}" selected>${esc(rotuloFora)} (fora da lista)</option>` : ''}${itens.map(([v, n]) => `<option value="${esc(v)}" ${v === atual ? 'selected' : ''}>${esc(n)}</option>`).join('')}`;
};
const chipTemp = (t) => (t ? `<span class="tag temp-${esc(slug(t))}">${esc(t)}</span>` : '');
const nomeEmp = (id) => ({ 'paraiso-prime': 'Paraíso Prime', 'aguas-do-vale': 'Águas do Vale', 'alugueis-imoveis': 'Aluguéis/Imóveis' })[id] || S.emps[id]?.nome || id || '—';
// Corretor: usuário do portal (uid) ou nome extra cadastrado pelo Admin ("x:Nome").
const opcoesCorretor = (corretores, ccfg) => [...corretores.map((u) => [u.id, u.nome || u.email || 'Sem nome']), ...ccfg.corretoresExtras.map((n) => [`x:${n}`, n])];
const valorCorretor = (l) => l.corretorUid || (l.corretorNome ? `x:${l.corretorNome}` : '');
const camposCorretor = (v, corretores) => {
  if (!v) return { corretorUid: null, corretorNome: '' };
  if (v.startsWith('x:')) return { corretorUid: null, corretorNome: v.slice(2) };
  const u = corretores.find((x) => x.id === v);
  return { corretorUid: v, corretorNome: u ? u.nome || u.email : '' };
};

// Excluir no dia a dia = arquivar (reversível, com motivo e registro). Exclusão definitiva só admin, por pedido do titular (LGPD).
async function arquivarLead(l) {
  const r = await confirmar({ titulo: `Arquivar ${l.nome}?`, texto: 'O cliente sai das listas e dos indicadores. Dá para restaurar em "Ver arquivados".', botao: 'Arquivar', motivo: 'obrigatorio' });
  if (!r) return;
  const b = writeBatch(db);
  b.update(doc(db, 'leads', l.id), { arquivado: true, arquivadoPor: S.user.uid, arquivadoEm: serverTimestamp(), arquivadoMotivo: r.motivo, atualizadoEm: serverTimestamp() });
  auditar(b, { acao: 'arquivar', colecao: 'leads', docId: l.id, antes: { status: l.status || 'novo', emp: l.emp || '' }, motivo: r.motivo });
  await b.commit().then(() => { toast('Cliente arquivado'); render(); }).catch(falha);
}
async function restaurarLead(l) {
  const r = await confirmar({ titulo: `Restaurar ${l.nome}?`, texto: 'O cliente volta para as listas e indicadores.', botao: 'Restaurar', motivo: 'opcional', perigo: false });
  if (!r) return;
  const b = writeBatch(db);
  b.update(doc(db, 'leads', l.id), { arquivado: false, arquivadoPor: null, arquivadoEm: null, arquivadoMotivo: null, atualizadoEm: serverTimestamp() });
  auditar(b, { acao: 'restaurar', colecao: 'leads', docId: l.id, antes: { status: l.status || 'novo', emp: l.emp || '' }, motivo: r.motivo });
  await b.commit().then(() => { toast('Cliente restaurado'); render(); }).catch(falha);
}
async function excluirLeadDefinitivo(l) {
  if (!isAdmin()) return;
  const vendido = l.status === 'convertido';
  // Venda concluída tem guarda legal (dados fiscais e contratuais): em vez de apagar, anonimiza contato e marketing.
  const r = await confirmar({
    titulo: vendido ? 'Anonimizar cliente com venda concluída' : 'Excluir definitivamente',
    texto: vendido
      ? 'Venda concluída não se apaga (guarda legal). O nome, telefone, anotações e origem serão anonimizados; o registro da venda fica. Não dá para desfazer.'
      : 'Pedido do titular (LGPD). O cliente é apagado e não dá para desfazer. O registro guarda só o id, a data, quem fez e o protocolo, sem dados pessoais.',
    digitar: l.nome || 'EXCLUIR', protocolo: true, botao: vendido ? 'Anonimizar' : 'Excluir definitivamente'
  });
  if (!r) return;
  const b = writeBatch(db);
  if (vendido) {
    b.update(doc(db, 'leads', l.id), { nome: 'Cliente anonimizado', telefone: '', notas: '', motivo: '', obs: '', pagamento: '', interesse: '', origem: '', idTrafego: '', anonimizado: true, atualizadoEm: serverTimestamp() });
    auditar(b, { acao: 'anonimizacao', colecao: 'leads', docId: l.id, protocolo: r.protocolo });
  } else {
    b.delete(doc(db, 'leads', l.id));
    auditar(b, { acao: 'exclusao_definitiva', colecao: 'leads', docId: l.id, protocolo: r.protocolo });
  }
  await b.commit().then(() => { toast(vendido ? 'Cliente anonimizado' : 'Cliente excluído definitivamente'); fecharModal(); render(); }).catch(falha);
}

function formLead(l, corretores, ccfg) {
  const novo = !l.id;
  const adm = isAdmin();
  const empOpts = Object.entries(S.emps).map(([id, e]) => [id, e.nome]);
  abrirModal(`<h2>${novo ? 'Novo cliente' : esc(l.nome)}</h2>
    ${l.arquivado ? `<p class="card"><b>Arquivado</b> em ${dtFmt(l.arquivadoEm)}${l.arquivadoMotivo ? ` · motivo: ${esc(l.arquivadoMotivo)}` : ''}${l.anonimizado ? ' · dados pessoais anonimizados' : ''}</p>` : ''}
    <datalist id="dl-interesses">${ccfg.interesses.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
    <form id="flead"><div class="grid">
      <label>Nome do cliente<input name="nome" required value="${esc(l.nome)}" ${novo || adm ? '' : 'readonly'}></label>
      <label>WhatsApp<input name="telefone" required inputmode="tel" value="${esc(l.telefone)}" ${novo || adm ? '' : 'readonly'}></label>
      <label>Empreendimento<select name="emp">${optSel(empOpts, l.emp || S.empId, 'Selecione')}</select></label>
      <label>Interesse<input name="interesse" list="dl-interesses" value="${esc(l.interesse)}"></label>
      <label>Valor proposto (R$)<input name="valorProposto" inputmode="decimal" value="${num(l.valorProposto) || ''}"></label>
      <label>Status<select name="status">${optSel(ccfg.funil.map((e) => [e.k, e.n]), l.status || 'novo', 'Novo')}</select></label>
      <label>Temperatura<select name="temperatura">${optSel(ccfg.temperaturas, l.temperatura)}</select></label>
      <label>Score (0 a 10)<input name="score" type="number" min="0" max="10" value="${l.score ?? ''}"></label>
      <label>Perfil<select name="perfil">${optSel(ccfg.perfis, l.perfil)}</select></label>
      <label>Pagamento / prazo<input name="pagamento" value="${esc(l.pagamento)}"></label>
      <label>Último contato<input name="dataUltimoContato" type="date" value="${esc(l.dataUltimoContato || '')}"></label>
      ${adm || novo ? `<label>Origem<select name="origem">${optSel(ccfg.origens, origemAtual(l.origem))}</select></label>
      <label>ID tráfego (criativo/campanha)<input name="idTrafego" value="${esc(l.idTrafego)}" placeholder="ex.: IG-REELS-12"></label>` : ''}
      ${adm ? `<label>Corretor<select name="corretor">${optSel(opcoesCorretor(corretores, ccfg), valorCorretor(l), 'Sem corretor', l.corretorNome || 'Corretor inativo')}</select></label>
      <label>Status repasse<input name="statusRepasse" value="${esc(l.statusRepasse)}"></label>` : ''}
    </div>
    <label>Motivo de não fechamento / observações<textarea name="motivo">${esc(l.motivo || l.obs || '')}</textarea></label>
    <label>Anotações do atendimento<textarea name="notas">${esc(l.notas)}</textarea></label>
    <div class="linha"><button name="acao" value="contato">Salvar e registrar contato hoje</button><button class="sec" name="acao" value="salvar">Só salvar</button>
      ${!novo && !l.arquivado ? '<button type="button" class="perigo" id="lead-arq">Arquivar cliente</button>' : ''}
      ${!novo && l.arquivado ? '<button type="button" id="lead-rest">Restaurar cliente</button>' : ''}
      ${!novo && l.arquivado && adm ? '<button type="button" class="perigo" id="lead-del">Excluir definitivamente (pedido do titular)</button>' : ''}
      ${l.telefone ? `<a class="btn sec" href="${wa(l.telefone)}" target="_blank" rel="noopener">WhatsApp do cliente</a>` : ''}
      ${(() => { const u = corretores.find((x) => x.id === l.corretorUid); return u?.telefone && !novo ? `<a class="btn sec" target="_blank" rel="noopener" href="${wa(u.telefone)}?text=${encodeURIComponent(`Olá ${u.nome || ''}! Cliente para você — ${l.nome} · WhatsApp ${l.telefone}${l.interesse ? ` · interesse ${l.interesse}` : ''}${l.origem ? ` · origem ${l.origem}` : ''}. Me retorne o andamento, por favor.`)}">Enviar ao corretor</a>` : ''; })()}</div>
    ${!novo && (l.origem || l.idTrafego) && !adm ? `<p class="mut">Origem: ${esc(origemAtual(l.origem) || '—')}${l.idTrafego ? ` · ID tráfego ${esc(l.idTrafego)}` : ''}</p>` : ''}</form>`, (d) => {
    const form = $('#flead', d);
    if ($('#lead-arq', d)) $('#lead-arq', d).onclick = () => arquivarLead(l);
    if ($('#lead-rest', d)) $('#lead-rest', d).onclick = () => restaurarLead(l);
    if ($('#lead-del', d)) $('#lead-del', d).onclick = () => excluirLeadDefinitivo(l);
    let acao = 'contato';
    form.querySelectorAll('button[name=acao]').forEach((b) => (b.onclick = () => { acao = b.value; }));
    form.onsubmit = async (e) => {
      e.preventDefault();
      const f = dados(form);
      const campos = {
        emp: f.emp || l.emp || S.empId, interesse: f.interesse, valorProposto: num(f.valorProposto), status: f.status || 'novo', temperatura: f.temperatura,
        score: f.score === '' ? null : Math.min(10, Math.max(0, num(f.score))), perfil: f.perfil, pagamento: f.pagamento,
        motivo: f.motivo, notas: f.notas, dataUltimoContato: acao === 'contato' ? hoje() : f.dataUltimoContato, atualizadoEm: serverTimestamp()
      };
      if (novo || adm) Object.assign(campos, { nome: f.nome, telefone: f.telefone.replace(/\D/g, ''), origem: f.origem || '', idTrafego: (f.idTrafego || '').trim() });
      if (adm) Object.assign(campos, camposCorretor(f.corretor, corretores), { statusRepasse: f.statusRepasse });
      const op = novo ? addDoc(collection(db, 'leads'), { ...campos, criadoEm: serverTimestamp() }) : updateDoc(doc(db, 'leads', l.id), campos);
      await op.then(() => { toast('Cliente salvo'); fecharModal(); render(); }).catch(falha);
    };
  });
}

VIEWS.leads = async (v) => {
  if (!isEquipe()) { v.innerHTML = '<div class="card">O CRM é exclusivo da equipe interna.</div>'; return; }
  const [snapLeads, snapCfg, snapUsers] = await Promise.all([
    getDocs(collection(db, 'leads')),
    getDoc(doc(db, 'config', 'crm')).catch(() => null),
    getDocs(collection(db, isAdmin() ? 'users' : 'diretorio')) // equipe lê só o diretório com campos mínimos (LGPD)
  ]);
  const ccfg = configCRM(snapCfg?.exists?.() ? snapCfg.data() : {});
  const todos = snapLeads.docs.map((d) => ({ id: d.id, ...d.data() }));
  const arq = todos.filter((l) => l.arquivado);
  const ls = todos.filter((l) => !l.arquivado); // arquivados ficam fora das listas e dos indicadores
  const corretores = snapUsers.docs.map((x) => ({ id: x.id, ...x.data() })).filter((u) => u.ativo && u.role !== 'pendente');
  const adm = isAdmin();
  const F = (S.filtroCRM ||= { status: 'ativos', temp: '', busca: '', emp: '' });
  const ef = (l) => statusEfetivo(l, ccfg);
  const termo = F.busca.trim().toLowerCase();
  const vis = (F.arquivados ? arq : ls).filter((l) => (F.arquivados || F.status === 'todos' || (F.status === 'ativos' ? emAndamento(l, ccfg) : ef(l) === F.status))
    && (!F.emp || l.emp === F.emp) && (!F.temp || l.temperatura === F.temp) && (!F.semDono || !valorCorretor(l))
    && (!termo || `${l.nome} ${l.telefone} ${l.interesse} ${l.idTrafego} ${l.corretorNome}`.toLowerCase().includes(termo)))
    .sort((a, b) => (diasSemContato(b) ?? 999) - (diasSemContato(a) ?? 999));
  const daBase = ls.filter((l) => !F.emp || l.emp === F.emp);
  const ativos = daBase.filter((l) => emAndamento(l, ccfg));
  const alerta = Math.max(1, Math.round(ccfg.diasParaPerdido / 3));
  const painel = adm ? painelTrafego(daBase, undefined, ccfg) : [];
  const listaTxt = (a) => esc(a.join('\n'));
  v.innerHTML = `<h1 class="tit-pag">Leads (CRM)</h1>
  <div class="grid kpis">
    <div class="card"><div class="mut">Em andamento</div><div class="kpi">${ativos.length}</div></div>
    <div class="card"><div class="mut">Qualificados</div><div class="kpi" style="color:var(--ok)">${ativos.filter(qualificado).length}</div></div>
    <div class="card"><div class="mut">Sem contato há +${alerta} dias</div><div class="kpi" style="color:var(--alerta)">${ativos.filter((l) => (diasSemContato(l) ?? 0) > alerta).length}</div></div>
    <div class="card"><div class="mut">Perdidos por prazo (+${ccfg.diasParaPerdido} dias)</div><div class="kpi" style="color:var(--erro)">${daBase.filter((l) => perdidoPorPrazo(l, ccfg)).length}</div></div>
    <div class="card"><div class="mut">Vendidos</div><div class="kpi">${daBase.filter((l) => ef(l) === 'convertido').length}</div></div>
  </div>
  ${adm ? `<details class="card painel-trafego" ${S.abrirPainel ? 'open' : ''}><summary><h2 style="display:inline">Conversão por ID de tráfego</h2></summary>
    <p class="mut">Qualificado = temperatura quente ou score 7+. Visitas/propostas contam quem chegou nessa etapa ou além.</p>
    <div class="tab-wrap"><table><tr><th>ID tráfego</th><th>Leads</th><th>Qualificados</th><th>Visitas</th><th>Propostas</th><th>Vendas</th><th>Perdidos</th><th>Conversão</th></tr>
    ${painel.map((x) => `<tr><td>${esc(x.chave)}</td><td>${x.leads}</td><td>${x.qualificados}</td><td>${x.visitas}</td><td>${x.propostas}</td><td>${x.vendas}</td><td>${x.perdidos}</td><td>${x.conversao.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</td></tr>`).join('') || '<tr><td colspan="8">Sem leads ainda.</td></tr>'}
    </table></div></details>
  <details class="card painel-trafego" id="crm-pers"><summary><h2 style="display:inline">Personalizar CRM</h2></summary>
    <p class="mut">Uma opção por linha. No status, "Vendido" e "Perdido" são fixos e ficam sempre no fim. Para renomear uma etapa sem perder os clientes dela, escreva <code>Nome atual =&gt; Novo nome</code>. Etapa com clientes não pode ser removida: mova-os antes.</p>
    <form id="fcrm"><div class="grid">
      <label>Status (etapas do funil)<textarea name="funil">${listaTxt(ccfg.funil.filter((e) => !['convertido', 'perdido'].includes(e.k)).map((e) => e.n))}</textarea></label>
      <label>Temperaturas<textarea name="temperaturas">${listaTxt(ccfg.temperaturas)}</textarea></label>
      <label>Origens<textarea name="origens">${listaTxt(ccfg.origens)}</textarea></label>
      <label>Interesses (sugestões)<textarea name="interesses" placeholder="ex.: Lote beira-rio">${listaTxt(ccfg.interesses)}</textarea></label>
      <label>Perfis<textarea name="perfis">${listaTxt(ccfg.perfis)}</textarea></label>
      <label>Corretores sem acesso ao portal<textarea name="corretoresExtras" placeholder="ex.: Jam">${listaTxt(ccfg.corretoresExtras)}</textarea></label>
      <label>Dias sem contato até virar "Perdido"<input name="diasParaPerdido" type="number" min="1" value="${ccfg.diasParaPerdido}"></label>
    </div><button>Salvar personalização</button></form></details>` : ''}
  <div class="card">
    <div class="linha filtros-topo">
      <label class="busca">Buscar<input id="crm-busca" type="search" placeholder="Nome, telefone, lote, corretor ou ID tráfego" value="${esc(F.busca)}"></label>
      <label>Empreendimento<select id="crm-emp">${optSel(Object.entries(S.emps).map(([id, e]) => [id, e.nome]), F.emp, 'Todos')}</select></label>
      <label>Status<select id="crm-st">${[['ativos', 'Em andamento'], ...ccfg.funil.map((e) => [e.k, e.n]), ['todos', 'Todos']]
        .map(([k, n]) => `<option value="${k}" ${k === F.status ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
      <label>Temperatura<select id="crm-temp">${optSel(ccfg.temperaturas, F.temp, 'Todas')}</select></label>
      <button type="button" id="crm-novo">+ Novo cliente</button>
      <label class="chk"><input type="checkbox" id="crm-arq" style="width:auto" ${F.arquivados ? 'checked' : ''}> Ver arquivados (${arq.length})</label>
      ${adm ? `<button type="button" id="crm-repassar" class="${F.semDono ? '' : 'sec'}" aria-pressed="${!!F.semDono}">Ver sem corretor${F.semDono ? ' (filtro ativo)' : ''}</button>` : ''}
    </div>
    <p class="mut">${vis.length} cliente(s). Clientes ficam em andamento por até ${ccfg.diasParaPerdido} dias sem contato; depois contam como perdidos até alguém registrar novo contato.${adm ? ' Edite status, temperatura, interesse, corretor e origem direto na linha.' : ''}</p>
    <datalist id="dl-int-tab">${ccfg.interesses.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
    <div class="tab-wrap"><table class="crm"><tr><th>Cliente</th><th>Empreend.</th><th>Interesse</th><th>Status</th><th>Temp.</th><th>Sem contato</th><th>Corretor</th><th>Origem</th></tr>
    ${vis.map((l) => { const d = diasSemContato(l); const e = ef(l); const pp = perdidoPorPrazo(l, ccfg); return `<tr data-lead="${l.id}">
      <td><b>${esc(l.nome)}</b><div class="mut">${esc(l.telefone)}</div></td>
      <td>${esc(nomeEmp(l.emp))}</td>
      <td>${adm ? `<input class="inl" data-campo="interesse" list="dl-int-tab" value="${esc(l.interesse || '')}" aria-label="Interesse">` : esc(l.interesse || '—')}${num(l.valorProposto) ? `<div class="mut">${fmtBRL(l.valorProposto)}</div>` : ''}</td>
      <td>${adm ? `<select class="inl" data-campo="status" aria-label="Status">${optSel(ccfg.funil.map((x) => [x.k, x.n]), l.status || 'novo', 'Novo')}</select>` : `<span class="tag st-${esc(e)}">${esc(rotuloStatus(e, ccfg))}</span>`}
        ${pp ? `<div class="tag st-perdido" title="Sem contato há mais de ${ccfg.diasParaPerdido} dias">perdido por prazo</div>` : ''}</td>
      <td>${adm ? `<select class="inl" data-campo="temperatura" aria-label="Temperatura">${optSel(ccfg.temperaturas, l.temperatura)}</select>` : chipTemp(l.temperatura)}${l.score !== null && l.score !== undefined && l.score !== '' ? `<div class="mut">score ${esc(l.score)}</div>` : ''}</td>
      <td class="${d !== null && d > alerta && !['convertido'].includes(e) ? 'atraso' : ''}">${d === null ? '—' : `${d} dia${d === 1 ? '' : 's'}`}</td>
      <td>${adm ? `<select class="inl" data-campo="corretor" aria-label="Corretor">${optSel(opcoesCorretor(corretores, ccfg), valorCorretor(l), 'Sem corretor', l.corretorNome || 'Corretor inativo')}</select>` : esc(l.corretorNome || '—')}</td>
      <td>${adm ? `<select class="inl" data-campo="origem" aria-label="Origem">${optSel(ccfg.origens, origemAtual(l.origem))}</select>` : esc(origemAtual(l.origem) || '—')}${l.idTrafego ? `<div class="mut">${esc(l.idTrafego)}</div>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="8">Nenhum cliente neste filtro.</td></tr>'}
    </table></div>
  </div>`;
  v.querySelectorAll('.painel-trafego').forEach((pd) => { if (pd.id !== 'crm-pers') pd.ontoggle = () => { S.abrirPainel = pd.open; }; });
  $('#crm-busca').onchange = (e) => { F.busca = e.target.value; render(); };
  $('#crm-emp').onchange = (e) => { F.emp = e.target.value; render(); };
  $('#crm-st').onchange = (e) => { F.status = e.target.value; render(); };
  $('#crm-temp').onchange = (e) => { F.temp = e.target.value; render(); };
  $('#crm-arq').onchange = (e) => { F.arquivados = e.target.checked; render(); };
  // Atalho do admin ("Ver sem corretor"): filtra os leads ainda sem corretor; escolha o corretor na coluna "Corretor".
  if ($('#crm-repassar')) $('#crm-repassar').onclick = () => { F.semDono = !F.semDono; if (F.semDono) F.status = 'ativos'; render(); };
  $('#crm-novo').onclick = () => formLead({ status: 'novo', emp: F.emp || S.empId }, corretores, ccfg);
  v.querySelectorAll('[data-lead]').forEach((tr) => (tr.onclick = (e) => {
    if (e.target.closest('.inl')) return;
    formLead(todos.find((l) => l.id === tr.dataset.lead), corretores, ccfg);
  }));
  v.querySelectorAll('.inl').forEach((el) => (el.onchange = () => {
    const id = el.closest('[data-lead]').dataset.lead;
    const c = el.dataset.campo;
    const val = c === 'interesse' ? el.value.trim() : el.value;
    const campos = c === 'corretor' ? camposCorretor(val, corretores) : { [c]: c === 'status' ? val || 'novo' : val };
    updateDoc(doc(db, 'leads', id), { ...campos, atualizadoEm: serverTimestamp() }).then(() => toast('Atualizado')).catch(falha);
  }));
  if ($('#fcrm')) $('#fcrm').onsubmit = async (e) => {
    e.preventDefault();
    const f = dados(e.target);
    const linhas = (t) => String(t || '').split('\n').map((x) => x.trim()).filter(Boolean);
    const funilNovo = lerFunil(linhas(f.funil), ccfg.funil);
    const emUso = etapasEmUso(todos, ccfg.funil, configCRM({ funil: funilNovo }).funil);
    if (emUso.length) return toast(`Não dá para remover etapa com clientes: ${emUso.map((x) => `${x.n} (${x.qtd})`).join(', ')}. Renomeie com "Nome atual => Novo nome" ou mova os clientes antes.`, true);
    const novoCfg = configCRM({
      funil: funilNovo, temperaturas: linhas(f.temperaturas), origens: linhas(f.origens), interesses: linhas(f.interesses),
      perfis: linhas(f.perfis), corretoresExtras: linhas(f.corretoresExtras), diasParaPerdido: num(f.diasParaPerdido)
    });
    await setDoc(doc(db, 'config', 'crm'), { ...novoCfg, atualizadoEm: serverTimestamp() })
      .then(() => { toast('CRM personalizado'); render(); }).catch(falha);
  };
};

// ---------- agenda ----------
const TIPOS_AGENDA = ['Visita ao condomínio', 'Ligação', 'Reunião', 'Assinatura'];
// ---------- Aluguéis: imóveis (T2) e publicação no site (S2) ----------
const chipPub = (i) => (i.publicacao?.status ? `<span class="sitl ${i.publicacao.status === 'aprovada' ? 'disponivel' : 'reservado'}">${esc(PUBLICACAO[i.publicacao.status] || i.publicacao.status)}</span>` : '<span class="mut">—</span>');
async function carregarImoveis() {
  const col = collection(db, 'imoveis');
  const snaps = isEquipe()
    ? [await getDocs(query(col, where('emp', '==', EMP_ALUGUEIS)))]
    : await Promise.all([getDocs(query(col, where('status', '==', 'disponivel'))), getDocs(query(col, where('corretorUid', '==', S.user.uid)))]);
  const m = new Map();
  snaps.forEach((s) => s.docs.forEach((d) => m.set(d.id, { id: d.id, ...d.data() })));
  return [...m.values()].sort((a, b) => String(a.codigo).localeCompare(String(b.codigo), 'pt', { numeric: true }));
}
VIEWS.alugueis = async (v) => {
  const F = (S.fAlu ||= { status: '', tipo: '', min: '', max: '', busca: '', arquivados: false });
  const todos = await carregarImoveis();
  const arq = todos.filter((i) => i.arquivado).length;
  const ls = filtrarImoveis(todos, F);
  const pend = isAdmin() ? todos.filter((i) => i.publicacao?.status === 'solicitada' && !i.arquivado) : [];
  v.innerHTML = `${pend.length ? `<div class="card"><h2>Publicações pendentes (${pend.length})</h2>
    <p class="mut">Só o administrador aprova. Confira título, descrição, fotos e a autorização do proprietário antes de publicar.</p>
    ${pend.map((i) => `<div class="linha"><b>${esc(i.codigo)}</b> ${esc(i.titulo)} <button class="sec" data-abrir="${i.id}">Revisar</button></div>`).join('')}</div>` : ''}
  <div class="card"><div class="linha" style="justify-content:space-between"><h2>Imóveis para locação</h2><button id="ni">Novo imóvel</button></div>
    <div class="grid">
      <label class="busca">Buscar<input id="fa-busca" type="search" placeholder="Código, título, bairro ou cidade" value="${esc(F.busca)}"></label>
      <label>Situação<select id="fa-status">${optSel(Object.keys(STATUS_IMOVEL), F.status, 'Todas').replace(/>(disponivel|reservado|alugado|inativo)</g, (_, k) => `>${STATUS_IMOVEL[k]}<`)}</select></label>
      <label>Tipo<select id="fa-tipo">${optSel(TIPOS_IMOVEL, F.tipo, 'Todos')}</select></label>
      <label>Aluguel mín.<input id="fa-min" inputmode="decimal" value="${esc(F.min)}"></label>
      <label>Aluguel máx.<input id="fa-max" inputmode="decimal" value="${esc(F.max)}"></label></div>
    ${isEquipe() && arq ? `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="fa-arq" style="width:auto" ${F.arquivados ? 'checked' : ''}> Ver arquivados (${arq})</label>` : ''}
    <div class="tab-wrap"><table><tr><th>Código</th><th>Imóvel</th><th>Tipo</th><th>Aluguel</th><th>Situação</th><th>Site</th></tr>
    ${ls.map((i) => `<tr data-id="${i.id}" style="cursor:pointer"><td><b>${esc(i.codigo)}</b></td><td>${esc(i.titulo || '—')}<div class="mut">${esc(i.bairro)} · ${esc(i.cidade)}</div></td>
      <td>${esc(i.tipo)}</td><td>${precoAluguel(i.valorAluguel)}</td><td>${esc(STATUS_IMOVEL[i.status] || i.status)}</td><td>${chipPub(i)}</td></tr>`).join('') || '<tr><td colspan="6" class="mut">Nenhum imóvel encontrado.</td></tr>'}
    </table></div>
    <p class="mut">${ls.length} imóvel(is). ${isEquipe() ? '' : 'Você vê os imóveis disponíveis e os que você captou.'}</p></div>`;
  const redesenhar = () => render();
  const ligar = (id, campo, evento = 'onchange') => { const el = $(id, v); if (el) el[evento] = (e) => { F[campo] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; redesenhar(); }; };
  ligar('#fa-status', 'status'); ligar('#fa-tipo', 'tipo'); ligar('#fa-min', 'min'); ligar('#fa-max', 'max'); ligar('#fa-arq', 'arquivados');
  const busca = $('#fa-busca', v);
  busca.oninput = (e) => { F.busca = e.target.value; clearTimeout(busca.h); busca.h = setTimeout(() => { redesenhar(); const n = $('#fa-busca'); n?.focus(); n?.setSelectionRange(n.value.length, n.value.length); }, 250); };
  $('#ni', v).onclick = () => formImovel(null);
  v.querySelectorAll('tr[data-id]').forEach((tr) => (tr.onclick = () => formImovel(todos.find((i) => i.id === tr.dataset.id))));
  v.querySelectorAll('[data-abrir]').forEach((b) => (b.onclick = () => formImovel(todos.find((i) => i.id === b.dataset.abrir))));
};

async function formImovel(i) {
  const novo = !i;
  // Endereço completo e observação interna ficam em imoveis/{id}/interno/dados (só equipe e captador leem).
  const interno = i ? ((await getDoc(doc(db, 'imoveis', i.id, 'interno', 'dados')).catch(() => null))?.data?.() || {}) : {};
  const dono = novo || i.corretorUid === S.user.uid;
  const edita = isEquipe() || (dono && !i?.arquivado);
  const pub = i?.publicacao?.status;
  const falta = i ? faltaParaPublicar(i) : [];
  const ro = edita ? '' : 'disabled';
  abrirModal(`<h2>${novo ? 'Novo imóvel' : `Imóvel ${esc(i.codigo)}`}${i?.arquivado ? ' (arquivado)' : ''}</h2>
    <form id="fi"><div class="grid">
      <label>Código<input name="codigo" required maxlength="20" value="${esc(i?.codigo)}" ${ro}></label>
      <label>Tipo<select name="tipo" ${ro}>${optSel(TIPOS_IMOVEL, i?.tipo, 'Escolha')}</select></label>
      <label>Título (aparece no site)<input name="titulo" maxlength="80" value="${esc(i?.titulo)}" ${ro}></label>
      <label>Aluguel (R$)<input name="valorAluguel" inputmode="decimal" required value="${esc(i?.valorAluguel)}" ${ro}></label>
      <label>Bairro<input name="bairro" required value="${esc(i?.bairro)}" ${ro}></label>
      <label>Cidade<input name="cidade" required value="${esc(i?.cidade)}" ${ro}></label>
      <label>Quartos<input name="quartos" inputmode="numeric" value="${esc(i?.quartos ?? '')}" ${ro}></label>
      <label>Banheiros<input name="banheiros" inputmode="numeric" value="${esc(i?.banheiros ?? '')}" ${ro}></label>
      <label>Vagas<input name="vagas" inputmode="numeric" value="${esc(i?.vagas ?? '')}" ${ro}></label>
      <label>Área m²<input name="area" inputmode="decimal" value="${esc(i?.area ?? '')}" ${ro}></label>
      <label>Condomínio (R$, interno)<input name="condominio" inputmode="decimal" value="${esc(i?.condominio ?? '')}" ${ro}></label>
      <label>IPTU (R$, interno)<input name="iptu" inputmode="decimal" value="${esc(i?.iptu ?? '')}" ${ro}></label>
      ${isEquipe() && !novo ? `<label>Situação<select name="status">${Object.entries(STATUS_IMOVEL).map(([k, n]) => `<option value="${k}" ${i.status === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>` : ''}
    </div>
    <label>Endereço completo (interno, não vai ao site)<input name="endereco" maxlength="160" value="${esc(interno.endereco)}" ${ro}></label>
    <label>Descrição (aparece no site)<textarea name="descricao" maxlength="1500" ${ro}>${esc(i?.descricao)}</textarea></label>
    <label>Diferenciais (separe por vírgula)<input name="diferenciais" value="${esc((i?.diferenciais || []).join(', '))}" ${ro}></label>
    <label>Fotos (um link https:// por linha, máx. 10)<textarea name="fotos" ${ro}>${esc((i?.fotos || []).join('\n'))}</textarea></label>
    <label>Observação interna<input name="obsInterna" maxlength="500" value="${esc(interno.obsInterna)}" ${ro}></label>
    <p class="mut">Dados do proprietário e do inquilino não ficam aqui. Nada além de título, descrição, fotos, bairro, cidade e valor vai para o site.</p>
    <p id="fi-erro" role="alert" style="color:var(--erro)"></p>
    ${edita ? `<div class="linha"><button>${novo ? 'Cadastrar imóvel' : 'Salvar'}</button></div>` : ''}</form>
    ${novo ? '' : `<hr><h3>Site</h3><p>${chipPub(i)} ${pub === 'recusada' && i.publicacao.motivo ? `<span class="mut">Motivo: ${esc(i.publicacao.motivo)}</span>` : ''}</p>
      <div class="linha">
      ${edita && !i.arquivado && pub !== 'solicitada' && pub !== 'aprovada' ? `<button class="sec" id="b-sol" ${falta.length ? 'disabled' : ''}>Solicitar publicação</button>` : ''}
      ${isAdmin() && pub === 'solicitada' ? '<button id="b-apr">Aprovar e publicar</button><button class="perigo" id="b-rec">Recusar</button>' : ''}
      ${isAdmin() && pub === 'aprovada' ? '<button class="sec" id="b-att">Atualizar vitrine com os dados atuais</button>' : ''}
      ${isEquipe() && pub === 'aprovada' ? '<button class="perigo" id="b-des">Tirar do site</button>' : ''}
      </div>${falta.length && edita && !i.arquivado ? `<p class="mut">Para solicitar publicação falta: ${esc(falta.join(', '))}.</p>` : ''}
      ${isEquipe() ? `<hr><div class="linha">${i.arquivado ? '<button class="sec" id="b-rest">Restaurar imóvel</button>'
        : '<button class="perigo" id="b-arq">Arquivar imóvel</button>'}${isAdmin() && i.arquivado ? '<button class="perigo" id="b-exc">Excluir definitivamente</button>' : ''}</div>` : ''}`}`, (d) => {
    const erro = (t) => { $('#fi-erro', d).textContent = t; };
    $('#fi', d).onsubmit = async (e) => {
      e.preventDefault();
      const f = dados(e.target);
      const { erros, dados: dd, interno: ii } = validarImovel(f);
      if (erros.length) return erro(erros.join(' '));
      const agora = serverTimestamp();
      if (novo) {
        const nb = writeBatch(db);
        const nref = doc(collection(db, 'imoveis'));
        nb.set(nref, { ...dd, status: 'disponivel', emp: EMP_ALUGUEIS, corretorUid: S.user.uid, corretorNome: meuNome(), criadoEm: agora, atualizadoEm: agora });
        nb.set(doc(db, 'imoveis', nref.id, 'interno', 'dados'), ii);
        await nb.commit().then(() => { toast('Imóvel cadastrado'); fecharModal(); render(); }).catch(falha);
        return;
      }
      const upd = { ...dd, atualizadoEm: agora };
      const b = writeBatch(db);
      if (isEquipe() && f.status) {
        upd.status = f.status;
        if (f.status !== 'disponivel' && i.publicacao?.status === 'aprovada') { // saiu de "disponível": sai do site na mesma ação
          upd.publicacao = { ...i.publicacao, status: 'removida', decididoEm: agora };
          b.delete(doc(db, 'vitrine', i.id));
          auditar(b, { acao: 'despublicar', colecao: 'imoveis', docId: i.id, antes: { codigo: i.codigo }, motivo: `situação alterada para ${f.status}` });
        }
      }
      b.update(doc(db, 'imoveis', i.id), upd);
      b.set(doc(db, 'imoveis', i.id, 'interno', 'dados'), ii, { merge: true });
      await b.commit().then(() => { toast('Imóvel atualizado'); fecharModal(); render(); }).catch(falha);
    };
    if (novo) return;
    const ref = doc(db, 'imoveis', i.id);
    const fim = (msg) => () => { toast(msg); fecharModal(); render(); };
    if ($('#b-sol', d)) $('#b-sol', d).onclick = () => abrirModal(`<h2>Solicitar publicação de ${esc(i.codigo)}</h2>
      <p>O administrador vai revisar antes de publicar. Aparecem no site: título, descrição, fotos, bairro, cidade e valor. O endereço completo, proprietário e demais dados não aparecem.</p>
      <form id="fsol"><label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" name="aut" required style="width:auto;margin-top:4px">
        <span>Confirmo que tenho autorização do proprietário para divulgar este imóvel e suas fotos.</span></label><div class="linha"><button>Enviar para aprovação</button></div></form>`, (dlg) => {
      $('#fsol', dlg).onsubmit = async (ev) => {
        ev.preventDefault();
        const b = writeBatch(db);
        b.update(ref, { publicacao: { status: 'solicitada', autorizacaoFotos: true, solicitadoPor: S.user.uid, solicitadoEm: serverTimestamp() }, atualizadoEm: serverTimestamp() });
        auditar(b, { acao: 'solicitar_publicacao', colecao: 'imoveis', docId: i.id, antes: { autorizacaoFotos: true, codigo: i.codigo } });
        await b.commit().then(fim('Publicação solicitada')).catch(falha);
      };
    });
    const publicar = async (msgOk) => {
      const b = writeBatch(db);
      b.set(doc(db, 'vitrine', i.id), vitrineDoImovel(i, serverTimestamp()));
      b.update(ref, { publicacao: { ...i.publicacao, status: 'aprovada', decididoPor: S.user.uid, decididoEm: serverTimestamp() }, atualizadoEm: serverTimestamp() });
      auditar(b, { acao: 'publicar', colecao: 'imoveis', docId: i.id, antes: { codigo: i.codigo } });
      await b.commit().then(fim(msgOk)).catch(falha);
    };
    if ($('#b-apr', d)) $('#b-apr', d).onclick = () => {
      if (faltaParaPublicar(i).length) return toast('Cadastro incompleto para publicar.', true);
      publicar('Imóvel publicado no site');
    };
    if ($('#b-att', d)) $('#b-att', d).onclick = () => publicar('Vitrine atualizada');
    if ($('#b-rec', d)) $('#b-rec', d).onclick = async () => {
      const r = await confirmar({ titulo: `Recusar a publicação de ${i.codigo}?`, botao: 'Recusar', motivo: 'obrigatorio' });
      if (!r) return;
      const b = writeBatch(db);
      b.update(ref, { publicacao: { ...i.publicacao, status: 'recusada', motivo: r.motivo, decididoPor: S.user.uid, decididoEm: serverTimestamp() }, atualizadoEm: serverTimestamp() });
      auditar(b, { acao: 'recusar_publicacao', colecao: 'imoveis', docId: i.id, antes: { codigo: i.codigo }, motivo: r.motivo });
      await b.commit().then(() => { toast('Publicação recusada'); render(); }).catch(falha);
    };
    if ($('#b-des', d)) $('#b-des', d).onclick = async () => {
      const r = await confirmar({ titulo: `Tirar ${i.codigo} do site?`, botao: 'Tirar do site', motivo: 'opcional' });
      if (!r) return;
      const b = writeBatch(db);
      b.delete(doc(db, 'vitrine', i.id));
      b.update(ref, { publicacao: { ...i.publicacao, status: 'removida', decididoEm: serverTimestamp() }, atualizadoEm: serverTimestamp() });
      auditar(b, { acao: 'despublicar', colecao: 'imoveis', docId: i.id, antes: { codigo: i.codigo }, motivo: r.motivo });
      await b.commit().then(() => { toast('Imóvel tirado do site'); render(); }).catch(falha);
    };
    if ($('#b-arq', d)) $('#b-arq', d).onclick = async () => {
      const contratos = (await getDocs(query(collection(db, 'contratos'), where('imovelId', '==', i.id), where('status', '==', 'ativo'))).catch(() => null))?.docs.map((x) => ({ id: x.id, ...x.data() })) || [];
      if (!podeArquivarImovel(i.id, contratos)) return toast('Este imóvel tem contrato ativo. Encerre o contrato antes de arquivar.', true);
      const r = await confirmar({ titulo: `Arquivar ${i.codigo}?`, texto: 'O imóvel sai das listas e do site. Dá para restaurar em "Ver arquivados".', botao: 'Arquivar', motivo: 'obrigatorio' });
      if (!r) return;
      const b = writeBatch(db);
      const upd = { status: 'inativo', arquivado: true, arquivadoPor: S.user.uid, arquivadoEm: serverTimestamp(), arquivadoMotivo: r.motivo, atualizadoEm: serverTimestamp() };
      if (i.publicacao?.status === 'aprovada') { upd.publicacao = { ...i.publicacao, status: 'removida', decididoEm: serverTimestamp() }; b.delete(doc(db, 'vitrine', i.id)); }
      b.update(ref, upd);
      auditar(b, { acao: 'arquivar', colecao: 'imoveis', docId: i.id, antes: { status: i.status, codigo: i.codigo }, motivo: r.motivo });
      await b.commit().then(fim('Imóvel arquivado')).catch(falha);
    };
    if ($('#b-rest', d)) $('#b-rest', d).onclick = async () => {
      const b = writeBatch(db);
      b.update(ref, { status: 'disponivel', arquivado: false, arquivadoPor: null, arquivadoEm: null, arquivadoMotivo: '', atualizadoEm: serverTimestamp() });
      auditar(b, { acao: 'restaurar', colecao: 'imoveis', docId: i.id, antes: { codigo: i.codigo } });
      await b.commit().then(fim('Imóvel restaurado')).catch(falha);
    };
    if ($('#b-exc', d)) $('#b-exc', d).onclick = async () => {
      const r = await confirmar({ titulo: `Excluir ${i.codigo} definitivamente?`, texto: 'Não dá para desfazer. Faça o backup em Admin antes.', botao: 'Excluir', digitar: i.codigo, motivo: 'obrigatorio' });
      if (!r) return;
      const b = writeBatch(db);
      b.delete(ref);
      auditar(b, { acao: 'exclusao_definitiva', colecao: 'imoveis', docId: i.id, antes: { codigo: i.codigo }, motivo: r.motivo });
      await b.commit().then(fim('Imóvel excluído')).catch(falha);
    };
  });
}

VIEWS.agenda = async (v) => {
  const ev = (await lista('agenda')).sort((a, b) => `${a.data}${a.hora}`.localeCompare(`${b.data}${b.hora}`));
  v.innerHTML = `<div class="card"><h2>Novo compromisso</h2><form id="fa"><div class="grid">
    <label>Data<input name="data" type="date" required value="${hoje()}"></label><label>Hora<input name="hora" type="time" required></label>
    <label>Tipo<select name="tipo"><option>Visita ao condomínio</option><option>Ligação</option><option>Reunião</option><option>Assinatura</option></select></label>
    <label>Cliente<input name="cliente" required></label></div><label>Observação<input name="obs"></label><button>Adicionar</button></form></div>
  <div class="card"><h2>Próximos compromissos</h2><table>
    ${ev.filter((e) => e.data >= hoje()).map((e) => `<tr><td>${esc(e.data.split('-').reverse().join('/'))} ${esc(e.hora)}</td><td><b>${esc(e.tipo)}</b> — ${esc(e.cliente)}
      <div class="mut">${esc(e.obs)}${isAdmin() ? ` · ${esc(e.corretorNome)}` : ''}</div></td><td><div class="linha"><button class="sec" data-edit="${e.id}">Editar</button><button class="sec" data-del="${e.id}">Excluir</button></div></td></tr>`).join('') || '<tr><td>Nada agendado.</td></tr>'}
  </table></div>`;
  $('#fa').onsubmit = async (e) => {
    e.preventDefault();
    await addDoc(collection(db, 'agenda'), { ...base(), ...dados(e.target) }).then(() => { toast('Agendado'); render(); }).catch(falha);
  };
  v.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => {
    const e = ev.find((x) => x.id === b.dataset.edit);
    abrirModal(`<h2>Editar compromisso</h2><form id="fae"><div class="grid">
      <label>Data<input name="data" type="date" required value="${esc(e.data)}"></label><label>Hora<input name="hora" type="time" required value="${esc(e.hora)}"></label>
      <label>Tipo<select name="tipo">${optSel(TIPOS_AGENDA, e.tipo, 'Tipo')}</select></label>
      <label>Cliente<input name="cliente" required value="${esc(e.cliente)}"></label></div>
      <label>Observação<input name="obs" value="${esc(e.obs)}"></label><button>Salvar</button></form>`, (d) => {
      $('#fae', d).onsubmit = async (ev2) => {
        ev2.preventDefault();
        await updateDoc(doc(db, 'agenda', e.id), dados(ev2.target)).then(() => { toast('Compromisso atualizado'); fecharModal(); render(); }).catch(falha);
      };
    });
  }));
  v.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    const e = ev.find((x) => x.id === b.dataset.del);
    const m = await confirmar({ titulo: 'Excluir este compromisso?', texto: `${e.tipo} em ${e.data.split('-').reverse().join('/')}. Não dá para desfazer.`, botao: 'Excluir', motivo: 'opcional' });
    if (!m) return;
    const bt = writeBatch(db);
    bt.delete(doc(db, 'agenda', e.id));
    auditar(bt, { acao: 'exclusao', colecao: 'agenda', docId: e.id, antes: { tipo: e.tipo, data: e.data }, motivo: m.motivo });
    await bt.commit().then(() => { toast('Compromisso excluído'); render(); }).catch(falha);
  }));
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
      ${isAdmin() ? `<td>${esc(p.corretorNome)}</td>` : ''}<td><div class="linha"><button class="sec" data-edit="${p.id}">Editar</button><button class="sec" data-del="${p.id}">Excluir</button></div></td></tr>`).join('') || '<tr><td colspan="5">Nenhum.</td></tr>'}
  </table></div></div>`;
  $('#fp').onsubmit = async (e) => {
    e.preventDefault();
    const f = dados(e.target);
    if (f.cpf && !cpfValido(f.cpf)) return toast('CPF inválido', true);
    await addDoc(collection(db, 'precadastros'), { ...base(), ...f }).then(() => { toast('Salvo'); render(); }).catch(falha);
  };
  v.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => {
    const p = ps.find((x) => x.id === b.dataset.edit);
    abrirModal(`<h2>Editar pré-cadastro</h2><form id="fpe"><div class="grid">
      <label>Nome completo<input name="nome" required value="${esc(p.nome)}"></label><label>CPF<input name="cpf" value="${esc(p.cpf)}"></label>
      <label>WhatsApp<input name="whatsapp" required value="${esc(p.whatsapp)}"></label><label>E-mail<input name="email" type="email" value="${esc(p.email)}"></label>
      <label>Renda familiar aprox.<input name="renda" value="${esc(p.renda)}"></label></div>
      <label>Observação<textarea name="obs">${esc(p.obs)}</textarea></label><button>Salvar</button></form>`, (d) => {
      $('#fpe', d).onsubmit = async (e2) => {
        e2.preventDefault();
        const f = dados(e2.target);
        if (f.cpf && !cpfValido(f.cpf)) return toast('CPF inválido', true);
        await updateDoc(doc(db, 'precadastros', p.id), f).then(() => { toast('Pré-cadastro atualizado'); fecharModal(); render(); }).catch(falha);
      };
    });
  }));
  v.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    const p = ps.find((x) => x.id === b.dataset.del);
    const m = await confirmar({ titulo: 'Excluir este pré-cadastro?', texto: 'Os dados do cliente (inclusive CPF) são apagados e não dá para desfazer.', botao: 'Excluir', motivo: 'opcional' });
    if (!m) return;
    const bt = writeBatch(db);
    bt.delete(doc(db, 'precadastros', p.id));
    auditar(bt, { acao: 'exclusao', colecao: 'precadastros', docId: p.id, motivo: m.motivo });
    await bt.commit().then(() => { toast('Pré-cadastro excluído'); render(); }).catch(falha);
  }));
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
// Mantém o `diretorio` (nome, telefone, papel, ativo) alinhado a `users`, gravando só as diferenças.
async function sincronizarDiretorio(users) {
  const atual = new Map((await getDocs(collection(db, 'diretorio'))).docs.map((d) => [d.id, d.data()]));
  const b = writeBatch(db);
  let n = 0;
  users.forEach((u) => {
    if (u.role === 'pendente') {
      if (atual.has(u.id)) { b.delete(doc(db, 'diretorio', u.id)); n++; }
      return;
    }
    const novo = { nome: u.nome || '', telefone: u.telefone || '', role: u.role, ativo: u.ativo === true };
    const a = atual.get(u.id);
    if (!a || Object.keys(novo).some((k) => a[k] !== novo[k])) { b.set(doc(db, 'diretorio', u.id), novo); n++; }
  });
  atual.forEach((_, id) => { if (!users.some((u) => u.id === id)) { b.delete(doc(db, 'diretorio', id)); n++; } });
  if (n) await b.commit();
}
const sincronizarTodos = async () => sincronizarDiretorio((await getDocs(collection(db, 'users'))).docs.map((d) => ({ id: d.id, ...d.data() })));

// C0: backup completo em JSON, baixado no computador do admin (não passa por servidor nem repositório).
const COLECOES_BACKUP = ['leads', 'users', 'agenda', 'precadastros', 'lotes', 'vendas', 'reservas', 'solicitacoes', 'propostas', 'empreendimentos', 'diretorio', 'auditoria'];
const jsonSeguro = (x) => JSON.parse(JSON.stringify(x, function (k, val) {
  const orig = this[k]; // Timestamp do Firestore -> texto ISO
  return orig && typeof orig.toDate === 'function' ? orig.toDate().toISOString() : val;
}));
async function baixarBackup() {
  if (!isAdmin()) return;
  toast('Gerando backup…');
  const dadosBackup = { geradoEm: new Date().toISOString(), geradoPor: S.user.uid, colecoes: {}, contagens: {} };
  for (const col of COLECOES_BACKUP) {
    const snap = await getDocs(collection(db, col));
    dadosBackup.colecoes[col] = snap.docs.map((d) => ({ id: d.id, ...jsonSeguro(d.data()) }));
    dadosBackup.contagens[col] = snap.size;
  }
  const cfgs = await getDocs(collection(db, 'config'));
  dadosBackup.colecoes.config = cfgs.docs.map((d) => ({ id: d.id, ...jsonSeguro(d.data()) }));
  dadosBackup.contagens.config = cfgs.size;
  const url = URL.createObjectURL(new Blob([JSON.stringify(dadosBackup, null, 1)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = `backup-portal-${hoje()}.json`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast(`Backup baixado: ${Object.entries(dadosBackup.contagens).map(([k, n]) => `${k} ${n}`).join(', ')}`);
}
async function verAuditoria() {
  const snap = await getDocs(query(collection(db, 'auditoria'), orderBy('em', 'desc'), limit(100)));
  const linhas = snap.docs.map((d) => d.data());
  abrirModal(`<h2>Auditoria (últimos 100)</h2><div class="tab-wrap"><table><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>Onde</th><th>Motivo / protocolo</th></tr>
    ${linhas.map((a) => `<tr><td>${dtFmt(a.em)}</td><td>${esc(a.nome || a.uid)}</td><td>${esc(rotulo(a.acao))}</td><td>${esc(a.colecao)}<div class="mut">${esc(a.docId)}</div></td>
      <td>${esc(a.motivo || '')}${a.protocolo ? `<div class="mut">Protocolo ${esc(a.protocolo)}</div>` : ''}</td></tr>`).join('') || '<tr><td colspan="5">Nenhum registro.</td></tr>'}</table></div>`);
}

VIEWS.admin = async (v) => {
  const [us, vendas, sols, rod] = await Promise.all([
    getDocs(collection(db, 'users')),
    S.empId ? getDocs(query(collection(db, 'vendas'), where('status', '==', 'em_analise'))) : { docs: [] },
    S.empId ? getDocs(query(collection(db, 'solicitacoes'), where('status', '==', 'pendente'))) : { docs: [] },
    S.empId ? getDoc(doc(db, 'config', `rodizio_${S.empId}`)) : null
  ]);
  const users = us.docs.map((d) => ({ id: d.id, ...d.data() }));
  sincronizarDiretorio(users).catch(() => toast('Diretório da equipe não sincronizado. Confira se as regras do Firestore foram publicadas.', true));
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
      <div class="mut">${esc(x.cliente)} — ${esc(x.motivo)}${x.plano ? ` · simulação: ${esc(nomePlano(x.plano, c))}${x.entradaPct ? `, entrada ${pctTxt(x.entradaPct)}` : ''}` : ''}</div>
      <div class="linha"><button data-sa="${x.id}">Aprovar</button><button class="perigo" data-sr="${x.id}">Recusar</button></div></div>`).join('') || (vs.length ? '' : '<p class="mut">Nada pendente.</p>')}
  </div>
  <div class="card"><h2>Distribuir lead (rodízio)</h2><form id="fl"><div class="grid">
    <label>Nome<input name="nome" required></label><label>WhatsApp<input name="telefone" required></label>
    <label>Origem<select name="origem">${optSel(ORIGENS, 'Instagram (tráfego pago)')}</select></label><label>ID tráfego<input name="idTrafego" placeholder="ex.: IG-REELS-12"></label>
    <label>Interesse<input name="interesse"></label></div>
    <label>Observação<input name="obs"></label>
    <label>Corretor<select name="corretor"><option value="">Próximo do rodízio</option>${corretores.map((u) => `<option value="${u.id}">${esc(u.nome || u.email)}</option>`).join('')}</select></label>
    <button>Criar e distribuir</button></form>
    <h3>Corretores no rodízio de ${esc(c.nome)}</h3>
    ${corretores.map((u) => `<label><input type="checkbox" style="width:auto" data-rod="${u.id}" ${fila.includes(u.id) ? 'checked' : ''}> ${esc(u.nome || u.email)}</label>`).join('') || '<p class="mut">Nenhum corretor ativo.</p>'}
  </div>
  <div class="card"><h2>Backup e auditoria</h2>
    <p class="mut">O backup baixa um arquivo JSON com clientes, usuários, agenda, pré-cadastros, lotes, vendas, reservas e a configuração do CRM. <b>Contém dados pessoais:</b> guarde só em local restrito, nunca no repositório, e-mail ou grupos. Faça antes de mudanças grandes.</p>
    <div class="linha"><button id="bkp">Baixar backup (JSON)</button><button class="sec" id="aud">Ver auditoria (últimos 100)</button></div></div>
  <div class="card"><h2>Usuários do portal</h2><p class="mut">"Equipe interna" vê o CRM; "Corretor parceiro" não. Aprovar dá acesso como corretor parceiro.</p><div class="tab-wrap"><table><tr><th>Nome</th><th>Contato</th><th>CRECI</th><th>Parceria</th><th>Situação</th><th></th></tr>
    ${users.map((u) => `<tr><td>${esc(u.nome)}</td><td>${esc(u.email)}<div class="mut">${esc(u.telefone)}</div></td><td>${esc(u.creci)}</td>
      <td>${(u.parcerias || []).map((p) => esc(nomeParceria(p))).join('<br>') || '<span class="mut">—</span>'}</td>
      <td>${u.role === 'pendente' ? '<span class="tag reservado">pendente</span>' : !u.ativo ? '<span class="tag vendido">inativo</span>'
        : u.id === S.user.uid ? '<span class="tag disponivel">administrador</span>' : `<select data-papel="${u.id}" aria-label="Papel">${PAPEIS.map(([k, n]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${n}</option>`).join('')}</select>`}</td>
      <td><div class="linha"><button class="sec" data-uedit="${u.id}">Editar</button>${u.id === S.user.uid ? '' : `${u.ativo ? `<button class="perigo" data-off="${u.id}">Desativar</button>` : `<button data-on="${u.id}">Aprovar</button>`}<button class="sec" data-udel="${u.id}">Excluir</button>`}</div></td></tr>`).join('')}
  </table></div></div>
  ${S.empId ? `<div class="card"><h2>Importar / atualizar lotes</h2>
    <p class="mut">Uma linha por lote: <code>quadra;lote;area;preco;status</code> (status: disponivel, reservado ou vendido). Pode colar direto do Google Sheets (colunas separadas por tab). Preço vazio aparece como "Preço a confirmar". Para ajustar um lote só, toque nele na aba Disponibilidade e use "Editar lote".</p>
    <textarea id="csv" placeholder="A;1;360;89900;disponivel"></textarea><button id="imp">Importar</button></div>
  <div class="card"><h2>Importar clientes da planilha CRM</h2>
    <p class="mut">Abra a PLANILHA CRM, selecione da linha do cabeçalho (ID, DATA…) até o último cliente, copie e cole abaixo. Cada cliente vai para o empreendimento da coluna EMPREENDIMENTO; reimportar atualiza pelo ID, sem duplicar. O corretor é ligado pelo nome cadastrado no portal.</p>
    <textarea id="crm-colar" placeholder="ID	DATA DE ULTIMO CONTATO	NOME DO CLIENTE	…"></textarea><button id="imp-crm">Importar clientes</button></div>
  ${S.empId === 'paraiso-prime' ? `<div class="card"><h2>Tabela de vendas oficial (colar do Excel)</h2>
    <p class="mut">Abra a planilha "TABELA GERAL", selecione as linhas dos lotes (da coluna QUADRA até "COM ANUAIS" de 10 anos), copie e cole abaixo. Cabeçalhos são ignorados.
    Os lotes da tabela ficam <b>disponíveis</b> com preço, entrada e parcelas oficiais. Lotes com reserva ativa não mudam de situação.</p>
    <textarea id="tabela-vendas" placeholder="A1	2	450	90	40500	2700	37800	673,33	590	1000	468,67	388	800"></textarea>
    <label><input type="checkbox" id="ausentes-vendidos" style="width:auto" checked> Marcar como <b>vendido</b> todo lote do mapa que não estiver na tabela</label>
    <button id="imp-tabela">Importar tabela de vendas</button></div>` : ''}
  <div class="card"><h2>Regras do empreendimento</h2><form id="fc"><div class="grid">
    <label>Nome<input name="nome" value="${esc(c.nome)}"></label>
    <label>Visível aos corretores<select name="ativo"><option value="true" ${c.ativo ? 'selected' : ''}>Sim</option><option value="false" ${c.ativo ? '' : 'selected'}>Não</option></select></label>
    <label>Entrada mínima %<input name="entradaMinPct" value="${c.entradaMinPct}"></label>
    <label>Máx. parcelas sem juros<input name="parcelasSemJurosMax" value="${c.parcelasSemJurosMax}"></label>
    <label>Meses do financiamento<input name="financiamentoMeses" value="${c.financiamentoMeses}"></label>
    <label>Juros a.m. financiamento %<input name="taxaMensal" value="${c.taxaMensal}"></label>
    <label>Validade da reserva (h)<input name="reservaHoras" value="${c.reservaHoras}"></label>
    <label>Super meta (lotes)<input name="superMetaLotes" value="${c.superMetaLotes}"></label>
    <label>Super meta (dias)<input name="superMetaDias" value="${c.superMetaDias}"></label>
    <label>Planos exibidos (meses, separados por vírgula)<input name="planos" value="${esc((c.planos || []).join(', '))}"></label>
    <label>Degraus de entrada % (separe com ;)<input name="degrausEntrada" value="${esc((c.degrausEntrada || []).map((d) => String(d).replace('.', ',')).join('; '))}"></label>
    <label>Desconto à vista %<input name="descontoAvistaPct" value="${c.descontoAvistaPct ?? 0}"></label>
    <label>Desconto ${c.parcelasSemJurosMax}x sem juros %<input name="descontoParceladoPct" value="${c.descontoParceladoPct ?? 0}"></label>
    <label>Entrada mínima no ${c.parcelasSemJurosMax}x %<input name="parceladoEntradaMinPct" value="${c.parceladoEntradaMinPct ?? 50}"></label>
    <label>Validade da condição especial (h)<input name="validadeCondicaoHoras" value="${c.validadeCondicaoHoras ?? 48}"></label>
    <label>Validade da proposta (dias)<input name="validadePropostaDias" value="${c.validadePropostaDias ?? 3}"></label></div>
    <p class="mut">Desconto automático só à vista e no ${c.parcelasSemJurosMax}x (com a entrada mínima abaixo). Financiado não tem desconto; qualquer condição acima disso é pedida no portal e aprovada pela coordenação.</p>
    <label>Nota de reajuste (aparece no rodapé da tabela, na simulação e na proposta)<textarea name="notaReajuste">${esc(c.notaReajuste)}</textarea></label>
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
  on('[data-on]', (b) => updateDoc(doc(db, 'users', b.dataset.on), { role: 'corretor', ativo: true }).then(sincronizarTodos).then(render));
  v.querySelectorAll('[data-papel]').forEach((sel) => (sel.onchange = () => updateDoc(doc(db, 'users', sel.dataset.papel), { role: sel.value })
    .then(sincronizarTodos).then(() => toast(`Papel alterado para ${PAPEIS.find(([k]) => k === sel.value)[1]}`)).catch(falha)));
  on('[data-off]', async (b) => {
    const u = users.find((x) => x.id === b.dataset.off);
    const m = await confirmar({ titulo: `Desativar o acesso de ${u.nome || u.email}?`, texto: 'A pessoa não entra mais no portal. Dá para reativar depois em "Aprovar".', botao: 'Desativar', motivo: 'obrigatorio' });
    if (!m) return;
    const bt = writeBatch(db);
    bt.update(doc(db, 'users', u.id), { ativo: false });
    auditar(bt, { acao: 'desativacao', colecao: 'users', docId: u.id, antes: { role: u.role }, motivo: m.motivo });
    await bt.commit(); await sincronizarTodos(); render();
  });
  on('[data-uedit]', async (b) => {
    const u = users.find((x) => x.id === b.dataset.uedit);
    abrirModal(`<h2>Editar ${esc(u.nome || u.email)}</h2><form id="fue"><div class="grid">
      <label>Nome<input name="nome" required value="${esc(u.nome)}"></label><label>Telefone<input name="telefone" value="${esc(u.telefone)}"></label>
      <label>CRECI<input name="creci" value="${esc(u.creci)}"></label></div><button>Salvar</button></form>`, (d) => {
      $('#fue', d).onsubmit = async (e2) => {
        e2.preventDefault();
        const f = dados(e2.target);
        await updateDoc(doc(db, 'users', u.id), { nome: f.nome, telefone: f.telefone, creci: f.creci }).then(sincronizarTodos)
          .then(() => { toast('Dados atualizados'); fecharModal(); render(); }).catch(falha);
      };
    });
  });
  on('[data-udel]', async (b) => {
    const u = users.find((x) => x.id === b.dataset.udel);
    const m = await confirmar({ titulo: 'Excluir cadastro de usuário', texto: 'O cadastro é apagado (nome, telefone, CRECI). Os clientes dele no CRM continuam com o nome do corretor registrado. Se a pessoa entrar de novo, cai como pendente. A conta de login fica no Firebase Authentication (remova lá, se for o caso).', digitar: u.nome || u.email, botao: 'Excluir cadastro', motivo: 'obrigatorio' });
    if (!m) return;
    const bt = writeBatch(db);
    bt.delete(doc(db, 'users', u.id));
    bt.delete(doc(db, 'diretorio', u.id));
    auditar(bt, { acao: 'exclusao', colecao: 'users', docId: u.id, antes: { role: u.role }, motivo: m.motivo });
    await bt.commit(); toast('Cadastro excluído'); render();
  });
  if ($('#bkp')) $('#bkp').onclick = () => baixarBackup().catch(falha);
  if ($('#aud')) $('#aud').onclick = () => verAuditoria().catch(falha);
  on('[data-va]', async (b) => {
    const x = vs.find((y) => y.id === b.dataset.va);
    const bt = writeBatch(db);
    bt.update(doc(db, 'vendas', x.id), { status: 'aprovada', aprovadoEm: serverTimestamp(), aprovadoPor: S.user.uid });
    bt.update(doc(db, 'lotes', x.loteId), { status: 'vendido', reservaAte: null });
    await bt.commit(); toast('Venda aprovada'); render();
  });
  const recusar = async (col, id) => {
    const m = await confirmar({ titulo: 'Recusar', texto: 'O corretor verá o motivo.', botao: 'Recusar', motivo: 'obrigatorio' });
    if (!m) return;
    const bt = writeBatch(db);
    bt.update(doc(db, col, id), { status: 'recusada', resposta: m.motivo });
    auditar(bt, { acao: 'recusa', colecao: col, docId: id, motivo: m.motivo });
    await bt.commit(); toast('Recusada'); render();
  };
  on('[data-vr]', (b) => recusar('vendas', b.dataset.vr));
  on('[data-sr]', (b) => recusar('solicitacoes', b.dataset.sr));
  on('[data-sa]', (b) => updateDoc(doc(db, 'solicitacoes', b.dataset.sa), {
    status: 'aprovada', resposta: 'Aprovado', aprovadoPor: S.user.uid, aprovadoEm: serverTimestamp(),
    validoAte: Timestamp.fromMillis(Date.now() + num(c.validadeCondicaoHoras || 48) * 3600e3)
  }).then(() => { toast(`Condição aprovada por ${c.validadeCondicaoHoras || 48}h`); render(); }));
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
        emp: S.empId, nome: f.nome, telefone: f.telefone.replace(/\D/g, ''), origem: f.origem, idTrafego: (f.idTrafego || '').trim(), interesse: f.interesse, obs: f.obs,
        dataUltimoContato: hoje(),
        status: 'novo', notas: '', corretorUid, corretorNome: nomeDe(corretorUid), criadoEm: serverTimestamp()
      });
      toast(`Lead enviado para ${nomeDe(corretorUid)}`);
      e.target.reset();
    } catch (err) { falha(err); }
  };
  if ($('#imp-crm')) $('#imp-crm').onclick = async () => {
    const leads = lerPlanilhaCRM($('#crm-colar').value);
    if (!leads.length) return toast('Não achei o cabeçalho "NOME DO CLIENTE". Copie a partir da linha do cabeçalho.', true);
    const semEmp = leads.filter((l) => !l.emp).length;
    const ativos = users.filter((u) => u.ativo && u.role !== 'pendente');
    const acharCorretor = (nome) => {
      const n = String(nome || '').trim().toLowerCase();
      return n ? ativos.find((u) => String(u.nome || '').toLowerCase().split(' ')[0] === n.split(' ')[0]) : null;
    };
    if (!await confirmar({ titulo: 'Importar clientes', texto: `${leads.length} cliente(s) serão importados${semEmp ? ` (${semEmp} sem empreendimento irão para ${c.nome})` : ''}. Clientes já existentes pelo ID são atualizados.`, botao: 'Importar', perigo: false })) return;
    try {
      let semCorretor = 0;
      for (let i = 0; i < leads.length; i += 400) {
        const b = writeBatch(db);
        leads.slice(i, i + 400).forEach((l) => {
          const u = acharCorretor(l.corretorNome);
          if (!u) semCorretor++;
          const id = l.crmId ? `crm_${l.crmId.replace(/[^\w-]/g, '')}` : doc(collection(db, 'leads')).id;
          b.set(doc(db, 'leads', id), {
            ...l, emp: l.emp || S.empId, corretorUid: u?.id || null, corretorNome: u ? u.nome || u.email : l.corretorNome,
            notas: '', importadoEm: serverTimestamp(), criadoEm: serverTimestamp()
          }, { merge: true });
        });
        await b.commit();
      }
      toast(`${leads.length} cliente(s) importados${semCorretor ? `; ${semCorretor} sem corretor no portal (atribua no CRM)` : ''}.`);
      $('#crm-colar').value = '';
    } catch (err) { falha(err); }
  };
  if ($('#imp-tabela')) $('#imp-tabela').onclick = async () => {
    const linhas = lerTabelaVendas($('#tabela-vendas').value);
    if (!linhas.length) return toast('Nenhuma linha de lote reconhecida. Copie a partir da coluna QUADRA.', true);
    const { ops, resumo } = planejarTabelaPP(linhas, S.lotes.filter((l) => l.emp === S.empId),
      { emp: S.empId, marcarAusentes: $('#ausentes-vendidos').checked });
    if (!await confirmar({ titulo: 'Importar tabela de vendas', texto: `${resumo.disponiveis} lote(s) ficarão disponíveis com a tabela oficial${resumo.vendidos ? ` e ${resumo.vendidos} lote(s) serão marcados como VENDIDOS` : ''}${resumo.reservasMantidas ? ` (${resumo.reservasMantidas} reserva(s) mantida(s))` : ''}${resumo.vendidosMantidos ? `; ${resumo.vendidosMantidos} lote(s) já vendido(s) continuam vendidos` : ''}.`, botao: 'Importar tabela', perigo: false })) return;
    try {
      for (let i = 0; i < ops.length; i += 400) {
        const b = writeBatch(db);
        ops.slice(i, i + 400).forEach(([id, d]) => b.set(doc(db, 'lotes', id), d, { merge: true }));
        await b.commit();
      }
      toast(`Tabela importada: ${resumo.disponiveis} disponíveis, ${resumo.vendidos} vendidos${resumo.reservasMantidas ? `, ${resumo.reservasMantidas} reserva(s) mantida(s)` : ''}${resumo.vendidosMantidos ? `, ${resumo.vendidosMantidos} vendido(s) mantido(s)` : ''}.`);
      $('#tabela-vendas').value = '';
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
      notaReajuste: f.notaReajuste.trim(), planos: f.planos.split(',').map(num).filter((m) => m > 0),
      degrausEntrada: f.degrausEntrada.split(';').map(num).filter((m) => m > 0).sort((a, b) => a - b),
      ...Object.fromEntries(['descontoAvistaPct', 'descontoParceladoPct', 'parceladoEntradaMinPct', 'validadeCondicaoHoras', 'validadePropostaDias'].map((k) => [k, num(f[k])])),
      ...Object.fromEntries(['entradaMinPct', 'parcelasSemJurosMax', 'financiamentoMeses', 'taxaMensal', 'reservaHoras', 'superMetaLotes', 'superMetaDias'].map((k) => [k, num(f[k])]))
    };
    await setDoc(doc(db, 'empreendimentos', S.empId), novo, { merge: true }).catch(falha);
    S.emps[S.empId] = { ...S.emps[S.empId], ...novo };
    toast('Regras salvas');
  };
};

// Admin ajusta um lote sem reimportar a planilha.
function formEditarLote(l) {
  abrirModal(`<h2>Editar Q${esc(l.quadra)} L${esc(l.lote)}</h2>
    <form id="fe"><div class="grid">
      <label>Área m²<input name="area" inputmode="decimal" value="${esc(l.area)}"></label>
      <label>Frente m<input name="frente" inputmode="decimal" value="${esc(l.frente ?? '')}"></label>
      <label>Fundo m<input name="fundo" inputmode="decimal" value="${esc(l.fundo ?? '')}"></label>
      <label>Lateral esquerda m<input name="latEsq" inputmode="decimal" value="${esc(l.latEsq ?? '')}"></label>
      <label>Lateral direita m<input name="latDir" inputmode="decimal" value="${esc(l.latDir ?? '')}"></label>
      <label>Preço (vazio = a confirmar)<input name="preco" inputmode="decimal" value="${num(l.preco) > 0 ? esc(l.preco) : ''}"></label>
      <label>Situação<select name="status">${Object.entries(STATUS_LOTE).map(([k, n]) => `<option value="${k}" ${l.status === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    </div><div class="linha"><button>Salvar lote</button>
      <button type="button" class="perigo" id="le-del" ${l.status === 'disponivel' ? '' : 'disabled title="Só lote disponível pode ser excluído"'}>Excluir lote</button></div></form>`, (d) => {
    $('#le-del', d).onclick = async () => {
      const m = await confirmar({ titulo: `Excluir Q${l.quadra} L${l.lote}?`, texto: 'O lote sai do portal (mapa, tabela e simulador). Para voltar, é preciso importar de novo.', digitar: `Q${l.quadra} L${l.lote}`, botao: 'Excluir lote', motivo: 'obrigatorio' });
      if (!m) return;
      const bt = writeBatch(db);
      bt.delete(doc(db, 'lotes', l.id));
      auditar(bt, { acao: 'exclusao', colecao: 'lotes', docId: l.id, antes: { quadra: l.quadra, lote: l.lote, area: l.area, status: l.status }, motivo: m.motivo });
      await bt.commit().then(() => toast('Lote excluído')).catch(falha);
    };
    $('#fe', d).onsubmit = async (e) => {
      e.preventDefault();
      const f = dados(e.target);
      const novo = { area: num(f.area), preco: num(f.preco), status: f.status };
      for (const k of ['frente', 'fundo', 'latEsq', 'latDir']) novo[k] = num(f[k]) > 0 ? num(f[k]) : null; // vazio = sem medida (mostra só a área)
      if (f.status === 'disponivel') Object.assign(novo, { reservaPor: null, reservaNome: null, reservaAte: null });
      await updateDoc(doc(db, 'lotes', l.id), novo).then(() => { toast('Lote atualizado'); fecharModal(); }).catch(falha);
    };
  });
}
