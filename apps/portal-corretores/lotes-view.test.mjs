import test from 'node:test';
import assert from 'node:assert/strict';
import { EMP_PADRAO } from './public/regras.js';
import { esc, lotesVisiveis, parcelasLote, cardLote, rodapeReajuste, lerTabelaVendas } from './public/lotes-view.js';

const pp = EMP_PADRAO['paraiso-prime'];
const lotes = [
  { id: '1', emp: 'paraiso-prime', quadra: 'A9', lote: '4', area: 250, preco: 0, status: 'disponivel' },
  { id: '2', emp: 'paraiso-prime', quadra: 'A1', lote: '2', area: 300, preco: 120000, status: 'disponivel' },
  { id: '3', emp: 'paraiso-prime', quadra: 'A1', lote: '3', area: 300, preco: 120000, status: 'reservado', reservaPor: 'eu' },
  { id: '4', emp: 'paraiso-prime', quadra: 'A1', lote: '5', area: 300, preco: 120000, status: 'reservado', reservaPor: 'outro' },
  { id: '5', emp: 'paraiso-prime', quadra: 'A1', lote: '6', area: 300, preco: 120000, status: 'vendido' },
  { id: '6', emp: 'aguas-do-vale', quadra: 'B1', lote: '1', area: 400, preco: 90000, status: 'disponivel' }
];

test('corretor vê disponíveis e reservados do empreendimento ativo, nunca vendidos nem outro condomínio', () => {
  const ids = lotesVisiveis(lotes, { emp: 'paraiso-prime', admin: false }).map((l) => l.id);
  assert.deepEqual(ids, ['1', '2', '3', '4']);
});

test('admin vê todos os lotes do empreendimento ativo', () => {
  assert.equal(lotesVisiveis(lotes, { emp: 'paraiso-prime', admin: true }).length, 5);
});

test('lote sem preço mostra "Preço a confirmar" e não inventa parcelas', () => {
  assert.equal(parcelasLote(lotes[0], pp), null);
  const html = cardLote(lotes[0], pp, 'eu');
  assert.match(html, /Preço a confirmar/);
  assert.doesNotMatch(html, /R\$/);
});

test('PP mostra os planos de 60, 120 e 180 meses, com entrada mínima da configuração', () => {
  const p = parcelasLote(lotes[1], pp);
  assert.deepEqual(p.planos.map((x) => x.meses), [60, 120, 180]);
  assert.equal(Math.round(p.entrada), Math.round(120000 * pp.entradaMinPct / 100));
  const html = cardLote(lotes[1], pp, 'eu');
  assert.match(html, /60 meses/);
  assert.match(html, /120 meses/);
  assert.match(html, /180 meses/);
});

