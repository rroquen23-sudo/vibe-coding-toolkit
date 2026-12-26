// Migração única da trava por empreendimento: corretor já ativo recebe empsLiberados = ['paraiso-prime'].
// Antes de gravar, copia users, lotes, empreendimentos e config para backups/<id>/itens (nenhum cliente lê essa coleção).
// Roda no deploy ANTES das regras novas; o marcador config/migracao-acesso impede repetir.
// Uso: FIREBASE_SA='<json>' node tools/migrar-acesso.mjs [--simular]. O log mostra só contagens.
import { createSign } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const planoMigracao = (usuarios) => usuarios.filter((u) => u.role === 'corretor' && u.ativo === true && !u.temCampo);

async function main() {
  const simular = process.argv.includes('--simular');
  const emulador = process.env.FIRESTORE_EMULATOR_HOST; // só para ensaio local
  const sa = emulador ? { project_id: 'demo-portal' } : JSON.parse(process.env.FIREBASE_SA || '{}');
  if (!emulador && !sa.private_key) throw new Error('FIREBASE_SA ausente.');
  const raiz = `projects/${sa.project_id}/databases/(default)/documents`;
  const base = `${emulador ? `http://${emulador}` : 'https://firestore.googleapis.com'}/v1/${raiz}`;
  const obterToken = async () => {
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const agora = Math.floor(Date.now() / 1000);
    const corpo = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat: agora, exp: agora + 3600 })}`;
    const assinatura = createSign('RSA-SHA256').update(corpo).sign(sa.private_key, 'base64url');
    const rt = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${corpo}.${assinatura}` })
    });
    if (!rt.ok) throw new Error(`Falha ao autenticar (${rt.status}).`);
    return (await rt.json()).access_token;
  };
  const auth = { authorization: `Bearer ${emulador ? 'owner' : await obterToken()}`, 'content-type': 'application/json' };
  const chamar = async (metodo, caminho, dados) => {
    const r = await fetch(`${base}${caminho}`, { method: metodo, headers: auth, body: dados ? JSON.stringify(dados) : undefined });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Firestore ${caminho} respondeu ${r.status}: ${(await r.text()).slice(0, 300)}`);
    return r.json();
  };
  const ler = async (col) => (await chamar('POST', ':runQuery', { structuredQuery: { from: [{ collectionId: col }] } }))
    .filter((x) => x.document).map((x) => x.document);
  const gravar = async (writes) => { for (let i = 0; i < writes.length; i += 200) await chamar('POST', ':commit', { writes: writes.slice(i, i + 200) }); };

  if (await chamar('GET', '/config/migracao-acesso')) return console.log('Migração de acesso já feita; nada a fazer.');
  const colecoes = {};
  for (const c of ['users', 'lotes', 'empreendimentos', 'config']) colecoes[c] = await ler(c);
  const id = (d) => d.name.split('/').pop();
  const alvo = planoMigracao(colecoes.users.map((d) => ({
    id: id(d), role: d.fields?.role?.stringValue, ativo: d.fields?.ativo?.booleanValue, temCampo: 'empsLiberados' in (d.fields || {})
  })));
  console.log(`Contagens: ${Object.entries(colecoes).map(([c, l]) => `${c}=${l.length}`).join(', ')}. Corretores a liberar no Paraíso Prime: ${alvo.length}.`);
  if (simular) return console.log('Simulação: nada gravado.');

  const carimbo = `acesso-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  const copias = Object.entries(colecoes).flatMap(([c, l]) => l.map((d) => ({
    update: { name: `${raiz}/backups/${carimbo}/itens/${c}__${id(d)}`, fields: d.fields || {} }
  })));
  await gravar(copias);
  const salvas = (await chamar('POST', `/backups/${carimbo}:runQuery`, { structuredQuery: { from: [{ collectionId: 'itens' }], select: { fields: [{ fieldPath: '__name__' }] } } }))
    .filter((x) => x.document).length;
  if (salvas !== copias.length) throw new Error(`Backup incompleto (${salvas} de ${copias.length}); nada foi migrado.`);
  console.log(`Backup conferido: ${salvas} documentos em backups/${carimbo}.`);

  await gravar(alvo.map((u) => ({
    update: { name: `${raiz}/users/${u.id}`, fields: { empsLiberados: { arrayValue: { values: [{ stringValue: 'paraiso-prime' }] } } } },
    updateMask: { fieldPaths: ['empsLiberados'] }, currentDocument: { exists: true }
  })));
  await chamar('PATCH', '/config/migracao-acesso', { fields: { backup: { stringValue: carimbo }, corretores: { integerValue: String(alvo.length) } } });
  console.log(`Migração concluída: ${alvo.length} corretor(es) liberado(s).`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main();
