import type { AreaBdgd, CaboMT, LatLng, PosteBdgd, Projeto, SegmentoMT, TrafoExistente } from "./model";
import { paraUtm } from "../geo/utm";

// Re-exporta os tipos BDGD para não quebrar imports externos que ainda usam prancha.ts como fonte.
export type { AreaBdgd, CaboMT, PosteBdgd, SegmentoMT, TrafoExistente };

// --------------------------------------------------------------------------
// Contexto BDGD (legado — mantido para compatibilidade com código existente)
// Use AreaBdgd para código novo.
// --------------------------------------------------------------------------

/**
 * @deprecated Use AreaBdgd. Mantido para compatibilidade com as funções
 * corrigirPosteEspecifico e deslocarContextoBdgd.
 */
export interface ContextoBdgd {
  /** Transformador mais próximo do ponto de derivação (ponto WGS84 + rótulo). */
  trafoProximo?: { wgs84: LatLng; label?: string };
  /** Segmentos da Rede MT adjacentes ao ponto de derivação (até ~5). */
  segmentosMT: SegmentoMT[];
  /**
   * Postes BDGD (PONNOT) próximos ao ponto de derivação.
   * Lista vazia quando a camada não foi carregada ou não há postes no viewport.
   */
  postesBdgd: PosteBdgd[];
}

// --------------------------------------------------------------------------
// AreaBdgd — funções de domínio
// --------------------------------------------------------------------------

/**
 * Distância euclideana em graus (apenas para ordenação relativa — não use como
 * distância métrica real). Suficiente para achar o trafo mais próximo.
 */
function distGraus(a: LatLng, b: LatLng): number {
  const dLat = a.lat - b.lat;
  const dLng = a.lng - b.lng;
  return Math.sqrt(dLat * dLat + dLng * dLng);
}

/**
 * BDGD é SÓ CONSULTA/VISUALIZAÇÃO no mapa: nada dela fica no projeto nem sai na prancha (PDF/DXF).
 * Mantém só o retângulo da área da prancha (`bbox`) e os elementos que o PRÓPRIO usuário inseriu à mão
 * (`manual`). Tudo que foi capturado da BDGD (projetos antigos) é descartado. Devolve `undefined`
 * quando não sobra nada.
 */
export function semDadosBdgd(area: AreaBdgd | undefined | null): AreaBdgd | undefined {
  if (!area) return undefined;
  const postesBdgd = (area.postesBdgd ?? []).filter((p) => p.manual === true);
  const segmentosMT = (area.segmentosMT ?? []).filter((s) => s.manual === true);
  const trafos = (area.trafos ?? []).filter((t) => t.manual === true);
  if (!area.bbox && postesBdgd.length + segmentosMT.length + trafos.length === 0) return undefined;
  return { ...(area.bbox ? { bbox: area.bbox } : {}), postesBdgd, segmentosMT, trafos };
}

/**
 * Retorna o transformador mais próximo de `fonteWgs84` dentro da área BDGD.
 * Usado pela prancha para escolher o "trafo de referência" quando há vários.
 */
export function trafoProximoDaArea(
  area: AreaBdgd,
  fonteWgs84?: LatLng,
): TrafoExistente | undefined {
  if (area.trafos.length === 0) return undefined;
  if (!fonteWgs84 || area.trafos.length === 1) return area.trafos[0];
  let melhor = area.trafos[0];
  let melhorDist = distGraus(fonteWgs84, melhor.wgs84);
  for (let i = 1; i < area.trafos.length; i++) {
    const d = distGraus(fonteWgs84, area.trafos[i].wgs84);
    if (d < melhorDist) { melhorDist = d; melhor = area.trafos[i]; }
  }
  return melhor;
}

/**
 * Corrige a coordenada de UM ÚNICO elemento da AreaBdgd.
 * Localiza o poste (ou trafo) que coincide com `wgs84Original` (tolerância ~1 cm)
 * e substitui sua posição por `wgs84Novo`. Os demais elementos não são alterados.
 */
