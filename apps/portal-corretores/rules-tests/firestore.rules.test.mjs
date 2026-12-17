// Testes de segurança das firestore.rules (emulador). Rodar: npm test (nesta pasta).
import test, { before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, getDocs, addDoc, collection, query, where, serverTimestamp, writeBatch } from 'firebase/firestore';

const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8085').split(':');
let env;

const PERFIS = {
  pend: { role: 'pendente', ativo: false, nome: 'Pendente', email: 'pend@x.test', telefone: '1', creci: '1' },
  cor1: { role: 'corretor', ativo: true, nome: 'Corretor Um', email: 'c1@x.test', telefone: '11', creci: '111' },
  cor2: { role: 'corretor', ativo: true, nome: 'Corretor Dois', email: 'c2@x.test', telefone: '22', creci: '222' },
  eq: { role: 'equipe', ativo: true, nome: 'Equipe', email: 'eq@x.test', telefone: '33', creci: '' },
  adm: { role: 'admin', ativo: true, nome: 'Admin', email: 'adm@x.test', telefone: '44', creci: '' },
  alug: { role: 'corretor', ativo: true, nome: 'Corretor Aluguel', email: 'a1@x.test', telefone: '66', creci: '6', parcerias: ['alugueis-imoveis'] },
  alug2: { role: 'corretor', ativo: true, nome: 'Corretor Aluguel 2', email: 'a2@x.test', telefone: '77', creci: '7', parcerias: ['alugueis-imoveis'] },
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
    await setDoc(doc(d, 'lotes', 'L1'), { status: 'disponivel', preco: 100000 });
    await setDoc(doc(d, 'lotes', 'L2'), { status: 'reservado', reservaPor: 'cor1', reservaNome: 'Corretor Um', reservaAte: 1 });
    await setDoc(doc(d, 'empreendimentos', 'e1'), { nome: 'E1' });
    await setDoc(doc(d, 'reservas', 'r1'), { corretorUid: 'cor1', status: 'ativa' });
    await setDoc(doc(d, 'vendas', 'v1'), { corretorUid: 'cor1', status: 'em_analise' });
    await setDoc(doc(d, 'propostas', 'p1'), { corretorUid: 'cor1' });
    await setDoc(doc(d, 'leads', 'ld1'), { nome: 'Lead', corretorUid: 'cor1', corretorNome: 'Corretor Um', origem: 'x', idTrafego: 't', statusRepasse: 'a' });
    await setDoc(doc(d, 'leads', 'lda'), { nome: 'Arquivado', corretorUid: 'cor1', arquivado: true, arquivadoPor: 'adm' });
    await setDoc(doc(d, 'precadastros', 'pc1'), { corretorUid: 'cor1' });
    await setDoc(doc(d, 'agenda', 'a1'), { corretorUid: 'cor1' });
    await setDoc(doc(d, 'config', 'crm'), { diasParaPerdido: 20 });
    await setDoc(doc(d, 'config', 'segredo'), { x: 1 });
    await setDoc(doc(d, 'imoveis', 'I1'), { ...IMOVEL, corretorUid: 'alug' });
    await setDoc(doc(d, 'imoveis', 'I2'), { ...IMOVEL, codigo: 'AP-2', status: 'alugado', corretorUid: 'alug2' });
    await setDoc(doc(d, 'imoveis', 'I3'), { ...IMOVEL, codigo: 'AP-3', corretorUid: 'alug2', status: 'inativo', arquivado: true, arquivadoPor: 'adm' });
    await setDoc(doc(d, 'imoveis', 'I1', 'interno', 'dados'), { endereco: 'Rua A, 10', obsInterna: 'x', proprietarioId: 'P1' });
    await setDoc(doc(d, 'proprietarios', 'P1'), { nome: 'Dono', cpf: '12345678909' });
    await setDoc(doc(d, 'inquilinos', 'Q1'), { nome: 'Inquilino', cpf: '12345678909', corretorUid: 'alug' });
    await setDoc(doc(d, 'contratos', 'C1'), { imovelId: 'I2', inquilinoId: 'Q1', corretorUid: 'alug', status: 'ativo' });
    await setDoc(doc(d, 'contratos', 'C1', 'cobrancas', 'K1'), { competencia: '2027-01', status: 'aberta', valor: 1000 });
    await setDoc(doc(d, 'contratos', 'C1', 'cobrancas', 'K2'), { competencia: '2026-12', status: 'paga', valor: 1000 });
    await setDoc(doc(d, 'vitrine', 'I1'), { ...VITRINE });
  });
});

