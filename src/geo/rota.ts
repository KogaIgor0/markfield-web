import type { LatLng, RotaSituacao } from "../domain/model";

/**
 * Rota pelas ruas (marco → obra) para a planta de situação.
 *
 * O serviço fica isolado aqui para poder ser trocado. HOJE usa o servidor de
 * demonstração do OSRM (dados © OpenStreetMap), que é só para testes/uso leve:
 * antes de vender o sistema, trocar por um provedor com chave e contrato
 * (OpenRouteService, Mapbox Directions, GraphHopper…).
 */
export type RotaCalculada = RotaSituacao;

export const FONTE_ROTA = "OSRM (dados OpenStreetMap)";

export function chaveRota(a: LatLng, b: LatLng): string {
  return `${a.lat.toFixed(5)},${a.lng.toFixed(5)};${b.lat.toFixed(5)},${b.lng.toFixed(5)}`;
}

/** Douglas-Peucker em metros (projeção local), tolerância `tolM`. */
export function simplificarRota(pts: [number, number][], tolM = 4): [number, number][] {
  if (pts.length < 3) return pts;
  const lat0 = pts[0][0];
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 110574;
  const P = pts.map(([la, ln]) => [ln * kx, la * ky] as [number, number]);
  const manter = new Array(pts.length).fill(false);
  manter[0] = manter[pts.length - 1] = true;
  const pilha: [number, number][] = [[0, pts.length - 1]];
  while (pilha.length) {
    const [i, j] = pilha.pop()!;
    let dmax = 0, k = -1;
    const [ax, ay] = P[i], [bx, by] = P[j];
    const L = Math.hypot(bx - ax, by - ay) || 1e-9;
    for (let m = i + 1; m < j; m++) {
      const d = Math.abs((bx - ax) * (ay - P[m][1]) - (ax - P[m][0]) * (by - ay)) / L;
      if (d > dmax) { dmax = d; k = m; }
    }
    if (dmax > tolM && k > 0) { manter[k] = true; pilha.push([i, k], [k, j]); }
  }
  return pts.filter((_, i) => manter[i]);
}

type Fetch = (url: string) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/** Consulta a rota de carro entre `a` (marco) e `b` (obra). Lança Error com mensagem em português. */
export async function buscarRota(a: LatLng, b: LatLng, f: Fetch = (u) => fetch(u)): Promise<RotaCalculada> {
  const url = `https://router.project-osrm.org/route/v1/driving/${a.lng.toFixed(6)},${a.lat.toFixed(6)};${b.lng.toFixed(6)},${b.lat.toFixed(6)}?overview=full&geometries=geojson`;
  let r;
  try {
    r = await f(url);
  } catch {
    throw new Error("Não consegui acessar o serviço de rotas (sem internet ou bloqueado).");
  }
  if (!r.ok) throw new Error(`O serviço de rotas respondeu com erro (${r.status}).`);
  const j = (await r.json()) as {
    code?: string;
    routes?: { distance: number; duration?: number; geometry: { coordinates: [number, number][] } }[];
  };
  const rt = j.routes?.[0];
  if (j.code !== "Ok" || !rt) throw new Error("Nenhuma rota encontrada entre os dois pontos.");
  const pts = simplificarRota(rt.geometry.coordinates.map(([lng, lat]) => [lat, lng] as [number, number]));
  return { pts, distM: rt.distance, duracaoS: rt.duration, fonte: FONTE_ROTA, chave: chaveRota(a, b) };
}
