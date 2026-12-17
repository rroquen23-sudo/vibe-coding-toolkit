// Gera dados/medidas-paraiso-prime.json a partir da leitura da planta geral (PDF imagem) e valida.
// Os lotes de ponta (01 e 08/14) têm medidas próprias; os internos são padrão da quadra.
// Uso: node tools/gerar-medidas.mjs  (grava o JSON e imprime a lista "revisar")
import { writeFileSync } from 'node:fs';

// Tabela "Áreas das quadras" da planta: [área total m², nº de lotes].
export const TABELA = {
  A: [1315.64, 3], A1: [3687.48, 8], A2: [3682.50, 8], A3: [3682.14, 8], A4: [3673.26, 14], A5: [3673.55, 14], A6: [3684.25, 14],
  A7: [3693.49, 14], A8: [3703.08, 14], A9: [3724.12, 14], A10: [3737.06, 14], A11: [3743.93, 14],
  B: [2258.13, 3], B1: [3553.23, 8], B2: [3580.96, 8], B3: [3608.62, 8], B4: [3633.78, 14], B5: [3659.93, 14], B6: [3681.93, 14],
  B7: [3721.07, 14], B8: [3753.52, 14], B9: [3783.35, 14], B10: [3805.55, 14], B11: [3819.28, 14],
  C1: [3779.44, 8], C2: [3784.90, 8], C3: [3802.40, 8], C4: [3791.58, 8], C5: [3796.97, 8], C6: [3811.21, 8], C7: [3818.85, 8],
  C8: [3823.98, 8], C9: [1915.00, 4],
  D1: [3878.73, 8], D2: [3894.21, 8], D3: [3903.13, 8], D4: [3918.08, 8], D5: [3922.54, 8], D6: [3926.76, 8], D7: [3926.25, 8], D8: [3926.76, 8]
};