const IMOVEL = { codigo: 'AP-1', titulo: 'Apto 2 quartos', tipo: 'Apartamento', bairro: 'Centro', cidade: 'Recife',
  valorAluguel: 1500, status: 'disponivel', emp: 'alugueis-imoveis', corretorUid: 'alug' };
const VITRINE = { codigo: 'AP-1', titulo: 'Apto 2 quartos', tipo: 'Apartamento', bairro: 'Centro', cidade: 'Recife', fotos: ['https://x.test/1.jpg'],
  valorAluguel: 1500, disponivel: true };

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
  await assertFails(deleteDoc(doc(db('adm'), 'leads', 'ld1'))); // precisa estar arquivado antes (veja teste de exclusão definitiva)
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
  await assertSucceeds(setDoc(doc(db('cor1'), 'vendas', 'v2'), { corretorUid: 'cor1', status: 'em_analise' }));
  await assertFails(setDoc(doc(db('cor1'), 'vendas', 'v3'), { corretorUid: 'cor1', status: 'aprovada' }));
  await assertFails(setDoc(doc(db('cor1'), 'vendas', 'v4'), { corretorUid: 'cor2', status: 'em_analise' }));
  await assertFails(updateDoc(doc(db('cor1'), 'vendas', 'v1'), { status: 'aprovada' }));
  await assertSucceeds(updateDoc(doc(db('adm'), 'vendas', 'v1'), { status: 'aprovada' }));
});

test('solicitações (descontos): corretor cria pendente; só admin decide', async () => {
  await assertSucceeds(setDoc(doc(db('cor1'), 'solicitacoes', 's1'), { corretorUid: 'cor1', status: 'pendente' }));
  await assertFails(setDoc(doc(db('cor1'), 'solicitacoes', 's2'), { corretorUid: 'cor1', status: 'aprovada' }));
  await assertFails(updateDoc(doc(db('cor1'), 'solicitacoes', 's1'), { status: 'aprovada' }));
  await assertSucceeds(updateDoc(doc(db('adm'), 'solicitacoes', 's1'), { status: 'aprovada' }));
});

test('propostas são imutáveis (rastro jurídico), inclusive para o admin', async () => {
  await assertSucceeds(setDoc(doc(db('cor1'), 'propostas', 'p2'), { corretorUid: 'cor1' }));
  await assertFails(setDoc(doc(db('cor1'), 'propostas', 'p3'), { corretorUid: 'cor2' }));
  for (const uid of ['cor1', 'adm']) {
    await assertFails(updateDoc(doc(db(uid), 'propostas', 'p1'), { x: 1 }));
    await assertFails(deleteDoc(doc(db(uid), 'propostas', 'p1')));
  }
});

const aud = (uid, extra = {}) => ({ acao: 'arquivar', colecao: 'leads', docId: 'ld1', uid, nome: 'X', em: serverTimestamp(), antes: { status: 'novo' }, motivo: 'teste', ...extra });
const arq = (uid, extra = {}) => ({ arquivado: true, arquivadoPor: uid, arquivadoEm: serverTimestamp(), arquivadoMotivo: 'teste', ...extra });

test('arquivar lead: equipe e admin arquivam e restauram; corretor parceiro não', async () => {
  await assertSucceeds(updateDoc(doc(db('eq'), 'leads', 'ld1'), arq('eq')));
  await assertSucceeds(updateDoc(doc(db('eq'), 'leads', 'ld1'), { arquivado: false, arquivadoPor: null }));
  await assertSucceeds(updateDoc(doc(db('adm'), 'leads', 'ld1'), arq('adm')));
  await assertFails(updateDoc(doc(db('cor1'), 'leads', 'ld1'), arq('cor1')));
  await assertFails(updateDoc(doc(db('pend'), 'leads', 'ld1'), arq('pend')));
});

