// CRM do portal (puro, testado em crm.test.mjs): funil, qualificação, importação da planilha antiga e painel por ID de tráfego.
import { num } from './regras.js';

export const FUNIL = ['novo', 'em_atendimento', 'visita_agendada', 'visitou', 'proposta', 'aguardando_sinal', 'convertido', 'perdido'];
export const ROTULO_STATUS = {
  novo: 'Novo', em_atendimento: 'Em atendimento', visita_agendada: 'Visita agendada', visitou: 'Visitou',
  proposta: 'Proposta', aguardando_sinal: 'Aguardando sinal', convertido: 'Vendido', perdido: 'Perdido'
};
export const ORIGENS = ['Instagram (orgânico)', 'Instagram (tráfego pago)', 'OLX', 'Indicação', 'Site', 'Outros'];
// Valores antigos (leads já cadastrados e planilhas): Instagram e Orgânico eram a mesma origem; Tráfego pago era o do Instagram.
const ORIGENS_ANTIGAS = ['Tráfego pago', 'Instagram', 'Indicação', 'Orgânico', 'Site', 'Outros'];
const MAPA_ORIGEM_ANTIGA = { instagram: 'Instagram (orgânico)', organico: 'Instagram (orgânico)', trafego_pago: 'Instagram (tráfego pago)' };
export const PERFIS = ['Lazer', 'Investimento', 'Moradia', 'Sem info'];
export const TEMPERATURAS = ['Fria', 'Morna', 'Quente'];
export const SCORE_QUALIFICADO = 7;

// Listas do CRM personalizáveis pelo Admin (documento config/crm). "Vendido" e "Perdido" são fixos no fim do funil.
export const CRM_PADRAO = {
  funil: FUNIL.map((k) => ({ k, n: ROTULO_STATUS[k] })), temperaturas: TEMPERATURAS, origens: ORIGENS, perfis: PERFIS,
  interesses: [], corretoresExtras: [], diasParaPerdido: 20
};
export const slug = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
// Converte um valor antigo de origem para o atual; valores novos ou desconhecidos passam sem mudar.
export const origemAtual = (v) => MAPA_ORIGEM_ANTIGA[slug(v ?? '')] || String(v ?? '').trim();
function origensConfig(lista) {
  if (!(Array.isArray(lista) && lista.length)) return CRM_PADRAO.origens;
  const l = lista.map((x) => String(x).trim()).filter(Boolean);
  if (!l.length) return CRM_PADRAO.origens;
  if (l.length === ORIGENS_ANTIGAS.length && l.every((x, i) => x === ORIGENS_ANTIGAS[i])) return ORIGENS; // lista padrão antiga: troca pela nova (com OLX)
  return [...new Set(l.map(origemAtual))];
}
const listaTexto = (v, padrao) => (Array.isArray(v) && v.length ? v.map((x) => String(x).trim()).filter(Boolean) : padrao);

export function configCRM(doc = {}) {
  const porNome = new Map(CRM_PADRAO.funil.map((e) => [slug(e.n), e.k]));
  let funil = Array.isArray(doc.funil) && doc.funil.length
    ? doc.funil.map((e) => (typeof e === 'string' ? { k: porNome.get(slug(e)) || slug(e), n: e.trim() } : e)).filter((e) => e.k && e.n)
    : CRM_PADRAO.funil;
  funil = funil.filter((e) => !['convertido', 'perdido'].includes(e.k));
  funil.push({ k: 'convertido', n: 'Vendido' }, { k: 'perdido', n: 'Perdido' });
  return {
    funil,
    temperaturas: listaTexto(doc.temperaturas, CRM_PADRAO.temperaturas),
    origens: origensConfig(doc.origens),
    perfis: listaTexto(doc.perfis, CRM_PADRAO.perfis),
    interesses: listaTexto(doc.interesses, []),
    corretoresExtras: listaTexto(doc.corretoresExtras, []),
    diasParaPerdido: num(doc.diasParaPerdido) > 0 ? num(doc.diasParaPerdido) : CRM_PADRAO.diasParaPerdido
  };
}
// Etapas do funil digitadas pelo Admin, uma por linha. "Nome atual => Novo nome" renomeia mantendo a chave,
// para os clientes que já estão nessa etapa não se perderem.
export function lerFunil(linhas, atual = CRM_PADRAO.funil) {
  const porNome = new Map(atual.map((e) => [slug(e.n), e]));
  return linhas.map((linha) => {
    const [a, b] = String(linha).split('=>').map((x) => x.trim());
    const nome = b || a;
    const antiga = porNome.get(slug(a));
    return antiga ? { k: antiga.k, n: nome } : { k: slug(nome), n: nome };
  }).filter((e) => e.k && e.n);
}
// Etapas removidas do funil que ainda têm clientes (a gravação deve ser bloqueada).
export function etapasEmUso(leads, funilAntigo, funilNovo) {
  const novas = new Set(funilNovo.map((e) => e.k));
  return funilAntigo.filter((e) => !novas.has(e.k))
    .map((e) => ({ n: e.n, qtd: leads.filter((l) => (l.status || 'novo') === e.k).length })).filter((x) => x.qtd > 0);
}
export const rotuloStatus = (k, cfg = CRM_PADRAO) => cfg.funil.find((e) => e.k === k)?.n || ROTULO_STATUS[k] || k || '—';

