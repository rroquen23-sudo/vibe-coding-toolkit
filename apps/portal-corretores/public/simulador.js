// Cálculo do simulador (puro, testado em simulador.test.mjs).
// O corretor não digita desconto: ele escolhe plano e degrau de entrada, e a régua do Admin libera o desconto.
// Acima da régua, só com "condição especial" aprovada pelo Admin (especialPct).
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

export function descontoLiberado({ plano, entradaPct = 0, cfg }) {
  if (plano === 'avista') return num(cfg.descontoAvistaPct);
  if (plano === 'parcelado') return num(cfg.descontoParceladoPct);
  return (cfg.reguaEntrada || []).filter((d) => entradaPct + 1e-9 >= d.min).reduce((m, d) => Math.max(m, d.pct), 0);
}

// Retorna null quando o lote não tem preço ("Preço a confirmar").
export function calcularSimulacao({ lote, cfg, plano, entradaPct, entradaValor, especialPct = 0 }) {
  const preco = num(lote?.preco);
  if (!(preco > 0)) return null;
  const minPct = num(cfg.entradaMinPct);
  const pctPedido = entradaValor !== undefined ? null : Math.max(num(entradaPct) || minPct, minPct);
  const auto = descontoLiberado({ plano, entradaPct: pctPedido ?? 0, cfg });
  const desconto = Math.max(auto, num(especialPct));
  const valorFinal = r2(preco * (1 - desconto / 100));
  const base = { preco, desconto, descontoAuto: auto, especial: num(especialPct) > auto, valorFinal, plano };

  if (plano === 'avista') return { ...base, entrada: valorFinal, parcelas: 0, parcelaSem: 0, parcelaCom: null, total: valorFinal, oficial: desconto === 0 };

  const entradaMin = r2((valorFinal * minPct) / 100);
  let entrada = pctPedido !== null ? r2((valorFinal * pctPedido) / 100) : num(entradaValor);
  // Entrada mínima sem desconto = exatamente a entrada da tabela oficial (evita centavos de arredondamento).
  if (desconto === 0 && pctPedido === minPct && num(lote.tabela?.entrada) > 0) entrada = num(lote.tabela.entrada);
  const entradaAjustada = entrada + 0.005 < entradaMin;
  if (entradaAjustada) entrada = entradaMin;
  const saldo = Math.max(valorFinal - entrada, 0);
  const entradaPctReal = (entrada / valorFinal) * 100;

  if (plano === 'parcelado') {
    const n = num(cfg.parcelasSemJurosMax);
    return { ...base, entrada, entradaMin, entradaAjustada, entradaPct: entradaPctReal, parcelas: n, parcelaSem: r2(saldo / n), parcelaCom: null, total: valorFinal, oficial: false };
  }

  const meses = Number(String(plano).slice(1));
  const of = (lote.tabela?.planos || []).find((p) => p.meses === meses && num(p.sem) > 0);
  let parcelaSem; let parcelaCom = null; let anual = 0; let oficial = false;
  if (of && num(lote.tabela.entrada) > 0) {
    // Mantém a proporção oficial parcela/saldo (juros e correção embutidos na tabela).
    const saldoOficial = preco - num(lote.tabela.entrada);
    parcelaSem = r2((saldo * num(of.sem)) / saldoOficial);
    if (num(of.com) > 0) { parcelaCom = r2((saldo * num(of.com)) / saldoOficial); anual = num(of.anual); }
    oficial = desconto === 0 && Math.abs(entrada - num(lote.tabela.entrada)) < 5;
  } else {
    const t = num(cfg.taxaMensal) / 100;
    parcelaSem = r2(t > 0 ? (saldo * t) / (1 - Math.pow(1 + t, -meses)) : saldo / meses);
  }
  const nAnuais = parcelaCom ? meses / 12 : 0;
  return {
    ...base, entrada, entradaMin, entradaAjustada, entradaPct: entradaPctReal, parcelas: meses, parcelaSem, parcelaCom, anual, nAnuais,
    total: r2(entrada + parcelaSem * meses), totalCom: parcelaCom ? r2(entrada + parcelaCom * meses + anual * nAnuais) : null, oficial
  };
}