test('restaurar lead: não deixa arquivadoPor de outra pessoa no registro', async () => {
  await assertFails(updateDoc(doc(db('eq'), 'leads', 'lda'), { arquivado: false, arquivadoPor: 'adm' }));
  await assertFails(updateDoc(doc(db('eq'), 'leads', 'lda'), { arquivado: false, arquivadoPor: 'eq' }));
  await assertSucceeds(updateDoc(doc(db('eq'), 'leads', 'lda'), { arquivado: false, arquivadoPor: null, arquivadoEm: null, arquivadoMotivo: null }));
});

test('arquivar lead: equipe não arquivar em nome de outro usuário', async () => {
  await assertFails(updateDoc(doc(db('eq'), 'leads', 'ld1'), arq('adm')));
  await assertFails(updateDoc(doc(db('eq'), 'leads', 'ld1'), { arquivadoPor: 'adm' }));
});

test('exclusão definitiva de lead: só admin e só se já arquivado', async () => {
  await assertFails(deleteDoc(doc(db('adm'), 'leads', 'ld1')));
  await assertFails(deleteDoc(doc(db('eq'), 'leads', 'lda')));
  await assertFails(deleteDoc(doc(db('cor1'), 'leads', 'lda')));
  await assertSucceeds(deleteDoc(doc(db('adm'), 'leads', 'lda')));
});

test('auditoria: equipe/corretor registram só em nome próprio; só admin lê; ninguém edita nem apaga', async () => {
  await assertSucceeds(addDoc(collection(db('eq'), 'auditoria'), aud('eq')));
  // corretor parceiro: só o que faz nos próprios itens; nunca ações de CRM/admin
  await assertSucceeds(addDoc(collection(db('cor1'), 'auditoria'), aud('cor1', { acao: 'cancelamento', colecao: 'reservas' })));
  await assertSucceeds(addDoc(collection(db('cor1'), 'auditoria'), aud('cor1', { acao: 'exclusao', colecao: 'agenda' })));
  await assertFails(addDoc(collection(db('cor1'), 'auditoria'), aud('cor1')));
  await assertFails(addDoc(collection(db('cor1'), 'auditoria'), aud('cor1', { acao: 'exclusao_definitiva' })));
  await assertFails(addDoc(collection(db('cor1'), 'auditoria'), aud('cor1', { acao: 'estorno', colecao: 'vendas' })));
  await assertFails(addDoc(collection(db('cor1'), 'auditoria'), aud('cor1', { acao: 'exclusao', colecao: 'leads' })));
  await assertFails(addDoc(collection(db('cor1'), 'auditoria'), aud('cor1', { acao: 'exclusao', colecao: 'lotes' })));
  await assertFails(addDoc(collection(db('pend'), 'auditoria'), aud('pend', { acao: 'exclusao', colecao: 'agenda' })));
  await assertFails(addDoc(collection(db('eq'), 'auditoria'), aud('adm')));
  await assertFails(addDoc(collection(db('pend'), 'auditoria'), aud('pend')));
  await assertFails(addDoc(collection(db(), 'auditoria'), aud('x')));
  await assertFails(addDoc(collection(db('eq'), 'auditoria'), aud('eq', { acao: 'qualquer' })));
  await assertFails(addDoc(collection(db('eq'), 'auditoria'), aud('eq', { cpf: '123' })));
  await assertFails(addDoc(collection(db('eq'), 'auditoria'), aud('eq', { em: new Date() })));
  const ref = await addDoc(collection(db('adm'), 'auditoria'), aud('adm', { acao: 'exclusao_definitiva', protocolo: 'P-1' }));
  await assertSucceeds(getDoc(doc(db('adm'), 'auditoria', ref.id)));
  await assertFails(getDoc(doc(db('eq'), 'auditoria', ref.id)));
  await assertFails(getDocs(collection(db('cor1'), 'auditoria')));
  for (const uid of ['adm', 'eq']) {
    await assertFails(updateDoc(doc(db(uid), 'auditoria', ref.id), { motivo: 'adulterado' }));
    await assertFails(deleteDoc(doc(db(uid), 'auditoria', ref.id)));
  }
});

