import { SIMBOLOS, type NomeSimbolo, type Prim } from "../domain/simbologia";

/**
 * DXF da PRANCHA = cópia fiel do que está na tela/PDF.
 *
 * Em vez de redesenhar a folha por outro caminho (e correr o risco de divergir),
 * este conversor LÊ o SVG da própria prancha (já em milímetros de papel) e o
 * escreve como DXF: linhas, polilinhas (com arcos/"pílulas"), círculos, textos,
 * preenchimentos (SOLID) e os símbolos da norma como BLOCOS (`data-simbolo`).
 * Camadas vêm de `data-camada` nos grupos da prancha. O que a tela corta
 * (`clipPath` da área de desenho) também é cortado aqui. Imagens (satélite/OSM)
 * ficam de fora — DXF não leva raster.
 *
 * DXF R12 (AC1009) escrito à mão, unidades em mm. Y do DXF cresce para CIMA; o SVG
 * tem Y para baixo, então `fy(y) = H - y`.
 */

/** Fonte dos textos do DXF (Arial TrueType; o CAD substitui se não a tiver). */
export const FONTE_TEXTO = "arial.ttf";
export const ESTILO_TEXTO = "MF_ARIAL";

// ---------- matriz 2D (convenção SVG: [a b c d e f]) ----------
export type Mat = [number, number, number, number, number, number];
export const IDENT: Mat = [1, 0, 0, 1, 0, 0];

export function multiplica(m: Mat, n: Mat): Mat {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}
export function aplica(m: Mat, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** Interpreta o atributo `transform` do SVG (translate/rotate/scale/matrix). */
export function lerTransform(txt: string | null | undefined): Mat {
  let m: Mat = IDENT;
  if (!txt) return m;
  const re = /(\w+)\s*\(([^)]*)\)/g;
  let r: RegExpExecArray | null;
  while ((r = re.exec(txt))) {
    const v = r[2].split(/[\s,]+/).filter(Boolean).map(Number);
    let t: Mat = IDENT;
    switch (r[1]) {
      case "translate": t = [1, 0, 0, 1, v[0] ?? 0, v[1] ?? 0]; break;
      case "scale": t = [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0]; break;
      case "matrix": if (v.length === 6) t = v as Mat; break;
      case "rotate": {
        const a = ((v[0] ?? 0) * Math.PI) / 180;
        const c = Math.cos(a), s = Math.sin(a);
        t = [c, s, -s, c, 0, 0];
        if (v.length >= 3) t = multiplica(multiplica([1, 0, 0, 1, v[1], v[2]], t), [1, 0, 0, 1, -v[1], -v[2]]);
        break;
      }
    }
    m = multiplica(m, t);
  }
  return m;
}

// ---------- caminhos (path d="…") ----------
type Pt = [number, number];

/** Aproxima um arco SVG elíptico (endpoint → centro) por pontos. */
function arcoParaPontos(x1: number, y1: number, rx: number, ry: number, rotDeg: number, grande: boolean, sweep: boolean, x2: number, y2: number): Pt[] {
  if (rx === 0 || ry === 0) return [[x2, y2]];
  rx = Math.abs(rx); ry = Math.abs(ry);
  const phi = (rotDeg * Math.PI) / 180;
  const cp = Math.cos(phi), sp = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = cp * dx + sp * dy, y1p = -sp * dx + cp * dy;
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) { const s = Math.sqrt(lam); rx *= s; ry *= s; }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  let co = den === 0 ? 0 : Math.sqrt(Math.max(0, num / den));
  if (grande === sweep) co = -co;
  const cxp = (co * rx * y1p) / ry, cyp = (-co * ry * x1p) / rx;
  const cx = cp * cxp - sp * cyp + (x1 + x2) / 2;
  const cy = sp * cxp + cp * cyp + (y1 + y2) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => {
    const d = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return d;
  };
  const th1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dth = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && dth > 0) dth -= 2 * Math.PI;
  if (sweep && dth < 0) dth += 2 * Math.PI;
  const n = Math.max(6, Math.ceil(Math.abs(dth) / (Math.PI / 18)));
  const out: Pt[] = [];
  for (let i = 1; i <= n; i++) {
    const t = th1 + (dth * i) / n;
    const ex = rx * Math.cos(t), ey = ry * Math.sin(t);
    out.push([cp * ex - sp * ey + cx, sp * ex + cp * ey + cy]);
  }
  return out;
}

export interface SubCaminho { pts: Pt[]; fechado: boolean }

