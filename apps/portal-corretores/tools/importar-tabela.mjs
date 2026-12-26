// Importa a tabela oficial de um empreendimento no Firestore (roda no GitHub Actions).
// Uso: FIREBASE_SA='<json da conta de serviço>' node tools/importar-tabela.mjs [empreendimento] [--simular]
// O log mostra só quantidades: nunca preços, nomes ou dados de cliente.
import { readFileSync } from 'node:fs';
import { createSign } from 'node:crypto';
import { lerTabelaVendas } from '../public/lotes-view.js';
import { planejarTabela } from '../public/mapa.js';
import { decifrar, arquivoTabela } from './tabela-cripto.mjs';

const simular = process.argv.includes('--simular');
const emp = process.argv.slice(2).find((a) => !a.startsWith('--')) || 'paraiso-prime';
const sa = JSON.parse(process.env.FIREBASE_SA || '{}');
if (!sa.private_key) throw new Error('FIREBASE_SA ausente.');
const projeto = sa.project_id;
const base = `https://firestore.googleapis.com/v1/projects/${projeto}/databases/(default)/documents`;

const arquivo = JSON.parse(readFileSync(new URL(`../dados/${arquivoTabela(emp)}`, import.meta.url), 'utf8'));
if (arquivo.empreendimento && arquivo.empreendimento !== emp) throw new Error(`O arquivo é de ${arquivo.empreendimento}, não de ${emp}.`);
const linhas = lerTabelaVendas(decifrar(arquivo, sa.private_key_id, sa.private_key));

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

export const paraFirestore = (v) => v === null || v === undefined ? { nullValue: null }
  : typeof v === 'string' ? { stringValue: v }
    : typeof v === 'boolean' ? { booleanValue: v }
      : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
        : Array.isArray(v) ? { arrayValue: { values: v.map(paraFirestore) } }
          : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, paraFirestore(x)])) } };
const deFirestore = (f) => f?.stringValue ?? f?.integerValue ?? f?.doubleValue ?? null;

const auth = { authorization: `Bearer ${await token()}`, 'content-type': 'application/json' };
async function api(caminho, corpo) {
  const r = await fetch(`${base}${caminho}`, { method: 'POST', headers: auth, body: JSON.stringify(corpo) });
  if (!r.ok) throw new Error(`Firestore ${caminho} respondeu ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r.json();
}

const resp = await api(':runQuery', { structuredQuery: {
  from: [{ collectionId: 'lotes' }],
  where: { fieldFilter: { field: { fieldPath: 'emp' }, op: 'EQUAL', value: { stringValue: emp } } }
} });
const atuais = resp.filter((x) => x.document).map(({ document: d }) => ({
  id: d.name.split('/').pop(), quadra: String(deFirestore(d.fields.quadra)), lote: String(deFirestore(d.fields.lote)), status: deFirestore(d.fields.status)
}));
const { ops, resumo } = planejarTabela(linhas, atuais, { emp });
console.log(`${emp}: tabela de ${arquivo.dataTabela || 'data não informada'}: ${linhas.length} lotes na tabela, ${atuais.length} já gravados.`);
console.log(`Resultado ${simular ? 'previsto' : 'gravado'}: ${resumo.disponiveis} disponíveis, ${resumo.vendidos} vendidos, ${resumo.reservasMantidas} reservas mantidas, ${resumo.vendidosMantidos} vendidos mantidos.`);
if (simular) process.exit(0);
for (let i = 0; i < ops.length; i += 400) {
  await api(':commit', { writes: ops.slice(i, i + 400).map(([id, d]) => ({
    update: { name: `projects/${projeto}/databases/(default)/documents/lotes/${id}`, fields: paraFirestore(d).mapValue.fields },
    updateMask: { fieldPaths: Object.keys(d) }
  })) });
}
console.log('Importação concluída.');
