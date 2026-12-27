// Overture Maps em PMTiles: URLs compartilhadas (mapa + prancha) e leitura dos tiles em vetor,
// para desenhar edificações / água / vegetação / brejo na prancha (e daí no DXF).
import { PMTiles } from "pmtiles";
import Pbf from "pbf";
import { VectorTile } from "@mapbox/vector-tile";

// Tiles oficiais da Overture (feitos para o "X-ray" deles — bons para AVALIAR a cobertura;
// para produção, hospedar uma cópia própria). Sobrescreva com VITE_OVERTURE_BASE / VITE_OVERTURE_BLD.
export const OVERTURE_RELEASE = "2026-12-16.0";
export const OVERTURE_BASE_URL =
  (import.meta.env.VITE_OVERTURE_BASE as string | undefined) ??
  `https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/${OVERTURE_RELEASE}/base.pmtiles`;
export const OVERTURE_BLD_URL =
  (import.meta.env.VITE_OVERTURE_BLD as string | undefined) ??
  `https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/${OVERTURE_RELEASE}/buildings.pmtiles`;

/** [lng, lat] */
export type Par = [number, number];
/** Polígono: anel externo + furos. */
export type PoligonoOv = Par[][];

export interface FeicoesOverture {
  construcoes: PoligonoOv[];
  agua: PoligonoOv[];
  /** Rios/córregos (linhas). */
  aguaLinhas: Par[][];
  vegetacao: PoligonoOv[];
  brejo: PoligonoOv[];
  /** Quantos tiles falharam (rede/CORS) — para avisar o usuário. */
  falhas: number;
}

export interface AreaLatLng { sul: number; norte: number; oeste: number; leste: number }

const VEG = new Set(["forest", "shrub", "mangrove"]);
const BREJO = new Set(["wetland"]);

const fontes = new Map<string, PMTiles>();
const fonte = (url: string) => {
  let p = fontes.get(url);
  if (!p) { p = new PMTiles(url); fontes.set(url, p); }
  return p;
};
const cacheTiles = new Map<string, Promise<ArrayBuffer | null>>();

function tileDe(url: string, z: number, x: number, y: number): Promise<ArrayBuffer | null> {
  const k = `${url}|${z}/${x}/${y}`;
  let c = cacheTiles.get(k);
  if (!c) {
    c = fonte(url).getZxy(z, x, y).then((r) => r?.data ?? null);
    cacheTiles.set(k, c);
    c.catch(() => cacheTiles.delete(k)); // permite nova tentativa
  }
  return c;
}

const lng2x = (lng: number, n: number) => Math.floor(((lng + 180) / 360) * n);
const lat2y = (lat: number, n: number) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
};

interface FeicaoMvt {
  toGeoJSON(x: number, y: number, z: number): { geometry: { type: string; coordinates: unknown } };
}

function lerTile(buf: ArrayBuffer, z: number, x: number, y: number, out: FeicoesOverture, base: boolean) {
  const vt = new VectorTile(new Pbf(buf));
  const polis = (f0: unknown): PoligonoOv[] => {
    const g = (f0 as FeicaoMvt).toGeoJSON(x, y, z).geometry;
    if (g.type === "Polygon") return [g.coordinates as PoligonoOv];
    if (g.type === "MultiPolygon") return g.coordinates as PoligonoOv[];
    return [];
  };
  const linhas = (f0: unknown): Par[][] => {
    const g = (f0 as FeicaoMvt).toGeoJSON(x, y, z).geometry;
    if (g.type === "LineString") return [g.coordinates as Par[]];
    if (g.type === "MultiLineString") return g.coordinates as Par[][];
    return [];
  };
  if (!base) {
    const l = vt.layers["building"];
    if (l) for (let i = 0; i < l.length; i++) out.construcoes.push(...polis(l.feature(i)));
    return;
  }
  const lc = vt.layers["land_cover"];
  if (lc) {
    for (let i = 0; i < lc.length; i++) {
      const f = lc.feature(i);
      const sub = String(f.properties.subtype ?? "");
      if (VEG.has(sub)) out.vegetacao.push(...polis(f));
      else if (BREJO.has(sub)) out.brejo.push(...polis(f));
    }
  }
  const w = vt.layers["water"];
  if (w) {
    for (let i = 0; i < w.length; i++) {
      const f = w.feature(i);
      out.agua.push(...polis(f));
      out.aguaLinhas.push(...linhas(f));
    }
  }
}

/** Busca e decodifica as feições Overture que tocam a área (em graus). */
export async function buscarOverture(area: AreaLatLng, maxTiles = 16): Promise<FeicoesOverture> {
  const out: FeicoesOverture = { construcoes: [], agua: [], aguaLinhas: [], vegetacao: [], brejo: [], falhas: 0 };
  const alvo = async (url: string, base: boolean) => {
    let hdr;
    try { hdr = await fonte(url).getHeader(); } catch { out.falhas++; return; }
    let z = Math.min(hdr.maxZoom || 14, 15);
    let x0 = 0, x1 = 0, y0 = 0, y1 = 0;
    for (; z >= hdr.minZoom; z--) {
      const n = 2 ** z;
      x0 = lng2x(area.oeste, n); x1 = lng2x(area.leste, n);
      y0 = lat2y(area.norte, n); y1 = lat2y(area.sul, n);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) <= maxTiles) break;
    }
    const pedidos: Promise<void>[] = [];
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        pedidos.push(
          tileDe(url, z, x, y)
            .then((buf) => { if (buf) lerTile(buf, z, x, y, out, base); })
            .catch(() => { out.falhas++; }),
        );
      }
    }
    await Promise.all(pedidos);
  };
  await Promise.all([alvo(OVERTURE_BASE_URL, true), alvo(OVERTURE_BLD_URL, false)]);
  return out;
}
