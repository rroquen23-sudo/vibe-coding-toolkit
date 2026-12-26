// Tabela de vendas criptografada para um repositório público.
// AES-256-GCM no conteúdo; a chave AES vai embrulhada (RSA-OAEP/SHA-256) para cada certificado público da
// conta de serviço de deploy. Só quem tem a chave privada da conta (o GitHub Actions, pelo secret) abre.
import { createCipheriv, createDecipheriv, createPublicKey, privateDecrypt, publicEncrypt, randomBytes, constants } from 'node:crypto';

// Empreendimentos com tabela oficial cifrada em dados/. Outro condomínio: incluir aqui e no workflow de deploy.
export const EMPS_TABELA = ['paraiso-prime', 'aguas-do-vale'];
export function arquivoTabela(emp) {
  if (!EMPS_TABELA.includes(emp)) throw new Error(`Empreendimento sem tabela oficial: ${emp}. Use ${EMPS_TABELA.join(' ou ')}.`);
  return `tabela-${emp}.enc.json`;
}

export function cifrar(texto, certificados, meta = {}) {
  const chave = randomBytes(32);
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', chave, iv);
  const dados = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
  const chaves = Object.fromEntries(Object.entries(certificados).map(([kid, pem]) => [kid,
    publicEncrypt({ key: createPublicKey(pem), padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, chave).toString('base64')]));
  return { versao: 1, ...meta, chaves, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), dados: dados.toString('base64') };
}

export function decifrar(arquivo, kid, chavePrivadaPem) {
  const embrulhada = arquivo.chaves?.[kid];
  if (!embrulhada) throw new Error('A tabela não foi criptografada para a chave atual da conta de deploy. Gere o arquivo de novo.');
  const chave = privateDecrypt({ key: chavePrivadaPem, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(embrulhada, 'base64'));
  const d = createDecipheriv('aes-256-gcm', chave, Buffer.from(arquivo.iv, 'base64'));
  d.setAuthTag(Buffer.from(arquivo.tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(arquivo.dados, 'base64')), d.final()]).toString('utf8');
}
