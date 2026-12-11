import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { areaDescritiva, ladosDescritivos, temMedidas, irregular } from './public/medidas.js';
import { gerar, validar, TABELA } from './tools/gerar-medidas.mjs';

test('retangular: lados entre parênteses ao lado da área', () => {
  assert.equal(areaDescritiva({ area: 200, frente: 10, fundo: 10, latEsq: 20, latDir: 20 }), '200 m² (10x20m)');
});
test('laterais diferentes usam vírgula decimal', () => {
  assert.equal(areaDescritiva({ area: 493.11, frente: 25, fundo: 25, latEsq: 19.7, latDir: 19.75 }),
    '493,11 m² (25x19,73m)');
});
test('lados diferentes usam a média, sempre no formato FxPm', () => {
  assert.equal(ladosDescritivos({ frente: 15, fundo: 15, latEsq: 21.86, latDir: 22 }), '15x21,93m');
  assert.equal(ladosDescritivos({ frente: 25, fundo: 25, latEsq: 19.7, latDir: 19.75 }), '25x19,73m');
});
test('acima de 3% entre lados opostos o lote é irregular e mostra os 4 lados', () => {
  assert.equal(ladosDescritivos({ frente: 27.48, fundo: 32.54, latEsq: 27.23, latDir: 27 }), 'irregular: 27,48 / 32,54 / 27,23 / 27m');
  assert.equal(areaDescritiva({ area: 593.72, frente: 25, fundo: 25, latEsq: 24.2, latDir: 23.3 }), '593,72 m² (irregular: 25 / 25 / 24,20 / 23,30m)');
  assert.equal(irregular({ frente: 25, fundo: 25, latEsq: 24, latDir: 24.7 }), false); // 2,8%
});
test('sem medidas (ou incompletas) mostra só a área, sem inventar', () => {
  assert.equal(areaDescritiva({ area: 450 }), '450 m²');
  assert.equal(areaDescritiva({ area: 450, frente: 25, fundo: 25, latEsq: 18 }), '450 m²');
  assert.equal(temMedidas({ frente: 25, fundo: 25, latEsq: 0, latDir: 18 }), false);
});

test('dados da planta: 410 lotes, soma por quadra = tabela da planta', () => {
  const j = JSON.parse(readFileSync(new URL('./dados/medidas-paraiso-prime.json', import.meta.url), 'utf8'));
  assert.equal(j.lotes.length, 410);
  assert.deepEqual(j.lotes.map(({ revisar, motivo, avisoInterno, ...l }) => l), gerar());
  assert.ok(j.lotes.filter((l) => l.revisar).every((l) => l.motivo));
  const porQ = {};
  for (const l of j.lotes) porQ[l.quadra] = Math.round(((porQ[l.quadra] || 0) + l.areaPlanta) * 100) / 100;
  for (const [q, [total]] of Object.entries(TABELA)) if (q !== 'A') assert.ok(Math.abs(porQ[q] - total) < 0.05, `quadra ${q}`);
});
test('só Q-B (irregular) e D8-08 (lados x área) ficam em revisar; Q-A tem aviso interno', () => {
  const chaves = validar(gerar()).map((x) => `${x.quadra}-${x.lote}`).sort();
  assert.deepEqual(chaves, ['B-1', 'B-2', 'B-3', 'D8-8']);
  const j = JSON.parse(readFileSync(new URL('./dados/medidas-paraiso-prime.json', import.meta.url), 'utf8'));
  assert.ok(j.lotes.filter((l) => l.quadra === 'A').every((l) => !l.revisar && l.avisoInterno));
});