export function corrigirElementoAreaBdgd(
  area: AreaBdgd,
  tipo: "poste" | "trafo",
  wgs84Original: LatLng,
  wgs84Novo: LatLng,
): AreaBdgd {
  const tol = 1e-7;
  const igual = (a: LatLng, b: LatLng) =>
    Math.abs(a.lat - b.lat) < tol && Math.abs(a.lng - b.lng) < tol;
  if (tipo === "trafo") {
    return {
      ...area,
      trafos: area.trafos.map((t) =>
        igual(t.wgs84, wgs84Original) ? { ...t, wgs84: wgs84Novo } : t,
      ),
    };
  }
  return {
    ...area,
    postesBdgd: area.postesBdgd.map((p) =>
      igual(p.wgs84, wgs84Original) ? { ...p, wgs84: wgs84Novo } : p,
    ),
    // Atualiza também os endpoints dos segmentos MT que partem/chegam neste poste.
    segmentosMT: area.segmentosMT.map((s) => ({
      ...s,
      de: igual(s.de, wgs84Original) ? wgs84Novo : s.de,
      ate: igual(s.ate, wgs84Original) ? wgs84Novo : s.ate,
    })),
  };
}

/**
 * Desloca TODOS os elementos da AreaBdgd por um delta lat/lng (graus).
 * Corrige erros sistemáticos de georreferenciamento.
 */
export function deslocarAreaBdgd(
  area: AreaBdgd,
  dLat: number,
  dLng: number,
): AreaBdgd {
  const mv = (p: LatLng): LatLng => ({ lat: p.lat + dLat, lng: p.lng + dLng });
  return {
    ...area,
    trafos: area.trafos.map((t) => ({ ...t, wgs84: mv(t.wgs84) })),
    segmentosMT: area.segmentosMT.map((s) => ({ ...s, de: mv(s.de), ate: mv(s.ate) })),
    postesBdgd: area.postesBdgd.map((p) => ({ ...p, wgs84: mv(p.wgs84) })),
  };
}

/**
 * @deprecated Use corrigirElementoAreaBdgd. Mantido para compatibilidade.
 */
export function corrigirPosteEspecifico(
  ctx: ContextoBdgd,
  tipo: "poste" | "trafo",
  wgs84Original: LatLng,
  wgs84Novo: LatLng,
): ContextoBdgd {
  const tol = 1e-7;
  const igual = (a: LatLng, b: LatLng) =>
    Math.abs(a.lat - b.lat) < tol && Math.abs(a.lng - b.lng) < tol;
  if (tipo === "trafo") {
    return {
      ...ctx,
      trafoProximo:
        ctx.trafoProximo && igual(ctx.trafoProximo.wgs84, wgs84Original)
          ? { ...ctx.trafoProximo, wgs84: wgs84Novo }
          : ctx.trafoProximo,
    };
  }
  return {
    ...ctx,
    postesBdgd: ctx.postesBdgd.map((p) =>
      igual(p.wgs84, wgs84Original) ? { ...p, wgs84: wgs84Novo } : p,
    ),
    segmentosMT: ctx.segmentosMT.map((s) => ({
      ...s,
      de: igual(s.de, wgs84Original) ? wgs84Novo : s.de,
      ate: igual(s.ate, wgs84Original) ? wgs84Novo : s.ate,
    })),
  };
}

/**
 * @deprecated Use deslocarAreaBdgd. Mantido para compatibilidade.
 */
export function deslocarContextoBdgd(
  ctx: ContextoBdgd,
  dLat: number,
  dLng: number,
): ContextoBdgd {
  const mv = (p: LatLng): LatLng => ({ lat: p.lat + dLat, lng: p.lng + dLng });
  return {
    trafoProximo: ctx.trafoProximo
      ? { ...ctx.trafoProximo, wgs84: mv(ctx.trafoProximo.wgs84) }
      : undefined,
    segmentosMT: ctx.segmentosMT.map((s) => ({ ...s, de: mv(s.de), ate: mv(s.ate) })),
    postesBdgd: ctx.postesBdgd.map((p) => ({ ...p, wgs84: mv(p.wgs84) })),
  };
}

/**
 * Motor de desenho da prancha (B6) — parte determinística e testável.
 *
 * A prancha é a **folha em escala** (o desenho de projeto), não o mapa nem o DXF
 * de cadastro. Este módulo cuida só da MATEMÁTICA da folha: caixa envolvente da
 * rede em UTM (metros), escolha da **escala** (menor escala-padrão que cabe na
 * área de desenho) e a projeção **UTM → milímetros** na folha. O desenho em si
 * (SVG, carimbo, simbologia) é a `ui/PranchaView`.
 *
 * Convenção: trabalhamos em UTM SIRGAS 2000 (a mesma verdade métrica do esforço
 * e do DXF). Numa escala 1:E, 1 mm no papel = E mm reais = E/1000 m; logo
 *   papel_mm = real_m · 1000 / E.
 * A folha usa a convenção matemática (x pra direita, **y pra cima**); o SVG
 * inverte o y na hora de desenhar (Norte pra cima).
 */

