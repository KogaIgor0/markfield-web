import type { LatLng, Ponto, Projeto, RotaSituacao } from "./model";
import { ehTipoExistente, ehTipoNumerado, ehTipoTrafo } from "./model";

/**
 * Planta de situação + QR de localização da prancha.
 * Matemática pura: ponto de referência, raio automático, projeção local em metros
 * e o link de mapa que vai no QR code.
 */

/** Raios padrão (m) oferecidos para a planta de situação. */
export const RAIOS_M = [150, 250, 400, 600, 1000, 1500, 2500, 4000, 6000, 10000, 15000, 25000] as const;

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

// --------------------------------------------------------------------------
// Geometria da planta: do ponto de referência (marco) até o ponto do projeto
// --------------------------------------------------------------------------

export interface GeometriaPlanta {
  /** Centro do quadro da planta. */
  centro: LatLng;
  /** Meio-lado do quadro (m). */
  raioM: number;
  /** Ponto do projeto (destino). */
  destino: LatLng;
  /** Marco escolhido pelo usuário (origem do trajeto), se houver. */
  referencia?: { lat: number; lng: number; nome?: string };
  /** Distância em linha reta marco → destino (m) e azimute (°, 0=N). */
  distM?: number;
  azimute?: number;
  /** Rota pelas ruas, quando calculada e ainda válida para este marco/obra. */
  rota?: RotaSituacao;
}

/** A rota guardada ainda corresponde ao marco e à obra atuais? */
export function rotaValida(rota: RotaSituacao | undefined, marco: LatLng, obra: LatLng): rota is RotaSituacao {
  if (!rota) return false;
  const k = (c: LatLng) => `${c.lat.toFixed(5)},${c.lng.toFixed(5)}`;
  return rota.chave === `${k(marco)};${k(obra)}`;
}

/** Azimute (° 0=N, horário) de `a` para `b`, em projeção local. */
export function azimuteEntre(a: LatLng, b: LatLng): number {
  const q = projecaoLocal(a)(b);
  return (((Math.atan2(q.x, q.y) * 180) / Math.PI) % 360 + 360) % 360;
}

/**
 * Com marco: o quadro enquadra marco + destino (centro no meio, folga de 35%).
 * Sem marco: centrado no destino, com o raio escolhido/automático.
 */
export function geometriaPlanta(projeto: Projeto, destinoPt: Ponto): GeometriaPlanta {
  const destino = destinoPt.wgs84;
  const ref = projeto.meta.dadosPrancha?.situacao?.referencia;
  if (ref && Number.isFinite(ref.lat) && Number.isFinite(ref.lng)) {
    const f = projecaoLocal(destino);
    const q = f({ lat: ref.lat, lng: ref.lng }); // marco relativo ao destino
    const rota = rotaValida(projeto.meta.dadosPrancha?.situacao?.rota, ref, destino)
      ? projeto.meta.dadosPrancha!.situacao!.rota
      : undefined;
    // Caixa que enquadra marco, obra e (se houver) todos os vértices da rota.
    let minX = Math.min(0, q.x), maxX = Math.max(0, q.x), minY = Math.min(0, q.y), maxY = Math.max(0, q.y);
    for (const [la, ln] of rota?.pts ?? []) {
      const r = f({ lat: la, lng: ln });
      minX = Math.min(minX, r.x); maxX = Math.max(maxX, r.x); minY = Math.min(minY, r.y); maxY = Math.max(maxY, r.y);
    }
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const centro = { lat: destino.lat + cy / M_POR_GRAU_LAT, lng: destino.lng + cx / (M_POR_GRAU_LNG_EQ * Math.cos((destino.lat * Math.PI) / 180)) };
    const raioM = Math.max(120, (Math.max(maxX - minX, maxY - minY) / 2) * 1.3 + 40);
    return { centro, raioM, destino, referencia: ref, distM: Math.hypot(q.x, q.y), azimute: azimuteEntre({ lat: ref.lat, lng: ref.lng }, destino), rota };
  }
  return { centro: destino, raioM: raioPlantaM(projeto, destino), destino };
}

/** Lê "lat, lng" (aceita vírgula decimal e o formato copiado do Google Maps). */
export function lerCoordenada(texto: string): { lat: number; lng: number } | null {
  const nums = texto.replace(/;/g, " ").match(/-?\d+(?:[.,]\d+)?/g);
  if (!nums || nums.length < 2) return null;
  const [lat, lng] = nums.slice(0, 2).map((n) => Number(n.replace(",", ".")));
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return null;
  return { lat, lng };
}
