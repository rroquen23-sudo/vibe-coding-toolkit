// Metragem descritiva do lote: "450 m² (25x18m)". Sem medidas cadastradas, mostra só a área (nunca inventa).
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

// Só os lados: "25x18m", "25m de frente e fundo · laterais 19,70m e 19,75m" ou "frente 27,48m · fundo 32,54m · laterais 27,23m e 27m".
export function ladosDescritivos(l) {
  if (!temMedidas(l)) return '';
  const iguaisFF = Math.abs(l.frente - l.fundo) < 0.005;
  const iguaisLL = Math.abs(l.latEsq - l.latDir) < 0.005;
  if (iguaisFF && iguaisLL) return `${med(l.frente)}x${med(l.latEsq)}m`;
  if (iguaisFF) return `${med(l.frente)}m de frente e fundo · laterais ${med(l.latEsq)}m e ${med(l.latDir)}m`;
  return `frente ${med(l.frente)}m · fundo ${med(l.fundo)}m · laterais ${med(l.latEsq)}m e ${med(l.latDir)}m`;
}

export function areaDescritiva(l) {
  const base = `${area(l?.area)} m²`;
  const lados = ladosDescritivos(l);
  return lados ? `${base} (${lados})` : base;
}