// Lead qualificado = temperatura quente ou score alto (regra da gestão comercial).
export const qualificado = (l) => l.temperatura === 'Quente' || num(l.score) >= SCORE_QUALIFICADO;

// Em andamento por até N dias sem contato (padrão 20); depois disso conta como perdido, até alguém registrar novo contato.
export function statusEfetivo(l, cfg = CRM_PADRAO, hoje = new Date()) {
  if (['convertido', 'perdido'].includes(l.status)) return l.status;
  const d = diasSemContato(l, hoje);
  return d !== null && d > cfg.diasParaPerdido ? 'perdido' : l.status || 'novo';
}
export const perdidoPorPrazo = (l, cfg = CRM_PADRAO, hoje = new Date()) => l.status !== 'perdido' && statusEfetivo(l, cfg, hoje) === 'perdido';
export const emAndamento = (l, cfg = CRM_PADRAO, hoje = new Date()) => !['convertido', 'perdido'].includes(statusEfetivo(l, cfg, hoje));
export function chegouEm(l, s, cfg = CRM_PADRAO, hoje = new Date()) {
  const ef = statusEfetivo(l, cfg, hoje);
  const ordem = cfg.funil.map((e) => e.k);
  if (ef === 'convertido') return ordem.includes(s);
  return ef !== 'perdido' && ordem.indexOf(ef) >= ordem.indexOf(s) && ordem.indexOf(s) >= 0;
}

export function diasSemContato(l, hoje = new Date()) {
  const d = l.dataUltimoContato ? new Date(`${l.dataUltimoContato}T12:00:00`) : null;
  return d && !Number.isNaN(d.getTime()) ? Math.max(0, Math.floor((hoje - d) / 864e5)) : null;
}

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

// TSV colado do Google Sheets/Excel: células com quebra de linha vêm entre aspas.
export function lerTSV(texto) {
  const linhas = []; let linha = []; let cel = ''; let aspas = false;
  const t = String(texto || '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (aspas) {
      if (ch === '"' && t[i + 1] === '"') { cel += '"'; i++; } else if (ch === '"') aspas = false; else cel += ch;
    } else if (ch === '"' && cel === '') aspas = true;
    else if (ch === '\t') { linha.push(cel); cel = ''; } else if (ch === '\n') { linha.push(cel); linhas.push(linha); linha = []; cel = ''; } else cel += ch;
  }
  if (cel !== '' || linha.length) { linha.push(cel); linhas.push(linha); }
  return linhas;
}

const STATUS_PLANILHA = {
  NOVO: 'novo', 'EM ATENDIMENTO': 'em_atendimento', 'VISITA AGENDADA': 'visita_agendada', VISITOU: 'visitou', PROPOSTA: 'proposta',
  'AGUARDANDO SINAL': 'aguardando_sinal', VENDIDO: 'convertido', CONVERTIDO: 'convertido', FECHADO: 'convertido', PERDIDO: 'perdido'
};
const EMP_PLANILHA = { 'AGUAS DO VALE': 'aguas-do-vale', 'PARAISO PRIME': 'paraiso-prime', 'ALUGUEIS': 'alugueis-imoveis', 'IMOVEIS': 'alugueis-imoveis' };
const ORIGEM_PLANILHA = { 'TRAFEGO PAGO': 'Instagram (tráfego pago)', INSTAGRAM: 'Instagram (orgânico)', INDICACAO: 'Indicação', ORGANICO: 'Instagram (orgânico)', OLX: 'OLX', SITE: 'Site' };
const TEMP_PLANILHA = { FRIA: 'Fria', FRIO: 'Fria', MORNA: 'Morna', MORNO: 'Morna', QUENTE: 'Quente' };
const titulo = (s) => (s ? s.charAt(0) + s.slice(1).toLowerCase() : '');

