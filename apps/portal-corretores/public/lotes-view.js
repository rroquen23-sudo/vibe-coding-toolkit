// Montagem da tela de lotes sem Firebase — testada em lotes-view.test.mjs.
import { fmtBRL, num, simular } from './regras.js';
import { areaDescritiva } from './medidas.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Corretor: só disponíveis e reservados do empreendimento ativo. Admin: tudo do empreendimento.
export const lotesVisiveis = (lotes, { emp, admin }) =>
  lotes.filter((l) => l.emp === emp && (admin || ['disponivel', 'reservado'].includes(l.status)));

// Entrada e parcelas: da tabela de vendas importada (l.tabela) ou, sem ela, calculadas pela configuração.
// Sem preço: null (nunca inventa valor).
export function parcelasLote(l, cfg) {
  if (!(num(l.preco) > 0)) return null;
  if (l.tabela?.planos?.length) {
    const meses = cfg.planos || l.tabela.planos.map((x) => x.meses);
    return { entrada: num(l.tabela.entrada), oficial: true, planos: l.tabela.planos.filter((x) => meses.includes(x.meses)) };
  }
  const entrada = (num(l.preco) * cfg.entradaMinPct) / 100;
  const planos = (cfg.planos || [cfg.financiamentoMeses]).map((meses) => ({
    meses,
    parcela: simular({ preco: l.preco, entrada, plano: 'financiado', parcelas: meses, cfg }).parcela
  }));
  return { entrada, planos };
}

export function situacaoLote(l, uid) {
  if (l.status === 'disponivel') return ['disponivel', 'Disponível'];
  if (l.status === 'reservado') return l.reservaPor === uid ? ['meu', 'Reservado para você'] : ['reservado', 'Reservado'];
  return ['vendido', 'Vendido'];
}

export function cardLote(l, cfg, uid) {
  const [cls, txt] = situacaoLote(l, uid);
  const p = parcelasLote(l, cfg);
  return `<button type="button" class="lote" data-id="${esc(l.id)}">
  <span class="tit"><b>Quadra ${esc(l.quadra)} · Lote ${esc(l.lote)}</b><span class="sitl ${cls}">${txt}</span></span>
  ${p ? `<span class="preco">${fmtBRL(l.preco)}</span>
  <span class="det">${esc(areaDescritiva(l))} · entrada ${p.oficial ? '' : 'a partir de '}${fmtBRL(p.entrada)}</span>
  ${p.oficial ? `<table><tr><th>Plano</th><th>Sem anuais</th><th>Com anuais</th></tr>
    ${p.planos.map((x) => `<tr><td>${x.meses} meses</td><td>${fmtBRL(x.sem)}</td>
      <td>${num(x.com) > 0 ? `${fmtBRL(x.com)}<small>+ ${x.meses / 12} anuais de ${fmtBRL(x.anual)}</small>` : '—'}</td></tr>`).join('')}</table>`
    : `<table><tr><th>Plano</th><th>Parcela</th></tr>
    ${p.planos.map((x) => `<tr><td>${x.meses} meses</td><td>${fmtBRL(x.parcela)}</td></tr>`).join('')}</table>`}`
    : `<span class="preco pendente">Preço a confirmar</span><span class="det">${esc(areaDescritiva(l))}</span>`}
</button>`;
}

export const rodapeReajuste = (cfg) => esc(cfg.notaReajuste || '');

// Linhas coladas da planilha "TABELA GERAL" (Excel/Sheets): QUADRA, LOTE, M², VL UNIT, VL TOTAL, ENTRADA, FINANCIAMENTO,
// 60m sem anuais, 60m com anuais, valor anual 60m, 120m sem/com anuais e anual, 180m sem/com anuais e anual.
// Coluna extra opcional no fim com RESERVADO marca o lote como reservado. Cabeçalhos e linhas sem lote numérico são ignorados.
export function lerTabelaVendas(texto) {
  return String(texto || '').split(/\r?\n/).map((linha) => linha.split(/\t|;/).map((x) => x.trim()))
    .filter((f) => f[0] && /^\d+$/.test(f[1] || '') && num(f[4]) > 0)
    .map((f) => ({
      ...(/^reservado$/i.test(f[16] || '') ? { reservado: true } : {}),
      quadra: f[0].toUpperCase(), lote: String(parseInt(f[1], 10)), area: num(f[2]), preco: Math.round(num(f[4]) * 100) / 100,
      tabela: {
        entrada: Math.round(num(f[5]) * 100) / 100,
        planos: [[60, 7], [120, 10], [180, 13]].map(([meses, i]) => ({
          meses, sem: Math.round(num(f[i]) * 100) / 100, com: Math.round(num(f[i + 1]) * 100) / 100, anual: num(f[i + 2])
        })).filter((x) => x.sem > 0)
      }
    }));
}
