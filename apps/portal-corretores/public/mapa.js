// Mapas clicáveis por empreendimento (MAPAS). Para incluir outro: planta em img/, polígonos dos lotes e uma entrada em MAPAS.
// Paraíso Prime (fases 1 e 2 juntas): planta oficial em img/mapa-paraiso-prime.jpg (1280×692).
// Cada quadra: caixa medida na planta + ordem dos lotes por coluna (de cima para baixo).
import { esc } from './lotes-view.js';
import { idLote } from './regras.js';
import { PARTES_AV } from './mapa-av.js';

export const MAPA_PP = { src: 'img/mapa-paraiso-prime.jpg', w: 1280, h: 692 };

const seq = (a, b) => { const r = []; for (let i = a; a <= b ? i <= b : i >= b; i += a <= b ? 1 : -1) r.push(i); return r; };
const T8A = [seq(4, 1), seq(5, 8)];      // A1–A3 e C1–C9
const T8B = [seq(1, 4), seq(8, 5)];      // B1–B3 e D1–D8
const T14A = [seq(7, 1), seq(8, 14)];    // A4–A11
const T14B = [seq(1, 7), seq(14, 8)];    // B4–B11

const QUADRAS = [
  ['A', 121, 29, 24, 107, [seq(3, 1)]], ['B', 92, 167, 53, 105, [seq(1, 3)]],
  ['A1', 159, 28, 76, 112, T8A], ['A2', 251, 28, 76, 112, T8A], ['A3', 342, 27, 77, 113, T8A],
  ['B1', 159, 161, 76, 111, T8B], ['B2', 250, 160, 77, 112, T8B], ['B3', 341, 160, 78, 112, T8B],
  ...[[434, 26, 76, 112], [524, 26, 78, 113], [617, 24, 75, 113], [707, 23, 77, 115], [799, 23, 77, 113], [890, 21, 77, 115], [982, 21, 77, 114], [1074, 20, 75, 114]]
    .map(([x, y, w, h], i) => [`A${i + 4}`, x, y, w, h, T14A]),
  ...[[434, 158, 76, 114], [524, 157, 77, 114], [617, 157, 75, 114], [707, 156, 78, 115], [800, 156, 76, 115], [890, 155, 78, 115], [981, 155, 78, 115], [1074, 154, 75, 116]]
    .map(([x, y, w, h], i) => [`B${i + 4}`, x, y, w, h, T14B]),
  ...[[316, 411, 78, 115], [409, 410, 75, 116], [499, 409, 77, 116], [591, 408, 76, 117], [682, 407, 78, 117], [774, 407, 77, 116], [866, 405, 76, 119], [956, 405, 78, 117], [1048, 404, 76, 118]]
    .map(([x, y, w, h], i) => [`C${i + 1}`, x, y, w, h, T8A]),
  ...[[316, 547, 78, 117], [409, 545, 75, 119], [499, 544, 78, 120], [592, 544, 75, 120], [682, 544, 77, 119], [773, 543, 78, 120], [866, 543, 76, 120], [956, 542, 78, 121]]
    .map(([x, y, w, h], i) => [`D${i + 1}`, x, y, w, h, T8B])
];

// Lista plana de lotes com retângulo na planta: { q, n, x, y, w, h }.
export const LOTES_PP = QUADRAS.flatMap(([q, x, y, w, h, colunas]) => colunas.flatMap((col, ci) => col.map((n, li) => ({
  q, n, x: x + (w / colunas.length) * ci, y: y + (h / col.length) * li, w: w / colunas.length, h: h / col.length
}))));

// Empreendimento sem entrada aqui não mostra mapa nem marca lotes ausentes como vendidos.
export const MAPAS = {
  'paraiso-prime': { partes: [{ ...MAPA_PP, lotes: LOTES_PP }], lotes: LOTES_PP, nome: 'Condomínio Paraíso Prime, fases 1 e 2', titulo: 'fases 1 e 2', cor: '#3b2a5a', tabelaOficial: true },
  // Águas do Vale: três plantas (Fase 1, Expansão G/H e Quadra I). tabelaOficial: a tabela cifrada entra no P6.
  'aguas-do-vale': { partes: PARTES_AV, lotes: PARTES_AV.flatMap((p) => p.lotes), nome: 'Condomínio Águas do Vale', titulo: 'quadras A a I', cor: '#083a50', tabelaOficial: true }
};