// --------------------------------------------------------------------------
// Folha
// --------------------------------------------------------------------------

export type FolhaId = "A4" | "A3" | "A2" | "A1" | "A0";
export type Orientacao = "retrato" | "paisagem";

/** Dimensões ISO 216 em RETRATO (largura × altura), mm. */
export const DIM_FOLHA: Record<FolhaId, [number, number]> = {
  A4: [210, 297],
  A3: [297, 420],
  A2: [420, 594],
  A1: [594, 841],
  A0: [841, 1189],
};

export interface DimFolha {
  larguraMm: number;
  alturaMm: number;
}

/** Dimensão da folha na orientação pedida (mm). */
export function dimFolha(id: FolhaId, orientacao: Orientacao): DimFolha {
  const [w, h] = DIM_FOLHA[id];
  return orientacao === "paisagem"
    ? { larguraMm: h, alturaMm: w }
    : { larguraMm: w, alturaMm: h };
}

// --------------------------------------------------------------------------
// Escala
// --------------------------------------------------------------------------

/**
 * Escalas-padrão de projeto (o "E" de 1:E). Da mais detalhada (menor número =
 * mais zoom) à mais aberta. A escolha automática pega a **menor** (mais
 * detalhada) que ainda faz a rede caber na área de desenho.
 */
export const ESCALAS_PADRAO = [100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000] as const;

/** Caixa envolvente em UTM (metros). */
export interface Bbox {
  minE: number;
  minN: number;
  maxE: number;
  maxN: number;
}

/** Caixa envolvente dos pontos do projeto (UTM). `null` se não há pontos. */
export function bboxProjeto(projeto: Projeto): Bbox | null {
  return bboxDeCoords(projeto.pontos.map((p) => p.wgs84));
}

/** Caixa envolvente de uma lista de coordenadas WGS84, em UTM. */
export function bboxDeCoords(coords: LatLng[]): Bbox | null {
  if (coords.length === 0) return null;
  let minE = Infinity;
  let minN = Infinity;
  let maxE = -Infinity;
  let maxN = -Infinity;
  for (const c of coords) {
    const u = paraUtm(c);
    if (u.easting < minE) minE = u.easting;
    if (u.easting > maxE) maxE = u.easting;
    if (u.northing < minN) minN = u.northing;
    if (u.northing > maxN) maxN = u.northing;
  }
  return { minE, minN, maxE, maxN };
}

/** Largura/altura reais da caixa (metros). */
export function tamanhoRealM(bbox: Bbox): { larguraM: number; alturaM: number } {
  return { larguraM: bbox.maxE - bbox.minE, alturaM: bbox.maxN - bbox.minN };
}

/**
 * Menor escala-padrão (1:E) em que a rede cabe numa área de `larguraMm` ×
 * `alturaMm` (já descontadas margens/carimbo). Aplica uma folga (`margemFrac`,
 * padrão 10%) pra rede não colar na borda. Se nem a maior escala couber, devolve
 * a maior (a UI avisa que talvez precise de mais de uma folha).
 */
export function escalaParaCaber(
  bbox: Bbox,
  larguraMm: number,
  alturaMm: number,
  margemFrac = 0.1,
): number {
  const { larguraM, alturaM } = tamanhoRealM(bbox);
  const dispW = larguraMm * (1 - margemFrac);
  const dispH = alturaMm * (1 - margemFrac);
  // E mínimo pra caber em cada eixo: papel_mm = real_m·1000/E ≤ disp  →  E ≥ real_m·1000/disp.
  const eMinW = dispW > 0 ? (larguraM * 1000) / dispW : 0;
  const eMinH = dispH > 0 ? (alturaM * 1000) / dispH : 0;
  const eMin = Math.max(eMinW, eMinH);
  for (const e of ESCALAS_PADRAO) {
    if (e >= eMin) return e;
  }
  return ESCALAS_PADRAO[ESCALAS_PADRAO.length - 1];
}