/** Converte `d` em sub-caminhos de pontos (M L H V C Q A Z, absolutos e relativos). */
export function lerPath(d: string): SubCaminho[] {
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? [];
  const out: SubCaminho[] = [];
  let i = 0, cmd = "", x = 0, y = 0, sx = 0, sy = 0;
  const num = () => Number(tokens[i++]);
  const ult = (): SubCaminho | undefined => out[out.length - 1];
  const novo = (px: number, py: number) => { out.push({ pts: [[px, py]], fechado: false }); sx = px; sy = py; };
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++];
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    if (C === "Z") { const u = ult(); if (u) { u.fechado = true; x = sx; y = sy; } continue; }
    if (C === "M") {
      const nx = num() + (rel ? x : 0), ny = num() + (rel ? y : 0);
      x = nx; y = ny; novo(x, y);
      cmd = rel ? "l" : "L";
    } else if (C === "L") {
      x = num() + (rel ? x : 0); y = num() + (rel ? y : 0);
      if (!ult()) novo(x, y); else ult()!.pts.push([x, y]);
    } else if (C === "H") {
      x = num() + (rel ? x : 0);
      if (!ult()) novo(x, y); else ult()!.pts.push([x, y]);
    } else if (C === "V") {
      y = num() + (rel ? y : 0);
      if (!ult()) novo(x, y); else ult()!.pts.push([x, y]);
    } else if (C === "A") {
      const rx = num(), ry = num(), rot = num(), g = num(), sw = num();
      const nx = num() + (rel ? x : 0), ny = num() + (rel ? y : 0);
      if (!ult()) novo(x, y);
      for (const p of arcoParaPontos(x, y, rx, ry, rot, g === 1, sw === 1, nx, ny)) ult()!.pts.push(p);
      x = nx; y = ny;
    } else if (C === "C" || C === "Q") {
      const k = C === "C" ? 3 : 2;
      const c: Pt[] = [];
      for (let j = 0; j < k; j++) c.push([num() + (rel ? x : 0), num() + (rel ? y : 0)]);
      if (!ult()) novo(x, y);
      const p0: Pt = [x, y];
      for (let s = 1; s <= 12; s++) {
        const t = s / 12, u = 1 - t;
        if (C === "C")
          ult()!.pts.push([
            u * u * u * p0[0] + 3 * u * u * t * c[0][0] + 3 * u * t * t * c[1][0] + t * t * t * c[2][0],
            u * u * u * p0[1] + 3 * u * u * t * c[0][1] + 3 * u * t * t * c[1][1] + t * t * t * c[2][1],
          ]);
        else
          ult()!.pts.push([
            u * u * p0[0] + 2 * u * t * c[0][0] + t * t * c[1][0],
            u * u * p0[1] + 2 * u * t * c[0][1] + t * t * c[1][1],
          ]);
      }
      x = c[k - 1][0]; y = c[k - 1][1];
    } else {
      i++; // comando não suportado: pula
    }
  }
  return out;
}

// ---------- geometria: corte e triangulação ----------
export interface Rect { x0: number; y0: number; x1: number; y1: number }

/** Corta uma polilinha pelo retângulo (Liang–Barsky por segmento); devolve pedaços. */
export function cortarPolilinha(pts: Pt[], r: Rect): Pt[][] {
  const out: Pt[][] = [];
  let cur: Pt[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const dx = bx - ax, dy = by - ay;
    let t0 = 0, t1 = 1;
    const p = [-dx, dx, -dy, dy];
    const q = [ax - r.x0, r.x1 - ax, ay - r.y0, r.y1 - ay];
    let ok = true;
    for (let k = 0; k < 4; k++) {
      if (p[k] === 0) { if (q[k] < 0) { ok = false; break; } }
      else {
        const t = q[k] / p[k];
        if (p[k] < 0) { if (t > t1) { ok = false; break; } if (t > t0) t0 = t; }
        else { if (t < t0) { ok = false; break; } if (t < t1) t1 = t; }
      }
    }
    if (!ok) { if (cur.length > 1) out.push(cur); cur = []; continue; }
    const a: Pt = [ax + t0 * dx, ay + t0 * dy];
    const b: Pt = [ax + t1 * dx, ay + t1 * dy];
    if (cur.length === 0) cur.push(a);
    else {
      const u = cur[cur.length - 1];
      if (Math.hypot(u[0] - a[0], u[1] - a[1]) > 1e-6) { if (cur.length > 1) out.push(cur); cur = [a]; }
    }
    cur.push(b);
    if (t1 < 1) { if (cur.length > 1) out.push(cur); cur = []; }
  }
  if (cur.length > 1) out.push(cur);
  return out;
}