const dataISO = (s) => {
  const m = String(s || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
};

// Linhas da PLANILHA CRM (com o cabeçalho) -> leads do portal. Colunas achadas pelo nome do cabeçalho.
export function lerPlanilhaCRM(texto) {
  const linhas = lerTSV(texto);
  const iCab = linhas.findIndex((l) => l.some((c) => norm(c) === 'NOME DO CLIENTE'));
  if (iCab < 0) return [];
  const cab = linhas[iCab].map(norm);
  const col = (...nomes) => cab.findIndex((c) => nomes.some((n) => c.startsWith(n)));
  const C = {
    id: col('ID'), data: col('DATA DE ULTIMO CONTATO', 'DATA'), nome: col('NOME DO CLIENTE'), interesse: col('INTERESSE'), tel: col('TELEFONE'),
    emp: col('EMPREENDIMENTO'), valor: col('VALOR PROPOSTO'), origem: col('ORIGEM'), perfil: col('PERFIL'), status: col('ESTADO', 'STATUS'),
    motivo: col('MOTIVO'), pagamento: col('PAGAMENTO'), temp: col('TEMPERATURA'), score: col('SCORE'), corretor: col('CORRETOR'),
    repasse: col('STATUS REPASSE'), trafego: col('ID TRAFEGO')
  };
  const v = (l, k) => (C[k] >= 0 ? String(l[C[k]] ?? '').trim() : '');
  return linhas.slice(iCab + 1).filter((l) => v(l, 'nome')).map((l) => ({
    crmId: v(l, 'id'),
    nome: v(l, 'nome'),
    telefone: v(l, 'tel').replace(/\D/g, ''),
    interesse: v(l, 'interesse'),
    emp: EMP_PLANILHA[norm(v(l, 'emp'))] || '',
    valorProposto: num(v(l, 'valor')),
    origem: ORIGEM_PLANILHA[norm(v(l, 'origem'))] || (v(l, 'origem') ? 'Outros' : ''),
    perfil: PERFIS.find((p) => norm(p) === norm(v(l, 'perfil'))) || (v(l, 'perfil') ? 'Sem info' : ''),
    status: STATUS_PLANILHA[norm(v(l, 'status'))] || 'em_atendimento',
    motivo: v(l, 'motivo'),
    pagamento: v(l, 'pagamento'),
    temperatura: TEMP_PLANILHA[norm(v(l, 'temp'))] || '',
    score: v(l, 'score') ? num(v(l, 'score')) : null,
    corretorNome: titulo(v(l, 'corretor')),
    statusRepasse: v(l, 'repasse'),
    idTrafego: v(l, 'trafego'),
    dataUltimoContato: dataISO(v(l, 'data'))
  }));
}

// Painel de conversão por ID de tráfego (ou outra chave): leads, qualificados, visitas, propostas e vendas.
export function painelTrafego(leads, chave = (l) => l.idTrafego || '(sem ID)', cfg = CRM_PADRAO, hoje = new Date()) {
  const g = new Map();
  for (const l of leads) {
    const k = chave(l);
    const x = g.get(k) || { chave: k, leads: 0, qualificados: 0, visitas: 0, propostas: 0, vendas: 0, perdidos: 0 };
    x.leads++;
    if (qualificado(l)) x.qualificados++;
    const ef = statusEfetivo(l, cfg, hoje);
    if (chegouEm(l, 'visitou', cfg, hoje)) x.visitas++;
    if (chegouEm(l, 'proposta', cfg, hoje)) x.propostas++;
    if (ef === 'convertido') x.vendas++;
    if (ef === 'perdido') x.perdidos++;
    g.set(k, x);
  }
  return [...g.values()].map((x) => ({ ...x, conversao: x.leads ? (x.vendas / x.leads) * 100 : 0 }))
    .sort((a, b) => b.vendas - a.vendas || b.qualificados - a.qualificados || b.leads - a.leads);
}
