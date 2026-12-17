import test from 'node:test';
import assert from 'node:assert/strict';
import { origemAtual, ORIGENS, lerTSV, lerPlanilhaCRM, painelTrafego, qualificado, diasSemContato, chegouEm, statusEfetivo, configCRM, rotuloStatus, lerFunil, etapasEmUso, CRM_PADRAO } from './public/crm.js';

const cab = ['ID', 'DATA DE ULTIMO CONTATO', 'NOME DO CLIENTE', '"INTERESSE \n(LOTE / QUADRA)"', 'TELEFONE', 'EMPREENDIMENTO', 'VALOR PROPOSTO',
  'ORIGEM', 'PERFIL', 'ESTADO/STATUS', 'MOTIVO DE NAO FECHAMENTO', 'DIAS SEM CONTATO', 'PAGAMENTO / PRAZO', 'TEMPERATURA', 'SCORE',
  'CORRETOR', 'STATUS REPASSE', 'LINK WHATSAPP CORRETOR', 'ID TRÁFEGO'].join('\t');
const linha1 = ['1', '09/10/2026', 'Cliente Um', 'F7-09', '55 81 99999-0001', 'AGUAS DO VALE', 'R$ 55.000,00', 'INSTAGRAM', 'LAZER', 'VISITOU',
  '"Indecisão entre\nempreendimentos"', '55', '', 'QUENTE', '', 'JAM', '', '📲 Abrir WhatsApp', 'AD-07'].join('\t');
const linha2 = ['2', '13/10/2026', 'Cliente Dois', '', '5587900000002', 'PARAISO PRIME', 'R$ 25.000,00', 'TRÁFEGO PAGO', 'SEM INFO',
  'AGUARDANDO SINAL', '', '51', '', '', '8', '', '', '', 'AD-07'].join('\t');
const vazia = ['3', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''].join('\t');

test('TSV colado do Sheets respeita células com quebra de linha entre aspas', () => {
  const l = lerTSV('a\t"b\nc"\td\ne\tf');
  assert.deepEqual(l, [['a', 'b\nc', 'd'], ['e', 'f']]);
});

test('planilha CRM vira leads do portal, ignorando linhas vazias', () => {
  const ls = lerPlanilhaCRM([cab, linha1, linha2, vazia].join('\n'));
  assert.equal(ls.length, 2);
  const [a, b] = ls;
  assert.deepEqual({ id: a.crmId, emp: a.emp, tel: a.telefone, valor: a.valorProposto, origem: a.origem, perfil: a.perfil, status: a.status,
    temp: a.temperatura, corretor: a.corretorNome, trafego: a.idTrafego, data: a.dataUltimoContato },
  { id: '1', emp: 'aguas-do-vale', tel: '5581999990001', valor: 55000, origem: 'Instagram (orgânico)', perfil: 'Lazer', status: 'visitou',
    temp: 'Quente', corretor: 'Jam', trafego: 'AD-07', data: '2026-10-09' });
  assert.equal(a.motivo, 'Indecisão entre\nempreendimentos');
  assert.deepEqual([b.emp, b.origem, b.perfil, b.status, b.score], ['paraiso-prime', 'Instagram (tráfego pago)', 'Sem info', 'aguardando_sinal', 8]);
});

test('qualificado = quente ou score alto; funil e dias sem contato', () => {
  assert.equal(qualificado({ temperatura: 'Quente' }), true);
  assert.equal(qualificado({ score: 7 }), true);
  assert.equal(qualificado({ temperatura: 'Morna', score: 3 }), false);
  const hoje = new Date('2026-12-03T12:00:00');
  assert.equal(chegouEm({ status: 'aguardando_sinal', dataUltimoContato: '2026-12-01' }, 'proposta', undefined, hoje), true);
  assert.equal(chegouEm({ status: 'perdido' }, 'visitou'), false);
  assert.equal(diasSemContato({ dataUltimoContato: '2026-12-01' }, new Date('2026-12-03T12:00:00')), 2);
  assert.equal(diasSemContato({}), null);
});

test('painel por ID de tráfego soma leads, qualificados, propostas e vendas', () => {
  const p = painelTrafego([
    { idTrafego: 'AD-07', temperatura: 'Quente', status: 'visitou' },
    { idTrafego: 'AD-07', score: 9, status: 'convertido' },
    { idTrafego: 'AD-09', status: 'novo', dataUltimoContato: '2026-10-01' },
    { status: 'perdido' }
  ], undefined, undefined, new Date('2026-12-03T12:00:00'));
  const ad7 = p.find((x) => x.chave === 'AD-07');
  assert.deepEqual([ad7.leads, ad7.qualificados, ad7.visitas, ad7.propostas, ad7.vendas, ad7.conversao], [2, 2, 2, 1, 1, 50]);
  assert.equal(p[0].chave, 'AD-07');
  assert.ok(p.some((x) => x.chave === '(sem ID)' && x.perdidos === 1));
  assert.equal(p.find((x) => x.chave === 'AD-09').perdidos, 1); // 20+ dias sem contato
});