test('agenda e pré-cadastros: dono edita e apaga, mas não passa o registro para outro corretor', async () => {
  for (const [c, id] of [['agenda', 'a1'], ['precadastros', 'pc1']]) {
    await assertSucceeds(updateDoc(doc(db('cor1'), c, id), { obs: 'editado' }));
    await assertFails(updateDoc(doc(db('cor1'), c, id), { corretorUid: 'cor2' }));
    await assertFails(updateDoc(doc(db('cor2'), c, id), { obs: 'x' }));
    await assertFails(deleteDoc(doc(db('cor2'), c, id)));
    await assertSucceeds(updateDoc(doc(db('adm'), c, id), { obs: 'adm' }));
    await assertSucceeds(deleteDoc(doc(db('cor1'), c, id)));
  }
});

test('admin: edita usuário, exclui lote, estorna venda; equipe e corretor não', async () => {
  await assertSucceeds(updateDoc(doc(db('adm'), 'users', 'cor1'), { nome: 'Novo Nome', telefone: '1' }));
  await assertSucceeds(deleteDoc(doc(db('adm'), 'users', 'inativo')));
  await assertFails(deleteDoc(doc(db('eq'), 'users', 'cor2')));
  await assertFails(updateDoc(doc(db('eq'), 'users', 'cor2'), { nome: 'x' }));
  await assertSucceeds(deleteDoc(doc(db('adm'), 'lotes', 'L1')));
  await assertFails(deleteDoc(doc(db('eq'), 'lotes', 'L2')));
  await assertFails(deleteDoc(doc(db('cor1'), 'lotes', 'L2')));
  await assertSucceeds(updateDoc(doc(db('adm'), 'vendas', 'v1'), { status: 'estornada', estornoMotivo: 'x' }));
  await assertFails(updateDoc(doc(db('cor1'), 'vendas', 'v1'), { status: 'estornada' }));
});