// --------------------------------------------------------------------------
// Projeção UTM → folha (mm)
// --------------------------------------------------------------------------

/** Um ponto na folha, em mm, convenção matemática (x→direita, y→cima) a partir do canto da caixa. */
export interface PontoMm {
  xMm: number;
  yMm: number;
}

/** Projeta um ponto UTM na folha (mm), relativo ao canto mínimo da caixa, na escala dada. */
export function projetar(
  utm: { easting: number; northing: number },
  bbox: Bbox,
  escala: number,
): PontoMm {
  return {
    xMm: ((utm.easting - bbox.minE) * 1000) / escala,
    yMm: ((utm.northing - bbox.minN) * 1000) / escala,
  };
}

/** Atalho: projeta uma coordenada WGS84 na folha (mm). */
export function projetarCoord(coord: LatLng, bbox: Bbox, escala: number): PontoMm {
  return projetar(paraUtm(coord), bbox, escala);
}

/** Dimensão do desenho no papel (mm) para uma caixa numa escala. */
export function dimensaoDesenhoMm(bbox: Bbox, escala: number): DimFolha {
  const { larguraM, alturaM } = tamanhoRealM(bbox);
  return {
    larguraMm: (larguraM * 1000) / escala,
    alturaMm: (alturaM * 1000) / escala,
  };
}

/**
 * Comprimento "redondo" bom pra barra de escala, dado o comprimento máximo
 * disponível no papel (mm) e a escala. Escolhe 1·10ⁿ, 2·10ⁿ ou 5·10ⁿ metros —
 * o maior que ainda cabe em `maxMm`.
 */
export function passoEscalaM(maxMm: number, escala: number): number {
  const maxReal = (maxMm * escala) / 1000; // metros que cabem em maxMm
  if (maxReal <= 0) return 0;
  const pot = Math.pow(10, Math.floor(Math.log10(maxReal)));
  for (const m of [5, 2, 1]) {
    if (m * pot <= maxReal) return m * pot;
  }
  return pot;
}

// --------------------------------------------------------------------------
// Layout da folha (compartilhado entre o SVG na tela e o DXF)
// --------------------------------------------------------------------------

/** Constantes de composição da folha (mm). */
export const MARGEM = 8; // borda do papel até a moldura
export const PAINEL_W = 76; // coluna direita (Norte, escala, simbologia, materiais)
export const CARIMBO_H = 36; // faixa do carimbo/aprovação (base)
export const PAD = 4; // respiro interno da área de desenho