// Lotes de ponta: [quadra, lote, latEsq, latDir, área] (frente = fundo = 25,00).
const PONTA = [
  ['A1', 1, 19.70, 19.75, 493.11], ['A1', 8, 19.75, 19.80, 494.37], ['A2', 1, 19.65, 19.65, 491.25], ['A2', 8, 19.65, 19.65, 491.25],
  ['A3', 1, 19.65, 19.64, 491.09], ['A3', 8, 19.64, 19.64, 491.05],
  ['A4', 1, 13.49, 13.47, 336.91], ['A4', 14, 13.47, 13.45, 336.35], ['A5', 1, 13.45, 13.47, 336.58], ['A5', 14, 13.47, 13.49, 336.97],
  ['A6', 1, 13.55, 13.69, 340.49], ['A6', 14, 13.69, 13.82, 343.76], ['A7', 1, 13.85, 13.87, 346.48], ['A7', 14, 13.87, 13.89, 347.01],
  ['A8', 1, 13.90, 14.03, 349.17], ['A8', 14, 14.03, 14.28, 353.91], ['A9', 1, 14.33, 14.48, 360.21], ['A9', 14, 14.48, 14.63, 363.91],
  ['A10', 1, 14.61, 14.74, 366.93], ['A10', 14, 14.74, 14.87, 370.13], ['A11', 1, 14.87, 14.88, 371.80], ['A11', 14, 14.88, 14.89, 372.13],
  ['B1', 1, 16.84, 17.06, 423.81], ['B1', 8, 17.06, 17.29, 429.42], ['B2', 1, 17.39, 17.62, 437.60], ['B2', 8, 17.62, 17.85, 443.36],
  ['B3', 1, 17.94, 18.17, 451.43], ['B3', 8, 18.17, 18.40, 457.19],
  ['B4', 1, 12.47, 12.68, 314.32], ['B4', 14, 12.68, 12.88, 319.46], ['B5', 1, 12.98, 13.20, 327.19], ['B5', 14, 13.20, 13.42, 332.74],
  ['B6', 1, 13.42, 13.64, 338.19], ['B6', 14, 13.64, 13.86, 343.74], ['B7', 1, 14.15, 14.42, 357.15], ['B7', 14, 14.42, 14.69, 363.92],
  ['B8', 1, 14.80, 15.07, 373.38], ['B8', 14, 15.07, 15.34, 380.14], ['B9', 1, 15.40, 15.72, 388.29], ['B9', 14, 15.72, 15.94, 395.06],
  ['B10', 1, 15.99, 16.11, 401.22], ['B10', 14, 16.11, 16.24, 404.33], ['B11', 1, 16.26, 16.39, 408.08], ['B11', 14, 16.39, 16.51, 411.20],
  ['C1', 1, 21.63, 21.59, 540.21], ['C1', 8, 21.59, 21.55, 539.23], ['C2', 1, 21.55, 21.65, 539.92], ['C2', 8, 21.65, 21.95, 544.98],
  ['C3', 1, 22.10, 22.10, 552.53], ['C3', 8, 22.10, 21.88, 549.87], ['C4', 1, 21.80, 21.80, 544.98], ['C4', 8, 21.80, 21.93, 546.60],
  ['C5', 1, 21.84, 21.84, 546.32], ['C5', 8, 21.84, 22.20, 550.65], ['C6', 1, 22.20, 22.20, 554.98], ['C6', 8, 22.20, 22.30, 556.23],
  ['C7', 1, 22.32, 22.40, 558.89], ['C7', 8, 22.40, 22.40, 559.96], ['C8', 1, 22.41, 22.49, 561.16], ['C8', 8, 22.49, 22.54, 562.82],
  ['D1', 1, 24.20, 23.30, 593.72], ['D1', 8, 23.30, 23.50, 585.01], ['D2', 1, 23.70, 23.92, 595.22], ['D2', 8, 23.92, 24.00, 598.99],
  ['D3', 1, 24.00, 24.10, 601.26], ['D3', 8, 24.10, 24.05, 601.87], ['D4', 1, 24.25, 24.35, 607.46], ['D4', 8, 24.35, 24.50, 610.62],
  ['D5', 1, 24.15, 24.50, 608.12], ['D5', 8, 24.50, 24.65, 614.42], ['D6', 1, 24.55, 24.58, 614.13], ['D6', 8, 24.58, 24.43, 612.63],
  ['D7', 1, 24.50, 24.50, 612.50], ['D7', 8, 24.50, 24.60, 613.75], ['D8', 1, 24.55, 24.55, 614.13], ['D8', 8, 24.55, 24.70, 612.63]
];
// Interiores padrão: 8 lotes → 02..07 com 25 x 18 (450 m²); 14 lotes → 02..13 com 25 x 10 (250 m²); C9 → 4 lotes 25 x 19,15.
const PADRAO = { 8: [18, 450], 14: [10, 250] };
// Quadras Q-A e Q-B (irregulares, voltadas à Rua Projetada 01): leitura direta; frente = topo, fundo = base.
const IRREGULARES = [
  ['A', 3, 15.00, 15.00, 24.34, 24.35, 365.28], ['A', 2, 15.00, 15.00, 24.32, 24.33, 364.80],
  ['A', 1, 15.00, 15.00, 21.86, 22.00, 328.87, 'Reconferido: o 13,83 da planta é a distância da Área Verde 05 até o lote, não a base. Lote = 15 x 21,86/22,00.'],
  ['B', 1, 27.48, 32.54, 27.23, 27.00, 805.18], ['B', 2, 32.54, 36.32, 20.35, 20.00, 688.56], ['B', 3, 36.32, 40.10, 20.36, 20.00, 764.39]
];

// Avisos internos (nunca exibidos ao cliente nem gravados no banco): só no JSON e no README.
export const AVISOS_INTERNOS = { A: 'Q-A: divergência de 256,69 m² entre a soma dos 3 lotes (1.058,95) e a tabela da quadra (1.315,64); conferir com matrícula/memorial. Cada lote fecha com a própria área impressa; Roque decidiu gravar as medidas dos lotes (11/12).' };
const r2 = (n) => Math.round(n * 100) / 100;
export function gerar() {
  const lotes = [];
  for (const [q, l, esq, dir, area] of PONTA)
    lotes.push({ quadra: q, lote: l, frente: 25, fundo: 25, latEsq: esq, latDir: dir, areaPlanta: area });
  for (const [q, [, n]] of Object.entries(TABELA)) {
    if (n === 3) continue;
    if (n === 4) { for (let l = 1; l <= 4; l++) lotes.push({ quadra: q, lote: l, frente: 25, fundo: 25, latEsq: 19.15, latDir: 19.15, areaPlanta: 478.75 }); continue; }
    const [prof, area] = PADRAO[n];
    for (let l = 2; l <= n - 1; l++) lotes.push({ quadra: q, lote: l, frente: 25, fundo: 25, latEsq: prof, latDir: prof, areaPlanta: area });
  }
  for (const [q, l, frente, fundo, latEsq, latDir, area, obs] of IRREGULARES)
    lotes.push({ quadra: q, lote: l, frente, fundo, latEsq, latDir, areaPlanta: area, ...(obs ? { obs } : {}) });
  lotes.sort((a, b) => a.quadra.localeCompare(b.quadra, 'pt', { numeric: true }) || a.lote - b.lote);
  return lotes;
}