export const chaveLote = (quadra, lote) => `${String(quadra).trim().toUpperCase()}-${parseInt(String(lote), 10)}`;

// Disponível = verde; reservado/vendido = vermelho (o mapa não revela quem reservou).
// Reserva do próprio corretor = laranja, só na tela dele. Sem cadastro: sem cor.
export const corMapa = (l, uid) => (!l ? '' : l.status === 'disponivel' ? 'disp'
  : l.status === 'reservado' && uid && l.reservaPor === uid ? 'meu' : 'indisp');

// Selo escuro com o número do lote, legível sobre qualquer cor (como na tabela impressa).
const selo = (p) => {
  const h = Math.min(p.h * 0.72, 13), w = Math.min(p.w * 0.62, h * 1.9);
  return { x: p.x + (p.w - w) / 2, y: p.y + (p.h - h) / 2, w, h, fs: h * 0.78 };
};
const num2 = (n) => String(n).padStart(2, '0');

export function svgMapa(lotes, uid, emp = 'paraiso-prime') {
  const mapa = MAPAS[emp];
  const idx = new Map(lotes.map((l) => [chaveLote(l.quadra, l.lote), l]));
  return mapa.partes.map((parte) => `${mapa.partes.length > 1 ? `<h3 class="parte-mapa">${esc(parte.nome)}</h3>\n` : ''}<svg class="mapa-pp" viewBox="0 0 ${parte.w} ${parte.h}" role="img" aria-label="Mapa do ${mapa.nome}${parte.nome ? `, ${esc(parte.nome)}` : ''}">
  <image href="${parte.src}" width="${parte.w}" height="${parte.h}"/>
  ${parte.lotes.map((p) => {
    const l = idx.get(`${p.q}-${p.n}`);
    const cls = corMapa(l, uid);
    const b = selo(p);
    const sit = !l ? '' : cls === 'disp' ? ' — Disponível' : cls === 'meu' ? ' — Reservado para você' : ' — Indisponível';
    return `<rect x="${p.x.toFixed(1)}" y="${p.y.toFixed(1)}" width="${p.w.toFixed(1)}" height="${p.h.toFixed(1)}" class="lt-m ${cls}"
      ${l ? `data-id="${esc(l.id)}" tabindex="0"` : ''}><title>Quadra ${p.q} · Lote ${num2(p.n)}${sit}</title></rect>${parte.selo === false ? '' : `
    <g class="selo" aria-hidden="true"><rect x="${b.x.toFixed(1)}" y="${b.y.toFixed(1)}" width="${b.w.toFixed(1)}" height="${b.h.toFixed(1)}" rx="${(b.h / 2).toFixed(1)}"/>
      <text x="${(b.x + b.w / 2).toFixed(1)}" y="${(b.y + b.h / 2).toFixed(1)}" font-size="${b.fs.toFixed(1)}">${num2(p.n)}</text></g>`}`;
  }).join('')}
</svg>`).join('\n');
}