export interface Regiao {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LayoutFolha {
  /** Folha (mm). */
  W: number;
  H: number;
  /** Moldura interna. */
  moldura: Regiao;
  /** Área de desenho (rede em escala). */
  desenho: Regiao;
  /** Painel direito (Norte/escala/simbologia/materiais). */
  painel: Regiao;
  /** Faixa do carimbo/aprovação (base). */
  carimbo: Regiao;
}

/** Composição da folha (mesma para tela e DXF). */
export function layoutFolha(folha: FolhaId, orientacao: Orientacao): LayoutFolha {
  const { larguraMm: W, alturaMm: H } = dimFolha(folha, orientacao);
  const cx0 = MARGEM;
  const cy0 = MARGEM;
  const cx1 = W - MARGEM;
  const cy1 = H - MARGEM;
  return {
    W,
    H,
    moldura: { x: cx0, y: cy0, w: cx1 - cx0, h: cy1 - cy0 },
    desenho: {
      x: cx0 + PAD,
      y: cy0 + PAD,
      w: cx1 - PAINEL_W - cx0 - 2 * PAD,
      h: cy1 - CARIMBO_H - cy0 - 2 * PAD,
    },
    painel: { x: cx1 - PAINEL_W, y: cy0, w: PAINEL_W, h: cy1 - CARIMBO_H - cy0 },
    carimbo: { x: cx0, y: cy1 - CARIMBO_H, w: cx1 - cx0, h: CARIMBO_H },
  };
}

/**
 * Projeção pronta pra desenhar: converte WGS84 em coordenada de PÁGINA (mm),
 * convenção de tela (x pra direita, **y pra baixo** a partir do topo), com o
 * conteúdo centralizado na área de desenho. O DXF (y pra cima) inverte com
 * `H - y`. `cabe=false` quando a rede estoura a área na escala dada.
 */
export interface Projecao {
  padX: number;
  padY: number;
  cabe: boolean;
  toXY: (coord: LatLng) => [number, number];
}

export function projecaoNaFolha(
  bbox: Bbox | null,
  escala: number,
  desenho: Regiao,
): Projecao {
  const dim = bbox ? dimensaoDesenhoMm(bbox, escala) : { larguraMm: 0, alturaMm: 0 };
  const padX = Math.max(0, (desenho.w - dim.larguraMm) / 2);
  const padY = Math.max(0, (desenho.h - dim.alturaMm) / 2);
  const cabe = dim.larguraMm <= desenho.w + 0.5 && dim.alturaMm <= desenho.h + 0.5;
  const toXY = (coord: LatLng): [number, number] => {
    if (!bbox) return [desenho.x, desenho.y];
    const pm = projetarCoord(coord, bbox, escala);
    return [desenho.x + padX + pm.xMm, desenho.y + desenho.h - padY - pm.yMm];
  };
  return { padX, padY, cabe, toXY };
}

// --------------------------------------------------------------------------
// Divisão automática em múltiplas pranchas
// --------------------------------------------------------------------------

/**
 * Uma célula da grade de pranchas múltiplas.
 * `linha` e `coluna` são 0-based; `bbox` é a região UTM desta célula
 * com uma sobreposição de `sobreposicaoM` metros em cada borda compartilhada
 * (para que elementos na fronteira apareçam nas duas folhas adjacentes).
 */
export interface CelulaPrancha {
  linha: number;
  coluna: number;
  nLinhas: number;
  nColunas: number;
  bbox: Bbox;
}

/**
 * Divide a caixa envolvente do projeto numa grade de células que cabem
 * na área de desenho da folha, na escala especificada.
 *
 * Retorna `null` quando o projeto já cabe numa única folha.
 * Retorna array de CelulaPrancha (nLinhas × nColunas) caso contrário.
 *
 * @param sobreposicaoM  metros de margem extra em cada borda compartilhada
 *                       (padrão 10 m — evita cortar símbolos na fronteira).
 */
export function dividirEmPranchas(
  bbox: Bbox,
  desenho: Regiao,
  escala: number,
  sobreposicaoM = 10,
): CelulaPrancha[] | null {
  const dim = dimensaoDesenhoMm(bbox, escala);
  // Verifica se cabe numa folha (com 0,5 mm de tolerância)
  if (dim.larguraMm <= desenho.w + 0.5 && dim.alturaMm <= desenho.h + 0.5) return null;

  // Dimensão real (metros) que cabe por célula — descontamos a sobreposição
  const dispW = desenho.w; // mm disponíveis por coluna
  const dispH = desenho.h; // mm disponíveis por linha
  const celulaM_E = (dispW / 1000) * escala; // metros em Leste por célula
  const celulaM_N = (dispH / 1000) * escala; // metros em Norte por célula

  const larguraTotal = bbox.maxE - bbox.minE; // metros totais E-O
  const alturaTotal  = bbox.maxN - bbox.minN; // metros totais N-S

  const nColunas = Math.ceil(larguraTotal / celulaM_E);
  const nLinhas  = Math.ceil(alturaTotal  / celulaM_N);

  const celulas: CelulaPrancha[] = [];
  for (let lin = 0; lin < nLinhas; lin++) {
    for (let col = 0; col < nColunas; col++) {
      const minE = bbox.minE + col * celulaM_E - (col > 0 ? sobreposicaoM : 0);
      const maxE = bbox.minE + (col + 1) * celulaM_E + (col < nColunas - 1 ? sobreposicaoM : 0);
      const minN = bbox.minN + lin * celulaM_N - (lin > 0 ? sobreposicaoM : 0);
      const maxN = bbox.minN + (lin + 1) * celulaM_N + (lin < nLinhas - 1 ? sobreposicaoM : 0);
      celulas.push({
        linha: lin,
        coluna: col,
        nLinhas,
        nColunas,
        bbox: {
          minE: Math.max(minE, bbox.minE - sobreposicaoM),
          maxE: Math.min(maxE, bbox.maxE + sobreposicaoM),
          minN: Math.max(minN, bbox.minN - sobreposicaoM),
          maxN: Math.min(maxN, bbox.maxN + sobreposicaoM),
        },
      });
    }
  }
  return celulas;
}
