import type { LatLng, Ponto, Projeto } from "./model";
import { ehTipoExistente, ehTipoNumerado, ehTipoTrafo } from "./model";

/**
 * Planta de situação + QR de localização da prancha.
 * Matemática pura: ponto de referência, raio automático, projeção local em metros
 * e o link de mapa que vai no QR code.
 */

/** Raios padrão (m) oferecidos para a planta de situação. */
export const RAIOS_M = [150, 250, 400, 600, 1000, 1500, 2500, 4000] as const;

const M_POR_GRAU_LAT = 110574;
const M_POR_GRAU_LNG_EQ = 111320;

/** Link que o QR abre: Google Maps com o pino na coordenada (funciona em qualquer celular). */
export function linkMapa(c: LatLng): string {
  return `https://www.google.com/maps?q=${c.lat.toFixed(6)},${c.lng.toFixed(6)}`;
}

/**
 * Ponto de referência da planta/QR: o escolhido pelo usuário; senão o primeiro
 * transformador NOVO; senão o primeiro ponto novo numerado; senão o primeiro ponto.
 */
export function pontoReferencia(projeto: Projeto): Ponto | undefined {
  const id = projeto.meta.dadosPrancha?.situacao?.pontoId;
  const escolhido = id ? projeto.pontos.find((p) => p.id === id) : undefined;
  if (escolhido) return escolhido;
  const novos = projeto.pontos.filter((p) => !ehTipoExistente(p.tipo));
  return (
    novos.find((p) => ehTipoTrafo(p.tipo)) ??
    novos.find((p) => ehTipoNumerado(p.tipo)) ??
    novos[0] ??
    projeto.pontos[0]
  );
}

/** Projeção local (equiretangular) em metros, x=leste, y=norte, com origem em `ref`. */
export function projecaoLocal(ref: LatLng): (c: LatLng) => { x: number; y: number } {
  const kx = M_POR_GRAU_LNG_EQ * Math.cos((ref.lat * Math.PI) / 180);
  return (c) => ({ x: (c.lng - ref.lng) * kx, y: (c.lat - ref.lat) * M_POR_GRAU_LAT });
}

/** Distância (m) de `ref` ao ponto NOVO mais distante; base do raio automático. */
function distMaxRedeNova(projeto: Projeto, ref: LatLng): number {
  const f = projecaoLocal(ref);
  let m = 0;
  for (const p of projeto.pontos) {
    if (ehTipoExistente(p.tipo)) continue;
    const q = f(p.wgs84);
    m = Math.max(m, Math.hypot(q.x, q.y));
  }
  return m;
}

/** Raio efetivo (m): o escolhido, ou o menor padrão que cobre a rede nova com folga. */
export function raioPlantaM(projeto: Projeto, ref: LatLng): number {
  const r = projeto.meta.dadosPrancha?.situacao?.raioM;
  if (r && r > 0) return r;
  const alvo = distMaxRedeNova(projeto, ref) * 1.25;
  return RAIOS_M.find((x) => x >= alvo) ?? RAIOS_M[RAIOS_M.length - 1];
}

/** A planta de situação está ligada? (padrão: sim, quando há pontos) */
export function situacaoAtiva(projeto: Projeto): boolean {
  return !projeto.meta.dadosPrancha?.situacao?.ocultar && projeto.pontos.length > 0;
}
