import test from 'node:test';
import assert from 'node:assert/strict';
import { validarImovel, filtrarImoveis, faltaParaPublicar, vitrineDoImovel, VITRINE_CAMPOS, CAMPOS_PROIBIDOS_VITRINE, precoAluguel } from './public/alugueis.js';

const form = { codigo: 'ap-1', titulo: 'Apto 2 quartos', tipo: 'Apartamento', endereco: 'Rua A, 10, ap 3', bairro: 'Centro', cidade: 'Recife',
  quartos: '2', valorAluguel: '1.500,00', condominio: '300', iptu: '80', fotos: 'https://x.test/1.jpg\nhttps://x.test/2.jpg', diferenciais: 'Varanda, Garagem', proprietarioId: 'P1' };

test('validarImovel normaliza e aceita um formulário completo', () => {
  const { erros, dados } = validarImovel(form);
  assert.deepEqual(erros, []);
  assert.equal(dados.codigo, 'AP-1');
  assert.equal(dados.valorAluguel, 1500);
  assert.deepEqual(dados.fotos, ['https://x.test/1.jpg', 'https://x.test/2.jpg']);
  assert.deepEqual(dados.diferenciais, ['Varanda', 'Garagem']);
});
test('validarImovel recusa código vazio, tipo inválido, valor zero e foto http', () => {
  const { erros } = validarImovel({ ...form, codigo: '', tipo: 'Castelo', valorAluguel: '0', fotos: 'http://x.test/1.jpg' });
  assert.equal(erros.length, 4);
  assert.ok(validarImovel({ ...form, fotos: Array.from({ length: 11 }, (_, i) => `https://x.test/${i}.jpg`).join('\n') }).erros.some((e) => /10 fotos/.test(e)));
  assert.ok(validarImovel({ ...form, fotos: 'javascript:alert(1)' }).erros.length > 0);
});
test('filtrarImoveis: status, tipo, faixa de valor, busca e arquivados', () => {
  const l = [
    { codigo: 'A', tipo: 'Casa', status: 'disponivel', valorAluguel: 1000, bairro: 'Boa Viagem', cidade: 'Recife' },
    { codigo: 'B', tipo: 'Apartamento', status: 'alugado', valorAluguel: 2000, bairro: 'Centro', cidade: 'Olinda' },
    { codigo: 'C', tipo: 'Casa', status: 'disponivel', valorAluguel: 3000, bairro: 'Centro', cidade: 'Recife', arquivado: true }
  ];
  assert.deepEqual(filtrarImoveis(l, {}).map((i) => i.codigo), ['A', 'B']);
  assert.deepEqual(filtrarImoveis(l, { status: 'disponivel' }).map((i) => i.codigo), ['A']);
  assert.deepEqual(filtrarImoveis(l, { tipo: 'Apartamento' }).map((i) => i.codigo), ['B']);
  assert.deepEqual(filtrarImoveis(l, { min: 1500, max: 2500 }).map((i) => i.codigo), ['B']);
  assert.deepEqual(filtrarImoveis(l, { busca: 'olinda' }).map((i) => i.codigo), ['B']);
  assert.deepEqual(filtrarImoveis(l, { arquivados: true }).map((i) => i.codigo), ['C']);
});
test('faltaParaPublicar lista o que falta', () => {
  assert.deepEqual(faltaParaPublicar({ status: 'disponivel', titulo: 't', descricao: 'd', fotos: ['https://x/1.jpg'], bairro: 'b', cidade: 'c', valorAluguel: 1 }), []);
  assert.deepEqual(faltaParaPublicar({ status: 'alugado' }), ['imóvel precisa estar disponível', 'título', 'descrição', 'ao menos 1 foto', 'bairro e cidade', 'valor do aluguel']);
});
test('vitrine: só campos permitidos, nada interno vaza mesmo que o imóvel tenha', () => {
  const imovel = { ...validarImovel(form).dados, status: 'disponivel', descricao: 'Ótimo', area: 60, corretorUid: 'u1', corretorNome: 'Fulano',
    publicacao: { status: 'solicitada' }, arquivado: false, obsInterna: 'dono aceita pet', emp: 'alugueis-imoveis' };
  const v = vitrineDoImovel(imovel, 'agora');
  assert.deepEqual(Object.keys(v).sort(), [...VITRINE_CAMPOS].sort());
  for (const k of CAMPOS_PROIBIDOS_VITRINE) assert.ok(!(k in v), `campo proibido na vitrine: ${k}`);
  assert.ok(!JSON.stringify(v).includes('Rua A'), 'endereço completo não pode ir para a vitrine');
  assert.ok(!JSON.stringify(v).includes('dono aceita pet'));
  assert.equal(v.disponivel, true);
  assert.equal(vitrineDoImovel({ ...imovel, status: 'alugado' }, 'x').disponivel, false);
});
test('precoAluguel', () => {
  assert.match(precoAluguel(1500), /1\.500,00/);
  assert.equal(precoAluguel(0), 'A combinar');
});
