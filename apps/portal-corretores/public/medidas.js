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

// Só os lados, sempre "FxPm": frente x profundidade. Se os lados opostos diferem, usa a média deles (2 casas).
export function ladosDescritivos(l) {
  if (!temMedidas(l)) return '';
  const frente = (l.frente + l.fundo) / 2;
  const prof = (l.latEsq + l.latDir) / 2;
  return `${med(Math.round(frente * 100) / 100)}x${med(Math.round(prof * 100) / 100)}m`;
}

export function areaDescritiva(l) {
  const base = `${area(l?.area)} m²`;
  const lados = ladosDescritivos(l);
  return lados ? `${base} (${lados})` : base;
}
