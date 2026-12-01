import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { cifrar, decifrar } from './tabela-cripto.mjs';

test('tabela criptografada só abre com a chave privada certa', () => {
  const a = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  const b = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  const arq = cifrar('A1\t2\t450\t90\t40500', { k1: a.publicKey }, { dataTabela: '02/09/2026' });
  assert.equal(decifrar(arq, 'k1', a.privateKey), 'A1\t2\t450\t90\t40500');
  assert.doesNotMatch(JSON.stringify(arq), /40500/);
  assert.throws(() => decifrar(arq, 'k1', b.privateKey));
  assert.throws(() => decifrar(arq, 'k2', a.privateKey), /chave atual/);
});
