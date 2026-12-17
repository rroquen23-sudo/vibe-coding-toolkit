// Módulo de Aluguéis (puro, testado em alugueis.test.mjs): imóveis, filtros e vitrine pública.
import { num } from './regras.js';

export const EMP_ALUGUEIS = 'alugueis-imoveis';
export const TIPOS_IMOVEL = ['Casa', 'Apartamento', 'Kitnet', 'Sala comercial', 'Terreno', 'Outro'];
export const STATUS_IMOVEL = { disponivel: 'Disponível', reservado: 'Reservado', alugado: 'Alugado', inativo: 'Inativo' };
export const PUBLICACAO = { solicitada: 'Publicação solicitada', aprovada: 'Publicado no site', recusada: 'Publicação recusada', removida: 'Retirado do site' };

// Único conjunto de campos que pode ir ao documento público `vitrine/{id}`. Qualquer outro campo do imóvel
// (proprietário, endereço completo, captador, condomínio/IPTU, etc.) NUNCA é copiado. Espelhado em firestore.rules.
export const VITRINE_CAMPOS = ['codigo', 'titulo', 'tipo', 'bairro', 'cidade', 'descricao', 'fotos', 'area', 'quartos', 'banheiros', 'vagas',
  'valorAluguel', 'diferenciais', 'disponivel', 'publicadoEm'];
export const CAMPOS_PROIBIDOS_VITRINE = ['proprietarioId', 'endereco', 'interno', 'corretorUid', 'corretorNome', 'condominio', 'iptu', 'status',
  'publicacao', 'arquivado', 'arquivadoPor', 'obsInterna', 'emp'];

const txt = (v, max) => String(v ?? '').trim().slice(0, max);
const urlsFoto = (v) => String(Array.isArray(v) ? v.join('\n') : v ?? '').split(/\s*[\n,]\s*/).map((x) => x.trim()).filter(Boolean);
const fotoValida = (u) => /^https:\/\/[^\s/$.?#][^\s]*$/i.test(u) && u.length <= 500;

// Valida o formulário do imóvel. Devolve { erros, dados, interno } (dados = documento do imóvel; interno = subdocumento restrito).
export function validarImovel(f = {}) {
  const erros = [];
  const dados = {
    codigo: txt(f.codigo, 20).toUpperCase(), titulo: txt(f.titulo, 80), tipo: txt(f.tipo, 30),
    bairro: txt(f.bairro, 60), cidade: txt(f.cidade, 60), descricao: txt(f.descricao, 1500),
    quartos: Math.max(0, Math.round(num(f.quartos))), banheiros: Math.max(0, Math.round(num(f.banheiros))), vagas: Math.max(0, Math.round(num(f.vagas))),
    area: num(f.area), valorAluguel: num(f.valorAluguel), condominio: num(f.condominio), iptu: num(f.iptu),
    diferenciais: String(f.diferenciais ?? '').split(/\s*[\n,]\s*/).map((x) => x.trim().slice(0, 40)).filter(Boolean).slice(0, 12),
    fotos: urlsFoto(f.fotos)
  };
  // Dados internos (subdocumento imoveis/{id}/interno/dados): endereço completo e observação; nunca vão ao site.
  const interno = { endereco: txt(f.endereco, 160), obsInterna: txt(f.obsInterna, 500) };
  if (!dados.codigo) erros.push('Informe o código do imóvel.');
  if (!TIPOS_IMOVEL.includes(dados.tipo)) erros.push('Escolha o tipo do imóvel.');
  if (!dados.bairro || !dados.cidade) erros.push('Informe bairro e cidade.');
  if (!(dados.valorAluguel > 0)) erros.push('Informe o valor do aluguel.');
  if (dados.fotos.length > 10) erros.push('Máximo de 10 fotos.');
  if (dados.fotos.some((u) => !fotoValida(u))) erros.push('As fotos precisam ser links https:// válidos.');
  return { erros, dados, interno };
}

export function filtrarImoveis(lista, { status = '', tipo = '', min = 0, max = 0, busca = '', arquivados = false } = {}) {
  const t = String(busca).trim().toLowerCase();
  return lista.filter((i) => !!i.arquivado === !!arquivados
    && (!status || i.status === status) && (!tipo || i.tipo === tipo)
    && (!(num(min) > 0) || num(i.valorAluguel) >= num(min)) && (!(num(max) > 0) || num(i.valorAluguel) <= num(max))
    && (!t || `${i.codigo} ${i.titulo} ${i.bairro} ${i.cidade}`.toLowerCase().includes(t)));
}

// O que falta para solicitar a publicação no site (lista vazia = pode solicitar).
export function faltaParaPublicar(i = {}) {
  const f = [];
  if (i.arquivado) f.push('imóvel arquivado');
  if (i.status !== 'disponivel') f.push('imóvel precisa estar disponível');
  if (!String(i.titulo || '').trim()) f.push('título');
  if (!String(i.descricao || '').trim()) f.push('descrição');
  if (!(Array.isArray(i.fotos) && i.fotos.length)) f.push('ao menos 1 foto');
  if (!String(i.bairro || '').trim() || !String(i.cidade || '').trim()) f.push('bairro e cidade');
  if (!(num(i.valorAluguel) > 0)) f.push('valor do aluguel');
  return f;
}

// Cópia pública do imóvel: só os campos de VITRINE_CAMPOS, sem referência ao documento interno.
export function vitrineDoImovel(i, publicadoEm) {
  const v = {
    codigo: i.codigo, titulo: i.titulo, tipo: i.tipo, bairro: i.bairro, cidade: i.cidade, descricao: i.descricao,
    fotos: i.fotos || [], area: num(i.area), quartos: num(i.quartos), banheiros: num(i.banheiros), vagas: num(i.vagas),
    valorAluguel: num(i.valorAluguel), diferenciais: i.diferenciais || [], disponivel: i.status === 'disponivel', publicadoEm
  };
  return Object.fromEntries(VITRINE_CAMPOS.map((k) => [k, v[k]]));
}

export const precoAluguel = (v) => (num(v) > 0 ? num(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : 'A combinar');

// ---------- Regras de contrato (usadas na T4; já testadas aqui) ----------
const ativo = (c) => c?.status === 'ativo';
// Contrato ativo impede arquivar (ou excluir) o imóvel.
export const podeArquivarImovel = (imovelId, contratos = []) => !contratos.some((c) => c.imovelId === imovelId && ativo(c));
// Valida um contrato novo: imóvel livre (sem outro contrato ativo), fim > início, valor e vencimento coerentes.
export function validarContrato(c, contratos = []) {
  const erros = [];
  if (!c?.imovelId) erros.push('Escolha o imóvel.');
  if (!c?.inquilinoId) erros.push('Escolha o inquilino.');
  if (contratos.some((x) => x.imovelId === c?.imovelId && ativo(x) && x.id !== c?.id)) erros.push('Este imóvel já tem contrato ativo.');
  const ini = Date.parse(c?.inicio), fim = Date.parse(c?.fim);
  if (!Number.isFinite(ini) || !Number.isFinite(fim)) erros.push('Informe as datas de início e fim.');
  else if (!(fim > ini)) erros.push('A data de fim precisa ser depois do início.');
  const dia = Number(c?.diaVencimento);
  if (!(Number.isInteger(dia) && dia >= 1 && dia <= 28)) erros.push('O dia do vencimento vai de 1 a 28.');
  if (!(num(c?.valor) > 0)) erros.push('Informe o valor do aluguel.');
  return erros;
}
