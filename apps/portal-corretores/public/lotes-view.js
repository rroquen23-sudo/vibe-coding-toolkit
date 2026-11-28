// Montagem da tela de lotes sem Firebase — testada em lotes-view.test.mjs.
import { fmtBRL, num, simular } from './regras.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Corretor: só disponíveis e reservados do empreendimento ativo. Admin: tudo do empreendimento.
export const lotesVisiveis = (lotes, { emp, admin }) =>
  lotes.filter((l) => l.emp === emp && (admin || ['disponivel', 'reservado'].includes(l.status)));

// Entrada mínima e parcela por plano, calculadas pela configuração. Sem preço: null (nunca inventa valor).
export function parcelasLote(l, cfg) {
  if (!(num(l.preco) > 0)) return null;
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
  <span class="det">${esc(l.area)} m² · entrada a partir de ${fmtBRL(p.entrada)}</span>
  <table><tr><th>Plano</th><th>Parcela</th></tr>
    ${p.planos.map((x) => `<tr><td>${x.meses} meses</td><td>${fmtBRL(x.parcela)}</td></tr>`).join('')}</table>`
    : `<span class="preco pendente">Preço a confirmar</span><span class="det">${esc(l.area)} m²</span>`}
</button>`;
}

export const rodapeReajuste = (cfg) => esc(cfg.notaReajuste || '');
