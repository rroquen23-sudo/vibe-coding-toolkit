// Uso: node tools/cifrar-tabela.mjs <tabela.tsv> "<data da tabela>" [empreendimento, padrão paraiso-prime]
// Gera dados/tabela-<empreendimento>.enc.json com as linhas da TABELA GERAL (colunas separadas por tab ou ;).
import { readFileSync, writeFileSync } from 'node:fs';
import { lerTabelaVendas } from '../public/lotes-view.js';
import { cifrar, arquivoTabela } from './tabela-cripto.mjs';

const CONTA = 'github-deploy@aguasdovale-portal.iam.gserviceaccount.com';
const [arquivo, dataTabela = '', emp = 'paraiso-prime'] = process.argv.slice(2);
const destino = arquivoTabela(emp);
if (!arquivo) throw new Error('Informe o arquivo da tabela.');
const texto = readFileSync(arquivo, 'utf8');
const n = lerTabelaVendas(texto).length;
if (!n) throw new Error('Nenhuma linha de lote reconhecida.');
const r = await fetch(`https://www.googleapis.com/robot/v1/metadata/x509/${CONTA}`);
if (!r.ok) throw new Error(`Certificados da conta de deploy indisponíveis (${r.status}).`);
const saida = new URL(`../dados/${destino}`, import.meta.url);
writeFileSync(saida, `${JSON.stringify(cifrar(texto, await r.json(), { empreendimento: emp, dataTabela, lotes: n }), null, 2)}\n`);
console.log(`${n} lotes criptografados em ${saida.pathname}`);
