// Cálculo do simulador (puro, testado em simulador.test.mjs).
// Regras comerciais:
// - Desconto no valor do lote só à vista e no 12x (este exige entrada mínima de 50%).
// - Financiado não tem desconto: entrada maior reduz o saldo e a parcela é recalculada pela Tabela Price,
//   com a taxa implícita da própria tabela oficial do lote (a tabela é Price com juros ajustados por lote).
// - Qualquer condição acima disso só com "condição especial" aprovada pela coordenação (especialPct).
import { num } from './regras.js';

const r2 = (v) => Math.round(v * 100) / 100;

export function planosDoLote(lote, cfg) {
  const lista = [{ id: 'avista', nome: 'À vista' }];
  if (num(cfg.parcelasSemJurosMax) > 1) lista.push({ id: 'parcelado', nome: `${cfg.parcelasSemJurosMax}x sem juros` });
  const permitidos = cfg.planos || [cfg.financiamentoMeses];
  const oficiais = (lote?.tabela?.planos || []).filter((p) => num(p.sem) > 0).map((p) => p.meses);
  const meses = oficiais.length ? oficiais.filter((m) => permitidos.includes(m)) : permitidos;
  meses.forEach((m) => lista.push({ id: `f${m}`, nome: `${m}x`, meses: m }));
  return lista;
}

// Entrada mínima e degraus de entrada de cada plano.
export const entradaMinima = (plano, cfg) => (plano === 'parcelado' ? num(cfg.parceladoEntradaMinPct || 50) : num(cfg.entradaMinPct));
export const degrausDoPlano = (plano, cfg) => (plano === 'parcelado'
  ? (cfg.degrausParcelado || [50, 60, 70, 80, 90]) : (cfg.degrausEntrada || [cfg.entradaMinPct])).filter((d) => d >= entradaMinima(plano, cfg));

export function descontoLiberado({ plano, cfg }) {
  if (plano === 'avista') return num(cfg.descontoAvistaPct);
  if (plano === 'parcelado') return num(cfg.descontoParceladoPct);
  return 0;
}

// Valor presente de n parcelas + anuais (a cada 12 meses) a juros mensais i.
const vp = (i, parcela, n, anual = 0, nAnuais = 0) => {
  let s = 0;
  for (let k = 1; k <= n; k++) s += parcela / (1 + i) ** k;
  for (let k = 1; k <= nAnuais; k++) s += anual / (1 + i) ** (12 * k);
  return s;
};

// Taxa mensal que faz as parcelas oficiais pagarem exatamente o saldo oficial (bisseção).
export function taxaImplicita(saldo, parcela, n, anual = 0, nAnuais = 0) {
  let lo = -0.05; let hi = 0.1;
  for (let k = 0; k < 100; k++) {
    const m = (lo + hi) / 2;
    if (vp(m, parcela, n, anual, nAnuais) > saldo) lo = m; else hi = m;
  }
  return (lo + hi) / 2;
}

// Parcela Price para um saldo, descontando o valor presente das anuais.
export function parcelaPrice(saldo, i, n, anual = 0, nAnuais = 0) {
  const fator = vp(i, 1, n);
  return (saldo - vp(i, 0, 0, anual, nAnuais)) / fator;
}

// Retorna null quando o lote não tem preço ("Preço a confirmar").
export function calcularSimulacao({ lote, cfg, plano, entradaPct, entradaValor, especialPct = 0 }) {
  const preco = num(lote?.preco);
  if (!(preco > 0)) return null;
  const minPct = entradaMinima(plano, cfg);
  const pctPedido = entradaValor !== undefined ? null : Math.max(num(entradaPct) || minPct, minPct);
  const auto = descontoLiberado({ plano, cfg });
  const desconto = Math.max(auto, num(especialPct));
  const valorFinal = r2(preco * (1 - desconto / 100));
  const base = { preco, desconto, descontoAuto: auto, especial: num(especialPct) > auto, valorFinal, plano };

  if (plano === 'avista') return { ...base, entrada: valorFinal, parcelas: 0, parcelaSem: 0, parcelaCom: null, total: valorFinal, oficial: false };

  const entradaMin = r2((valorFinal * minPct) / 100);
  let entrada = pctPedido !== null ? r2((valorFinal * pctPedido) / 100) : num(entradaValor);
  // Entrada mínima sem desconto = exatamente a entrada da tabela oficial (evita centavos de arredondamento).
  if (plano !== 'parcelado' && desconto === 0 && pctPedido === minPct && num(lote.tabela?.entrada) > 0) entrada = num(lote.tabela.entrada);
  const entradaAjustada = entrada + 0.005 < entradaMin;
  if (entradaAjustada) entrada = entradaMin;
  entrada = Math.min(entrada, valorFinal);
  const saldo = Math.max(valorFinal - entrada, 0);
  const entradaPctReal = (entrada / valorFinal) * 100;

  if (plano === 'parcelado') {
    const n = num(cfg.parcelasSemJurosMax);
    return { ...base, entrada, entradaMin, entradaAjustada, entradaPct: entradaPctReal, parcelas: n, parcelaSem: r2(saldo / n), parcelaCom: null, total: valorFinal, oficial: false };
  }

  const meses = Number(String(plano).slice(1));
  const of = (lote.tabela?.planos || []).find((p) => p.meses === meses && num(p.sem) > 0);
  let parcelaSem; let parcelaCom = null; let anual = 0; let oficial = false; let taxa = null;
  if (of && num(lote.tabela.entrada) > 0) {
    const saldoOficial = preco - num(lote.tabela.entrada);
    const nA = meses / 12;
    taxa = taxaImplicita(saldoOficial, num(of.sem), meses);
    parcelaSem = r2(parcelaPrice(saldo, taxa, meses));
    if (num(of.com) > 0) {
      anual = num(of.anual);
      const taxaCom = taxaImplicita(saldoOficial, num(of.com), meses, anual, nA);
      parcelaCom = r2(Math.max(parcelaPrice(saldo, taxaCom, meses, anual, nA), 0));
    }
    oficial = desconto === 0 && Math.abs(entrada - num(lote.tabela.entrada)) < 5;
    if (oficial) { parcelaSem = num(of.sem); if (parcelaCom !== null) parcelaCom = num(of.com); }
  } else {
    const t = num(cfg.taxaMensal) / 100;
    parcelaSem = r2(t > 0 ? (saldo * t) / (1 - Math.pow(1 + t, -meses)) : saldo / meses);
  }
  const nAnuais = parcelaCom ? meses / 12 : 0;
  return {
    ...base, entrada, entradaMin, entradaAjustada, entradaPct: entradaPctReal, parcelas: meses, parcelaSem, parcelaCom, anual, nAnuais, taxa,
    total: r2(entrada + parcelaSem * meses), totalCom: parcelaCom ? r2(entrada + parcelaCom * meses + anual * nAnuais) : null, oficial
  };
}
