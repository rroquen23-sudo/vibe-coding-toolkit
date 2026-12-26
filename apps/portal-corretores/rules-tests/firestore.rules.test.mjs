// Testes de segurança das firestore.rules (emulador). Rodar: npm test (nesta pasta).
import test, { before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, getDocs, collection, query, where } from 'firebase/firestore';

const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8085').split(':');
let env;

const PERFIS = {
  pend: { role: 'pendente', ativo: false, nome: 'Pendente', email: 'pend@x.test', telefone: '1', creci: '1' },
  cor1: { role: 'corretor', ativo: true, empsLiberados: ['paraiso-prime'], nome: 'Corretor Um', email: 'c1@x.test', telefone: '11', creci: '111' },
  cor2: { role: 'corretor', ativo: true, empsLiberados: ['paraiso-prime'], nome: 'Corretor Dois', email: 'c2@x.test', telefone: '22', creci: '222' },
  eq: { role: 'equipe', ativo: true, nome: 'Equipe', email: 'eq@x.test', telefone: '33', creci: '' },
  adm: { role: 'admin', ativo: true, nome: 'Admin', email: 'adm@x.test', telefone: '44', creci: '' },
  inativo: { role: 'corretor', ativo: false, nome: 'Inativo', email: 'in@x.test', telefone: '55', creci: '5' }
};

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-portal',
    firestore: { host, port: Number(port), rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') }
  });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    for (const [uid, p] of Object.entries(PERFIS)) await setDoc(doc(d, 'users', uid), p);
    await setDoc(doc(d, 'diretorio', 'cor1'), { nome: 'Corretor Um', telefone: '11', role: 'corretor', ativo: true });
    await setDoc(doc(d, 'lotes', 'L1'), { emp: 'paraiso-prime', status: 'disponivel', preco: 100000 });
    await setDoc(doc(d, 'lotes', 'L2'), { emp: 'paraiso-prime', status: 'reservado', reservaPor: 'cor1', reservaNome: 'Corretor Um', reservaAte: 1 });
    await setDoc(doc(d, 'empreendimentos', 'e1'), { nome: 'E1' });
    await setDoc(doc(d, 'reservas', 'r1'), { corretorUid: 'cor1', status: 'ativa' });
    await setDoc(doc(d, 'vendas', 'v1'), { corretorUid: 'cor1', status: 'em_analise' });
    await setDoc(doc(d, 'propostas', 'p1'), { corretorUid: 'cor1' });
    await setDoc(doc(d, 'leads', 'ld1'), { nome: 'Lead', corretorUid: 'cor1', corretorNome: 'Corretor Um', origem: 'x', idTrafego: 't', statusRepasse: 'a' });
    await setDoc(doc(d, 'precadastros', 'pc1'), { corretorUid: 'cor1' });
    await setDoc(doc(d, 'agenda', 'a1'), { corretorUid: 'cor1' });
    await setDoc(doc(d, 'config', 'crm'), { diasParaPerdido: 20 });
    await setDoc(doc(d, 'config', 'segredo'), { x: 1 });
  });
});

const db = (uid) => (uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());

test('anônimo não lê nada', async () => {
  for (const [c, id] of [['users', 'cor1'], ['lotes', 'L1'], ['leads', 'ld1'], ['diretorio', 'cor1'], ['vendas', 'v1']]) {
    await assertFails(getDoc(doc(db(), c, id)));
  }
});

test('pendente e inativo não leem lotes, empreendimentos nem reservas', async () => {
  for (const uid of ['pend', 'inativo']) {
    await assertFails(getDoc(doc(db(uid), 'lotes', 'L1')));
    await assertFails(getDoc(doc(db(uid), 'empreendimentos', 'e1')));
    await assertFails(getDoc(doc(db(uid), 'reservas', 'r1')));
  }
  await assertSucceeds(getDoc(doc(db('pend'), 'users', 'pend'))); // lê o próprio perfil
});