/** Sutherland–Hodgman: polígono × retângulo. */
export function cortarPoligono(pts: Pt[], r: Rect): Pt[] {
  type Borda = (p: Pt) => boolean;
  const bordas: [Borda, (a: Pt, b: Pt) => Pt][] = [
    [(p) => p[0] >= r.x0, (a, b) => [r.x0, a[1] + ((b[1] - a[1]) * (r.x0 - a[0])) / (b[0] - a[0])]],
    [(p) => p[0] <= r.x1, (a, b) => [r.x1, a[1] + ((b[1] - a[1]) * (r.x1 - a[0])) / (b[0] - a[0])]],
    [(p) => p[1] >= r.y0, (a, b) => [a[0] + ((b[0] - a[0]) * (r.y0 - a[1])) / (b[1] - a[1]), r.y0]],
    [(p) => p[1] <= r.y1, (a, b) => [a[0] + ((b[0] - a[0]) * (r.y1 - a[1])) / (b[1] - a[1]), r.y1]],
  ];
  let ent = pts;
  for (const [dentro, inter] of bordas) {
    if (ent.length === 0) break;
    const sai: Pt[] = [];
    for (let i = 0; i < ent.length; i++) {
      const a = ent[i], b = ent[(i + 1) % ent.length];
      const da = dentro(a), db = dentro(b);
      if (da && db) sai.push(b);
      else if (da && !db) sai.push(inter(a, b));
      else if (!da && db) { sai.push(inter(a, b)); sai.push(b); }
    }
    ent = sai;
  }
  return ent;
}

/** Triangulação por "ear clipping" (polígono simples, côncavo ou convexo). */
export function triangular(pts: Pt[]): [Pt, Pt, Pt][] {
  const p = pts.slice();
  if (p.length > 1 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1]) p.pop();
  if (p.length < 3) return [];
  const area = p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + (a[0] * b[1] - b[0] * a[1]); }, 0);
  if (area < 0) p.reverse();
  const cross = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const dentro = (a: Pt, b: Pt, c: Pt, q: Pt) => cross(a, b, q) >= 0 && cross(b, c, q) >= 0 && cross(c, a, q) >= 0;
  const idx = p.map((_, i) => i);
  const tris: [Pt, Pt, Pt][] = [];
  let guarda = 0;
  while (idx.length > 3 && guarda++ < 5000) {
    let achou = false;
    for (let k = 0; k < idx.length; k++) {
      const a = p[idx[(k + idx.length - 1) % idx.length]], b = p[idx[k]], c = p[idx[(k + 1) % idx.length]];
      if (cross(a, b, c) <= 1e-12) continue;
      let ok = true;
      for (const j of idx) {
        const q = p[j];
        if (q === a || q === b || q === c) continue;
        if (dentro(a, b, c, q)) { ok = false; break; }
      }
      if (ok) { tris.push([a, b, c]); idx.splice(k, 1); achou = true; break; }
    }
    if (!achou) break;
  }
  if (idx.length === 3) tris.push([p[idx[0]], p[idx[1]], p[idx[2]]]);
  return tris;
}

// ---------- cores ----------
type RGB = [number, number, number];
export function lerCor(txt: string | null | undefined): RGB | null {
  if (!txt || txt === "none" || txt === "transparent") return null;
  const m = txt.match(/rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+%?))?/);
  if (m) {
    if (m[4] !== undefined) { const a = m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]); if (a === 0) return null; }
    return [Number(m[1]), Number(m[2]), Number(m[3])];
  }
  const h = txt.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (h) {
    const s = h[1].length === 3 ? h[1].split("").map((c) => c + c).join("") : h[1];
    return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
  }
  return null;
}
const ehBranco = (c: RGB) => c[0] > 235 && c[1] > 235 && c[2] > 235;
const ACI: [number, RGB][] = [
  [7, [0, 0, 0]], [1, [255, 0, 0]], [8, [128, 128, 128]], [5, [0, 0, 255]],
  [3, [0, 160, 0]], [30, [255, 165, 0]], [4, [0, 200, 255]], [6, [255, 0, 255]], [2, [255, 255, 0]],
];
export function corParaAci(c: RGB): number {
  let melhor = 7, d0 = Infinity;
  for (const [aci, rgb] of ACI) {
    const d = (rgb[0] - c[0]) ** 2 + (rgb[1] - c[1]) ** 2 + (rgb[2] - c[2]) ** 2;
    if (d < d0) { d0 = d; melhor = aci; }
  }
  return melhor;
}