test('em andamento até 20 dias sem contato; depois conta como perdido (configurável)', () => {
  const hoje = new Date('2026-12-03T12:00:00');
  assert.equal(statusEfetivo({ status: 'proposta', dataUltimoContato: '2026-11-13' }, undefined, hoje), 'proposta');
  assert.equal(statusEfetivo({ status: 'proposta', dataUltimoContato: '2026-11-12' }, undefined, hoje), 'perdido');
  assert.equal(statusEfetivo({ status: 'convertido', dataUltimoContato: '2026-01-01' }, undefined, hoje), 'convertido');
  assert.equal(statusEfetivo({ status: 'novo' }, undefined, hoje), 'novo');
  assert.equal(statusEfetivo({ status: 'proposta', dataUltimoContato: '2026-11-12' }, configCRM({ diasParaPerdido: 30 }), hoje), 'proposta');
});

test('listas personalizadas: funil com etapas novas, Vendido e Perdido sempre no fim', () => {
  const c = configCRM({ funil: ['Novo', 'Primeiro contato', 'Visitou', 'Perdido'], origens: ['Facebook', ' '], corretoresExtras: ['Jam'] });
  assert.deepEqual(c.funil.map((e) => e.k), ['novo', 'primeiro_contato', 'visitou', 'convertido', 'perdido']);
  assert.equal(rotuloStatus('primeiro_contato', c), 'Primeiro contato');
  assert.deepEqual(c.origens, ['Facebook']);
  assert.deepEqual(c.temperaturas, ['Fria', 'Morna', 'Quente']);
  assert.equal(c.diasParaPerdido, 20);
});

test('lerFunil: renomear com "=>" mantém a chave e não perde clientes', () => {
  const f = lerFunil(['Novo', 'Em atendimento', 'Visitou => Visita feita', 'Etapa nova'], CRM_PADRAO.funil);
  assert.deepEqual(f.map((e) => e.k), ['novo', 'em_atendimento', 'visitou', 'etapa_nova']);
  assert.equal(f[2].n, 'Visita feita');
  const cfg = configCRM({ funil: f });
  assert.equal(rotuloStatus('visitou', cfg), 'Visita feita');
});

test('etapasEmUso: bloqueia remover etapa que ainda tem clientes', () => {
  const leads = [{ status: 'visitou' }, { status: 'visitou' }, { status: 'novo' }, {}];
  const novo = lerFunil(['Novo', 'Em atendimento'], CRM_PADRAO.funil);
  assert.deepEqual(etapasEmUso(leads, CRM_PADRAO.funil, novo), [{ n: 'Visitou', qtd: 2 }]);
  assert.deepEqual(etapasEmUso(leads, CRM_PADRAO.funil, CRM_PADRAO.funil), []);
});

test('origens: Instagram e Orgânico viram "Instagram (orgânico)", Tráfego pago vira "Instagram (tráfego pago)", novos valores passam', () => {
  assert.equal(origemAtual('Instagram'), 'Instagram (orgânico)');
  assert.equal(origemAtual('Orgânico'), 'Instagram (orgânico)');
  assert.equal(origemAtual(' Tráfego pago '), 'Instagram (tráfego pago)');
  assert.equal(origemAtual('Instagram (orgânico)'), 'Instagram (orgânico)');
  assert.equal(origemAtual('OLX'), 'OLX');
  assert.equal(origemAtual('Indicação'), 'Indicação');
  assert.equal(origemAtual(undefined), '');
  assert.ok(ORIGENS.includes('OLX') && ORIGENS.length === 6);
});
test('config salva com a lista antiga de origens passa a usar a nova (com OLX); lista personalizada só tem os valores antigos mapeados', () => {
  const antiga = ['Tráfego pago', 'Instagram', 'Indicação', 'Orgânico', 'Site', 'Outros'];
  assert.deepEqual(configCRM({ origens: antiga }).origens, ORIGENS);
  assert.deepEqual(configCRM({ origens: ['Instagram', 'Orgânico', 'Facebook'] }).origens, ['Instagram (orgânico)', 'Facebook']);
});
