// Regras de negócio puras (sem Firebase) — testadas em regras.test.mjs.

export const EMP_PADRAO = {
  'paraiso-prime': {
    nome: 'Condomínio Paraíso Prime',
    ativo: true,
    entradaMinPct: 6.66,
    parcelasSemJurosMax: 12,
    financiamentoMeses: 120,
    taxaMensal: 0,
    planos: [60, 120, 180],
    degrausEntrada: [6.66, 10, 15, 20, 30],
    degrausParcelado: [50, 60, 70, 80, 90],
    parceladoEntradaMinPct: 50,
    descontoAvistaPct: 20,
    descontoParceladoPct: 10,
    validadeCondicaoHoras: 48,
    validadePropostaDias: 3,
    notaReajuste:
      'As parcelas são reajustadas anualmente pelo IGP-M a partir da 13ª parcela. No Condomínio Paraíso Prime, o reajuste só começa após a conclusão das obras do empreendimento. Valores sujeitos a confirmação pela incorporadora.',
    reservaHoras: 48,
    faixasComissao: [
      { min: 1, pct: 3 },
      { min: 4, pct: 4 },
      { min: 7, pct: 5 },
      { min: 10, pct: 6 }
    ],
    superMetaLotes: 20,
    superMetaDias: 20,
    modeloProposta:
      'PROPOSTA — {empreendimento}\nQuadra {quadra} | Lote {lote} | Área {area} m²\nValor de tabela: {preco}\nCliente: ________\nForma de pagamento: ________\nCorretor: {corretor}'
  },
  'aguas-do-vale': {
    nome: 'Condomínio Águas do Vale',
    ativo: false,
    entradaMinPct: 10,
    parcelasSemJurosMax: 12,
    financiamentoMeses: 120,
    taxaMensal: 0,
    planos: [60, 120, 180],
    degrausEntrada: [10, 15, 20, 30],
    degrausParcelado: [50, 60, 70, 80, 90],
    parceladoEntradaMinPct: 50,
    descontoAvistaPct: 20,
    descontoParceladoPct: 10,
    validadeCondicaoHoras: 48,
    validadePropostaDias: 3,
    notaReajuste:
      'As parcelas são reajustadas anualmente pelo IGP-M a partir da 13ª parcela. Valores sujeitos a confirmação pela incorporadora.',
    reservaHoras: 48,
    faixasComissao: [{ min: 1, pct: 3 }],
    superMetaLotes: 0,
    superMetaDias: 0,
    modeloProposta:
      'PROPOSTA — {empreendimento}\nQuadra {quadra} | Lote {lote} | Área {area} m²\nValor de tabela: {preco}\nCliente: ________\nForma de pagamento: ________\nCorretor: {corretor}'
  }
};

export const fmtBRL = (v) =>
  (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const num = (v) => {
  if (typeof v === 'number') return v;
  const s = String(v ?? '').trim().replace(/[R$\s]/g, '');
  const n = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  return Number(n) || 0;
};

export function faixaComissao(qtd, faixas = []) {
  let pct = 0;
  for (const f of [...faixas].sort((a, b) => a.min - b.min)) if (qtd >= f.min) pct = f.pct;
  return pct;
}

const anoMes = (d) => {
  const x = d instanceof Date ? d : new Date();
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`;
};

// vendas: [{ dataVenda: 'YYYY-MM-DD', valorVendido }] já filtradas (aprovadas, corretor, empreendimento)
export function calcComissao(vendas, cfg, ref = new Date()) {
  const mes = vendas.filter((v) => String(v.dataVenda || '').slice(0, 7) === anoMes(ref));
  const qtd = mes.length;
  const pct = faixaComissao(qtd, cfg.faixasComissao);
  const total = mes.reduce((s, v) => s + num(v.valorVendido), 0);
  const dias = cfg.superMetaDias || 0;
  const superMeta = mes.filter((v) => Number(String(v.dataVenda).slice(8, 10)) <= dias).length;
  return { qtd, pct, total, comissao: (total * pct) / 100, superMeta };
}

export function simular({ preco, descontoPct = 0, descontoValor = 0, entrada = 0, plano, parcelas, cfg }) {
  const valorFinal = Math.max(num(preco) * (1 - num(descontoPct) / 100) - num(descontoValor), 0);
  const entradaMin = (valorFinal * cfg.entradaMinPct) / 100;
  if (plano === 'avista') {
    return { valorFinal, entradaMin, entrada: valorFinal, entradaOk: true, saldo: 0, parcelas: 0, parcela: 0, total: valorFinal };
  }
  const e = num(entrada);
  const saldo = Math.max(valorFinal - e, 0);
  const n = Math.max(1, Math.round(num(parcelas)));
  const t = plano === 'financiado' ? num(cfg.taxaMensal) / 100 : 0;
  const parcela = t > 0 ? (saldo * t) / (1 - Math.pow(1 + t, -n)) : saldo / n;
  return {
    valorFinal,
    entradaMin,
    entrada: e,
    entradaOk: e + 0.005 >= entradaMin,
    saldo,
    parcelas: n,
    parcela,
    total: e + parcela * n
  };
}

export function cpfValido(cpf) {
  const c = String(cpf || '').replace(/\D/g, '');
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  for (const t of [9, 10]) {
    let s = 0;
    for (let i = 0; i < t; i++) s += Number(c[i]) * (t + 1 - i);
    if (((s * 10) % 11) % 10 !== Number(c[t])) return false;
  }
  return true;
}

export const preencherModelo = (modelo, dados) =>
  String(modelo || '').replace(/\{(\w+)\}/g, (_, k) => dados[k] ?? `{${k}}`);

export const idLote = (emp, quadra, lote) =>
  `${emp}_${String(quadra).trim().toUpperCase()}_${String(lote).trim().toUpperCase()}`.replace(/[^\w-]/g, '');