test('reserva: só o próprio corretor vê que é dele', () => {
  assert.match(cardLote(lotes[2], pp, 'eu'), /sitl meu">Reservado para você/);
  const alheio = cardLote(lotes[3], pp, 'eu');
  assert.match(alheio, /Reservado/);
  assert.doesNotMatch(alheio, /para você/);
});

test('nome do condomínio é exato e a nota de reajuste existe', () => {
  assert.equal(pp.nome, 'Condomínio Paraíso Prime');
  assert.match(rodapeReajuste(pp), /13ª parcela/);
  assert.match(rodapeReajuste(pp), /conclusão das obras/);
});

test('dados do banco são escapados', () => {
  const html = cardLote({ ...lotes[1], quadra: '<img onerror=x>' }, pp, 'eu');
  assert.doesNotMatch(html, /<img/);
  assert.equal(esc('<a>"\''), '&lt;a&gt;&quot;&#39;');
});

test('mapa do PP cobre as duas fases (414 lotes) sem lote repetido', async () => {
  const { LOTES_PP, svgMapa, chaveLote } = await import('./public/mapa.js');
  assert.equal(LOTES_PP.length, 414);
  assert.equal(new Set(LOTES_PP.map((p) => `${p.q}-${p.n}`)).size, 414);
  assert.ok(LOTES_PP.some((p) => p.q === 'C9') && LOTES_PP.some((p) => p.q === 'D8'));
  assert.equal(chaveLote('a9', '04'), 'A9-4');
  const svg = svgMapa([{ id: 'x', quadra: 'A9', lote: '04', status: 'disponivel' }, { id: 'y', quadra: 'D8', lote: '5', status: 'vendido' }]);
  assert.match(svg, /class="lt-m disp"\s+data-id="x"/);
  assert.match(svg, /class="lt-m indisp"\s+data-id="y"/);
  const meu = { id: 'z', quadra: 'C1', lote: '1', status: 'reservado', reservaPor: 'eu' };
  assert.match(svgMapa([meu], 'eu'), /class="lt-m meu"/);
  assert.match(svgMapa([meu], 'outro'), /class="lt-m indisp"/);
  assert.equal((svgMapa([]).match(/class="selo"/g) || []).length, 414);
});

test('tabela oficial: lê linhas coladas do Excel e o cartão usa os valores dela', async () => {
  const { lerTabelaVendas } = await import('./public/lotes-view.js');
  const txt = 'QUADRA\tLOTE\tM²\nA1\t2\t450\t90\t40500\t2699,999973\t37800\t673,3333\t590\t1000\t468,6667\t388\t800\t\t\t700';
  const [l] = lerTabelaVendas(txt);
  assert.equal(lerTabelaVendas(txt).length, 1);
  assert.deepEqual({ q: l.quadra, n: l.lote, preco: l.preco, entrada: l.tabela.entrada }, { q: 'A1', n: '2', preco: 40500, entrada: 2700 });
  assert.deepEqual(l.tabela.planos.map((x) => x.meses), [60, 120]); // 180 vazio na linha = sem plano 180
  const html = cardLote({ id: 't', ...l, status: 'disponivel' }, pp, 'eu');
  assert.match(html, /673,33/);
  assert.match(html, /5 anuais de R\$\s1\.000,00/);
  assert.match(html, /388,00/);
  assert.doesNotMatch(html, /180 meses/);
});

test('plano da tabela: disponíveis, vendidos e reservas mantidas', async () => {
  const { planejarTabela } = await import('./public/mapa.js');
  const linhas = [{ quadra: 'A1', lote: '2', area: 450, preco: 40500, tabela: { entrada: 2700, planos: [] } },
    { quadra: 'A1', lote: '3', area: 450, preco: 40500, tabela: { entrada: 2700, planos: [] } }];
  const atuais = [{ id: 'old', quadra: 'A1', lote: '03', status: 'reservado' }, { id: 'v', quadra: 'D8', lote: '5', status: 'disponivel' },
    { id: 'r', quadra: 'C1', lote: '1', status: 'reservado' }];
  const { ops, resumo } = planejarTabela(linhas, atuais);
  assert.deepEqual(resumo, { disponiveis: 1, vendidos: 411, reservasMantidas: 2, vendidosMantidos: 0 });
  const porId = new Map(ops);
  assert.equal(porId.get('old').status, undefined);
  assert.equal(porId.get('old').lote, '03');
  assert.equal(porId.get('v').status, 'vendido');
  assert.ok(!porId.has('r'));
});

test('plano da tabela: lote já vendido não volta a disponível; 180x é lido da tabela', async () => {
  const { planejarTabela } = await import('./public/mapa.js');
  const { lerTabelaVendas } = await import('./public/lotes-view.js');
  const [l] = lerTabelaVendas('A1\t2\t450\t90\t40500\t2700\t37800\t792.23\t708.9\t1000\t546.57\t465.9\t800\t473.23\t400.9\t700');
  assert.deepEqual(l.tabela.planos.map((p) => p.meses), [60, 120, 180]);
  const { ops, resumo } = planejarTabela([l], [{ id: 'x', quadra: 'A1', lote: '2', status: 'vendido' }], { marcarAusentes: false });
  assert.equal(resumo.vendidosMantidos, 1);
  assert.equal(ops[0][1].status, undefined);
  assert.equal(ops[0][1].preco, 40500);
});

test('cartão do lote mostra a metragem descritiva quando há medidas e só a área quando não há', () => {
  const com = { id: '9', emp: 'paraiso-prime', quadra: 'A9', lote: '4', area: 450, preco: 0, status: 'disponivel', frente: 25, fundo: 25, latEsq: 18, latDir: 18 };
  assert.match(cardLote(com, pp, 'x'), /450 m² \(25x18m\)/);
  assert.match(cardLote({ ...com, frente: undefined }, pp, 'x'), /450 m²<\/span>/);
});

test('mapa do Águas do Vale: 1.080 lotes únicos em 3 plantas, iguais aos do memorial', async () => {
  const { MAPAS, svgMapa } = await import('./public/mapa.js');
  const av = MAPAS['aguas-do-vale'];
  assert.equal(av.partes.length, 3);
  assert.equal(av.lotes.length, 1080);
  assert.equal(new Set(av.lotes.map((p) => `${p.q}-${p.n}`)).size, 1080);
  for (const parte of av.partes) for (const p of parte.lotes) assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= parte.w + 1 && p.y + p.h <= parte.h + 1, `${p.q}-${p.n} fora da planta`);
  const svg = svgMapa([{ id: 'x', quadra: 'A9', lote: '1', status: 'disponivel' }], 'u', 'aguas-do-vale');
  assert.equal(svg.match(/<svg/g).length, 3);
  assert.equal(svg.match(/data-id="x"/g).length, 1);
});

test('linha marcada RESERVADO entra como reservado, sem dono (corretor não libera)', async () => {
  const { planejarTabela } = await import('./public/mapa.js');
  const linha = ['B8', '1', '192,5', '363,64', '70000', '7000', '63000', '1333', '1120', '1600', '808', '690', '1420', '654', '536', '1420', 'RESERVADO'].join('\t');
  const [l] = lerTabelaVendas(linha);
  assert.equal(l.reservado, true);
  const { ops } = planejarTabela([l], [], { emp: 'aguas-do-vale', marcarAusentes: false });
  assert.equal(ops[0][1].status, 'reservado');
  assert.equal(ops[0][1].reservaPor, undefined);
});