// ---------- largura do texto em Arial ----------
/** Largura de avanço do Arial (regular) por caractere ASCII 32..126, em milésimos de em. */
const ARIAL_W = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
/** Altura das maiúsculas do Arial em fração do em (o DXF usa a altura da maiúscula). */
const ARIAL_CAP = 0.716;

/** Largura do texto em Arial, em unidades de em (multiplique pelo em para obter mm). */
export function larguraArialEm(txt: string): number {
  let w = 0;
  for (const ch of txt.replace(/%%d/g, "\u00b0")) {
    const c = ch.charCodeAt(0);
    w += c >= 32 && c <= 126 ? ARIAL_W[c - 32] : ch === "\u00b0" ? 400 : 556;
  }
  return w / 1000;
}

/**
 * Fator de largura (grupo 41 do TEXT) para o texto do DXF não passar da largura que
 * tem na tela/PDF. O balão/pílula é dimensionado pela largura do SVG; no CAD o Arial
 * (ou a fonte substituta) pode sair mais largo e vazar da caixa. Só ENCOLHE (<= 1).
 */
export function fatorLarguraTexto(dxfTxt: string, alturaMm: number, larguraSvgMm: number | null): number {
  if (!larguraSvgMm || !(larguraSvgMm > 0) || !(alturaMm > 0)) return 1;
  const wDxf = larguraArialEm(dxfTxt) * (alturaMm / ARIAL_CAP);
  if (!(wDxf > 0)) return 1;
  return Math.max(0.5, Math.min(1, larguraSvgMm / wDxf));
}

// ---------- escrita DXF ----------
const rec = (code: number, v: string | number) => `${code}\n${v}\n`;
const nn = (v: number) => (Number.isFinite(v) ? v.toFixed(3) : "0.000");

/**
 * Texto seguro para DXF R12: sem acentos (qualquer visualizador/CAD lê igual).
 * "°" vira %%d (código padrão de grau); símbolos fora do ASCII viram equivalente simples.
 */
export function textoDxf(s: string): string {
  const mapa: Record<string, string> = { "°": "%%d", "·": "-", "–": "-", "—": "-", "×": "x", "²": "2", "³": "3", "º": "o", "ª": "a", "≤": "<=", "≥": ">=", "α": "a", "µ": "u", "−": "-", "→": "->", "←": "<-", "≈": "~", "±": "+/-", "Δ": "D", "Ω": "ohm", "‑": "-", "Σ": "S", "ᵢ": "i", "ⱼ": "j" };
  let o = "";
  for (const ch of s.normalize("NFD")) {
    if (/[\u0300-\u036f]/.test(ch)) continue; // tira o acento solto
    if (mapa[ch] !== undefined) o += mapa[ch];
    else if (ch.charCodeAt(0) < 128) o += ch;
    else o += "?";
  }
  return o;
}

function primParaDxf(pr: Prim): string {
  const z = nn;
  if (pr.k === "c") return rec(0, "CIRCLE") + rec(8, "0") + rec(10, z(pr.cx ?? 0)) + rec(20, z(pr.cy ?? 0)) + rec(30, "0.0") + rec(40, z(pr.r));
  if (pr.k === "l")
    return rec(0, "LINE") + rec(8, "0") + rec(10, z(pr.a[0])) + rec(20, z(pr.a[1])) + rec(30, "0.0") + rec(11, z(pr.b[0])) + rec(21, z(pr.b[1])) + rec(31, "0.0");
  if (pr.k === "p") {
    let o = rec(0, "POLYLINE") + rec(8, "0") + rec(66, 1) + rec(70, pr.fechada ? 1 : 0);
    for (const [x, y] of pr.pts) o += rec(0, "VERTEX") + rec(8, "0") + rec(10, z(x)) + rec(20, z(y)) + rec(30, "0.0");
    return o + rec(0, "SEQEND") + rec(8, "0");
  }
  let o = "";
  for (let i = 1; i + 1 < pr.pts.length; i++) {
    const [a, b, c] = [pr.pts[0], pr.pts[i], pr.pts[i + 1]];
    o += rec(0, "SOLID") + rec(8, "0") +
      rec(10, z(a[0])) + rec(20, z(a[1])) + rec(30, "0.0") +
      rec(11, z(b[0])) + rec(21, z(b[1])) + rec(31, "0.0") +
      rec(12, z(c[0])) + rec(22, z(c[1])) + rec(32, "0.0") +
      rec(13, z(c[0])) + rec(23, z(c[1])) + rec(33, "0.0");
  }
  return o;
}