test('cadastro novo só entra como pendente/inativo', async () => {
  await assertSucceeds(setDoc(doc(db('novo'), 'users', 'novo'), { role: 'pendente', ativo: false, nome: 'N' }));
  await assertFails(setDoc(doc(db('novo2'), 'users', 'novo2'), { role: 'admin', ativo: true }));
  await assertFails(setDoc(doc(db('novo3'), 'users', 'novo3'), { role: 'corretor', ativo: true }));
});

test('usuário não se promove nem se ativa', async () => {
  await assertFails(updateDoc(doc(db('pend'), 'users', 'pend'), { role: 'admin' }));
  await assertFails(updateDoc(doc(db('pend'), 'users', 'pend'), { ativo: true }));
  await assertFails(updateDoc(doc(db('cor1'), 'users', 'cor1'), { role: 'admin' }));
  await assertSucceeds(updateDoc(doc(db('cor1'), 'users', 'cor1'), { telefone: '999' }));
});

test('LGPD: users só para o titular e o admin; equipe e corretores não leem dados alheios', async () => {
  await assertSucceeds(getDoc(doc(db('cor1'), 'users', 'cor1')));
  await assertFails(getDoc(doc(db('cor1'), 'users', 'cor2')));
  await assertFails(getDoc(doc(db('eq'), 'users', 'cor1')));
  await assertFails(getDocs(collection(db('eq'), 'users')));
  await assertSucceeds(getDoc(doc(db('adm'), 'users', 'cor1')));
  await assertSucceeds(getDocs(collection(db('adm'), 'users')));
});

test('diretorio: equipe lê; corretor parceiro não; só admin escreve e só campos mínimos', async () => {
  await assertSucceeds(getDocs(collection(db('eq'), 'diretorio')));
  await assertSucceeds(getDocs(collection(db('adm'), 'diretorio')));
  await assertFails(getDoc(doc(db('cor1'), 'diretorio', 'cor1')));
  await assertFails(setDoc(doc(db('eq'), 'diretorio', 'x'), { nome: 'x', telefone: '', role: 'corretor', ativo: true }));
  await assertSucceeds(setDoc(doc(db('adm'), 'diretorio', 'x'), { nome: 'x', telefone: '', role: 'corretor', ativo: true }));
  await assertFails(setDoc(doc(db('adm'), 'diretorio', 'y'), { nome: 'y', email: 'vaza@x.test', role: 'corretor', ativo: true }));
  await assertSucceeds(deleteDoc(doc(db('adm'), 'diretorio', 'cor1')));
  await assertFails(deleteDoc(doc(db('eq'), 'diretorio', 'cor1')));
});

test('corretor lê só o que é dele (reservas, vendas, propostas, pré-cadastros, agenda)', async () => {
  for (const c of ['reservas', 'vendas', 'propostas', 'precadastros', 'agenda']) {
    const id = { reservas: 'r1', vendas: 'v1', propostas: 'p1', precadastros: 'pc1', agenda: 'a1' }[c];
    await assertSucceeds(getDoc(doc(db('cor1'), c, id)));
    await assertFails(getDoc(doc(db('cor2'), c, id)));
    await assertSucceeds(getDoc(doc(db('adm'), c, id)));
  }
  await assertSucceeds(getDocs(query(collection(db('cor1'), 'vendas'), where('corretorUid', '==', 'cor1'))));
  await assertFails(getDocs(collection(db('cor1'), 'vendas')));
});

test('CRM: corretor parceiro não acessa leads nem config do CRM; equipe sim', async () => {
  await assertFails(getDoc(doc(db('cor1'), 'leads', 'ld1')));
  await assertFails(getDocs(collection(db('cor1'), 'leads')));
  await assertFails(setDoc(doc(db('cor1'), 'leads', 'novo'), { nome: 'x', corretorUid: 'cor1' }));
  await assertFails(getDoc(doc(db('cor1'), 'config', 'crm')));
  await assertSucceeds(getDoc(doc(db('eq'), 'leads', 'ld1')));
  await assertSucceeds(getDoc(doc(db('eq'), 'config', 'crm')));
  await assertFails(getDoc(doc(db('eq'), 'config', 'segredo')));
});

