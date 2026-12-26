import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { cifrar, decifrar, arquivoTabela, EMPS_TABELA } from './tabela-cripto.mjs';
import { planejarTabela } from '../public/mapa.js';

test('tabela criptografada só abre com a chave privada certa', () => {
  const a = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  const b = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  const arq = cifrar('A1\t2\t450\t90\t40500', { k1: a.publicKey }, { dataTabela: '02/09/2026' });
  assert.equal(decifrar(arq, 'k1', a.privateKey), 'A1\t2\t450\t90\t40500');
  assert.doesNotMatch(JSON.stringify(arq), /40500/);
  assert.throws(() => decifrar(arq, 'k1', b.privateKey));
  assert.throws(() => decifrar(arq, 'k2', a.privateKey), /chave atual/);
});

test('cada empreendimento tem o próprio arquivo de tabela e os próprios lotes', () => {
  assert.deepEqual(EMPS_TABELA.map(arquivoTabela), ['tabela-paraiso-prime.enc.json', 'tabela-aguas-do-vale.enc.json']);
  assert.throws(() => arquivoTabela('../outro'), /sem tabela oficial/);
  const linhas = [{ quadra: 'A9', lote: '1', area: 184.3, preco: 75000, tabela: {} }];
  const av = planejarTabela(linhas, [], { emp: 'aguas-do-vale' });
  // Cada empreendimento marca como vendido só o que falta do próprio mapa.
  assert.equal(av.ops.length, 1080);
  assert.ok(av.ops.every(([, d]) => d.emp === 'aguas-do-vale'));
  assert.equal(av.resumo.vendidos, 1079);
  assert.ok(planejarTabela(linhas, []).ops.length > 1); // Paraíso Prime continua marcando ausentes do mapa
});
