// CRM do portal (puro, testado em crm.test.mjs): funil, qualificação, importação da planilha antiga e painel por ID de tráfego.
import { num } from './regras.js';

export const FUNIL = ['novo', 'em_atendimento', 'visita_agendada', 'visitou', 'proposta', 'aguardando_sinal', 'convertido', 'perdido'];
export const ROTULO_STATUS = {
  novo: 'Novo', em_atendimento: 'Em atendimento', visita_agendada: 'Visita agendada', visitou: 'Visitou',
  proposta: 'Proposta', aguardando_sinal: 'Aguardando sinal', convertido: 'Vendido', perdido: 'Perdido'
};
export const ORIGENS = ['Tráfego pago', 'Instagram', 'Indicação', 'Orgânico', 'Site', 'Outros'];
export const PERFIS = ['Lazer', 'Investimento', 'Moradia', 'Sem info'];
export const TEMPERATURAS = ['Fria', 'Morna', 'Quente'];
export const SCORE_QUALIFICADO = 7;

// Lead qualificado = temperatura quente ou score alto (regra da gestão comercial).
export const qualificado = (l) => l.temperatura === 'Quente' || num(l.score) >= SCORE_QUALIFICADO;
const etapa = (s) => FUNIL.indexOf(s);
export const chegouEm = (l, s) => l.status !== 'perdido' && etapa(l.status) >= etapa(s);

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
const ORIGEM_PLANILHA = { 'TRAFEGO PAGO': 'Tráfego pago', INSTAGRAM: 'Instagram', INDICACAO: 'Indicação', ORGANICO: 'Orgânico', SITE: 'Site' };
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
export function painelTrafego(leads, chave = (l) => l.idTrafego || '(sem ID)') {
  const g = new Map();
  for (const l of leads) {
    const k = chave(l);
    const x = g.get(k) || { chave: k, leads: 0, qualificados: 0, visitas: 0, propostas: 0, vendas: 0, perdidos: 0 };
    x.leads++;
    if (qualificado(l)) x.qualificados++;
    if (chegouEm(l, 'visitou')) x.visitas++;
    if (chegouEm(l, 'proposta')) x.propostas++;
    if (l.status === 'convertido') x.vendas++;
    if (l.status === 'perdido') x.perdidos++;
    g.set(k, x);
  }
  return [...g.values()].map((x) => ({ ...x, conversao: x.leads ? (x.vendas / x.leads) * 100 : 0 }))
    .sort((a, b) => b.vendas - a.vendas || b.qualificados - a.qualificados || b.leads - a.leads);
}
