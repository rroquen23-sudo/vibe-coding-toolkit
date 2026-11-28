import test from 'node:test';
import assert from 'node:assert/strict';
import { EMP_PADRAO, faixaComissao, calcComissao, simular, cpfValido, num, idLote } from './public/regras.js';

const pp = EMP_PADRAO['paraiso-prime'];

test('faixas de comissão Paraíso Prime', () => {
  assert.equal(faixaComissao(0, pp.faixasComissao), 0);
  assert.equal(faixaComissao(3, pp.faixasComissao), 3);
  assert.equal(faixaComissao(4, pp.faixasComissao), 4);
  assert.equal(faixaComissao(9, pp.faixasComissao), 5);
  assert.equal(faixaComissao(25, pp.faixasComissao), 6);
});

test('comissão considera só o mês corrente e super meta até o dia 20', () => {
  const ref = new Date(2026, 10, 28);
  const vendas = [
    { dataVenda: '2026-11-02', valorVendido: 100000 },
    { dataVenda: '2026-11-15', valorVendido: 100000 },
    { dataVenda: '2026-11-25', valorVendido: 100000 },
    { dataVenda: '2026-11-26', valorVendido: 100000 },
    { dataVenda: '2026-10-30', valorVendido: 100000 }
  ];
  const r = calcComissao(vendas, pp, ref);
  assert.equal(r.qtd, 4);
  assert.equal(r.pct, 4);
  assert.equal(r.comissao, 16000);
  assert.equal(r.superMeta, 2);
});

test('simulação: entrada maior reduz parcelas', () => {
  const base = { preco: 100000, plano: 'parcelado', parcelas: 12, cfg: pp };
  const a = simular({ ...base, entrada: 6660 });
  const b = simular({ ...base, entrada: 20000 });
  assert.ok(a.entradaOk);
  assert.ok(b.parcela < a.parcela);
  assert.equal(simular({ ...base, entrada: 5000 }).entradaOk, false);
  assert.equal(simular({ ...base, plano: 'avista' }).saldo, 0);
});

test('utilitários', () => {
  assert.ok(cpfValido('529.982.247-25'));
  assert.equal(cpfValido('111.111.111-11'), false);
  assert.equal(num('R$ 1.234,50'), 1234.5);
  assert.equal(idLote('paraiso-prime', 'a', '12'), 'paraiso-prime_A_12');
});
