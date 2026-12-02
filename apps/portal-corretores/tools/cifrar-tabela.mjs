// Uso: node tools/cifrar-tabela.mjs <tabela.tsv> "<data da tabela>"
// Gera dados/tabela-paraiso-prime.enc.json com as linhas da TABELA GERAL (colunas separadas por tab ou ;).
import { readFileSync, writeFileSync } from 'node:fs';
import { lerTabelaVendas } from '../public/lotes-view.js';
import { cifrar } from './tabela-cripto.mjs';

const CONTA = 'github-deploy@aguasdovale-portal.iam.gserviceaccount.com';
const [arquivo, dataTabela = ''] = process.argv.slice(2);
if (!arquivo) throw new Error('Informe o arquivo da tabela.');
const texto = readFileSync(arquivo, 'utf8');
const n = lerTabelaVendas(texto).length;
if (!n) throw new Error('Nenhuma linha de lote reconhecida.');
const r = await fetch(`https://www.googleapis.com/robot/v1/metadata/x509/${CONTA}`);
if (!r.ok) throw new Error(`Certificados da conta de deploy indisponíveis (${r.status}).`);
const saida = new URL('../dados/tabela-paraiso-prime.enc.json', import.meta.url);
writeFileSync(saida, `${JSON.stringify(cifrar(texto, await r.json(), { empreendimento: 'paraiso-prime', dataTabela, lotes: n }), null, 2)}\n`);
console.log(`${n} lotes criptografados em ${saida.pathname}`);