// Imagem (JPEG, leve para WhatsApp) para baixar: plantas + destaque das unidades disponíveis + legenda e data.
export async function pngMapa(lotes, titulo, emp = 'paraiso-prime') {
  const mapa = MAPAS[emp];
  const imgs = await Promise.all(mapa.partes.map(async (p) => { const img = new Image(); img.src = p.src; await img.decode(); return img; }));
  const k = 2, topo = 70, rodape = 50, W = Math.max(...mapa.partes.map((p) => p.w));
  const altura = mapa.partes.reduce((t, p) => t + p.h, 0);
  const c = document.createElement('canvas');
  c.width = W * k; c.height = (altura + topo + rodape) * k;
  const g = c.getContext('2d');
  g.scale(k, k);
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, altura + topo + rodape);
  g.fillStyle = mapa.cor; g.font = "800 28px 'Segoe UI', Arial, sans-serif"; g.fillText(titulo, 20, 44);
  const idx = new Map(lotes.map((l) => [chaveLote(l.quadra, l.lote), l]));
  let y0 = topo;
  mapa.partes.forEach((parte, i) => {
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.drawImage(imgs[i], 0, y0, parte.w, parte.h);
    for (const p of parte.lotes) {
      const cls = corMapa(idx.get(`${p.q}-${p.n}`));
      if (cls) {
        g.fillStyle = cls === 'disp' ? 'rgba(30,138,87,.55)' : 'rgba(179,38,30,.7)';
        g.fillRect(p.x, p.y + y0, p.w, p.h);
        g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 0.6; g.strokeRect(p.x, p.y + y0, p.w, p.h);
      }
      if (parte.selo === false) continue; // a planta já traz o número do lote
      const b = selo(p);
      g.fillStyle = '#0d1b2a'; g.beginPath(); g.roundRect(b.x, b.y + y0, b.w, b.h, b.h / 2); g.fill();
      g.fillStyle = '#fff'; g.font = `700 ${b.fs}px 'Segoe UI', Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(num2(p.n), b.x + b.w / 2, b.y + y0 + b.h / 2 + 0.5);
    }
    y0 += parte.h;
  });
  g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  const y = altura + topo + 32;
  g.font = "600 16px 'Segoe UI', Arial, sans-serif";
  [['rgba(30,138,87,.9)', 'Disponível'], ['rgba(179,38,30,.9)', 'Indisponível']].forEach(([cor, txt], i) => {
    g.fillStyle = cor; g.fillRect(20 + i * 170, y - 14, 18, 18);
    g.fillStyle = '#181818'; g.fillText(txt, 46 + i * 170, y);
  });
  g.fillStyle = '#585858'; g.font = "14px 'Segoe UI', Arial, sans-serif";
  g.fillText(`Atualizado em ${new Date().toLocaleDateString('pt-BR')} · sujeito a confirmação pela incorporadora`, 380, y);
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9));
}

// Plano de gravação da tabela oficial (usado pelo Admin e pela importação automática do GitHub).
// linhas: saída de lerTabelaVendas; atuais: lotes do empreendimento já gravados ({ id, quadra, lote, status }).
// Lotes da tabela -> disponíveis com valores oficiais; demais lotes do mapa -> vendidos (se marcarAusentes).
// Lote com reserva ativa nunca muda de situação, e lote já VENDIDO nunca volta a disponível sozinho
// (evita vender duas vezes; corrigir uma venda lançada errada é manual, em "Editar lote").
export function planejarTabela(linhas, atuais, { emp = 'paraiso-prime', marcarAusentes = true } = {}) {
  const porChave = new Map(atuais.map((l) => [chaveLote(l.quadra, l.lote), l]));
  const naTabela = new Set(linhas.map((l) => chaveLote(l.quadra, l.lote)));
  const reservado = (k) => porChave.get(k)?.status === 'reservado';
  const ops = [];
  const resumo = { disponiveis: 0, vendidos: 0, reservasMantidas: 0, vendidosMantidos: 0 };
  for (const l of linhas) {
    const k = chaveLote(l.quadra, l.lote);
    const atual = porChave.get(k);
    const novo = { emp, quadra: l.quadra, lote: atual?.lote ?? l.lote, area: l.area, preco: l.preco, tabela: l.tabela };
    if (reservado(k)) resumo.reservasMantidas++;
    else if (atual?.status === 'vendido') resumo.vendidosMantidos++;
    else if (l.reservado) { novo.status = 'reservado'; resumo.reservasMantidas++; }
    else { novo.status = 'disponivel'; resumo.disponiveis++; }
    ops.push([atual?.id || idLote(emp, l.quadra, l.lote), novo]);
  }
  if (marcarAusentes) {
    for (const p of MAPAS[emp]?.lotes || []) {
      const k = `${p.q}-${p.n}`;
      if (naTabela.has(k)) continue;
      if (reservado(k)) { resumo.reservasMantidas++; continue; }
      const atual = porChave.get(k);
      ops.push([atual?.id || idLote(emp, p.q, String(p.n)),
        atual ? { status: 'vendido', reservaPor: null, reservaAte: null } : { emp, quadra: p.q, lote: String(p.n), area: 0, preco: 0, status: 'vendido' }]);
      resumo.vendidos++;
    }
  }
  return { ops, resumo };
}
