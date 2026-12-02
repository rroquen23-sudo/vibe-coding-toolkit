import test from 'node:test';
import assert from 'node:assert/strict';
import { EMP_PADRAO } from './public/regras.js';
import { planosDoLote, descontoLiberado, calcularSimulacao } from './public/simulador.js';

const cfg = {
  ...EMP_PADRAO['paraiso-prime'],
  degrausEntrada: [6.66, 10, 15, 20, 30],
  reguaEntrada: [{ min: 10, pct: 1 }, { min: 20, pct: 2.5 }],
  descontoAvistaPct: 5,
  descontoParceladoPct: 2
};
const lote = {
  id: 'A1-2', quadra: 'A1', lote: '2', area: 450, preco: 40500, status: 'disponivel',
  tabela: { entrada: 2700, planos: [{ meses: 60, sem: 673.33, com: 590, anual: 1000 }, { meses: 120, sem: 468.67, com: 388, anual: 800 }] }
};

test('planos: à vista, 12x sem juros e os financiados que a tabela tem (sem 180x sem dado oficial)', () => {
  assert.deepEqual(planosDoLote(lote, cfg).map((p) => p.id), ['avista', 'parcelado', 'f60', 'f120']);
  const com180 = { ...lote, tabela: { ...lote.tabela, planos: [...lote.tabela.planos, { meses: 180, sem: 300, com: 0, anual: 0 }] } };
  assert.deepEqual(planosDoLote(com180, { ...cfg, planos: [60, 120, 180] }).map((p) => p.id), ['avista', 'parcelado', 'f60', 'f120', 'f180']);
});

test('entrada mínima sem desconto reproduz exatamente a tabela oficial', () => {
  const r = calcularSimulacao({ lote, cfg, plano: 'f60', entradaPct: 6.66 });
  assert.equal(r.oficial, true);
  assert.equal(r.desconto, 0);
  assert.equal(r.entrada, 2700);
  assert.equal(r.parcelaSem, 673.33);
  assert.equal(r.parcelaCom, 590);
});

test('degrau de entrada libera o desconto da régua e reduz a parcela', () => {
  assert.equal(descontoLiberado({ plano: 'f60', entradaPct: 6.66, cfg }), 0);
  assert.equal(descontoLiberado({ plano: 'f60', entradaPct: 15, cfg }), 1);
  assert.equal(descontoLiberado({ plano: 'f60', entradaPct: 30, cfg }), 2.5);
  const base = calcularSimulacao({ lote, cfg, plano: 'f60', entradaPct: 6.66 });
  const r = calcularSimulacao({ lote, cfg, plano: 'f60', entradaPct: 20 });
  assert.equal(r.desconto, 2.5);
  assert.equal(r.valorFinal, 40500 * 0.975);
  assert.ok(r.parcelaSem < base.parcelaSem);
  assert.equal(r.oficial, false);
});

test('entrada abaixo do mínimo é corrigida para o mínimo', () => {
  const r = calcularSimulacao({ lote, cfg, plano: 'f120', entradaValor: 100 });
  assert.equal(Math.round(r.entrada), Math.round(40500 * 0.0666));
  assert.equal(r.entradaAjustada, true);
});

test('à vista e 12x usam o desconto do plano; condição especial aprovada prevalece se maior', () => {
  assert.equal(calcularSimulacao({ lote, cfg, plano: 'avista' }).total, 40500 * 0.95);
  const p = calcularSimulacao({ lote, cfg, plano: 'parcelado', entradaPct: 6.66 });
  assert.equal(p.desconto, 2);
  assert.equal(p.parcelas, cfg.parcelasSemJurosMax);
  assert.equal(calcularSimulacao({ lote, cfg, plano: 'f60', entradaPct: 6.66, especialPct: 4 }).desconto, 4);
  assert.equal(calcularSimulacao({ lote, cfg, plano: 'avista', especialPct: 3 }).desconto, 5);
});

test('lote sem tabela oficial cai no cálculo pela configuração; sem preço não simula', () => {
  const r = calcularSimulacao({ lote: { ...lote, tabela: undefined }, cfg, plano: 'f60', entradaPct: 6.66 });
  assert.ok(r.parcelaSem > 0);
  assert.equal(r.parcelaCom, null);
  assert.equal(calcularSimulacao({ lote: { ...lote, preco: 0 }, cfg, plano: 'f60' }), null);
});
