// Dossel arbóreo (Meta/WRI Canopy Height Maps v2, ~1,2 m, altura em metros, CC-BY-4.0):
// lê SÓ o recorte do projeto de um COG remoto (faixa de bytes), aplica um limiar de altura
// e vetoriza em polígonos de copa/capão — para a prancha e o DXF (camada MF_ARVORES).
import { fromUrl } from "geotiff";
import { contours } from "d3-contour";
import type { AreaLatLng, Par, PoligonoOv } from "./overtureTiles";

// Padrão da URL do COG: {quadkey} = quadkey (10 dígitos, zoom 10) do tile. Configurável porque a
// hospedagem pode mudar; pode ser uma lista separada por vírgula (tenta uma a uma).
const PADROES_URL: string[] = (
  (import.meta.env.VITE_CHM_URL as string | undefined) ??
  [
    "https://data.source.coop/tge-labs/meta-chm-v2/chm/{quadkey}.tif",
    "https://dataforgood-fb-data.s3.amazonaws.com/forests/v2/global/dinov3_global_chm_v2_ml3/chm/{quadkey}.tif",
  ].join(",")
).split(",").map((s) => s.trim()).filter(Boolean);

const ZOOM_TILE = 10;
const R = 6378137;
const MAX_PX = 2600; // por lado (≈3 km a 1,2 m) — acima disso não vetoriza

export interface ResultadoDossel {
  arvores: PoligonoOv[];
  /** Mensagens de diagnóstico (URL tentada, erro) — mostradas ao usuário. */
  diag: string[];
  ok: boolean;
}

const paraMerc = (lng: number, lat: number): [number, number] => [
  (R * lng * Math.PI) / 180,
  R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)),
];
const deMerc = (x: number, y: number): Par => [
  (x / R) * (180 / Math.PI),
  (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * (180 / Math.PI),
];

export function quadkey(x: number, y: number, z: number): string {
  let q = "";
  for (let i = z; i > 0; i--) {
    const m = 1 << (i - 1);
    q += (x & m ? 1 : 0) + (y & m ? 2 : 0);
  }
  return q;
}

const tileDe = (lng: number, lat: number, z: number) => {
  const n = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const r = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  return { x: Math.min(n - 1, Math.max(0, x)), y: Math.min(n - 1, Math.max(0, y)) };
};

/** Douglas-Peucker em anel aberto (pontos em pixels). */
function simplifica(pts: Par[], tol: number): Par[] {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const pilha: [number, number][] = [[0, pts.length - 1]];
  while (pilha.length) {
    const [a, b] = pilha.pop()!;
    let dmax = 0, idx = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i];
      let d: number;
      if (len2 === 0) d = Math.hypot(px - ax, py - ay);
      else {
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
        d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      }
      if (d > dmax) { dmax = d; idx = i; }
    }
    if (idx >= 0 && dmax > tol) { keep[idx] = 1; pilha.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

const areaAnel = (r: Par[]) => {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  return Math.abs(s) / 2;
};

/** Vetoriza uma janela de alturas (uint8, m) em polígonos; coordenadas devolvidas em pixels da janela. */
export function vetorizarAlturas(v: ArrayLike<number>, w: number, h: number, limiarM: number, minAreaPx = 6): PoligonoOv[] {
  const grade = Array.from({ length: w * h }, (_, i) => v[i] as number);
  const mp = contours().size([w, h]).thresholds([limiarM - 0.5])(grade as number[])[0];
  const saida: PoligonoOv[] = [];
  for (const poli of mp.coordinates as unknown as Par[][][]) {
    const aneis: Par[][] = [];
    poli.forEach((anel, i) => {
      if (areaAnel(anel) < minAreaPx) return; // ruído / furo minúsculo
      const s = simplifica(anel.slice(0, -1), 0.7);
      if (s.length >= 3) aneis.push([...s, s[0]]);
      else if (i === 0) aneis.length = 0;
    });
    if (aneis.length && poli[0] && areaAnel(poli[0]) >= minAreaPx) saida.push(aneis);
  }
  return saida;
}

type Fonte = Awaited<ReturnType<typeof fromUrl>>;
const cacheArquivos = new Map<string, Promise<Fonte>>();

async function abrirCog(quad: string, diag: string[]): Promise<Fonte | null> {
  for (const padrao of PADROES_URL) {
    const url = padrao.replace("{quadkey}", quad);
    let p = cacheArquivos.get(url);
    if (!p) { p = fromUrl(url); cacheArquivos.set(url, p); }
    try {
      const tiff = await p;
      diag.push(`COG aberto: ${url.replace(/^https?:\/\//, "").slice(0, 70)}`);
      return tiff;
    } catch (e) {
      cacheArquivos.delete(url);
      diag.push(`falhou: ${url.replace(/^https?:\/\//, "").slice(0, 70)} — ${(e as Error).message.slice(0, 60)}`);
    }
  }
  return null;
}

/** Busca o dossel na área (graus) e devolve polígonos de copa (lng/lat) com altura ≥ limiarM. */
export async function buscarDossel(area: AreaLatLng, limiarM = 3): Promise<ResultadoDossel> {
  const diag: string[] = [];
  const arvores: PoligonoOv[] = [];
  const [mx0, my0] = paraMerc(area.oeste, area.sul);
  const [mx1, my1] = paraMerc(area.leste, area.norte);
  const t0 = tileDe(area.oeste, area.norte, ZOOM_TILE);
  const t1 = tileDe(area.leste, area.sul, ZOOM_TILE);
  let algum = false;
  for (let tx = t0.x; tx <= t1.x; tx++) {
    for (let ty = t0.y; ty <= t1.y; ty++) {
      const tiff = await abrirCog(quadkey(tx, ty, ZOOM_TILE), diag);
      if (!tiff) continue;
      const img = await tiff.getImage();
      const bb = img.getBoundingBox(); // [minx, miny, maxx, maxy] em EPSG:3857
      const [rx, ry0] = img.getResolution();
      const ry = Math.abs(ry0), rxa = Math.abs(rx);
      const W = img.getWidth(), H = img.getHeight();
      const c0 = Math.max(0, Math.floor((mx0 - bb[0]) / rxa));
      const c1 = Math.min(W, Math.ceil((mx1 - bb[0]) / rxa));
      const r0 = Math.max(0, Math.floor((bb[3] - my1) / ry));
      const r1 = Math.min(H, Math.ceil((bb[3] - my0) / ry));
      const w = c1 - c0, h = r1 - r0;
      if (w <= 2 || h <= 2) continue;
      if (w > MAX_PX || h > MAX_PX) { diag.push("área grande demais para vetorizar o dossel"); continue; }
      const rast = (await img.readRasters({ window: [c0, r0, c1, r1], samples: [0], interleave: false })) as unknown as ArrayLike<number>[];
      algum = true;
      const polis = vetorizarAlturas(rast[0], w, h, limiarM);
      for (const pl of polis) {
        arvores.push(
          pl.map((anel) =>
            anel.map(([px, py]) => deMerc(bb[0] + (c0 + px) * rxa, bb[3] - (r0 + py) * ry)),
          ),
        );
      }
    }
  }
  diag.push(algum ? `${arvores.length} copas/capões ≥ ${limiarM} m` : "sem dados de dossel para a área");
  return { arvores, diag, ok: algum };
}