// Confere soma das áreas por quadra com a tabela da planta e cada lote (lados x área, tolerância 0,3% — mais rígida que o 1% do plano, porque a leitura da planta fecha dentro de 0,2%).
export function validar(lotes, tol = 0.003) {
  const revisar = [];
  const porQuadra = {};
  for (const l of lotes) (porQuadra[l.quadra] ||= []).push(l);
  const quadraRuim = new Set();
  for (const [q, [total, n]] of Object.entries(TABELA)) {
    const ls = porQuadra[q] || [];
    const soma = r2(ls.reduce((s, l) => s + l.areaPlanta, 0));
    if (q === 'A' && ls.length === n) continue; // divergência conhecida, aceita pelo Roque em 11/12 (ver AVISOS_INTERNOS)
    if (ls.length !== n || Math.abs(soma - total) > 0.05) {
      quadraRuim.add(q);
      for (const l of ls) revisar.push({ quadra: q, lote: l.lote, motivo: `soma dos lotes (${soma}) ≠ tabela da quadra (${total}), ${ls.length}/${n} lotes${q === 'A' ? '; cada lote fecha com a própria área impressa, então a diferença (256,69 m²) está fora dos 3 lotes desenhados: falta matrícula/memorial da Q-A' : ''}` });
    }
  }
  for (const l of lotes) {
    if (quadraRuim.has(l.quadra)) continue;
    const irregular = Math.abs(l.frente - l.fundo) > 0.005;
    const calc = ((l.frente + l.fundo) / 2) * ((l.latEsq + l.latDir) / 2);
    const dif = Math.abs(calc - l.areaPlanta) / l.areaPlanta;
    if (irregular) revisar.push({ quadra: l.quadra, lote: l.lote, motivo: `formato irregular (frente ${l.frente} ≠ fundo ${l.fundo}); área só confere com memorial` });
    else if (dif > tol) revisar.push({ quadra: l.quadra, lote: l.lote, motivo: `lados dão ${r2(calc)} m², planta diz ${l.areaPlanta} (${r2(dif * 100)}%)` });
  }
  return revisar;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const lotes = gerar();
  const revisar = validar(lotes);
  const chaves = new Set(revisar.map((x) => `${x.quadra}-${x.lote}`));
  const saida = {
    versao: 1, empreendimento: 'paraiso-prime', fonte: 'Planta geral do loteamento (PDF), leitura lote a lote; conferida pela tabela de áreas das quadras',
    aviso: 'Medidas descritivas: prevalecem as da matrícula/memorial descritivo.',
    lotes: lotes.map((l) => {
      const x = revisar.find((r) => r.quadra === l.quadra && r.lote === l.lote);
      return x ? { ...l, revisar: true, motivo: x.motivo } : { ...l, revisar: false, ...(AVISOS_INTERNOS[l.quadra] ? { avisoInterno: AVISOS_INTERNOS[l.quadra] } : {}) };
    }),
    revisar
  };
  writeFileSync(new URL('../dados/medidas-paraiso-prime.json', import.meta.url), `${JSON.stringify(saida, null, 1)}\n`);
  console.log(`${lotes.length} lotes lidos (planta: 410), ${lotes.length - chaves.size} validados, ${revisar.length} para revisar.`);
  for (const x of revisar) console.log(` - ${x.quadra}-${x.lote}: ${x.motivo}`);
}
