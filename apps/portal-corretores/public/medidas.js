// Metragem descritiva do lote: "450 m² (25x18m)"; lados diferentes entram pela média ("493,11 m² (25x19,73m)"). Sem medidas cadastradas, mostra só a área (nunca inventa).
export const NOTA_MEDIDAS = 'Medidas conforme planta geral aprovada; prevalecem as da matrícula/memorial descritivo.';

const med = (v) => {
  const n = Number(v);
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ',');
};
const area = (v) => {
  const n = Number(v);
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ',');
};
const ok = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

export const temMedidas = (l) => [l?.frente, l?.fundo, l?.latEsq, l?.latDir].every(ok);

// Só os lados. Até 3% de diferença entre lados opostos: "FxPm" (média). Acima disso o lote é irregular e
// mostra os 4 lados separados (frente / fundo / lateral esquerda / lateral direita), sem média.
export const LIMITE_IRREGULAR = 0.03;
const difere = (a, b) => Math.abs(a - b) / Math.max(a, b) > LIMITE_IRREGULAR;
export const irregular = (l) => temMedidas(l) && (difere(l.frente, l.fundo) || difere(l.latEsq, l.latDir));
export function ladosDescritivos(l) {
  if (!temMedidas(l)) return '';
  if (irregular(l)) return `irregular: ${[l.frente, l.fundo, l.latEsq, l.latDir].map(med).join(' / ')}m`;
  const arred = (n) => Math.round(n * 100) / 100;
  return `${med(arred((l.frente + l.fundo) / 2))}x${med(arred((l.latEsq + l.latDir) / 2))}m`;
}

export function areaDescritiva(l) {
  const base = `${area(l?.area)} m²`;
  const lados = ladosDescritivos(l);
  return lados ? `${base} (${lados})` : base;
}