// ---------- Aluguéis (T1/T2) ----------
test('imóveis: pendente, inativo e corretor sem a parceria não leem', async () => {
  for (const uid of [undefined, 'pend', 'inativo', 'cor1']) await assertFails(getDoc(doc(db(uid), 'imoveis', 'I1')));
});
test('imóveis: corretor parceiro lê disponíveis e os próprios, não os alugados de outros nem arquivados', async () => {
  await assertSucceeds(getDoc(doc(db('alug2'), 'imoveis', 'I1')));
  await assertSucceeds(getDoc(doc(db('alug2'), 'imoveis', 'I2'))); // é dele (captador), mesmo alugado
  await assertFails(getDoc(doc(db('alug'), 'imoveis', 'I2')));
  await assertFails(getDoc(doc(db('alug'), 'imoveis', 'I3')));
  await assertSucceeds(getDocs(query(collection(db('alug'), 'imoveis'), where('status', '==', 'disponivel'))));
  await assertSucceeds(getDocs(query(collection(db('alug'), 'imoveis'), where('corretorUid', '==', 'alug'))));
  await assertFails(getDocs(collection(db('alug'), 'imoveis'))); // lista sem filtro não é permitida
});
test('imóveis: equipe e admin leem todos', async () => {
  for (const uid of ['eq', 'adm']) for (const id of ['I1', 'I2', 'I3']) await assertSucceeds(getDoc(doc(db(uid), 'imoveis', id)));
});
test('imóveis: criar — parceiro e equipe criam para si; sem parceria, outro dono, status errado ou campo extra falham', async () => {
  const novo = { ...IMOVEL, criadoEm: serverTimestamp() };
  await assertSucceeds(setDoc(doc(db('alug'), 'imoveis', 'N1'), novo));
  await assertSucceeds(setDoc(doc(db('eq'), 'imoveis', 'N2'), { ...novo, corretorUid: 'eq' }));
  await assertFails(setDoc(doc(db('cor1'), 'imoveis', 'N3'), { ...novo, corretorUid: 'cor1' }));
  await assertFails(setDoc(doc(db('alug'), 'imoveis', 'N4'), { ...novo, corretorUid: 'alug2' }));
  await assertFails(setDoc(doc(db('alug'), 'imoveis', 'N5'), { ...novo, status: 'alugado' }));
  await assertFails(setDoc(doc(db('alug'), 'imoveis', 'N6'), { ...novo, extra: 1 }));
  await assertFails(setDoc(doc(db('alug'), 'imoveis', 'N7'), { ...novo, valorAluguel: 0 }));
  await assertFails(setDoc(doc(db('alug'), 'imoveis', 'N8'), { ...novo, publicacao: { status: 'aprovada' } }));
  // endereço, observação e proprietário NÃO podem ficar no documento do imóvel (vão para o subdocumento interno)
  for (const k of ['endereco', 'obsInterna', 'proprietarioId']) await assertFails(setDoc(doc(db('alug'), 'imoveis', 'N9'), { ...novo, [k]: 'x' }));
});
test('imóveis: captador edita o próprio; não muda status, dono nem arquiva; outro corretor não edita', async () => {
  await assertSucceeds(updateDoc(doc(db('alug'), 'imoveis', 'I1'), { ...IMOVEL, corretorUid: 'alug', valorAluguel: 1600 }));
  await assertFails(updateDoc(doc(db('alug'), 'imoveis', 'I1'), { ...IMOVEL, corretorUid: 'alug', status: 'alugado' }));
  await assertFails(updateDoc(doc(db('alug'), 'imoveis', 'I1'), { ...IMOVEL, corretorUid: 'alug2' }));
  await assertFails(updateDoc(doc(db('alug'), 'imoveis', 'I1'), { ...IMOVEL, corretorUid: 'alug', arquivado: true, arquivadoPor: 'alug' }));
  await assertFails(updateDoc(doc(db('alug2'), 'imoveis', 'I1'), { ...IMOVEL, corretorUid: 'alug', valorAluguel: 1 }));
});
test('imóveis: equipe arquiva e restaura (com o próprio uid); admin exclui só arquivado', async () => {
  await assertSucceeds(updateDoc(doc(db('eq'), 'imoveis', 'I1'), { status: 'inativo', arquivado: true, arquivadoPor: 'eq', arquivadoEm: serverTimestamp(), arquivadoMotivo: 'teste' }));
  await assertFails(updateDoc(doc(db('eq'), 'imoveis', 'I2'), { status: 'inativo', arquivado: true, arquivadoPor: 'outro' }));
  await assertFails(updateDoc(doc(db('eq'), 'imoveis', 'I2'), { arquivado: true, arquivadoPor: 'eq' })); // arquivado precisa ficar inativo
  await assertSucceeds(updateDoc(doc(db('eq'), 'imoveis', 'I3'), { status: 'disponivel', arquivado: false, arquivadoPor: null }));
  await assertFails(deleteDoc(doc(db('adm'), 'imoveis', 'I2'))); // não arquivado
  await assertFails(deleteDoc(doc(db('eq'), 'imoveis', 'I1'))); // I1 foi arquivado acima, mas equipe não exclui
  await assertSucceeds(deleteDoc(doc(db('adm'), 'imoveis', 'I1')));
});
test('publicação: captador/equipe só solicitam (com autorização das fotos); só o admin aprova', async () => {
  const sol = { ...IMOVEL, corretorUid: 'alug', publicacao: { status: 'solicitada', autorizacaoFotos: true } };
  await assertSucceeds(updateDoc(doc(db('alug'), 'imoveis', 'I1'), sol));
  await assertFails(updateDoc(doc(db('alug'), 'imoveis', 'I1'), { ...sol, publicacao: { status: 'solicitada', autorizacaoFotos: false } }));
  await assertFails(updateDoc(doc(db('alug'), 'imoveis', 'I1'), { ...sol, publicacao: { status: 'aprovada', autorizacaoFotos: true } }));
  await assertFails(updateDoc(doc(db('eq'), 'imoveis', 'I1'), { ...sol, publicacao: { status: 'aprovada', autorizacaoFotos: true } }));
  await assertSucceeds(updateDoc(doc(db('adm'), 'imoveis', 'I1'), { ...sol, publicacao: { status: 'aprovada', autorizacaoFotos: true } }));
  // Equipe retira do ar (removida); captador não.
  await assertSucceeds(updateDoc(doc(db('eq'), 'imoveis', 'I1'), { ...sol, publicacao: { status: 'removida' } }));
  await assertFails(updateDoc(doc(db('alug'), 'imoveis', 'I1'), { ...sol, publicacao: { status: 'removida', motivo: 'tentativa' } }));
});
test('auditoria: parceiro registra só a solicitação de publicação de imóvel', async () => {
  const a = (acao, colecao) => ({ acao, colecao, docId: 'I1', uid: 'alug', em: serverTimestamp() });
  await assertSucceeds(addDoc(collection(db('alug'), 'auditoria'), a('solicitar_publicacao', 'imoveis')));
  await assertFails(addDoc(collection(db('alug'), 'auditoria'), a('publicar', 'imoveis')));
  await assertFails(addDoc(collection(db('cor1'), 'auditoria'), { ...a('solicitar_publicacao', 'imoveis'), uid: 'cor1' }));
  await assertSucceeds(addDoc(collection(db('adm'), 'auditoria'), { ...a('publicar', 'imoveis'), uid: 'adm' }));
});
test('proprietários: só equipe e admin (nem o corretor parceiro lê)', async () => {
  for (const uid of ['alug', 'cor1', 'pend', undefined]) await assertFails(getDoc(doc(db(uid), 'proprietarios', 'P1')));
  for (const uid of ['eq', 'adm']) await assertSucceeds(getDoc(doc(db(uid), 'proprietarios', 'P1')));
  await assertFails(setDoc(doc(db('alug'), 'proprietarios', 'P9'), { nome: 'x' }));
  await assertSucceeds(setDoc(doc(db('eq'), 'proprietarios', 'P9'), { nome: 'x' }));
});
test('inquilinos: só o corretor do contrato, equipe e admin leem; outro corretor não', async () => {
  await assertSucceeds(getDoc(doc(db('alug'), 'inquilinos', 'Q1')));
  await assertFails(getDoc(doc(db('alug2'), 'inquilinos', 'Q1')));
  await assertFails(getDoc(doc(db('cor1'), 'inquilinos', 'Q1')));
  await assertSucceeds(getDoc(doc(db('eq'), 'inquilinos', 'Q1')));
  await assertSucceeds(setDoc(doc(db('alug'), 'inquilinos', 'Q2'), { nome: 'N', corretorUid: 'alug' }));
  await assertFails(setDoc(doc(db('alug'), 'inquilinos', 'Q3'), { nome: 'N', corretorUid: 'alug2' }));
});
test('inquilinos: exclusão definitiva só admin, de arquivado e sem contrato ativo', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'inquilinos', 'Q5'), { nome: 'A', corretorUid: 'alug', arquivado: true, arquivadoPor: 'adm' });
    await setDoc(doc(ctx.firestore(), 'inquilinos', 'Q6'), { nome: 'B', corretorUid: 'alug', arquivado: true, arquivadoPor: 'adm', contratoAtivoId: 'C1' });
  });
  await assertFails(deleteDoc(doc(db('alug'), 'inquilinos', 'Q5')));
  await assertFails(deleteDoc(doc(db('adm'), 'inquilinos', 'Q1'))); // não arquivado
  await assertFails(deleteDoc(doc(db('adm'), 'inquilinos', 'Q6'))); // contrato ativo
  await assertSucceeds(deleteDoc(doc(db('adm'), 'inquilinos', 'Q5')));
});
test('contratos e cobranças: corretor do contrato lê; outro não; só equipe escreve; ninguém apaga; só admin estorna', async () => {
  await assertSucceeds(getDoc(doc(db('alug'), 'contratos', 'C1')));
  await assertSucceeds(getDoc(doc(db('alug'), 'contratos', 'C1', 'cobrancas', 'K1')));
  await assertFails(getDoc(doc(db('alug2'), 'contratos', 'C1')));
  await assertFails(getDoc(doc(db('alug2'), 'contratos', 'C1', 'cobrancas', 'K1')));
  await assertFails(updateDoc(doc(db('alug'), 'contratos', 'C1'), { status: 'encerrado' }));
  await assertFails(updateDoc(doc(db('alug'), 'contratos', 'C1', 'cobrancas', 'K1'), { status: 'paga' }));
  await assertFails(updateDoc(doc(db('eq'), 'contratos', 'C1', 'cobrancas', 'K1'), { valor: 1 })); // valor travado
  await assertFails(updateDoc(doc(db('eq'), 'contratos', 'C1', 'cobrancas', 'K1'), { status: 'paga', vencimento: '2030-01-01' }));
  await assertFails(updateDoc(doc(db('eq'), 'contratos', 'C1', 'cobrancas', 'K1'), { status: 'paga', repasseEm: '2027-02-01' })); // repasse só admin
  await assertFails(updateDoc(doc(db('eq'), 'contratos', 'C1', 'cobrancas', 'K1'), { status: 'perdoada' }));
  await assertSucceeds(updateDoc(doc(db('eq'), 'contratos', 'C1', 'cobrancas', 'K1'), { status: 'paga', pagoEm: '2027-01-05', pagoPor: 'eq' }));
  await assertFails(updateDoc(doc(db('eq'), 'contratos', 'C1', 'cobrancas', 'K2'), { status: 'aberta' })); // estorno é do admin
  await assertSucceeds(updateDoc(doc(db('adm'), 'contratos', 'C1', 'cobrancas', 'K2'), { status: 'aberta' }));
  await assertFails(deleteDoc(doc(db('adm'), 'contratos', 'C1')));
  await assertFails(deleteDoc(doc(db('adm'), 'contratos', 'C1', 'cobrancas', 'K1')));
});