test('CRM: equipe não altera corretor/origem/tráfego/repasse nem exclui; admin pode', async () => {
  await assertSucceeds(updateDoc(doc(db('eq'), 'leads', 'ld1'), { nome: 'Lead 2' }));
  for (const campo of ['corretorUid', 'corretorNome', 'origem', 'idTrafego', 'statusRepasse']) {
    await assertFails(updateDoc(doc(db('eq'), 'leads', 'ld1'), { [campo]: 'outro' }));
  }
  await assertFails(deleteDoc(doc(db('eq'), 'leads', 'ld1')));
  await assertSucceeds(updateDoc(doc(db('adm'), 'leads', 'ld1'), { origem: 'nova' }));
  await assertSucceeds(deleteDoc(doc(db('adm'), 'leads', 'ld1')));
});

test('preços e empreendimentos: só admin altera', async () => {
  for (const uid of ['cor1', 'eq']) {
    await assertFails(updateDoc(doc(db(uid), 'lotes', 'L1'), { preco: 1 }));
    await assertFails(updateDoc(doc(db(uid), 'empreendimentos', 'e1'), { nome: 'hack' }));
    await assertFails(setDoc(doc(db(uid), 'config', 'x'), { a: 1 }));
  }
  await assertSucceeds(updateDoc(doc(db('adm'), 'lotes', 'L1'), { preco: 120000 }));
  await assertSucceeds(updateDoc(doc(db('adm'), 'empreendimentos', 'e1'), { nome: 'E1b' }));
});

test('reserva de lote: corretor reserva livre para si e libera a própria; não mexe em outras', async () => {
  await assertSucceeds(updateDoc(doc(db('cor2'), 'lotes', 'L1'), { status: 'reservado', reservaPor: 'cor2', reservaNome: 'x', reservaAte: 2 }));
  await assertFails(updateDoc(doc(db('cor2'), 'lotes', 'L2'), { status: 'disponivel', reservaPor: null }));
  await assertFails(updateDoc(doc(db('cor2'), 'lotes', 'L1'), { status: 'reservado', reservaPor: 'cor1' }));
  await assertSucceeds(updateDoc(doc(db('cor1'), 'lotes', 'L2'), { status: 'disponivel', reservaPor: null, reservaNome: null, reservaAte: null }));
});

test('vendas: corretor cria só em análise e para si; só admin aprova/altera', async () => {
  await assertSucceeds(setDoc(doc(db('cor1'), 'vendas', 'v2'), { emp: 'paraiso-prime', corretorUid: 'cor1', status: 'em_analise' }));
  await assertFails(setDoc(doc(db('cor1'), 'vendas', 'v3'), { emp: 'paraiso-prime', corretorUid: 'cor1', status: 'aprovada' }));
  await assertFails(setDoc(doc(db('cor1'), 'vendas', 'v4'), { emp: 'paraiso-prime', corretorUid: 'cor2', status: 'em_analise' }));
  await assertFails(updateDoc(doc(db('cor1'), 'vendas', 'v1'), { status: 'aprovada' }));
  await assertSucceeds(updateDoc(doc(db('adm'), 'vendas', 'v1'), { status: 'aprovada' }));
});

test('solicitações (descontos): corretor cria pendente; só admin decide', async () => {
  await assertSucceeds(setDoc(doc(db('cor1'), 'solicitacoes', 's1'), { emp: 'paraiso-prime', corretorUid: 'cor1', status: 'pendente' }));
  await assertFails(setDoc(doc(db('cor1'), 'solicitacoes', 's2'), { emp: 'paraiso-prime', corretorUid: 'cor1', status: 'aprovada' }));
  await assertFails(updateDoc(doc(db('cor1'), 'solicitacoes', 's1'), { status: 'aprovada' }));
  await assertSucceeds(updateDoc(doc(db('adm'), 'solicitacoes', 's1'), { status: 'aprovada' }));
});

