// Grava as medidas descritivas (frente, fundo, latEsq, latDir) nos lotes de um empreendimento (dados/medidas-<emp>.json).
// Só grava lotes validados (revisar=false) cuja área cadastrada confere com a da planta (tolerância 1%); se a área cadastrada é zero, grava também a área da planta.
// Nunca toca em preço, status ou reserva. Uso: FIREBASE_SA='<json>' node tools/aplicar-medidas.mjs [empreendimento] [--simular]
// O log mostra só quantidades e identificadores de lote (nunca preços ou dados de cliente).
import { readFileSync } from 'node:fs';
import { createSign } from 'node:crypto';

const simular = process.argv.includes('--simular');
const emp = process.argv.slice(2).find((a) => !a.startsWith('--')) || 'paraiso-prime';
if (!['paraiso-prime', 'aguas-do-vale'].includes(emp)) throw new Error(`Empreendimento sem arquivo de medidas: ${emp}.`);
const sa = JSON.parse(process.env.FIREBASE_SA || '{}');
if (!sa.private_key) throw new Error('FIREBASE_SA ausente.');
const projeto = sa.project_id;
const base = `https://firestore.googleapis.com/v1/projects/${projeto}/databases/(default)/documents`;
const medidas = JSON.parse(readFileSync(new URL(`../dados/medidas-${emp}.json`, import.meta.url), 'utf8'));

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
async function api(caminho, corpo) {
  const r = await fetch(`${base}${caminho}`, { method: 'POST', headers: auth, body: JSON.stringify(corpo) });
  if (!r.ok) throw new Error(`Firestore ${caminho} respondeu ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r.json();
}
const valor = (f) => Number(f?.doubleValue ?? f?.integerValue ?? NaN);
const texto = (f) => f?.stringValue ?? '';

const resp = await api(':runQuery', { structuredQuery: {
  from: [{ collectionId: 'lotes' }],
  where: { fieldFilter: { field: { fieldPath: 'emp' }, op: 'EQUAL', value: { stringValue: emp } } }
} });
const atuais = new Map(resp.filter((x) => x.document).map(({ document: d }) => [
  `${texto(d.fields.quadra).toUpperCase()}-${parseInt(texto(d.fields.lote), 10)}`, { id: d.name.split('/').pop(), area: valor(d.fields.area) }
]));

let semArea = 0;
const ops = [], divergentes = [], semLote = [], pulados = [];
for (const m of medidas.lotes) {
  const chave = `${m.quadra}-${m.lote}`;
  if (m.revisar) { pulados.push(chave); continue; }
  const a = atuais.get(chave);
  if (!a) { semLote.push(chave); continue; }
  const medidasLote = { frente: m.frente, fundo: m.fundo, latEsq: m.latEsq, latDir: m.latDir };
  if (!(a.area > 0)) { ops.push([a.id, { ...medidasLote, area: m.areaPlanta }]); semArea++; continue; } // cadastro sem área: usa a da planta
  if (!(Math.abs(a.area - m.areaPlanta) / m.areaPlanta <= 0.01)) { divergentes.push(`${chave} (cadastro ${a.area} x planta ${m.areaPlanta})`); continue; }
  ops.push([a.id, medidasLote]);
}
console.log(`${emp}: ${medidas.lotes.length} lidas da planta, ${atuais.size} lotes no portal.`);
console.log(`${simular ? 'Previsto' : 'Gravado'}: ${ops.length} lotes. Em revisão (não gravados): ${pulados.length} [${pulados.join(', ')}].`);
console.log(`Lotes com área zerada no cadastro (área da planta gravada junto): ${semArea}.`);
console.log(`Área do cadastro diverge da planta (não gravados): ${divergentes.length}${divergentes.length ? ` -> ${divergentes.join('; ')}` : ''}.`);
console.log(`Sem lote correspondente no portal: ${semLote.length}.`);
if (simular) process.exit(0);
const num = (v) => (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v });
for (let i = 0; i < ops.length; i += 400) {
  await api(':commit', { writes: ops.slice(i, i + 400).map(([id, d]) => ({
    update: { name: `projects/${projeto}/databases/(default)/documents/lotes/${id}`, fields: Object.fromEntries(Object.entries(d).map(([k, v]) => [k, num(v)])) },
    updateMask: { fieldPaths: Object.keys(d) },
    currentDocument: { exists: true }
  })) });
}
console.log('Gravação concluída.');