// ---------- Site público (S1) ----------
test('vitrine: leitura pública; só o admin cria; equipe retira; chaves proibidas e extras falham', async () => {
  await assertSucceeds(getDoc(doc(db(), 'vitrine', 'I1')));
  await assertFails(setDoc(doc(db('eq'), 'vitrine', 'V2'), VITRINE));
  await assertFails(setDoc(doc(db('alug'), 'vitrine', 'V2'), VITRINE));
  await assertSucceeds(setDoc(doc(db('adm'), 'vitrine', 'V2'), VITRINE));
  for (const proibido of ['proprietarioId', 'endereco', 'corretorUid', 'condominio', 'iptu', 'status']) {
    await assertFails(setDoc(doc(db('adm'), 'vitrine', 'V3'), { ...VITRINE, [proibido]: 'x' }));
  }
  await assertFails(deleteDoc(doc(db('alug'), 'vitrine', 'I1')));
  await assertSucceeds(deleteDoc(doc(db('eq'), 'vitrine', 'I1')));
});
test('anônimo não lê imóveis, leads, inquilinos, contratos, proprietários', async () => {
  for (const [c, id] of [['imoveis', 'I1'], ['leads', 'ld1'], ['inquilinos', 'Q1'], ['contratos', 'C1'], ['proprietarios', 'P1']]) await assertFails(getDoc(doc(db(), c, id)));
});

