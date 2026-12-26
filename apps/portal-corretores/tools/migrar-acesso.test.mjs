import test from 'node:test';
import assert from 'node:assert/strict';
import { planoMigracao } from './migrar-acesso.mjs';

test('migração de acesso libera só corretor ativo que ainda não tem o campo', () => {
  const u = (id, role, ativo, temCampo = false) => ({ id, role, ativo, temCampo });
  const alvo = planoMigracao([u('a', 'corretor', true), u('b', 'corretor', false), u('c', 'pendente', false), u('d', 'admin', true), u('e', 'corretor', true, true)]);
  assert.deepEqual(alvo.map((x) => x.id), ['a']);
});
