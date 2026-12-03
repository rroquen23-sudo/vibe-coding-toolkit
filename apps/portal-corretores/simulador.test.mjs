import test from 'node:test';
import assert from 'node:assert/strict';
import { EMP_PADRAO } from './public/regras.js';
import { planosDoLote, descontoLiberado, calcularSimulacao, degrausDoPlano, taxaImplicita, parcelaPrice } from './public/simulador.js';

const cfg = { ...EMP_PADRAO['paraiso-prime'] };
const lote = {
  id: 'A1-2', quadra: 'A1', lote: '2', area: 450, preco: 40500, status: 'disponivel',
  tabela: { entrada: 2700, planos: [{ meses: 60, sem: 673.33, com: 590, anual: 1000 }, { meses: 120, sem: 468.67, com: 388, anual: 800 }] }
};

test('regras padrão: 20% à vista, 10% no 12x com entrada mínima de 50%, financiado sem desconto', () => {
  assert.equal(descontoLiberado({ plano: 'avista', cfg }), 20);
  assert.equal(descontoLiberado({ plano: 'parcelado', cfg }), 10);
  assert.equal(descontoLiberado({ plano: 'f60', cfg }), 0);
  assert.deepEqual(degrausDoPlano('parcelado', cfg), [50, 60, 70, 80, 90]);
  assert.equal(degrausDoPlano('f60', cfg)[0], 6.66);
});

test('planos: à vista, 12x e os financiados que a tabela tem (sem 180x sem dado oficial)', () => {
  assert.deepEqual(planosDoLote(lote, cfg).map((p) => p.id), ['avista', 'parcelado', 'f60', 'f120']); // sem 180 na tabela do lote
  const com180 = { ...lote, tabela: { ...lote.tabela, planos: [...lote.tabela.planos, { meses: 180, sem: 300, com: 0, anual: 0 }] } };
  assert.deepEqual(planosDoLote(com180, { ...cfg, planos: [60, 120, 180] }).map((p) => p.id), ['avista', 'parcelado', 'f60', 'f120', 'f180']);
});

test('entrada mínima reproduz exatamente a tabela oficial', () => {
  const r = calcularSimulacao({ lote, cfg, plano: 'f60', entradaPct: 6.66 });
  assert.equal(r.oficial, true);
  assert.deepEqual([r.entrada, r.parcelaSem, r.parcelaCom, r.desconto], [2700, 673.33, 590, 0]);
});

test('Price com taxa implícita: reproduz a parcela oficial e reajusta quando a entrada sobe', () => {
  const i = taxaImplicita(37800, 673.33, 60);
  assert.ok(Math.abs(parcelaPrice(37800, i, 60) - 673.33) < 0.01);
  const base = calcularSimulacao({ lote, cfg, plano: 'f120', entradaPct: 6.66 });
  const r = calcularSimulacao({ lote, cfg, plano: 'f120', entradaPct: 30 });
  assert.equal(r.desconto, 0);
  assert.equal(r.valorFinal, 40500);
  assert.equal(r.entrada, 12150);
  assert.ok(r.parcelaSem < base.parcelaSem && r.parcelaCom < base.parcelaCom);
  assert.ok(Math.abs(parcelaPrice(28350, r.taxa, 120) - r.parcelaSem) < 0.01);
  assert.equal(r.oficial, false);
});

test('12x: entrada mínima de 50% e 10% de desconto; à vista 20%', () => {
  const p = calcularSimulacao({ lote, cfg, plano: 'parcelado', entradaPct: 6.66 });
  assert.equal(p.desconto, 10);
  assert.equal(p.entrada, 40500 * 0.9 * 0.5);
  assert.equal(p.parcelas, 12);
  assert.equal(calcularSimulacao({ lote, cfg, plano: 'avista' }).total, 40500 * 0.8);
});

test('entrada abaixo do mínimo é corrigida; condição especial aprovada prevalece se maior', () => {
  const r = calcularSimulacao({ lote, cfg, plano: 'f120', entradaValor: 100 });
  assert.equal(Math.round(r.entrada), Math.round(40500 * 0.0666));
  assert.equal(r.entradaAjustada, true);
  assert.equal(calcularSimulacao({ lote, cfg, plano: 'f60', entradaPct: 6.66, especialPct: 4 }).desconto, 4);
  assert.equal(calcularSimulacao({ lote, cfg, plano: 'avista', especialPct: 15 }).desconto, 20);
});

test('lote sem tabela oficial cai no cálculo pela configuração; sem preço não simula', () => {
  const r = calcularSimulacao({ lote: { ...lote, tabela: undefined }, cfg, plano: 'f60', entradaPct: 6.66 });
  assert.ok(r.parcelaSem > 0);
  assert.equal(r.parcelaCom, null);
  assert.equal(calcularSimulacao({ lote: { ...lote, preco: 0 }, cfg, plano: 'f60' }), null);
});