test('imóvel interno: captador e equipe leem; outro corretor, sem parceria e anônimo não; proprietário só a equipe define', async () => {
  const ref = (uid, id = 'I1') => doc(db(uid), 'imoveis', id, 'interno', 'dados');
  for (const uid of ['alug', 'eq', 'adm']) await assertSucceeds(getDoc(ref(uid)));
  for (const uid of ['alug2', 'cor1', 'pend', 'inativo', undefined]) await assertFails(getDoc(ref(uid)));
  await assertSucceeds(updateDoc(ref('alug'), { endereco: 'Rua B, 20', obsInterna: 'y' }));
  await assertFails(updateDoc(ref('alug'), { proprietarioId: 'P2' })); // captador não define proprietário
  await assertFails(updateDoc(ref('alug2'), { endereco: 'invasão' }));
  await assertSucceeds(updateDoc(ref('eq'), { proprietarioId: 'P2' }));
  await assertFails(updateDoc(ref('eq'), { cpfDoDono: '123' })); // campo fora da lista
  await assertFails(deleteDoc(ref('eq')));
  await assertSucceeds(deleteDoc(ref('adm')));
});
test('imóvel interno: o captador cria junto com o imóvel (lote atômico) e a vitrine nunca recebe esses campos', async () => {
  const c = db('alug');
  const b = writeBatch(c);
  const ref = doc(c, 'imoveis', 'N1');
  b.set(ref, { ...IMOVEL, criadoEm: serverTimestamp() });
  b.set(doc(c, 'imoveis', 'N1', 'interno', 'dados'), { endereco: 'Rua C, 3', obsInterna: '' });
  await assertSucceeds(b.commit());
  await assertFails(setDoc(doc(db('adm'), 'vitrine', 'V9'), { ...VITRINE, endereco: 'Rua C, 3' }));
  await assertFails(setDoc(doc(db('adm'), 'vitrine', 'V9'), { ...VITRINE, interno: { endereco: 'x' } }));
});