test('propostas são imutáveis (rastro jurídico), inclusive para o admin', async () => {
  await assertSucceeds(setDoc(doc(db('cor1'), 'propostas', 'p2'), { emp: 'paraiso-prime', corretorUid: 'cor1' }));
  await assertFails(setDoc(doc(db('cor1'), 'propostas', 'p3'), { emp: 'paraiso-prime', corretorUid: 'cor2' }));
  for (const uid of ['cor1', 'adm']) {
    await assertFails(updateDoc(doc(db(uid), 'propostas', 'p1'), { x: 1 }));
    await assertFails(deleteDoc(doc(db(uid), 'propostas', 'p1')));
  }
});

test('trava por empreendimento: sem liberação não lê lote nem preço, não reserva, não propõe e não se autolibera', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, 'lotes', 'AV1'), { emp: 'aguas-do-vale', status: 'disponivel', preco: 90000 });
    await setDoc(doc(d, 'empreendimentos', 'aguas-do-vale'), { nome: 'AV', ativo: false });
    await setDoc(doc(d, 'empreendimentos', 'paraiso-prime'), { nome: 'PP', ativo: true });
  });
  const c = db('cor1'); // liberado só no Paraíso Prime
  await assertFails(getDoc(doc(c, 'lotes', 'AV1')));
  await assertFails(getDocs(query(collection(c, 'lotes'), where('emp', '==', 'aguas-do-vale'))));
  await assertFails(getDocs(collection(c, 'lotes')));
  await assertFails(getDoc(doc(c, 'empreendimentos', 'aguas-do-vale')));
  await assertFails(updateDoc(doc(c, 'lotes', 'AV1'), { status: 'reservado', reservaPor: 'cor1' }));
  for (const col of ['propostas', 'vendas', 'solicitacoes']) {
    await assertFails(setDoc(doc(c, col, 'av'), { emp: 'aguas-do-vale', corretorUid: 'cor1', status: col === 'vendas' ? 'em_analise' : 'pendente' }));
  }
  await assertFails(updateDoc(doc(c, 'users', 'cor1'), { empsLiberados: ['paraiso-prime', 'aguas-do-vale'] }));
  await assertFails(updateDoc(doc(c, 'users', 'cor1'), { nome: 'X', empsLiberados: ['aguas-do-vale'] }));
  // quem usa o Paraíso Prime hoje continua usando
  await assertSucceeds(getDocs(query(collection(c, 'lotes'), where('emp', '==', 'paraiso-prime'))));
  await assertSucceeds(getDoc(doc(c, 'empreendimentos', 'paraiso-prime')));
  await assertSucceeds(updateDoc(doc(c, 'lotes', 'L1'), { status: 'reservado', reservaPor: 'cor1' }));
  // equipe e admin veem todos; admin libera
  for (const uid of ['eq', 'adm']) await assertSucceeds(getDoc(doc(db(uid), 'lotes', 'AV1')));
  await assertSucceeds(updateDoc(doc(db('adm'), 'users', 'cor1'), { empsLiberados: ['paraiso-prime', 'aguas-do-vale'] }));
  await assertSucceeds(getDoc(doc(db('cor1'), 'lotes', 'AV1')));
});

test('cadastro novo não pode nascer com acesso liberado; backups são invisíveis a qualquer cliente', async () => {
  const novo = { role: 'pendente', ativo: false, email: 'n@x.test' };
  await assertFails(setDoc(doc(db('novo'), 'users', 'novo'), { ...novo, empsLiberados: ['aguas-do-vale'] }));
  await assertSucceeds(setDoc(doc(db('novo'), 'users', 'novo'), novo));
  await assertFails(getDoc(doc(db('adm'), 'backups', 'b', 'itens', 'x')));
});