interface Estilo {
  stroke: RGB | null;
  fill: RGB | null;
  largura: number;
  dash: number[];
  tam: number;
  ancora: string;
}

const TAGS_IGNORADAS = new Set(["defs", "clippath", "title", "desc", "image", "style", "mask", "pattern", "foreignobject", "metadata"]);

export interface OpcoesSvgDxf {
  /** Nome do arquivo/folha, só informativo. */
  titulo?: string;
}

export function svgParaDxf(svg: Element, _op: OpcoesSvgDxf = {}): string {
  const vb = (svg.getAttribute("viewBox") ?? "0 0 420 297").split(/[\s,]+/).map(Number);
  const H = vb[3] || 297;
  const fy = (y: number) => H - y;

  let ent = "";
  const camadas = new Set<string>(["0"]);
  const ltypes = new Map<string, number[]>();
  const blocos = new Set<NomeSimbolo>();

  const nomeLtype = (dash: number[]): string | null => {
    if (dash.length === 0 || dash.every((d) => d === 0)) return null;
    const arr = dash.length % 2 ? [...dash, ...dash] : dash;
    const nome = "MF_TRACO_" + arr.map((v) => v.toFixed(1).replace(".", "_")).join("-");
    ltypes.set(nome, arr);
    return nome;
  };

  const estiloDe = (el: Element): Estilo => {
    const cs = typeof getComputedStyle === "function" ? getComputedStyle(el as unknown as globalThis.Element) : null;
    const attr = (n: string) => el.getAttribute(n);
    const pega = (css: string, atr: string) => (cs ? (cs as unknown as Record<string, string>)[css] : attr(atr));
    const dashTxt = pega("strokeDasharray", "stroke-dasharray") ?? "none";
    const dash = dashTxt === "none" ? [] : dashTxt.split(/[\s,]+/).map((v) => parseFloat(v)).filter((v) => Number.isFinite(v));
    return {
      stroke: lerCor(pega("stroke", "stroke")),
      fill: lerCor(pega("fill", "fill")),
      largura: parseFloat(pega("strokeWidth", "stroke-width") ?? "0.3") || 0.3,
      dash,
      tam: parseFloat(pega("fontSize", "font-size") ?? "2") || 2,
      ancora: pega("textAnchor", "text-anchor") ?? "start",
    };
  };

  // ---- primitivas de saída (coordenadas de PÁGINA → DXF) ----
  const cabecalho = (cam: string, cor: number, lt?: string | null) =>
    rec(8, cam) + rec(62, cor) + (lt ? rec(6, lt) : "");

  const poli = (cam: string, cor: number, lt: string | null, pts: Pt[], fechada: boolean, larg: number, bulges?: number[]) => {
    if (pts.length < 2) return;
    ent += rec(0, "POLYLINE") + cabecalho(cam, cor, lt) + rec(66, 1) + rec(70, fechada ? 1 : 0);
    if (larg >= 0.45 && !lt) ent += rec(40, nn(larg)) + rec(41, nn(larg)); // largura só em traço contínuo (com tracejado, a largura atrapalha alguns visualizadores)
    pts.forEach((p, i) => {
      ent += rec(0, "VERTEX") + rec(8, cam) + rec(10, nn(p[0])) + rec(20, nn(fy(p[1]))) + rec(30, "0.0");
      if (bulges && bulges[i]) ent += rec(42, bulges[i].toFixed(5));
    });
    ent += rec(0, "SEQEND") + rec(8, cam);
  };

  const solido = (cam: string, cor: number, pts: Pt[]) => {
    for (const [a, b, c] of triangular(pts)) {
      ent += rec(0, "SOLID") + rec(8, cam) + rec(62, cor) +
        rec(10, nn(a[0])) + rec(20, nn(fy(a[1]))) + rec(30, "0.0") +
        rec(11, nn(b[0])) + rec(21, nn(fy(b[1]))) + rec(31, "0.0") +
        rec(12, nn(c[0])) + rec(22, nn(fy(c[1]))) + rec(32, "0.0") +
        rec(13, nn(c[0])) + rec(23, nn(fy(c[1]))) + rec(33, "0.0");
    }
  };

  const emiteForma = (
    cam: string, st: Estilo, pts: Pt[], fechada: boolean, clip: Rect | null, bulges?: number[],
  ) => {
    camadas.add(cam);
    const lt = nomeLtype(st.dash);
    if (st.fill && !ehBranco(st.fill) && fechada) {
      const poly = clip ? cortarPoligono(pts, clip) : pts;
      if (poly.length >= 3) solido(cam, corParaAci(st.fill), poly);
    }
    if (st.stroke && st.largura > 0) {
      const cor = corParaAci(st.stroke);
      if (clip) {
        const seq = fechada ? [...pts, pts[0]] : pts;
        // com corte, perde-se o bulge (só ocorre em formas tocando a borda do quadro)
        const dentro = pts.every((p) => p[0] >= clip.x0 && p[0] <= clip.x1 && p[1] >= clip.y0 && p[1] <= clip.y1);
        if (dentro) poli(cam, cor, lt, pts, fechada, st.largura, bulges);
        else for (const pedaço of cortarPolilinha(seq, clip)) poli(cam, cor, lt, pedaço, false, st.largura);
      } else poli(cam, cor, lt, pts, fechada, st.largura, bulges);
    }
  };

  const num = (el: Element, n: string, padrao = 0) => {
    const v = parseFloat(el.getAttribute(n) ?? "");
    return Number.isFinite(v) ? v : padrao;
  };

  const fatorEscala = (m: Mat) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

  const walk = (el: Element, mPai: Mat, camadaPai: string, clipPai: Rect | null) => {
    const tag = el.tagName.toLowerCase().replace(/^svg:/, "");
    if (TAGS_IGNORADAS.has(tag)) return;
    if (el.getAttribute("data-sem-dxf") !== null) return;
    const m = multiplica(mPai, lerTransform(el.getAttribute("transform")));
    const cam = el.getAttribute("data-camada") ?? camadaPai;
    let clip = clipPai;
    const cp = el.getAttribute("clip-path");
    if (cp) {
      const id = cp.match(/url\(#([^)]+)\)/)?.[1];
      const cpEl = id ? svg.ownerDocument?.getElementById(id) : null;
      const r = cpEl?.querySelector("rect");
      if (r) {
        const [x0, y0] = aplica(m, num(r, "x"), num(r, "y"));
        const [x1, y1] = aplica(m, num(r, "x") + num(r, "width"), num(r, "y") + num(r, "height"));
        const rc: Rect = { x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) };
        clip = clipPai
          ? { x0: Math.max(rc.x0, clipPai.x0), y0: Math.max(rc.y0, clipPai.y0), x1: Math.min(rc.x1, clipPai.x1), y1: Math.min(rc.y1, clipPai.y1) }
          : rc;
      }
    }

    // Símbolo da norma → INSERT de bloco.
    const simb = el.getAttribute("data-simbolo") as NomeSimbolo | null;
    if (simb && SIMBOLOS[simb]) {
      const [px, py] = aplica(m, num(el, "data-cx"), num(el, "data-cy"));
      if (clip && (px < clip.x0 || px > clip.x1 || py < clip.y0 || py > clip.y1)) return;
      const esc = num(el, "data-e", 1) * fatorEscala(m);
      const rot = (-Math.atan2(m[1], m[0]) * 180) / Math.PI;
      blocos.add(simb);
      camadas.add(cam);
      ent += rec(0, "INSERT") + rec(8, cam) + rec(62, 7) + rec(2, simb) +
        rec(10, nn(px)) + rec(20, nn(fy(py))) + rec(30, "0.0") +
        rec(41, nn(esc)) + rec(42, nn(esc)) + rec(43, nn(esc)) + rec(50, nn(rot));
      return;
    }

    const T = (x: number, y: number): Pt => aplica(m, x, y);

    switch (tag) {
      case "g":
      case "svg":
      case "a":
        for (const f of Array.from(el.children)) walk(f, m, cam, clip);
        return;
      case "line": {
        const st = estiloDe(el);
        emiteForma(cam, st, [T(num(el, "x1"), num(el, "y1")), T(num(el, "x2"), num(el, "y2"))], false, clip);
        return;
      }
      case "polyline":
      case "polygon": {
        const nums = (el.getAttribute("points") ?? "").trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
        const pts: Pt[] = [];
        for (let i = 0; i + 1 < nums.length; i += 2) pts.push(T(nums[i], nums[i + 1]));
        emiteForma(cam, estiloDe(el), pts, tag === "polygon", clip);
        return;
      }
      case "rect": {
        const x = num(el, "x"), y = num(el, "y"), w = num(el, "width"), h = num(el, "height");
        const st = estiloDe(el);
        const rx = Math.min(num(el, "rx", num(el, "ry")), w / 2, h / 2);
        if (rx <= 0.01) {
          emiteForma(cam, st, [T(x, y), T(x + w, y), T(x + w, y + h), T(x, y + h)], true, clip);
        } else {
          // retângulo arredondado/"pílula" como polilinha com BULGE (arcos de verdade).
          const b = -Math.tan(Math.PI / 8); // cada canto = 90°; sentido horário em y-up
          const P: [number, number, number][] = [];
          const ladoX = w - 2 * rx > 0.001, ladoY = h - 2 * rx > 0.001;
          P.push([x + rx, y, 0]);
          if (ladoX) P.push([x + w - rx, y, b]); else P[P.length - 1][2] = b;
          P.push([x + w, y + rx, 0]);
          if (ladoY) P.push([x + w, y + h - rx, b]); else P[P.length - 1][2] = b;
          P.push([x + w - rx, y + h, 0]);
          if (ladoX) P.push([x + rx, y + h, b]); else P[P.length - 1][2] = b;
          P.push([x, y + h - rx, 0]);
          if (ladoY) P.push([x, y + rx, b]); else P[P.length - 1][2] = b;
          emiteForma(cam, st, P.map((q) => T(q[0], q[1])), true, clip, P.map((q) => q[2]));
        }
        return;
      }
      case "circle":
      case "ellipse": {
        const cx = num(el, "cx"), cy = num(el, "cy");
        const rx = tag === "circle" ? num(el, "r") : num(el, "rx");
        const ry = tag === "circle" ? rx : num(el, "ry");
        const st = estiloDe(el);
        const [px, py] = T(cx, cy);
        if (clip && (px < clip.x0 || px > clip.x1 || py < clip.y0 || py > clip.y1)) return;
        camadas.add(cam);
        if (st.fill && !ehBranco(st.fill)) {
          const pts: Pt[] = [];
          for (let i = 0; i < 32; i++) { const a = (2 * Math.PI * i) / 32; pts.push(T(cx + rx * Math.cos(a), cy + ry * Math.sin(a))); }
          solido(cam, corParaAci(st.fill), pts);
        }
        if (st.stroke && st.largura > 0) {
          const lt = nomeLtype(st.dash);
          ent += rec(0, "CIRCLE") + cabecalho(cam, corParaAci(st.stroke), lt) +
            rec(10, nn(px)) + rec(20, nn(fy(py))) + rec(30, "0.0") + rec(40, nn(rx * fatorEscala(m)));
        }
        return;
      }
      case "path": {
        const st = estiloDe(el);
        for (const sp of lerPath(el.getAttribute("d") ?? "")) {
          emiteForma(cam, st, sp.pts.map(([x, y]) => T(x, y)), sp.fechado, clip);
        }
        return;
      }
      case "text": {
        const txt = (el.textContent ?? "").replace(/\s+/g, " ").trim();
        if (!txt) return;
        const st = estiloDe(el);
        const [px, py] = T(num(el, "x"), num(el, "y"));
        if (clip && (px < clip.x0 || px > clip.x1 || py < clip.y0 || py > clip.y1)) return;
        const rot = (-Math.atan2(m[1], m[0]) * 180) / Math.PI;
        const h = st.tam * fatorEscala(m) * 0.75;
        const halign = st.ancora === "middle" ? 1 : st.ancora === "end" ? 2 : 0;
        const cor = st.fill && !ehBranco(st.fill) ? corParaAci(st.fill) : 7;
        camadas.add(cam);
        const txtDxf = textoDxf(txt);
        let wSvg: number | null = null;
        try {
          const f = (el as unknown as { getComputedTextLength?: () => number }).getComputedTextLength;
          if (typeof f === "function") wSvg = f.call(el) * fatorEscala(m);
        } catch { /* sem medida: mantém largura 1 */ }
        const fl = fatorLarguraTexto(txtDxf, h, wSvg);
        // Texto dentro de balão/pílula: justificação "Ajustar" (72=5) — o CAD estica/comprime o texto
        // para ocupar EXATAMENTE a largura medida na prancha, qualquer que seja a fonte que ele use
        // (se o Arial não carregar e entrar uma fonte SHX mais larga, o texto não vaza da caixa).
        const caixa = cam === "MF_BALAO" || cam === "MF_VAOS";
        if (caixa && wSvg && wSvg > 0.5) {
          const dx = Math.cos((rot * Math.PI) / 180), dy = Math.sin((rot * Math.PI) / 180);
          const a0 = halign === 1 ? wSvg / 2 : halign === 2 ? wSvg : 0;
          const x0 = px - dx * a0, y0 = fy(py) - dy * a0;
          ent += rec(0, "TEXT") + rec(8, cam) + rec(62, cor) + rec(7, ESTILO_TEXTO) +
            rec(10, nn(x0)) + rec(20, nn(y0)) + rec(30, "0.0") +
            rec(40, nn(h)) + rec(41, "1.0") + rec(1, txtDxf) + rec(50, nn(rot)) + rec(72, 5) +
            rec(11, nn(x0 + dx * wSvg)) + rec(21, nn(y0 + dy * wSvg)) + rec(31, "0.0");
          return;
        }
        ent += rec(0, "TEXT") + rec(8, cam) + rec(62, cor) + rec(7, ESTILO_TEXTO) +
          rec(10, nn(px)) + rec(20, nn(fy(py))) + rec(30, "0.0") +
          rec(40, nn(h)) + rec(41, nn(fl)) + rec(1, txtDxf) + rec(50, nn(rot)) + rec(72, halign) +
          rec(11, nn(px)) + rec(21, nn(fy(py))) + rec(31, "0.0");
        return;
      }
      default:
        for (const f of Array.from(el.children)) walk(f, m, cam, clip);
    }
  };

  walk(svg, IDENT, "MF_DESENHO", null);

  // ---- montagem do arquivo ----
  let ltTab = rec(0, "TABLE") + rec(2, "LTYPE") + rec(70, ltypes.size + 1) +
    rec(0, "LTYPE") + rec(2, "CONTINUOUS") + rec(70, 0) + rec(3, "Solid line") + rec(72, 65) + rec(73, 0) + rec(40, "0.0");
  for (const [nome, arr] of ltypes) {
    const total = arr.reduce((s, v) => s + Math.abs(v), 0);
    ltTab += rec(0, "LTYPE") + rec(2, nome) + rec(70, 0) + rec(3, nome) + rec(72, 65) + rec(73, arr.length) + rec(40, nn(total));
    arr.forEach((v, i) => (ltTab += rec(49, nn(i % 2 === 0 ? Math.abs(v) : -Math.abs(v)))));
  }
  ltTab += rec(0, "ENDTAB");

  // Estilo de texto: Arial (TrueType) em vez do txt.shx padrão do CAD. STANDARD também
  // aponta para Arial, para que qualquer texto sem estilo explícito saia igual.
  let stTab = rec(0, "TABLE") + rec(2, "STYLE") + rec(70, 2);
  for (const nome of ["STANDARD", ESTILO_TEXTO]) {
    stTab += rec(0, "STYLE") + rec(2, nome) + rec(70, 0) + rec(40, "0.0") + rec(41, "1.0") + rec(50, "0.0") +
      rec(71, 0) + rec(42, "2.5") + rec(3, FONTE_TEXTO) +
      rec(1001, "ACAD") + rec(1000, "Arial") + rec(1071, 0);
  }
  stTab += rec(0, "ENDTAB");

  // R12: todo aplicativo citado em dados estendidos (1001) deve constar na tabela APPID.
  const appTab = rec(0, "TABLE") + rec(2, "APPID") + rec(70, 1) +
    rec(0, "APPID") + rec(2, "ACAD") + rec(70, 0) + rec(0, "ENDTAB");

  let layTab = rec(0, "TABLE") + rec(2, "LAYER") + rec(70, camadas.size);
  for (const c of camadas) layTab += rec(0, "LAYER") + rec(2, c) + rec(70, 0) + rec(62, 7) + rec(6, "CONTINUOUS");
  layTab += rec(0, "ENDTAB");

  let blk = rec(0, "SECTION") + rec(2, "BLOCKS");
  for (const nome of blocos) {
    blk += rec(0, "BLOCK") + rec(8, "0") + rec(2, nome) + rec(70, 0) + rec(10, "0.0") + rec(20, "0.0") + rec(30, "0.0") + rec(3, nome);
    for (const pr of SIMBOLOS[nome]) blk += primParaDxf(pr);
    blk += rec(0, "ENDBLK") + rec(8, "0");
  }
  blk += rec(0, "ENDSEC");

  return (
    rec(0, "SECTION") + rec(2, "HEADER") +
    rec(9, "$ACADVER") + rec(1, "AC1009") +
    rec(9, "$INSUNITS") + rec(70, 4) +
    rec(9, "$LTSCALE") + rec(40, "1.0") +
    rec(9, "$TEXTSTYLE") + rec(7, ESTILO_TEXTO) +
    rec(0, "ENDSEC") +
    rec(0, "SECTION") + rec(2, "TABLES") + appTab + ltTab + stTab + layTab + rec(0, "ENDSEC") +
    blk +
    rec(0, "SECTION") + rec(2, "ENTITIES") + ent + rec(0, "ENDSEC") +
    rec(0, "EOF")
  );
}
