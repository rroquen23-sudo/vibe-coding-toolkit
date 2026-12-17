// Migra a origem dos leads (coleção `leads`) e a lista de origens do CRM (`config/crm`) para os valores novos.
// Só altera o campo `origem` dos leads com valor antigo (mapa em dados/migracoes/origens-2026-12-11.json); nada mais.
// Uso: FIREBASE_SA='<json>' node tools/migrar-origens.mjs [--simular]. O log mostra só contagens.
import { readFileSync } from 'node:fs';
import { createSign } from 'node:crypto';

const simular = process.argv.includes('--simular');
const sa = JSON.parse(process.env.FIREBASE_SA || '{}');
if (!sa.private_key) throw new Error('FIREBASE_SA ausente.');
const projeto = sa.project_id;
const raiz = `projects/${projeto}/databases/(default)/documents`;
const base = `https://firestore.googleapis.com/v1/${raiz}`;
const mig = JSON.parse(readFileSync(new URL('../dados/migracoes/origens-2026-12-11.json', import.meta.url), 'utf8'));

const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
async function token() {
  const agora = Math.floor(Date.now() / 1000);
  const corpo = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat: agora, exp: agora + 3600 })}`;
  const assinatura = createSign('RSA-SHA256').update(corpo).sign(sa.private_key, 'base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${corpo}.${assinatura}` })
  });
  if (!r.ok) throw new Error(`Falha ao autenticar (${r.status}).`);
  return (await r.json()).access_token;
}
const auth = { authorization: `Bearer ${await token()}`, 'content-type': 'application/json' };
async function chamar(metodo, caminho, corpo) {
  const r = await fetch(`${base}${caminho}`, { method: metodo, headers: auth, body: corpo ? JSON.stringify(corpo) : undefined });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Firestore ${caminho} respondeu ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r.json();
}
async function contarPorOrigem() {
  const resp = await chamar('POST', ':runQuery', { structuredQuery: { from: [{ collectionId: 'leads' }] } });
  const docs = resp.filter((x) => x.document).map(({ document: d }) => ({ id: d.name.split('/').pop(), origem: d.fields?.origem?.stringValue ?? '' }));
  const c = {};
  for (const d of docs) c[d.origem || '(vazia)'] = (c[d.origem || '(vazia)'] || 0) + 1;
  return { docs, c };
}

const antes = await contarPorOrigem();
console.log(`Leads: ${antes.docs.length}. Origens antes: ${JSON.stringify(antes.c)}`);
const alvo = antes.docs.filter((d) => mig.mapa[d.origem]);
const previsto = {};
for (const d of antes.docs) { const n = mig.mapa[d.origem] || d.origem || '(vazia)'; previsto[n] = (previsto[n] || 0) + 1; }
console.log(`${simular ? 'Previsto' : 'A gravar'}: ${alvo.length} leads com origem antiga. Origens depois (previsto): ${JSON.stringify(previsto)}`);

const cfg = await chamar('GET', '/config/crm');
const listaCfg = cfg?.fields?.origens?.arrayValue?.values?.map((v) => v.stringValue) || null;
const cfgAntiga = listaCfg && JSON.stringify(listaCfg) === JSON.stringify(mig.listaAntiga);
console.log(`config/crm: ${listaCfg ? `lista de origens ${cfgAntiga ? 'padrão antiga (será trocada pela nova)' : 'personalizada (sem troca; o app mapeia os valores antigos na tela)'}` : 'sem lista salva (usa o padrão novo)'}.`);
if (simular) process.exit(0);

for (let i = 0; i < alvo.length; i += 400) {
  await chamar('POST', ':commit', { writes: alvo.slice(i, i + 400).map((d) => ({
    update: { name: `${raiz}/leads/${d.id}`, fields: { origem: { stringValue: mig.mapa[d.origem] } } },
    updateMask: { fieldPaths: ['origem'] }, currentDocument: { exists: true }
  })) });
}
if (cfgAntiga) {
  await chamar('PATCH', '/config/crm?updateMask.fieldPaths=origens', { fields: { origens: { arrayValue: { values: mig.listaNova.map((stringValue) => ({ stringValue })) } } } });
}
const depois = await contarPorOrigem();
console.log(`Origens depois: ${JSON.stringify(depois.c)}`);
const ok = depois.docs.length === antes.docs.length && JSON.stringify(Object.entries(depois.c).sort()) === JSON.stringify(Object.entries(previsto).sort());
console.log(ok ? 'Conferência OK: total de leads igual e contagens batem com o previsto.' : 'ATENÇÃO: contagens não batem com o previsto.');
if (!ok) process.exit(1);
