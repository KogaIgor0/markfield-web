import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { LatLng, MarcaCerca, Ponto, Projeto, TipoPonto } from "../domain/model";
import { ehTipoExistente, ehTipoNumerado, ehTipoTrafo } from "../domain/model";
import type { DadosPrancha } from "../domain/model";
import { Carimbo, CaixaLogo, DadosPranchaModal, LOGO_TOTAL } from "./CarimboPrancha";
import { PlantaSituacao, PLANTA_H } from "./PlantaSituacao";
import { FolhaCalculo, layoutCalculo, paginarCalculo } from "./FolhaCalculo";
import { geometriaPlanta, pontoReferencia, situacaoAtiva } from "../domain/situacao";
import { quebrarObservacao } from "../domain/observacao";
import { posicaoTextoPonto } from "../domain/posicaoTexto";
import { trechoEhExistente } from "../domain/trechos";
import { angulosDaRede } from "../domain/angulos";
import type { PatchPonto, PatchTrecho } from "../domain/edicao";
import type { RedeEsforcos } from "../domain/esforco";
import type { ResumoMateriais } from "../domain/materiais";
import { ESRI_MAXZOOM } from "../config";
import {
  bboxDeCoords,
  bboxProjeto,
  dividirEmPranchas,
  ESCALAS_PADRAO,
  layoutFolha,
  passoEscalaM,
  projecaoNaFolha,
  trafoProximoDaArea,
  type CelulaPrancha,
  type FolhaId,
  type Orientacao,
} from "../domain/prancha";
import type { AreaBdgd } from "../domain/model";
import { svgParaDxf } from "../io/svgParaDxf";
import { ESTILOS_LINHA_PRANCHA, infoEstiloLinha, marcasXAoLongo, posicaoTextoLinha, rotuloCerca } from "../domain/linhas";
import { buscarDossel } from "../map/dossel";
import { buscarOverture, type FeicoesOverture, type Par, type PoligonoOv } from "../map/overtureTiles";
import { L_TRACO, SIMBOLOS, simboloDoTipo, type NomeSimbolo } from "../domain/simbologia";

const L_TRACO_MM = L_TRACO; // unidades do símbolo
import { acharPoste } from "../domain/postes-catalogo";
import { baixar } from "../io/exportar";
import { distanciaM } from "../domain/vaos";
import { espacadoresDoVao } from "../domain/materiais";
import { rotuloCondutor, ehCaboNu } from "../domain/cabos";
import { textoOblongoTrafo, quebrarLinhasOblongo, textoEquipamentosPoste, qtdAutoEquip } from "../domain/trafo-catalogo";

/**
 * Prancha (B6) — a folha de projeto em ESCALA (SVG em mm), com moldura, Norte,
 * escala gráfica, carimbo, simbologia e quadro de materiais. É a "saída" desenho
 * do projeto; imprime em PDF pelo navegador no tamanho da folha.
 *
 * v1: o **carimbo e a simbologia são provisórios** (marcados na folha) — o
 * formato exato vem da DIS-NOR-012 (Anexo I / VIII) quando o Igor mandar. O
 * motor de desenho (escala/projeção, `domain/prancha.ts`) já é o definitivo.
 */

interface Props {
  projeto: Projeto;
  esforcos: RedeEsforcos | null;
  rotulosEstrutura: Map<string, string>;
  materiais: ResumoMateriais | null;
  onFechar: () => void;
  /** Persiste edições de ponto (ex.: posição do balão) para sobreviver à navegação. */
  onEditarPonto?: (id: string, patch: PatchPonto) => void;
  /** Persiste o deslocamento do rótulo de um vão (arrastado na prancha). */
  onEditarTrecho?: (id: string, patch: PatchTrecho) => void;
  /** Persiste a posição de um seccionamento/aterramento da cerca (arrastado na prancha). */
  onEditarMarcaCerca?: (linhaId: string, marcaId: string, patch: Partial<Pick<MarcaCerca, "pos" | "sim">>) => void;
  /** Grava os dados do carimbo (cliente, obra, responsável, concessionária, logotipo). */
  onEditarDados?: (dados: DadosPrancha) => void;
  /** Fecha a prancha e deixa o usuário clicar no mapa para escolher o ponto de referência (marco). */
  onEscolherReferencia?: () => void;
  /** Área BDGD do projeto (rede existente) para desenhar na prancha. */
  areaBdgd?: AreaBdgd;
}

type EscalaModo = "auto" | number;

/** Pixels CSS por milímetro (padrão CSS: 96 px/inch, 1 inch = 25,4 mm). */
const MM_TO_PX = 96 / 25.4;

export function PranchaView({ projeto, esforcos, rotulosEstrutura, materiais, onFechar, onEditarPonto, onEditarTrecho, onEditarMarcaCerca, onEditarDados, onEscolherReferencia, areaBdgd }: Props) {
  const [dadosAberto, setDadosAberto] = useState(false);
  /** null = folha da planta; número = página da memória de cálculo (0-based). */
  const [pagCalc, setPagCalc] = useState<number | null>(null);
  // Arrasto da EXTREMIDADE da linha dos equipamentos (chave/para-raios/aterramento).
  type ChaveArr = "ch" | "pr" | "at" | "bal" | "esf" | "num" | "vao";
  const [arrasto, setArrasto] = useState<{ id: string; key: ChaveArr; dx: number; dy: number } | null>(null);
  /** Depois de arrastar, o navegador ainda dispara um "click" — ignora-o (não deve girar o balão). */
  const ignorarClique = useRef(false);
  const iniciarArrasto = (
    ev: React.PointerEvent,
    pid: string,
    key: ChaveArr,
    ox: number,
    oy: number,
    atual: Ponto["posEquip"],
    ini?: { dx: number; dy: number },
  ) => {
    ev.stopPropagation();
    ev.preventDefault();
    const svg = (ev.currentTarget as SVGElement).ownerSVGElement;
    if (!svg) return;
    const paraPapel = (cx: number, cy: number): [number, number] | null => {
      const m = svg.getScreenCTM();
      if (!m) return null;
      const pt = svg.createSVGPoint();
      pt.x = cx; pt.y = cy;
      const r = pt.matrixTransform(m.inverse());
      return [r.x, r.y];
    };
    let moveu = false;
    // Equipamento: a ponta da linha vai para o ponteiro. Balão: o centro acompanha o MOVIMENTO do ponteiro.
    const p0 = paraPapel(ev.clientX, ev.clientY);
    const alvo = (r: [number, number]): { dx: number; dy: number } =>
      (key === "bal" || key === "esf" || key === "num" || key === "vao") && ini && p0
        ? { dx: ini.dx + (r[0] - p0[0]), dy: ini.dy + (r[1] - p0[1]) }
        : { dx: r[0] - ox, dy: r[1] - oy };
    const mover = (e: PointerEvent) => {
      const r = paraPapel(e.clientX, e.clientY);
      if (!r) return;
      if (!moveu && p0 && Math.hypot(r[0] - p0[0], r[1] - p0[1]) < 0.8) return; // tolerância de clique
      moveu = true;
      setArrasto({ id: pid, key, ...alvo(r) });
    };
    const soltar = (e: PointerEvent) => {
      window.removeEventListener("pointermove", mover);
      const r = paraPapel(e.clientX, e.clientY);
      if (moveu && r) {
        const t = alvo(r);
        if (key === "bal") onEditarPonto?.(pid, { balaoOffset: t });
        else if (key === "esf") onEditarPonto?.(pid, { esforcoOffset: t });
        else if (key === "num") onEditarPonto?.(pid, { numeroOffset: t });
        else if (key === "vao") onEditarTrecho?.(pid, { rotuloOffset: t });
        else onEditarPonto?.(pid, { posEquip: { ...(atual ?? {}), [key]: t } });
        ignorarClique.current = true;
        setTimeout(() => { ignorarClique.current = false; }, 0);
      }
      setArrasto(null);
    };
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar, { once: true });
  };
  // Arrasto de seccionamento/aterramento da cerca: aterramento = ponta do símbolo (mm absolutos);
  // seccionamento = desliza pela linha (posição e ângulo ao vivo).
  const [arrastoMarca, setArrastoMarca] = useState<{ id: string; x: number; y: number; ang?: number } | null>(null);
  const arrastarMarca = (
    ev: React.PointerEvent,
    linha: { id: string; pts: [number, number][] },
    m: { id: string; tipo: "seccionamento" | "aterramento"; x: number; y: number },
  ) => {
    ev.stopPropagation();
    ev.preventDefault();
    const svg = (ev.currentTarget as SVGElement).ownerSVGElement;
    if (!svg) return;
    const paraPapel = (cx: number, cy: number): [number, number] | null => {
      const mt = svg.getScreenCTM();
      if (!mt) return null;
      const pt = svg.createSVGPoint();
      pt.x = cx; pt.y = cy;
      const r = pt.matrixTransform(mt.inverse());
      return [r.x, r.y];
    };
    const p0 = paraPapel(ev.clientX, ev.clientY);
    let moveu = false;
    // Seccionamento: ponto da linha mais próximo do ponteiro (segmento + fração).
    const naLinha = (r: [number, number]) => {
      let melhor = { d: Infinity, i: 0, t: 0, x: m.x, y: m.y, ang: 0 };
      for (let i = 0; i + 1 < linha.pts.length; i++) {
        const [ax, ay] = linha.pts[i], [bx, by] = linha.pts[i + 1];
        const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
        const t = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((r[0] - ax) * dx + (r[1] - ay) * dy) / l2));
        const x = ax + t * dx, y = ay + t * dy, d = Math.hypot(x - r[0], y - r[1]);
        if (d < melhor.d) melhor = { d, i, t, x, y, ang: (Math.atan2(dy, dx) * 180) / Math.PI };
      }
      return melhor;
    };
    const mover = (e: PointerEvent) => {
      const r = paraPapel(e.clientX, e.clientY);
      if (!r) return;
      if (!moveu && p0 && Math.hypot(r[0] - p0[0], r[1] - p0[1]) < 0.8) return;
      moveu = true;
      if (m.tipo === "aterramento") setArrastoMarca({ id: m.id, x: r[0], y: r[1] });
      else { const q = naLinha(r); setArrastoMarca({ id: m.id, x: q.x, y: q.y, ang: q.ang }); }
    };
    const soltar = (e: PointerEvent) => {
      window.removeEventListener("pointermove", mover);
      const r = paraPapel(e.clientX, e.clientY);
      if (moveu && r) {
        if (m.tipo === "aterramento") {
          onEditarMarcaCerca?.(linha.id, m.id, { sim: { dx: r[0] - m.x, dy: r[1] - m.y } });
        } else {
          const q = naLinha(r);
          const cam = projeto.linhasLivres.find((l) => l.id === linha.id)?.caminho;
          if (cam && cam[q.i] && cam[q.i + 1]) {
            const a = cam[q.i], b = cam[q.i + 1];
            onEditarMarcaCerca?.(linha.id, m.id, { pos: { lat: a.lat + (b.lat - a.lat) * q.t, lng: a.lng + (b.lng - a.lng) * q.t } });
          }
        }
        ignorarClique.current = true;
        setTimeout(() => { ignorarClique.current = false; }, 0);
      }
      setArrastoMarca(null);
    };
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar, { once: true });
  };
  const [folha, setFolha] = useState<FolhaId>("A3");
  const [orientacao, setOrientacao] = useState<Orientacao>("paisagem");
  const [escalaModo, setEscalaModo] = useState<EscalaModo>("auto");
  const [mostrarNumeros, setMostrarNumeros] = useState(true);
  const [mostrarEstrutura, setMostrarEstrutura] = useState(true);
  const [mostrarEsforco, setMostrarEsforco] = useState(true);
  const [mostrarTrechos, setMostrarTrechos] = useState(true);
  const [mostrarLinhas, setMostrarLinhas] = useState(true);
  const [mostrarSatelite, setMostrarSatelite] = useState(false);
  const [mostrarOverture, setMostrarOverture] = useState(false);
  const [feicoesOv, setFeicoesOv] = useState<FeicoesOverture | null>(null);
  const [carregandoOv, setCarregandoOv] = useState(false);
  // Árvores/capões (dossel 1 m, Meta/WRI) — camada MF_ARVORES
  const [mostrarArvores, setMostrarArvores] = useState(false);
  const [limiarArvore, setLimiarArvore] = useState(3);
  const [arvoresDoss, setArvoresDoss] = useState<{ arvores: PoligonoOv[]; diag: string[]; ok: boolean } | null>(null);
  const [carregandoArv, setCarregandoArv] = useState(false);
  /** Índice da célula atual na grade de pranchas múltiplas (null = folha única). */
  const [celulaIdx, setCelulaIdx] = useState<number | null>(null);

  // ── Zoom / pan interativo ────────────────────────────────────────────────
  // Transform aplicado: scale(zoom) translate(panX, panY)  com transform-origin: 50% 50%
  // prancha-papel usa display:grid place-items:center → centro do elemento fica no
  // centro do viewport mesmo quando o SVG é mais largo que o viewport (ex.: A3 1587px).
  // Pan em coordenadas de elemento (pré-escala); zoom relativo ao centro do viewport.
  const [zoomPrancha, setZoomPrancha] = useState(1.0);
  const [panPrancha, setPanPrancha] = useState({ x: 0, y: 0 });
  const viewportRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(1.0);
  const panRef  = useRef({ x: 0, y: 0 });
  zoomRef.current = zoomPrancha;
  panRef.current  = panPrancha;
  const dragRef = useRef<{ mouseX: number; mouseY: number; panX: number; panY: number } | null>(null);

  // Wheel não-passivo para permitir preventDefault (evita scroll da página)
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const handler = (e: WheelEvent) => {
      e.preventDefault();
      const rect = vp.getBoundingClientRect();
      // cursor relativo ao CENTRO do viewport (onde transform-origin:50% 50% fica)
      const cx = e.clientX - rect.left - rect.width  / 2;
      const cy = e.clientY - rect.top  - rect.height / 2;
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      const prevZoom = zoomRef.current;
      const newZoom  = Math.max(0.05, Math.min(20, prevZoom * factor));
      // Mantém o ponto sob o cursor fixo:
      //   screen_pos = center + zoom*(lx - svgCx + panX)
      //   pan_new = pan_old + cursor_rel * (1/newZoom - 1/prevZoom)
      const dInv = 1 / newZoom - 1 / prevZoom;
      setZoomPrancha(newZoom);
      setPanPrancha({ x: panRef.current.x + cx * dInv, y: panRef.current.y + cy * dInv });
    };
    vp.addEventListener("wheel", handler, { passive: false });
    return () => vp.removeEventListener("wheel", handler);
  }, []); // zoomRef/panRef garantem valores atuais sem re-registrar

  const handleMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dragRef.current = { mouseX: e.clientX, mouseY: e.clientY, panX: panRef.current.x, panY: panRef.current.y };
  }, []);

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.mouseX;
    const dy = e.clientY - dragRef.current.mouseY;
    // pan em coordenadas de elemento (pré-escala) → divide por zoom
    setPanPrancha({ x: dragRef.current.panX + dx / zoomRef.current, y: dragRef.current.panY + dy / zoomRef.current });
  }, []);

  const handleMouseUp = useCallback(() => { dragRef.current = null; }, []);
  // ── fim zoom / pan ───────────────────────────────────────────────────────

  // posição do balão: lida de p.balaoPos (persiste no modelo)

  // Layout da folha (mm) — o mesmo do DXF (domain/prancha.ts).
  const layout = useMemo(() => layoutFolha(folha, orientacao), [folha, orientacao]);
  const { W, H, moldura, desenho, painel, carimbo } = layout;
  const layoutCalc = useMemo(() => layoutCalculo(), []);
  const paginasCalc = useMemo(() => paginarCalculo(projeto, esforcos, layoutCalc.desenho), [projeto, esforcos, layoutCalc]);
  const temCalculo = Boolean(esforcos) && paginasCalc.some((pg) => pg.linhas.length > 0 || pg.diagramas.length > 0);
  // Tamanho do papel mostrado agora: a folha de cálculo é sempre A4; a planta usa a folha escolhida.
  const emCalculo = pagCalc !== null && temCalculo;
  const VW = emCalculo ? layoutCalc.layout.W : W;
  const VH = emCalculo ? layoutCalc.layout.H : H;

  // ── Zoom automático de encaixe ────────────────────────────────────────────
  // calcFitZoom retorna zoom que encaixa a folha no viewport com 8% de margem.
  // Com display:grid place-items:center a centralização é CSS pura — só precisamos do zoom.
  const calcFitZoom = useCallback((): number => {
    const vp = viewportRef.current;
    if (!vp || vp.clientWidth === 0 || vp.clientHeight === 0) return 1;
    const margin = 0.92;
    return Math.min(
      (vp.clientWidth  * margin) / (VW * MM_TO_PX),
      (vp.clientHeight * margin) / (VH * MM_TO_PX),
      4,
    );
  }, [VW, VH]);

  // Encaixar ao abrir e ao trocar folha/orientação.
  // useLayoutEffect + useEffect: cobre timing de createPortal onde o ref
  // pode não ter dimensões ainda no layout phase.
  useLayoutEffect(() => {
    setZoomPrancha(calcFitZoom());
    setPanPrancha({ x: 0, y: 0 });
  }, [calcFitZoom]);
  useEffect(() => {
    setZoomPrancha(calcFitZoom());
    setPanPrancha({ x: 0, y: 0 });
  }, [calcFitZoom]);
  // ── fim zoom automático ───────────────────────────────────────────────────

  // Bbox da prancha: prioridade para a área explicitamente desenhada pelo usuário
  // (areaBdgd.bbox = retângulo que o usuário arrastou no mapa). Sem ela, recalcula
  // a partir dos postes propostos (comportamento anterior).
  const bboxTotal = useMemo(() => {
    if (areaBdgd?.bbox) {
      const { norte, sul, leste, oeste } = areaBdgd.bbox;
      return bboxDeCoords([
        { lat: norte, lng: oeste },
        { lat: norte, lng: leste },
        { lat: sul,   lng: oeste },
        { lat: sul,   lng: leste },
      ]);
    }
    return bboxProjeto(projeto);
  }, [areaBdgd, projeto]);

  const escalaAuto = 1000; // 1:1000 padrão DIS-NOR para redes de distribuição
  const escala = escalaModo === "auto" ? escalaAuto : escalaModo;

  // Divisão automática em pranchas (null = cabe numa folha só).
  const celulas = useMemo<CelulaPrancha[] | null>(
    () => bboxTotal ? dividirEmPranchas(bboxTotal, desenho, escala) : null,
    [bboxTotal, desenho, escala],
  );

  // Célula ativa — reset quando a grade muda (folha/escala/projeto alterados).
  const celulaAtiva = celulas ? (celulas[celulaIdx ?? 0] ?? celulas[0]) : null;

  // Bbox usado para projeção: célula ativa ou o projeto inteiro.
  const bbox = celulaAtiva ? celulaAtiva.bbox : bboxTotal;

  // Projeção compartilhada (conteúdo centralizado na área de desenho).
  const proj = useMemo(() => projecaoNaFolha(bbox, escala, desenho), [bbox, escala, desenho]);
  const toSvg = proj.toXY;
  const cabe = proj.cabe;

  const porId = useMemo(() => new Map(projeto.pontos.map((p) => [p.id, p])), [projeto]);
  const angulosRede = useMemo(() => angulosDaRede(projeto), [projeto]);

  // Planta de situação + QR (ponto de referência escolhido em "Dados da prancha").
  const refSit = useMemo(() => (situacaoAtiva(projeto) ? pontoReferencia(projeto) : undefined), [projeto]);
  const geoSit = useMemo(() => (refSit ? geometriaPlanta(projeto, refSit) : null), [projeto, refSit]);

  // Helper: gera grid de tiles raster para uma fonte qualquer no zoom correto.
  const buildTiles = useCallback((
    urlFn: (z: number, ty: number, tx: number) => string,
    prefixKey: string,
    zTarget: number,
  ) => {
    if (!bbox || (projeto.pontos.length === 0 && !areaBdgd?.bbox)) return null;
    const n = (z: number) => Math.pow(2, z);
    const lng2tx = (lng: number, z: number) => Math.floor((lng + 180) / 360 * n(z));
    const lat2ty = (lat: number, z: number) =>
      Math.floor((1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * n(z));
    const tx2lng = (x: number, z: number) => x / n(z) * 360 - 180;
    const ty2lat = (y: number, z: number) => {
      const ang = Math.PI - 2 * Math.PI * y / n(z);
      return 180 / Math.PI * Math.atan(0.5 * (Math.exp(ang) - Math.exp(-ang)));
    };
    // Extent para os tiles: usa areaBdgd.bbox quando disponível (cobre toda a
    // área escolhida pelo usuário); caso contrário usa os postes propostos.
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    if (areaBdgd?.bbox) {
      minLat = areaBdgd.bbox.sul;
      maxLat = areaBdgd.bbox.norte;
      minLng = areaBdgd.bbox.oeste;
      maxLng = areaBdgd.bbox.leste;
    } else {
      for (const p of projeto.pontos) {
        if (p.wgs84.lat < minLat) minLat = p.wgs84.lat;
        if (p.wgs84.lat > maxLat) maxLat = p.wgs84.lat;
        if (p.wgs84.lng < minLng) minLng = p.wgs84.lng;
        if (p.wgs84.lng > maxLng) maxLng = p.wgs84.lng;
      }
    }
    const tileDeg = 360 / n(zTarget);
    minLng -= tileDeg; maxLng += tileDeg;
    minLat -= tileDeg * 0.5; maxLat += tileDeg * 0.5;
    const txMin = lng2tx(minLng, zTarget);
    const txMax = lng2tx(maxLng, zTarget);
    const tyMin = lat2ty(maxLat, zTarget);
    const tyMax = lat2ty(minLat, zTarget);
    if ((txMax - txMin + 1) * (tyMax - tyMin + 1) > 200) return null;
    // Pré-calcula a posição x de cada coluna e y de cada linha com uma única
    // lat/lng de referência. Isso garante que tiles adjacentes compartilhem
    // EXATAMENTE a mesma coordenada de borda — sem fresta nem sobreposição.
    const refLat = (minLat + maxLat) / 2;
    const refLng = (minLng + maxLng) / 2;
    const colX: number[] = [];
    for (let col = txMin; col <= txMax + 1; col++) {
      colX.push(proj.toXY({ lat: refLat, lng: tx2lng(col, zTarget) })[0]);
    }
    const rowY: number[] = [];
    for (let row = tyMin; row <= tyMax + 1; row++) {
      rowY.push(proj.toXY({ lat: ty2lat(row, zTarget), lng: refLng })[1]);
    }
    const tiles: { key: string; url: string; x: number; y: number; w: number; h: number }[] = [];
    for (let tx = txMin; tx <= txMax; tx++) {
      for (let ty = tyMin; ty <= tyMax; ty++) {
        const xi = tx - txMin;
        const yi = ty - tyMin;
        // +0.5 mm de sobreposição: o tile seguinte cobre esta franja,
        // eliminando o artefato de 1 px que o renderer cria entre imagens SVG.
        tiles.push({
          key: `${prefixKey}-${zTarget}-${tx}-${ty}`,
          url: urlFn(zTarget, ty, tx),
          x: colX[xi],
          y: rowY[yi],
          w: colX[xi + 1] - colX[xi] + 0.5,
          h: rowY[yi + 1] - rowY[yi] + 0.5,
        });
      }
    }
    return tiles;
  }, [bbox, proj, projeto.pontos]);

  // Zoom do satélite: igual ao editor (ESRI_MAXZOOM), reduzindo para áreas grandes
  const zSat = useMemo(() => {
    const zMax = ESRI_MAXZOOM;
    if (escala > 10000) return Math.min(zMax, 13);
    if (escala > 5000)  return Math.min(zMax, 14);
    if (escala > 2000)  return Math.min(zMax, 15);
    return zMax; // 1:1000 e 1:2000 → zoom máximo disponível (16 ou 17)
  }, [escala]);

  const satTiles = useMemo(
    () => mostrarSatelite
      ? buildTiles((z, ty, tx) =>
          `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`,
          "sat", zSat)
      : null,
    [mostrarSatelite, buildTiles, zSat],
  );

  // Overture (vetor): busca os tiles da área do projeto quando o usuário liga a camada.
  const areaOv = useMemo(() => {
    let sul = Infinity, norte = -Infinity, oeste = Infinity, leste = -Infinity;
    if (areaBdgd?.bbox) {
      sul = areaBdgd.bbox.sul; norte = areaBdgd.bbox.norte; oeste = areaBdgd.bbox.oeste; leste = areaBdgd.bbox.leste;
    }
    for (const p of projeto.pontos) {
      sul = Math.min(sul, p.wgs84.lat); norte = Math.max(norte, p.wgs84.lat);
      oeste = Math.min(oeste, p.wgs84.lng); leste = Math.max(leste, p.wgs84.lng);
    }
    if (!Number.isFinite(sul)) return null;
    const m = 0.002; // ~200 m de folga
    return { sul: sul - m, norte: norte + m, oeste: oeste - m, leste: leste + m };
  }, [areaBdgd, projeto.pontos]);

  useEffect(() => {
    if (!mostrarOverture || !areaOv) return;
    let vivo = true;
    setCarregandoOv(true);
    buscarOverture(areaOv)
      .then((f) => { if (vivo) setFeicoesOv(f); })
      .catch(() => { if (vivo) setFeicoesOv({ construcoes: [], agua: [], aguaLinhas: [], vegetacao: [], brejo: [], falhas: 1 }); })
      .finally(() => { if (vivo) setCarregandoOv(false); });
    return () => { vivo = false; };
  }, [mostrarOverture, areaOv]);

  useEffect(() => {
    if (!mostrarArvores || !areaOv) return;
    let vivo = true;
    setCarregandoArv(true);
    buscarDossel(areaOv, limiarArvore)
      .then((r) => { if (vivo) setArvoresDoss(r); })
      .catch((e) => { if (vivo) setArvoresDoss({ arvores: [], ok: false, diag: [`erro: ${(e as Error).message.slice(0, 80)}`] }); })
      .finally(() => { if (vivo) setCarregandoArv(false); });
    return () => { vivo = false; };
  }, [mostrarArvores, areaOv, limiarArvore]);

  // Feições Overture projetadas na folha (mm) como caminhos SVG.
  const pathsOv = useMemo(() => {
    if (!(mostrarOverture && feicoesOv) && !(mostrarArvores && arvoresDoss)) return null;
    const xy = (c: Par) => {
      const [x, y] = toSvg({ lat: c[1], lng: c[0] });
      return `${x.toFixed(2)} ${y.toFixed(2)}`;
    };
    const margem = 20;
    const dentro = (anel: Par[]) => {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const c of anel) {
        const [x, y] = toSvg({ lat: c[1], lng: c[0] });
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      return x1 >= desenho.x - margem && x0 <= desenho.x + desenho.w + margem
        && y1 >= desenho.y - margem && y0 <= desenho.y + desenho.h + margem;
    };
    const polis = (lista: PoligonoOv[]) =>
      lista.filter((pl) => pl[0] && dentro(pl[0]))
        .map((pl) => pl.map((anel) => `M${anel.map(xy).join(" L")} Z`).join(" "))
        .join(" ");
    const ov = mostrarOverture ? feicoesOv : null;
    return {
      construcoes: ov ? polis(ov.construcoes) : "",
      agua: ov ? polis(ov.agua) : "",
      aguaLinhas: ov ? ov.aguaLinhas.filter((l) => dentro(l)).map((l) => `M${l.map(xy).join(" L")}`).join(" ") : "",
      vegetacao: ov ? polis(ov.vegetacao) : "",
      brejo: ov ? polis(ov.brejo) : "",
      arvores: mostrarArvores && arvoresDoss ? polis(arvoresDoss.arvores) : "",
    };
  }, [mostrarOverture, feicoesOv, mostrarArvores, arvoresDoss, toSvg, desenho]);

  // Linhas livres (cerca, caminho, córrego…) em mm de papel — só as que tocam a área de desenho.
  const linhasMm = useMemo(() => {
    if (!mostrarLinhas) return [];
    const m = 15;
    const saida: { id: string; estilo: (typeof ESTILOS_LINHA_PRANCHA)[number]; pts: [number, number][]; rotulo: string; marcas: { id: string; tipo: "seccionamento" | "aterramento"; x: number; y: number; ang: number; sim?: { dx: number; dy: number } }[] }[] = [];
    for (const l of projeto.linhasLivres) {
      const est = l.estilo ?? "continua";
      if (!ESTILOS_LINHA_PRANCHA.includes(est)) continue;
      const pts = l.caminho.map((c) => toSvg(c) as [number, number]);
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      if (Math.max(...xs) < desenho.x - m || Math.min(...xs) > desenho.x + desenho.w + m) continue;
      if (Math.max(...ys) < desenho.y - m || Math.min(...ys) > desenho.y + desenho.h + m) continue;
      // Marcas (seccionamento/aterramento): posição em mm + ângulo do trecho mais próximo.
      const marcas = est !== "cerca" ? [] : (l.marcas ?? []).map((mc) => {
        const [mx, my] = toSvg(mc.pos) as [number, number];
        let melhor = { d: Infinity, ang: 0 };
        for (let i = 0; i + 1 < pts.length; i++) {
          const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
          const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
          const t = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((mx - ax) * dx + (my - ay) * dy) / l2));
          const d = Math.hypot(ax + t * dx - mx, ay + t * dy - my);
          if (d < melhor.d) melhor = { d, ang: (Math.atan2(dy, dx) * 180) / Math.PI };
        }
        return { id: mc.id, tipo: mc.tipo, x: mx, y: my, ang: melhor.ang, sim: mc.sim };
      });
      saida.push({ id: l.id, estilo: est, pts, rotulo: est === "cerca" ? rotuloCerca(l.cerca) : "", marcas });
    }
    return saida;
  }, [mostrarLinhas, projeto.linhasLivres, toSvg, desenho]);
  const estilosLinhaUsados = useMemo(
    () => ESTILOS_LINHA_PRANCHA.filter((e) => linhasMm.some((l) => l.estilo === e)),
    [linhasMm],
  );

  // O DXF é gerado a partir do PRÓPRIO SVG exibido (cópia fiel da prancha na tela / PDF).
  const baixarDxf = () => {
    const svgEl = document.querySelector("svg.prancha-svg");
    if (!svgEl) return;
    const dxf = svgParaDxf(svgEl);
    const base = (projeto.meta.nome || "projeto").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9_-]+/g, "_");
    const folhaN = pagCalc !== null ? `-calculo${pagCalc + 1}` : celulas && celulas.length > 1 ? `-folha${(celulaIdx ?? 0) + 1}` : "";
    baixar(new Blob([dxf], { type: "application/dxf" }), `${base}-prancha${folhaN}.dxf`);
  };

  // @page com o tamanho da folha, pra o PDF do navegador sair no tamanho certo.
  useEffect(() => {
    const id = "prancha-page-style";
    let el = document.getElementById(id) as HTMLStyleElement | null;
    if (!el) {
      el = document.createElement("style");
      el.id = id;
      document.head.appendChild(el);
    }
    el.textContent = `@media print {
      @page { size: ${VW}mm ${VH}mm; margin: 0; }
      .prancha-svg { width: ${VW}mm !important; height: ${VH}mm !important; }
    }`;
    return () => {
      el?.remove();
    };
  }, [VW, VH]);

  // Escala gráfica (barra): passo redondo que cabe em ~70% do painel.
  const barraMaxMm = painel.w - 30;
  const passoM = passoEscalaM(barraMaxMm, escala);
  const barraMm = (passoM * 1000) / escala;

  // Renderiza no body para ficar acima de qualquer stacking context do app
  // Ramo do poste: haste + triângulo (trafo) e equipamentos (chave-fusível, para-raios, aterramento),
  // comum a poste proposto e existente. `existente` troca só o desenho (contorno, sem círculo/hachura).
  const calcRamo = (p: Ponto, x: number, y: number, trafo: boolean, existente: boolean, angBalaoG: number) => {
    const suf = existente ? "_EXIST" : "_INSTALAR";
    // Equipamentos de proteção/manobra do poste (norma pág. 82/83/96): símbolos ao lado, ligados por traço.
    const eqp = trafo && p.trafo && !(existente && p.equipamentos)
      ? { pr: p.trafo.paraRaio, prSpec: p.trafo.paraRaioSpec, ch: p.trafo.chaveFusivel, chSpec: p.trafo.chaveFusivelSpec, at: p.trafo.aterramento }
      : p.equipamentos
        ? { pr: p.equipamentos.paraRaio, prSpec: p.equipamentos.paraRaioSpec, ch: p.equipamentos.chaveFusivel, chSpec: p.equipamentos.chaveFusivelSpec, at: p.equipamentos.aterramento }
        : null;
    const itensEq: { key: "ch" | "pr" | "at"; nome: NomeSimbolo; z: string; zOff: number; defGraus: number }[] = [];
    if (eqp?.ch) itensEq.push({ key: "ch", nome: `CHAVE_FUSIVEL${suf}` as NomeSimbolo, z: eqp.chSpec ?? "15K", zOff: existente ? 5.6 : 4.4, defGraus: -45 });
    if (eqp?.pr) itensEq.push({ key: "pr", nome: `PARARAIOS${suf}` as NomeSimbolo, z: eqp.prSpec ?? "12K", zOff: 3.1, defGraus: 45 });
    // O símbolo do para-raios já contém o aterramento (norma p.82): só desenha o aterramento
    // à parte quando NÃO há para-raios (ex.: aterramento de cordoalha).
    if (eqp?.at && !eqp?.pr) itensEq.push({ key: "at", nome: `ATERRAMENTO${suf}` as NomeSimbolo, z: "", zOff: 0, defGraus: 45 });
    // Eixo do ramo (trafo/equipamentos): PERPENDICULAR a um dos trechos ligados ao poste
    // (como na norma). Entre os dois lados escolhe o mais livre: longe dos outros trechos,
    // do balão e do texto do condutor. Clicar no trafo inverte o lado.
    const vizinhos: { ang: number; rotulo: boolean }[] = [];
    if (trafo || itensEq.length > 0) {
      for (const t of projeto.trechos) {
        const vizId = t.dePontoId === p.id ? t.aPontoId : t.aPontoId === p.id ? t.dePontoId : null;
        const viz = vizId ? porId.get(vizId) : undefined;
        if (!viz) continue;
        const [vx, vy] = toSvg(viz.wgs84);
        if (Math.hypot(vx - x, vy - y) < 0.01) continue;
        const temRotulo = trechoEhExistente(t, porId) ? !!t.tipoCabo : true;
        vizinhos.push({ ang: (Math.atan2(vy - y, vx - x) * 180) / Math.PI, rotulo: temRotulo });
      }
    }
    const difAng = (a1: number, a2: number) => Math.abs(((a1 - a2 + 540) % 360) - 180);
    const candidatos = vizinhos.length ? vizinhos.flatMap((v) => [v.ang + 90, v.ang - 90]) : [90, -90];
    let angLivre = candidatos[0], melhor = -Infinity;
    for (const c of candidatos) {
      const dViz = vizinhos.length ? Math.min(...vizinhos.map((v) => difAng(c, v.ang))) : 180;
      let sc = Math.min(dViz, difAng(c, angBalaoG));
      // texto do condutor fica do lado "de cima" do trecho (referencial girado): evita esse lado
      for (const v of vizinhos) {
        if (!v.rotulo) continue;
        let al = v.ang; while (al > 90) al -= 180; while (al <= -90) al += 180;
        const nx = Math.sin((al * Math.PI) / 180), ny = -Math.cos((al * Math.PI) / 180);
        const cr = (c * Math.PI) / 180;
        if (Math.cos(cr) * nx + Math.sin(cr) * ny > 0.3) sc -= 35;
      }
      if (sc > melhor + 1e-9) { melhor = sc; angLivre = c; }
    }
    const giroTrafo = p.trafoGiro ?? 0;
    const angRamo = ((angLivre + (giroTrafo % 2) * 180) * Math.PI) / 180;
    const psx = Math.cos(angRamo), psy = Math.sin(angRamo);
    const E_T = 3;                       // escala do símbolo do trafo (mm por unidade)
    const D_T = 2 + 2 * E_T + 4;         // centro do triângulo a D_T do centro do poste
    const trCx = x + psx * D_T, trCy = y + psy * D_T;
    const trRot = (Math.atan2(psx, -psy) * 180) / Math.PI; // "para baixo" do símbolo aponta p/ o poste
    const stemFimX = x + psx * (D_T - 2 * E_T), stemFimY = y + psy * (D_T - 2 * E_T);
    const Jx = x + psx * 5.5, Jy = y + psy * 5.5; // junção do ramo (meio da haste)
    return { psx, psy, trCx, trCy, trRot, stemFimX, stemFimY, Jx, Jy, E_T, D_T, itensEq, giroTrafo };
  };
  type Ramo = ReturnType<typeof calcRamo>;

  /** Ângulos (graus, referencial da tela) dos trechos ligados ao poste. */
  const vizinhosAng = (p: Ponto, x: number, y: number): number[] => {
    const r: number[] = [];
    for (const t of projeto.trechos) {
      const vizId = t.dePontoId === p.id ? t.aPontoId : t.aPontoId === p.id ? t.dePontoId : null;
      const viz = vizId ? porId.get(vizId) : undefined;
      if (!viz) continue;
      const [vx, vy] = toSvg(viz.wgs84);
      if (Math.hypot(vx - x, vy - y) > 0.01) r.push((Math.atan2(vy - y, vx - x) * 180) / Math.PI);
    }
    return r;
  };

  const ramoTrafoJsx = (p: Ponto, x: number, y: number, existente: boolean, r: Ramo) => (
    <g onClick={() => onEditarPonto?.(p.id, { trafoGiro: (r.giroTrafo + 1) % 2 })} style={{ cursor: "pointer" }}>
      <title>Clique: inverter o lado do transformador</title>
      <line x1={x + r.psx * 2} y1={y + r.psy * 2} x2={r.stemFimX} y2={r.stemFimY} stroke="#000" strokeWidth={existente ? 0.3 : 0.4} />
      <SimboloSvg nome={existente ? "TRAFO_EXIST" : "TRAFO_INSTALAR"} x={r.trCx} y={r.trCy} e={r.E_T} sw={existente ? 0.3 : 0.4} rot={r.trRot} />
    </g>
  );

  const ramoEquipJsx = (p: Ponto, x: number, y: number, trafo: boolean, r: Ramo) => {
    const { itensEq, psx, psy, Jx, Jy } = r;
    return (
      <>
    {/* Equipamentos (chave-fusível, para-raios, aterramento): o símbolo fica na EXTREMIDADE
        de uma linha que parte da haste (trafo) ou do poste. Arraste a extremidade para
        reposicionar; duplo clique volta ao padrão (norma pág. 82/83/96). */}
    {itensEq.map((it) => {
      const ang0 = Math.atan2(psy, psx);
      const defRad = ang0 + (it.defGraus * Math.PI) / 180;
      const sx0 = trafo ? Jx : x, sy0 = trafo ? Jy : y;
      const defDist = trafo ? 9 : 11;
      let ex = sx0 + Math.cos(defRad) * defDist, ey = sy0 + Math.sin(defRad) * defDist;
      const sal = p.posEquip?.[it.key];
      if (sal) { ex = x + sal.dx; ey = y + sal.dy; }
      if (arrasto && arrasto.id === p.id && arrasto.key === it.key) { ex = x + arrasto.dx; ey = y + arrasto.dy; }
      // início da linha: junção (trafo) ou borda do poste
      let Sx = sx0, Sy = sy0;
      if (!trafo) {
        const ddx = ex - x, ddy = ey - y, dl = Math.hypot(ddx, ddy) || 1;
        Sx = x + (ddx / dl) * 2; Sy = y + (ddy / dl) * 2;
      }
      const E = 1.9, stub = L_TRACO_MM * E;
      let vx = ex - Sx, vy = ey - Sy;
      let len = Math.hypot(vx, vy);
      if (len < stub + 1) { const k = (stub + 1) / (len || 1); if (len === 0) { vx = 1; vy = 0; } ex = Sx + vx * (len === 0 ? stub + 1 : k); ey = Sy + vy * (len === 0 ? stub + 1 : k); vx = ex - Sx; vy = ey - Sy; len = Math.hypot(vx, vy); }
      const ux = vx / len, uy = vy / len;
      const angDeg = (Math.atan2(uy, ux) * 180) / Math.PI;
      const zx = ex + ux * it.zOff * E, zy = ey + uy * it.zOff * E;
      return (
        <g key={`eq-${it.key}`} data-camada="MF_EQUIPAMENTO">
          <line x1={Sx} y1={Sy} x2={ex - ux * stub} y2={ey - uy * stub} stroke="#000" strokeWidth={0.28} />
          <SimboloSvg nome={it.nome} x={ex} y={ey} e={E} sw={0.28} rot={angDeg} />
          {it.z && (
            <text x={zx} y={zy + 0.7} fontSize={1.8} fill="#000" textAnchor="middle">{it.z}</text>
          )}
          {/* alça de arrasto (invisível no PDF/DXF) */}
          <circle
            data-sem-dxf="1"
            className="eq-alca"
            cx={ex} cy={ey} r={3.4}
            fill="rgba(0,0,0,0)" stroke="none"
            style={{ cursor: "move" }}
            onPointerDown={(ev) => iniciarArrasto(ev, p.id, it.key, x, y, p.posEquip)}
            onDoubleClick={() => {
              const rest = { ...(p.posEquip ?? {}) };
              delete rest[it.key];
              onEditarPonto?.(p.id, { posEquip: Object.keys(rest).length ? rest : undefined });
            }}
          >
            <title>Arraste para reposicionar · duplo clique: posição padrão</title>
          </circle>
        </g>
      );
    })}
      </>
    );
  };

  return createPortal(
    <div className="prancha-overlay">
      {dadosAberto && (
        <DadosPranchaModal
          inicial={projeto.meta.dadosPrancha}
          pontos={projeto.pontos}
          destinoAuto={pontoReferencia({ ...projeto, meta: { ...projeto.meta, dadosPrancha: { ...projeto.meta.dadosPrancha, situacao: { ...projeto.meta.dadosPrancha?.situacao, pontoId: undefined } } } })?.wgs84}
          onSalvar={(d) => { onEditarDados?.(d); setDadosAberto(false); }}
          onEscolherNoMapa={onEscolherReferencia ? (d) => { onEditarDados?.(d); setDadosAberto(false); onEscolherReferencia(); } : undefined}
          onFechar={() => setDadosAberto(false)}
        />
      )}
      <div className="prancha-barra">
        <strong>Prancha</strong>
        <button className="prancha-btn-dados" onClick={() => setDadosAberto(true)} title="Cliente, obra, responsável, concessionária e logotipo">Dados da prancha</button>
        <label>
          Folha
          <select value={folha} onChange={(e) => { setFolha(e.target.value as FolhaId); setCelulaIdx(null); }}>
            {(["A4", "A3", "A2", "A1", "A0"] as FolhaId[]).map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </label>
        <label>
          Orientação
          <select value={orientacao} onChange={(e) => setOrientacao(e.target.value as Orientacao)}>
            <option value="paisagem">Paisagem</option>
            <option value="retrato">Retrato</option>
          </select>
        </label>
        {temCalculo && (
          <label>
            Exibir
            <select value={pagCalc === null ? "planta" : String(pagCalc)} onChange={(e) => setPagCalc(e.target.value === "planta" ? null : Number(e.target.value))}>
              <option value="planta">Planta</option>
              {paginasCalc.map((_, i) => (
                <option key={i} value={i}>{paginasCalc.length > 1 ? `Cálculo ${i + 1}/${paginasCalc.length}` : "Memória de cálculo"}</option>
              ))}
            </select>
          </label>
        )}
        <label>
          Escala
          <select
            value={String(escalaModo)}
            onChange={(e) => setEscalaModo(e.target.value === "auto" ? "auto" : Number(e.target.value))}
          >
            <option value="auto">Auto (1:{escalaAuto})</option>
            {ESCALAS_PADRAO.map((s) => (
              <option key={s} value={s}>
                1:{s}
              </option>
            ))}
          </select>
        </label>
        <label className="prancha-chk">
          <input type="checkbox" checked={mostrarNumeros} onChange={(e) => setMostrarNumeros(e.target.checked)} />
          Nº
        </label>
        <label className="prancha-chk">
          <input type="checkbox" checked={mostrarEstrutura} onChange={(e) => setMostrarEstrutura(e.target.checked)} />
          Estrutura
        </label>
        <label className="prancha-chk">
          <input type="checkbox" checked={mostrarEsforco} onChange={(e) => setMostrarEsforco(e.target.checked)} />
          Esforço
        </label>
        <label className="prancha-chk">
          <input type="checkbox" checked={mostrarTrechos} onChange={(e) => setMostrarTrechos(e.target.checked)} />
          Vãos
        </label>
        <label className="prancha-chk" title="Cerca, caminho, córrego… (ferramenta Linha)">
          <input type="checkbox" checked={mostrarLinhas} onChange={(e) => setMostrarLinhas(e.target.checked)} />
          Linhas
        </label>
        <label className="prancha-chk">
          <input type="checkbox" checked={mostrarSatelite} onChange={(e) => setMostrarSatelite(e.target.checked)} />
          🛰 Satélite
        </label>
        <label className="prancha-chk" title="Edificações, água, mata e brejo (Overture Maps) — vão para o DXF em camadas próprias">
          <input type="checkbox" checked={mostrarOverture} onChange={(e) => setMostrarOverture(e.target.checked)} />
          🏠 Overture{mostrarOverture && carregandoOv ? "…" : ""}
          {mostrarOverture && !carregandoOv && feicoesOv && feicoesOv.falhas > 0 && (
            <span title="Parte dos tiles Overture não carregou (rede/CORS)" style={{ color: "#c0392b" }}> ⚠</span>
          )}
        </label>
        <label className="prancha-chk" title="Árvores e capões a partir do mapa de altura de dossel (Meta/WRI, ~1 m) — camada MF_ARVORES no DXF">
          <input type="checkbox" checked={mostrarArvores} onChange={(e) => setMostrarArvores(e.target.checked)} />
          🌳 Árvores{mostrarArvores && carregandoArv ? "…" : ""}
        </label>
        {mostrarArvores && (
          <select value={limiarArvore} onChange={(e) => setLimiarArvore(Number(e.target.value))} title="Altura mínima considerada árvore">
            <option value={2}>≥ 2 m</option>
            <option value={3}>≥ 3 m</option>
            <option value={5}>≥ 5 m</option>
            <option value={8}>≥ 8 m</option>
          </select>
        )}
        {mostrarArvores && !carregandoArv && arvoresDoss && (
          <span style={{ fontSize: 11, color: arvoresDoss.ok ? "#2e7d32" : "#c0392b" }} title={arvoresDoss.diag.join("\n")}>
            {arvoresDoss.ok ? `${arvoresDoss.arvores.length} copas` : "sem dados ⚠"}
          </span>
        )}
        {/* Navegação multi-prancha */}
        {celulas && pagCalc === null && (
          <>
            <span className="prancha-barra-sep" />
            <span className="prancha-multiprancha-label">
              {celulas[0].nLinhas}×{celulas[0].nColunas} pranchas
            </span>
            <button
              className="btn btn-mini"
              disabled={(celulaIdx ?? 0) === 0}
              onClick={() => { setCelulaIdx(i => Math.max(0, (i ?? 0) - 1)); setZoomPrancha(calcFitZoom()); setPanPrancha({ x: 0, y: 0 }); }}
              title="Prancha anterior"
            >‹</button>
            <span className="prancha-multiprancha-pag">
              {(celulaIdx ?? 0) + 1}/{celulas.length}
            </span>
            <button
              className="btn btn-mini"
              disabled={(celulaIdx ?? 0) >= celulas.length - 1}
              onClick={() => { setCelulaIdx(i => Math.min(celulas!.length - 1, (i ?? 0) + 1)); setZoomPrancha(calcFitZoom()); setPanPrancha({ x: 0, y: 0 }); }}
              title="Próxima prancha"
            >›</button>
          </>
        )}
        {/* Zoom / pan */}
        <span className="prancha-barra-sep" />
        <button className="btn btn-mini" title="Zoom −" onClick={() => setZoomPrancha(z => Math.max(0.05, z / 1.5))}>−</button>
        <span className="prancha-zoom-pct" title="Zoom atual">{Math.round(zoomPrancha * 100)}%</span>
        <button className="btn btn-mini" title="Zoom +" onClick={() => setZoomPrancha(z => Math.min(20, z * 1.5))}>+</button>
        <button className="btn btn-mini" title="Encaixar desenho na tela" onClick={() => { setZoomPrancha(calcFitZoom()); setPanPrancha({ x: 0, y: 0 }); }}>Fit</button>
        <span className="prancha-barra-sep" />
        <button className="btn" onClick={baixarDxf} title="Baixa a prancha em DXF (a folha em mm), como pede a norma junto do PDF">
          Baixar DXF
        </button>
        <button className="btn" onClick={() => window.print()} title="Imprime / salva em PDF no tamanho da folha">
          Imprimir / PDF
        </button>
        <button className="btn" onClick={onFechar}>
          Fechar
        </button>
      </div>

      <div
        className="prancha-papel"
        ref={viewportRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
      >
        <div
          className="prancha-transform"
          style={{
            left: '50%',
            top: '50%',
            marginLeft: `${-(VW * MM_TO_PX) / 2}px`,
            marginTop: `${-(VH * MM_TO_PX) / 2}px`,
            transform: `scale(${zoomPrancha}) translate(${panPrancha.x}px, ${panPrancha.y}px)`,
          }}
        >
        {pagCalc !== null && temCalculo ? (
          <FolhaCalculo
            projeto={projeto}
            esforcos={esforcos}
            rotulosEstrutura={rotulosEstrutura}
            escala={escala}
            folhaTxt={`${(celulas?.length ?? 1) + pagCalc + 1}/${(celulas?.length ?? 1) + paginasCalc.length}`}
            paginas={paginasCalc}
            pagina={pagCalc}
          />
        ) : (
        <svg
          className="prancha-svg"
          viewBox={`0 0 ${W} ${H}`}
          width={`${W}mm`}
          height={`${H}mm`}
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <clipPath id="clip-desenho">
              <rect x={desenho.x} y={desenho.y} width={desenho.w} height={desenho.h} />
            </clipPath>
          </defs>

          {/* Fundo + moldura */}
          <rect x={0} y={0} width={W} height={H} fill="#ffffff" />
          <rect data-camada="MF_MOLDURA" x={moldura.x} y={moldura.y} width={moldura.w} height={moldura.h} fill="none" stroke="#000" strokeWidth={0.5} />

          {/* Divisórias do painel direito e do carimbo */}
          <line data-camada="MF_MOLDURA" x1={painel.x} y1={moldura.y} x2={painel.x} y2={carimbo.y} stroke="#000" strokeWidth={0.3} />
          <line data-camada="MF_MOLDURA" x1={moldura.x} y1={carimbo.y} x2={moldura.x + moldura.w} y2={carimbo.y} stroke="#000" strokeWidth={0.5} />

          {/* --- Área de desenho (rede em escala) --- */}
          <g clipPath="url(#clip-desenho)">
            {/* Fundo de satélite — tiles Esri individuais posicionados em escala */}
            {satTiles && satTiles.map((t) => (
              <image key={t.key} x={t.x} y={t.y} width={t.w} height={t.h}
                href={t.url} preserveAspectRatio="none" />
            ))}
            {/* Overture (vetor) — cada tipo em camada própria no DXF; o preenchimento fica fora do DXF */}
            {pathsOv && (
              <g>
                {pathsOv.arvores && (<>
                  <path data-sem-dxf d={pathsOv.arvores} fill="#1f7a3a" fillOpacity={0.35} fillRule="evenodd" stroke="none" />
                  <path data-camada="MF_ARVORES" d={pathsOv.arvores} fill="none" stroke="#14532d" strokeWidth={0.12} />
                </>)}
                {pathsOv.vegetacao && (<>
                  <path data-sem-dxf d={pathsOv.vegetacao} fill="#2e8b4a" fillOpacity={0.28} fillRule="evenodd" stroke="none" />
                  <path data-camada="MF_VEGETACAO" d={pathsOv.vegetacao} fill="none" stroke="#1f6b3a" strokeWidth={0.15} strokeDasharray="1.2 0.6" />
                </>)}
                {pathsOv.brejo && (<>
                  <path data-sem-dxf d={pathsOv.brejo} fill="#2aa6a0" fillOpacity={0.3} fillRule="evenodd" stroke="none" />
                  <path data-camada="MF_BREJO" d={pathsOv.brejo} fill="none" stroke="#168a84" strokeWidth={0.15} strokeDasharray="0.6 0.6" />
                </>)}
                {pathsOv.agua && (<>
                  <path data-sem-dxf d={pathsOv.agua} fill="#3b82f6" fillOpacity={0.4} fillRule="evenodd" stroke="none" />
                  <path data-camada="MF_HIDROGRAFIA" d={pathsOv.agua} fill="none" stroke="#1d4ed8" strokeWidth={0.2} />
                </>)}
                {pathsOv.aguaLinhas && (
                  <path data-camada="MF_HIDROGRAFIA" d={pathsOv.aguaLinhas} fill="none" stroke="#1d4ed8" strokeWidth={0.35} />
                )}
                {pathsOv.construcoes && (<>
                  <path data-sem-dxf d={pathsOv.construcoes} fill="#f0a04b" fillOpacity={0.55} fillRule="evenodd" stroke="none" />
                  <path data-camada="MF_EDIFICACOES" d={pathsOv.construcoes} fill="none" stroke="#a05a10" strokeWidth={0.2} />
                </>)}
              </g>
            )}

            {!bbox && (
              <text x={desenho.x + desenho.w / 2} y={desenho.y + desenho.h / 2} fontSize={4} textAnchor="middle" fill="#666">
                Sem pontos para desenhar.
              </text>
            )}

            {/* Linhas livres (cerca / caminho / córrego / apoio) — camada própria por tipo no DXF */}
            {linhasMm.map((l) => {
              const info = infoEstiloLinha(l.estilo);
              const d = `M${l.pts.map((p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join(" L")}`;
              return (
                <g key={`ln-${l.id}`} data-camada={info.camadaDxf}>
                  <SimboloLinhaLivre estilo={l.estilo} d={d} marcas={l.estilo === "cerca" ? marcasXAoLongo(l.pts) : ""} />
                  {l.rotulo && (() => {
                    const t = posicaoTextoLinha(l.pts);
                    return t ? (
                      <text x={t.x} y={t.y} fontSize={2.2} fill="#000" textAnchor="middle" transform={`rotate(${t.ang.toFixed(2)} ${t.x.toFixed(2)} ${t.y.toFixed(2)})`}>
                        {l.rotulo}
                      </text>
                    ) : null;
                  })()}
                </g>
              );
            })}

            {/* Rede existente BDGD (cinza) — desenhada por baixo da rede proposta */}
            {bbox && areaBdgd && (
              <g>
                {/* Segmentos da Rede MT existente */}
                {areaBdgd.segmentosMT.map((seg, i) => {
                  const [x1, y1] = toSvg(seg.de);
                  const [x2, y2] = toSvg(seg.ate);
                  return (
                    <line
                      key={`seg-exist-${i}`}
                      x1={x1} y1={y1} x2={x2} y2={y2}
                      stroke="#888888"
                      strokeWidth={0.6}
                      strokeLinecap="round"
                    />
                  );
                })}

                {/* Etiqueta do cabo existente — no segmento mais longo.
                    Quando os atributos SSDMT estiverem disponíveis mostra
                    "CA · 70 mm² · 13,8 kV"; caso contrário mostra "Rede MT". */}
                {(() => {
                  if (areaBdgd.segmentosMT.length === 0) return null;
                  // Pega o segmento mais longo na tela (sem filtrar por atributos)
                  let bestSeg = areaBdgd.segmentosMT[0];
                  let bestLen = 0;
                  for (const seg of areaBdgd.segmentosMT) {
                    const [x1, y1] = toSvg(seg.de);
                    const [x2, y2] = toSvg(seg.ate);
                    const len = Math.hypot(x2 - x1, y2 - y1);
                    if (len > bestLen) { bestLen = len; bestSeg = seg; }
                  }
                  const [x1, y1] = toSvg(bestSeg.de);
                  const [x2, y2] = toSvg(bestSeg.ate);
                  const mx = (x1 + x2) / 2;
                  const my = (y1 + y2) / 2;
                  let angle = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
                  if (angle > 90) angle -= 180;
                  if (angle < -90) angle += 180;
                  // Monta a etiqueta a partir dos atributos SSDMT
                  const parts: string[] = [];
                  const cab = bestSeg.cabo;
                  if (cab) {
                    // Só mostra TIP_CND se for texto legível (ex: "CA", "ACSR")
                    // — ignora código numérico puro (ex: "37843") que não expandiu
                    if (cab.tipo && !/^\d+$/.test(cab.tipo)) parts.push(cab.tipo.toUpperCase());
                    if (cab.secaoMm2 != null) parts.push(`${Math.round(cab.secaoMm2)} mm²`);
                    // TEN_OPE pode vir em V (13800) ou kV (13.8) — normaliza para kV
                    const kvVal = cab.tensaoKv != null
                      ? (cab.tensaoKv > 1000 ? cab.tensaoKv / 1000 : cab.tensaoKv)
                      : null;
                    if (kvVal != null) parts.push(`${kvVal.toFixed(1).replace(".", ",")} kV`);
                  }
                  // Sem atributos SSDMT legíveis: exibe "Rede MT" como fallback
                  const label = parts.length > 0 ? parts.join(" · ") : "Rede MT";
                  const bw = Math.max(label.length * 1.4 + 2, 12);
                  const bh = 2.8;
                  return (
                    <g key="cabo-exist" transform={`rotate(${angle.toFixed(2)}, ${mx.toFixed(2)}, ${my.toFixed(2)})`}>
                      <rect
                        x={mx - bw / 2} y={my - 3 - bh}
                        width={bw} height={bh}
                        rx={0.7} ry={0.7}
                        fill="#fff" stroke="#888" strokeWidth={0.3}
                      />
                      <text
                        x={mx} y={my - 3 - bh / 2 + 0.75}
                        fontSize={1.8} textAnchor="middle"
                        fill="#666" fontFamily="Arial, sans-serif"
                      >
                        {label}
                      </text>
                    </g>
                  );
                })()}

                {/* Postes reais do BDGD (PONNOT) — símbolo DIS-NOR-012 existente
                    (duplo círculo, sem hachura). Exibe ALT_EST quando disponível. */}
                {areaBdgd.postesBdgd.map((poste, i) => {
                  const [px, py] = toSvg(poste.wgs84);
                  // Rótulo: prefere "11m/Conc" (ALT_EST + TIP_EST); fallback para TIP_OPE; último recurso "Exist."
                  // Aceita tanto código numérico ("1","2"…) quanto texto do workflow expandido ("Madeira","Concreto"…)
                  const TIP_EST_NOME: Record<string, string> = {
                    "1": "Mad", "2": "Conc", "3": "Met", "4": "Fibra",
                    "Madeira": "Mad", "Concreto": "Conc", "Metalico": "Met", "Fibra": "Fibra",
                  };
                  const TIP_OPE_NOME: Record<string, string> = {
                    "1": "Der", "2": "Pas", "3": "Ter", "4": "Anc",
                    "Derivacao": "Der", "Passagem": "Pas", "Termino": "Ter", "Ancoragem": "Anc",
                  };
                  const tipStr = poste.tipEst != null
                    ? (TIP_EST_NOME[String(poste.tipEst)] ?? String(poste.tipEst).slice(0, 4))
                    : null;
                  const altStr = poste.altEst != null ? `${poste.altEst}m` : null;
                  const opeStr = poste.tipOpe != null
                    ? (TIP_OPE_NOME[String(poste.tipOpe)] ?? String(poste.tipOpe).slice(0, 4))
                    : null;
                  // Preferência: altura+material → operação → "Exist."
                  const infoLabel = [altStr, tipStr].filter(Boolean).join("/") || opeStr || "Exist.";
                  return (
                    <g key={`poste-bdgd-${i}`}>
                      {/* Fundo branco para não sujar linhas por baixo */}
                      <circle cx={px} cy={py} r={2.0} fill="#fff" stroke="#888888" strokeWidth={0.4} />
                      {/* Anel interno (outline only — sem hachura = existente) */}
                      <circle cx={px} cy={py} r={1.2} fill="none" stroke="#888888" strokeWidth={0.4} />
                      {/* Altura / tipo do poste — sempre renderiza (mínimo "Exist.") */}
                      <text
                        x={px + 2.4} y={py - 2.4}
                        fontSize={1.6} fill="#888888" fontFamily="Arial, sans-serif"
                      >
                        {infoLabel}
                      </text>
                    </g>
                  );
                })}

                {/* Transformador existente — símbolo DIS-NOR-012 outline only (sem hachura) */}
                {(() => {
                  const fonteTrafo = projeto.pontos.find((p) => p.ehFonte);
                  const trafoProximo = trafoProximoDaArea(areaBdgd, fonteTrafo?.wgs84);
                  if (!trafoProximo) return null;
                  const [tx, ty] = toSvg(trafoProximo.wgs84);
                  const TH = 8, TB = 3;

                  // Calcula o ângulo do segmento MT para rotacionar o triângulo
                  // de modo que a base fique paralela à linha da rede existente.
                  //
                  // Estratégia: prefere o segmento mais alinhado com a direção
                  // fonte→trafo. Isso discrimina corretamente entre a linha principal
                  // (alinhada com a chegada) e ramais perpendiculares que poderiam
                  // "ganhar" num critério simples de distância de ponto médio.
                  // Se fonte e trafo estão no mesmo poste (dirLen ≈ 0), usa o
                  // segmento mais longo como proxy da linha principal.
                  let angleDeg = 0;
                  if (areaBdgd.segmentosMT.length > 0) {
                    // Pré-calcula coordenadas SVG de cada segmento candidato
                    const svgSegs = areaBdgd.segmentosMT.map((seg) => {
                      const [sx1, sy1] = toSvg(seg.de);
                      const [sx2, sy2] = toSvg(seg.ate);
                      return { seg, sx1, sy1, sx2, sy2, len: Math.hypot(sx2 - sx1, sy2 - sy1) };
                    });

                    let bestSeg = areaBdgd.segmentosMT[0];
                    const fonteP = projeto.pontos.find((p) => p.ehFonte);

                    if (fonteP) {
                      const [fdx, fdy] = toSvg(fonteP.wgs84);
                      const dirX = tx - fdx, dirY = ty - fdy;
                      const dirLen = Math.hypot(dirX, dirY);

                      if (dirLen > 0.1) {
                        // Fonte e trafo em postos distintos: escolhe o segmento
                        // com maior alinhamento (produto escalar normalizado) com a
                        // direção de chegada. abs() porque o sentido de/ate é arbitrário.
                        let bestScore = -Infinity;
                        for (const { seg, sx1, sy1, sx2, sy2, len } of svgSegs) {
                          if (len < 1e-6) continue;
                          const score = Math.abs(((sx2 - sx1) * dirX + (sy2 - sy1) * dirY) / (len * dirLen));
                          if (score > bestScore) { bestScore = score; bestSeg = seg; }
                        }
                      } else {
                        // Fonte e trafo no mesmo poste: usa o segmento mais longo
                        // (a linha principal tende a ser mais extensa que ramais)
                        let bestLen = -1;
                        for (const { seg, len } of svgSegs) {
                          if (len > bestLen) { bestLen = len; bestSeg = seg; }
                        }
                      }
                    }

                    const [sx1, sy1] = toSvg(bestSeg.de);
                    const [sx2, sy2] = toSvg(bestSeg.ate);
                    angleDeg = (Math.atan2(sy2 - sy1, sx2 - sx1) * 180) / Math.PI;
                    // Normaliza para [-90, +90]: base do triângulo nunca fica
                    // de ponta-cabeça; a ordem de/ate no PMTiles é arbitrária.
                    if (angleDeg > 90) angleDeg -= 180;
                    if (angleDeg < -90) angleDeg += 180;
                  }

                  return (
                    // Rotaciona o grupo inteiro em torno do vértice (ponto de apoio no poste)
                    <g key="trafo-exist" transform={`rotate(${angleDeg.toFixed(2)}, ${tx.toFixed(2)}, ${ty.toFixed(2)})`}>
                      {/* Triângulo outline only — base paralela à linha (H=8mm, meia-base=3mm) */}
                      <polygon
                        points={`${tx},${ty} ${tx - TB},${ty - TH} ${tx + TB},${ty - TH}`}
                        fill="#fff" stroke="#888888" strokeWidth={0.4}
                      />
                      {/* Poste circular tubular outline only */}
                      <circle cx={tx} cy={ty} r={2.0} fill="#fff" stroke="#888888" strokeWidth={0.4} />
                      <circle cx={tx} cy={ty} r={1.2} fill="none" stroke="#888888" strokeWidth={0.4} />
                      {/* Label acima da base do triângulo, paralelo à linha */}
                      {trafoProximo.label && (
                        <text
                          x={tx} y={ty - TH - 1.5}
                          textAnchor="middle"
                          fontSize={2.2} fill="#888888"
                        >
                          {trafoProximo.label}
                        </text>
                      )}
                    </g>
                  );
                })()}

                {/* Medidas dos vãos adjacentes ao ponto de derivação
                    Quando um poste proposto é inserido na rede existente,
                    desenha uma elipse azul (referência visual) + distância em metros
                    para cada polo adjacente do segmento MT principal. */}
                {(() => {
                  const fonteP = projeto.pontos.find((p) => p.ehFonte);
                  if (!fonteP || areaBdgd.segmentosMT.length === 0) return null;

                  const [px, py] = toSvg(fonteP.wgs84);

                  // Mesmo algoritmo de seleção do segmento principal do trafo
                  const svgSegsV = areaBdgd.segmentosMT.map((seg) => {
                    const [sx1, sy1] = toSvg(seg.de);
                    const [sx2, sy2] = toSvg(seg.ate);
                    return { seg, sx1, sy1, sx2, sy2, len: Math.hypot(sx2 - sx1, sy2 - sy1) };
                  });

                  let mainSeg = areaBdgd.segmentosMT[0];

                  const trafoProximoVao = trafoProximoDaArea(areaBdgd, fonteP.wgs84);
                  if (trafoProximoVao) {
                    const [trafoX, trafoY] = toSvg(trafoProximoVao.wgs84);
                    const dirX = trafoX - px, dirY = trafoY - py;
                    const dirLen = Math.hypot(dirX, dirY);
                    if (dirLen > 0.1) {
                      let best = -Infinity;
                      for (const { seg, sx1, sy1, sx2, sy2, len } of svgSegsV) {
                        if (len < 1e-6) continue;
                        const s = Math.abs(((sx2 - sx1) * dirX + (sy2 - sy1) * dirY) / (len * dirLen));
                        if (s > best) { best = s; mainSeg = seg; }
                      }
                    } else {
                      let bLen = -1;
                      for (const { seg, len } of svgSegsV) { if (len > bLen) { bLen = len; mainSeg = seg; } }
                    }
                  } else {
                    let bLen = -1;
                    for (const { seg, len } of svgSegsV) { if (len > bLen) { bLen = len; mainSeg = seg; } }
                  }

                  // Para cada segmento, o extremo DISTANTE do fonte é o polo adjacente real.
                  // Coleta extremos distantes (> 5 m), deduplica por proximidade SVG,
                  // classifica em "frente" / "trás" pelo produto escalar com a direção principal,
                  // e exibe uma etiqueta de distância por lado — cor preta.
                  type PoloAdj = { svgX: number; svgY: number; distM: number };
                  const farCandidates: PoloAdj[] = [];
                  for (const seg of areaBdgd.segmentosMT) {
                    const d1 = distanciaM(fonteP.wgs84, seg.de);
                    const d2 = distanciaM(fonteP.wgs84, seg.ate);
                    const farPolo = d1 > d2 ? seg.de : seg.ate;
                    const farDist = Math.max(d1, d2);
                    if (farDist < 5) continue;
                    const [fx, fy] = toSvg(farPolo);
                    // Deduplica: ignora se já existe candidato a < 2 mm no SVG
                    if (!farCandidates.some((c) => Math.hypot(c.svgX - fx, c.svgY - fy) < 2)) {
                      farCandidates.push({ svgX: fx, svgY: fy, distM: farDist });
                    }
                  }

                  // Direção principal: ao longo do mainSeg, normalizada
                  const [ms1x, ms1y] = toSvg(mainSeg.de);
                  const [ms2x, ms2y] = toSvg(mainSeg.ate);
                  let fdX = ms2x - ms1x, fdY = ms2y - ms1y;
                  const fdLen = Math.hypot(fdX, fdY);
                  if (fdLen > 1e-6) { fdX /= fdLen; fdY /= fdLen; }

                  // Separa em frente (dot > 0) e trás (dot ≤ 0) e pega o mais próximo de cada lado
                  let frontPole: PoloAdj | null = null;
                  let backPole: PoloAdj | null = null;
                  for (const c of farCandidates) {
                    const dot = (c.svgX - px) * fdX + (c.svgY - py) * fdY;
                    if (dot > 0) {
                      if (!frontPole || c.distM < frontPole.distM) frontPole = c;
                    } else {
                      if (!backPole || c.distM < backPole.distM) backPole = c;
                    }
                  }

                  const polosAdj = [frontPole, backPole].filter((p): p is PoloAdj => p !== null);
                  return (
                    <g key="vao-adj" data-camada="MF_VAOS">
                      {polosAdj.map((polo, i) => {
                        const mx2 = (px + polo.svgX) / 2;
                        const my2 = (py + polo.svgY) / 2;
                        const label = `${Math.round(polo.distM)} m`;
                        // Texto horizontal com offset fixo para baixo (+3.5 mm SVG = sul
                        // no desenho). Sem rotação para manter posição consistente
                        // independente do ângulo de cada vão.
                        return (
                          <text
                            key={i}
                            x={mx2} y={my2 + 3.5}
                            textAnchor="middle"
                            fontSize={1.7}
                            fill="#444"
                            fontFamily="Arial, sans-serif"
                          >
                            {label}
                          </text>
                        );
                      })}
                    </g>
                  );
                })()}
              </g>
            )}

            {/* Trechos — REDE PROPOSTA em vermelho; proposto = pontilhado, tração reduzida = traço menor */}
            {bbox &&
              projeto.trechos.map((t) => {
                const caminho =
                  t.caminho && t.caminho.length >= 2
                    ? t.caminho
                    : [porId.get(t.dePontoId ?? "")?.wgs84, porId.get(t.aPontoId ?? "")?.wgs84].filter(
                        Boolean,
                      ) as LatLng[];
                if (caminho.length < 2) return null;
                const pts = caminho.map((c) => toSvg(c).join(",")).join(" ");
                // Rede EXISTENTE: traço contínuo preto (só representação do que há no campo).
                if (trechoEhExistente(t, porId)) {
                  return (
                    <polyline
                      key={t.id}
                      data-camada="MF_REDE_EXISTENTE"
                      points={pts}
                      fill="none"
                      stroke="#000"
                      strokeWidth={0.4}
                      strokeLinejoin="round"
                    />
                  );
                }
                // Proposto = pontilhado (DIS-NOR-012); tração reduzida = traço menor
                const dash = t.tracaoReduzida ? "1.5 1.5" : "3 2";
                return (
                  <polyline
                    key={t.id}
                    data-camada="MF_REDE_INSTALAR"
                    points={pts}
                    fill="none"
                    stroke="#000"
                    strokeWidth={0.5}
                    strokeDasharray={dash}
                    strokeLinejoin="round"
                  />
                );
              })}

            {/* Estais (poste → âncora, no sentido do esforço) */}
            {bbox &&
              esforcos &&
              projeto.pontos.map((p) => {
                const e = esforcos.postes.get(p.id);
                if (!e || e.estais.length === 0) return null;
                const [px, py] = toSvg(p.wgs84);
                return (
                  <g key={`estai-${p.id}`} data-camada="MF_ESTAI">
                    {e.estais.map((es) => {
                      const [ax, ay] = toSvg(es.ate);
                      // Direção poste → âncora (normalizada)
                      const dxE = ax - px, dyE = ay - py;
                      const lenE = Math.sqrt(dxE * dxE + dyE * dyE);
                      if (lenE < 0.01) return null;
                      const uxE = dxE / lenE, uyE = dyE / lenE;
                      // Semicírculo ⊃: diâmetro ⊥ ao estai, arco voltado para fora do poste
                      // Pontos extremos do diâmetro: perp (-uyE, uxE) aplicada ao centro da âncora
                      const rA = 1.5;
                      const ap1x = ax - uyE * rA, ap1y = ay + uxE * rA;
                      const ap2x = ax + uyE * rA, ap2y = ay - uxE * rA;
                      return (
                        <g key={es.id}>
                          {/* Estai: proposto = tracejado · existente = linha contínua (norma p.82) */}
                          <line x1={px} y1={py} x2={ax} y2={ay}
                            stroke="#000" strokeWidth={0.35}
                            strokeDasharray={ehTipoExistente(p.tipo) ? undefined : "2.5 1.5"} />
                          {/* Âncora: semicírculo ⊃ — arco CCW (sweep=0) = curva para fora do poste */}
                          <path
                            d={`M ${ap1x} ${ap1y} A ${rA} ${rA} 0 0 0 ${ap2x} ${ap2y}`}
                            fill="none" stroke="#000" strokeWidth={0.4}
                          />
                        </g>
                      );
                    })}
                  </g>
                );
              })}

            {/* Ângulos da rede: deflexão (poste novo que muda de direção; saída da ponta da rede existente)
                e derivação (ramal novo × rede existente). Arco + valor em graus. */}
            {bbox &&
              angulosRede.map((an) => {
                const p = porId.get(an.pontoId);
                const va = porId.get(an.a);
                const vb = porId.get(an.b);
                if (!p || !va || !vb) return null;
                const [px, py] = toSvg(p.wgs84);
                const un = (q: { wgs84: typeof p.wgs84 }, inv = false): [number, number] => {
                  const [qx, qy] = toSvg(q.wgs84);
                  const dx = qx - px, dy = qy - py;
                  const L = Math.hypot(dx, dy) || 1;
                  return inv ? [-dx / L, -dy / L] : [dx / L, dy / L];
                };
                // deflexão: raio 1 = continuação da chegada (oposto ao vizinho a); derivação: raio 1 = vizinho existente
                const u1 = un(va, an.tipo === "deflexao");
                const u2 = un(vb);
                const a1 = Math.atan2(u1[1], u1[0]);
                let d = Math.atan2(u2[1], u2[0]) - a1;
                while (d > Math.PI) d -= 2 * Math.PI;
                while (d <= -Math.PI) d += 2 * Math.PI;
                const R0 = 5;
                const n = Math.max(4, Math.ceil(Math.abs(d) / (Math.PI / 18)));
                const pts: string[] = [];
                for (let i = 0; i <= n; i++) {
                  const a = a1 + (d * i) / n;
                  pts.push(`${(px + R0 * Math.cos(a)).toFixed(3)},${(py + R0 * Math.sin(a)).toFixed(3)}`);
                }
                const am = a1 + d / 2;
                const tx = px + (R0 + 3.2) * Math.cos(am);
                const ty = py + (R0 + 3.2) * Math.sin(am) + 0.6;
                const cor = "#0b7a3b";
                return (
                  <g key={`ang-${an.pontoId}-${an.b}`} data-camada="MF_ANGULOS">
                    {an.tipo === "deflexao" && (
                      <line x1={px} y1={py} x2={px + u1[0] * (R0 + 2.5)} y2={py + u1[1] * (R0 + 2.5)} stroke={cor} strokeWidth={0.2} strokeDasharray="1 0.8" />
                    )}
                    <polyline points={pts.join(" ")} fill="none" stroke={cor} strokeWidth={0.3} />
                    <text x={tx} y={ty} fontSize={1.8} fontWeight="bold" fill={cor} stroke="#fff" strokeWidth={0.7} paintOrder="stroke" textAnchor="middle">
                      {`${Math.round(an.graus)}°`}
                    </text>
                  </g>
                );
              })}

            {/* Resultante R: vetor azul em TODO poste novo com resultante (e nos existentes com estai), no sentido
                para onde a rede puxa o poste; o estai fica no sentido OPOSTO. Comprimento só ilustrativo (curto);
                o valor vai no rótulo. */}
            {bbox && esforcos && mostrarEsforco &&
              projeto.pontos.map((p) => {
                const e = esforcos.postes.get(p.id);
                if (!e || e.azimuteEsforco === undefined || e.esforcoDaN < 1) return null;
                if (ehTipoExistente(p.tipo) && e.estais.length === 0) return null;
                const [px, py] = toSvg(p.wgs84);
                const az = e.azimuteEsforco;
                const ar = (az * Math.PI) / 180;
                const ux = Math.sin(ar), uy = -Math.cos(ar);
                const comp = Math.min(6, 3.5 + e.esforcoDaN * 0.004);
                const ini = 2.2, fim = ini + comp;
                const x1 = px + ux * ini, y1 = py + uy * ini;
                const x2 = px + ux * fim, y2 = py + uy * fim;
                const hx = px + ux * (fim - 1.4), hy = py + uy * (fim - 1.4);
                const cardeal = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(az / 45) % 8];
                const txt1 = `R=${Math.round(e.esforcoDaN)} daN`, txt2 = `az ${Math.round(az)}° (${cardeal})`;
                // Texto padrão: ALÉM da ponta da seta; com contorno branco para ler por cima do condutor.
                const vertical = Math.abs(uy) > 0.5;
                const lx = x2 + ux * 1.4;
                const ancoraPad = vertical ? "middle" : ux > 0 ? "start" : "end";
                const l1Pad = vertical ? (uy < 0 ? y2 - 4.2 : y2 + 3.2) : y2 - 0.2;
                const wTxt = txt1.length * 1.0;
                const cxPad = lx + (ancoraPad === "start" ? wTxt / 2 : ancoraPad === "end" ? -wTxt / 2 : 0) - px;
                const cyPad = l1Pad + 0.9 - py - 0.6;
                const offE = arrasto && arrasto.id === p.id && arrasto.key === "esf" ? { dx: arrasto.dx, dy: arrasto.dy } : p.esforcoOffset;
                const tx = offE ? px + offE.dx : lx;
                const ancora = offE ? "middle" : ancoraPad;
                const l1 = offE ? py + offE.dy - 0.3 : l1Pad;
                const l2 = l1 + 1.9;
                const dChamada = offE ? Math.hypot(px + offE.dx - x2, py + offE.dy - y2) : 0;
                return (
                  <g key={`vet-${p.id}`} data-camada="MF_VETOR_R">
                    <line x1={x1} y1={y1} x2={hx} y2={hy} stroke="#1a4fd6" strokeWidth={0.4} />
                    <polygon points={`${x2},${y2} ${hx - uy * 0.7},${hy + ux * 0.7} ${hx + uy * 0.7},${hy - ux * 0.7}`} fill="#1a4fd6" stroke="none" />
                    {offE && dChamada > 6 && (
                      <line x1={x2} y1={y2} x2={px + offE.dx - ((px + offE.dx - x2) / dChamada) * 3} y2={py + offE.dy - ((py + offE.dy - y2) / dChamada) * 3} stroke="#1a4fd6" strokeWidth={0.15} />
                    )}
                    <g
                      style={{ cursor: "move" }}
                      onPointerDown={(ev) => iniciarArrasto(ev, p.id, "esf", px, py, undefined, offE ?? { dx: cxPad, dy: cyPad })}
                      onDoubleClick={() => onEditarPonto?.(p.id, { esforcoOffset: undefined })}
                    >
                      <title>Arraste para mover o texto do esforço · duplo clique: posição padrão</title>
                      <text x={tx} y={l1} fontSize={1.7} fontWeight="bold" fill="#1a4fd6" stroke="#fff" strokeWidth={0.7} paintOrder="stroke" textAnchor={ancora}>
                        {txt1}
                      </text>
                      <text x={tx} y={l2} fontSize={1.5} fill="#1a4fd6" stroke="#fff" strokeWidth={0.6} paintOrder="stroke" textAnchor={ancora}>
                        {txt2}
                      </text>
                    </g>
                  </g>
                );
              })}

            {/* Rótulos de trechos: condutor (+ espaçadores e distância na rede nova), alinhados ao trecho */}
            {bbox && mostrarTrechos &&
              projeto.trechos.map((t) => {
                if (!t.dePontoId || !t.aPontoId) return null;
                const de = porId.get(t.dePontoId);
                const a = porId.get(t.aPontoId);
                if (!de || !a) return null;
                const distM = distanciaM(de.wgs84, a.wgs84);
                if (distM < 1) return null;
                const [ax2, ay2] = toSvg(de.wgs84);
                const [bx2, by2] = toSvg(a.wgs84);
                const fases = t.fases ?? 3;
                const offVao = arrasto && arrasto.id === t.id && arrasto.key === "vao" ? { dx: arrasto.dx, dy: arrasto.dy } : t.rotuloOffset;
                // Rede EXISTENTE: só o texto do condutor (se informado), sem pílula — DIS-NOR-012 Anexo VIII.
                if (trechoEhExistente(t, porId)) {
                  if (!t.tipoCabo) return null;
                  return (
                    <TrechoTextoExistente
                      key={`tv-${t.id}`}
                      ax={ax2} ay={ay2} bx={bx2} by={by2}
                      texto={rotuloCondutor(t.tipoCabo, fases)}
                      offset={offVao}
                      onPointerDown={(ev) => iniciarArrasto(ev, t.id, "vao", 0, 0, undefined, offVao ?? { dx: 0, dy: 0 })}
                      onReset={() => onEditarTrecho?.(t.id, { rotuloOffset: undefined })}
                    />
                  );
                }
                const nEsp = espacadoresDoVao(distM);
                const cabo = t.tipoCabo ?? "A35P";
                return (
                  <TrechoVao
                    key={`tv-${t.id}`}
                    ax={ax2} ay={ay2} bx={bx2} by={by2}
                    cabo={cabo}
                    fases={fases}
                    distM={Math.round(distM)}
                    nEsp={nEsp}
                    offset={offVao}
                    onPointerDown={(ev) => iniciarArrasto(ev, t.id, "vao", 0, 0, undefined, offVao ?? { dx: 0, dy: 0 })}
                    onReset={() => onEditarTrecho?.(t.id, { rotuloOffset: undefined })}
                  />
                );
              })}

            {/* Postes + balões de identificação */}
            {bbox &&
              projeto.pontos.map((p) => {
                const [x, y] = toSvg(p.wgs84);
                // PADRÃO DE ENTRADA do cliente: símbolo PROVISÓRIO (quadrado com "P") + dados da solicitação.
                // O símbolo oficial de consumidor (DIS-NOR-012 págs. 90–91) ainda será desenhado.
                if (p.tipo === "padraoEntrada") {
                  const d = p.padrao;
                  const linhas = [
                    d?.cliente ? d.cliente.toUpperCase() : "PADRÃO DE ENTRADA",
                    [d?.categoria ? `CAT. ${d.categoria}` : "", d?.demandaKva != null ? `${String(d.demandaKva).replace(".", ",")} kVA` : ""].filter(Boolean).join(" - "),
                  ].filter(Boolean);
                  return (
                    <g key={`pad-${p.id}`} data-camada="MF_PADRAO">
                      <rect x={x - 1.8} y={y - 1.8} width={3.6} height={3.6} fill="#fff" stroke="#000" strokeWidth={0.4} />
                      <text x={x} y={y + 0.8} fontSize={2.4} fontWeight="bold" fill="#000" textAnchor="middle">P</text>
                      {linhas.map((l, i) => (
                        <text key={i} x={x + 2.8} y={y - 0.4 + i * 2.4} fontSize={1.8} fill="#000">{l}</text>
                      ))}
                    </g>
                  );
                }
                // Rede EXISTENTE: símbolo próprio + observação do campo ao lado,
                // sem balão de estrutura/esforço (não é projetada).
                if (ehTipoExistente(p.tipo)) {
                  const posT = posicaoTextoPonto(projeto, p);
                  const distT = p.balaoDist ?? 0;
                  const ehTr = ehTipoTrafo(p.tipo);
                  const offLive = arrasto && arrasto.id === p.id && arrasto.key === "bal" ? { dx: arrasto.dx, dy: arrasto.dy } : p.balaoOffset;
                  const angT = offLive ? (Math.atan2(offLive.dy, offLive.dx) * 180) / Math.PI : [-45, -135, 45, 135][posT];
                  const ramoEx = calcRamo(p, x, y, ehTr, true, angT);
                  const temRamo = ehTr || ramoEx.itensEq.length > 0;
                  return (
                    <g key={`pt-${p.id}`}>
                      {ehTr && <g data-camada="MF_POSTE_EXISTENTE">{ramoTrafoJsx(p, x, y, true, ramoEx)}</g>}
                      <PosteExistente
                        x={x} y={y} tipo={p.tipo} observacao={p.observacao}
                        pos={posT} dist={distT}
                        offset={offLive}
                        onClick={() => {
                          if (ignorarClique.current || p.balaoOffset) return;
                          onEditarPonto?.(p.id, { balaoPos: (posT + 1) % 4 });
                        }}
                        onShiftClick={() => onEditarPonto?.(p.id, { balaoDist: (distT + 1) % 3 })}
                        onArrastar={(ev, cdx, cdy) => iniciarArrasto(ev, p.id, "bal", x, y, p.posEquip, { dx: cdx, dy: cdy })}
                        onReset={() => onEditarPonto?.(p.id, { balaoOffset: undefined })}
                      />
                      {temRamo && ramoEquipJsx(p, x, y, ehTr, ramoEx)}
                    </g>
                  );
                }
                const trafo = ehTipoTrafo(p.tipo);
                const e = esforcos?.postes.get(p.id);
                const cod = rotulosEstrutura.get(p.id);
                const tp = acharPoste(p.posteTipo);
                const mostraEsf = mostrarEsforco && e && e.esforcoDaN >= 1 && (e.precisaEstai || e.estais.length > 0);

                // Texto do balão: "alturaM cargaDaN COD" — ex.: "11 400 CE2"
                const alturaM = tp?.alturaM ?? 11;
                const cargaDaN = tp?.cargaDaN ?? (p.capacidadeDaN ?? 400);
                const partesBalao: string[] = [];
                if (mostrarEstrutura) {
                  partesBalao.push(`${alturaM} ${cargaDaN}`);
                  if (cod) partesBalao.push(cod);
                }
                const textoBalao = partesBalao.join(" ");

                // Linhas do balão oblongo (padrão Elektro DIS-NOR-013)
                // Trafo: texto completo do oblongo partido em linhas pelo helper.
                // Poste comum: texto simples em array unitário.
                let balaoLinhas: string[];
                if (trafo && p.trafo) {
                  const estruturaCod = cod ?? "";
                  const textoObl = textoOblongoTrafo(alturaM, cargaDaN, estruturaCod, p.trafo);
                  balaoLinhas = quebrarLinhasOblongo(textoObl, 26);
                } else {
                  // Poste comum: linha estrutural + linha de equipamentos (se houver)
                  const linhaEq = p.equipamentos
                    ? textoEquipamentosPoste(
                        p.equipamentos,
                        qtdAutoEquip(p.id, projeto.trechos),
                      )
                    : "";
                  const textoCompleto = linhaEq
                    ? `${textoBalao} - ${linhaEq}`
                    : textoBalao;
                  balaoLinhas = textoCompleto
                    ? quebrarLinhasOblongo(textoCompleto, 26)
                    : [];
                }

                const pos = p.balaoPos ?? 0;
                const dist = p.balaoDist ?? 0;

                // Direção da rede no poste (para rotacionar triângulo do trafo)
                const offBal = arrasto && arrasto.id === p.id && arrasto.key === "bal" ? { dx: arrasto.dx, dy: arrasto.dy } : p.balaoOffset;
                const angBalaoG = offBal
                  ? (Math.atan2(offBal.dy, offBal.dx) * 180) / Math.PI
                  : [-45, -135, 45, 135][(((p.balaoPos ?? 0) % 4) + 4) % 4];
                const ramo = calcRamo(p, x, y, trafo, false, angBalaoG);
                const { psx, psy } = ramo;

                return (
                  <g key={`pt-${p.id}`} data-camada="MF_POSTE_INSTALAR">
                    {/* Símbolo do poste — DIS-NOR-012 Anexo VIII, r=2 mm */}
                    {trafo ? (
                      /* Transformador "a instalar" — DIS-NOR-012 Anexo VIII:
                         VÉRTICE em (x,y) = centro do poste = fim da rede.
                         BASE paralela à rede, 8 mm na perpendicular (lado sul/baixo).
                         Metade ESQ branca / DIR preta. Círculo do poste por cima. */
                      <>
                        {/* Haste do poste ao trafo + triângulo (norma pág. 89). Clique no triângulo: inverte o lado (sempre perpendicular à rede). */}
                        {ramoTrafoJsx(p, x, y, false, ramo)}
                        {/* === POSTE (circular tubular) centrado em (x,y) — por cima do triângulo === */}
                        <circle cx={x} cy={y} r={2.0} fill="#fff" stroke="#000" strokeWidth={0.4} />
                        <path
                          d={`M ${x} ${y-2.0} A 2.0 2.0 0 0 1 ${x} ${y+2.0} Z`}
                          fill="#000"
                        />
                        <circle cx={x} cy={y} r={2.0} fill="none" stroke="#000" strokeWidth={0.4} />
                        <circle cx={x} cy={y} r={1.2} fill="none" stroke="#000" strokeWidth={0.4} />
                      </>
                    ) : p.tipo === "posteDuploTProposto" ? (
                      <SimboloSvg nome="POSTE_DT_INSTALAR" x={x} y={y} e={2} />
                    ) : (
                      /* Poste circular TUBULAR "a instalar" — DIS-NOR-012 Anexo VIII:
                         dois círculos concêntricos (anel externo r=2 mm, interno r=1,2 mm),
                         metade DIREITA preenchida em preto. */
                      <>
                        {/* Fundo branco do anel externo */}
                        <circle cx={x} cy={y} r={2.0} fill="#fff" stroke="#000" strokeWidth={0.4} />
                        {/* Metade direita preta (norma pág. 86) */}
                        <path
                          d={`M ${x} ${y - 2.0} A 2.0 2.0 0 0 1 ${x} ${y + 2.0} Z`}
                          fill="#000"
                        />
                        {/* Contorno externo redesenhado sobre o preenchimento */}
                        <circle cx={x} cy={y} r={2.0} fill="none" stroke="#000" strokeWidth={0.4} />
                        {/* Anel interno (tubo) — visível sobre branco e sobre preto */}
                        <circle cx={x} cy={y} r={1.2} fill="none" stroke="#000" strokeWidth={0.4} />
                      </>
                    )}

                    {/* Balão oblongo — clique: rodar posição · Shift+clique: ajustar distância */}
                    {balaoLinhas.length > 0 && (
                      <BalaoPosto
                        x={x} y={y}
                        linhas={balaoLinhas}
                        reinstalacao={p.reinstalacao}
                        retirada={p.retirada}
                        observacao={p.observacao}
                        pos={pos}
                        dist={dist}
                        offset={offBal}
                        onClick={() => {
                          if (ignorarClique.current || p.balaoOffset) return;
                          onEditarPonto?.(p.id, { balaoPos: (pos + 1) % 4 });
                        }}
                        onShiftClick={() =>
                          onEditarPonto?.(p.id, { balaoDist: (dist + 1) % 3 })
                        }
                        onArrastar={(ev, cdx, cdy) => iniciarArrasto(ev, p.id, "bal", x, y, p.posEquip, { dx: cdx, dy: cdy })}
                        onReset={() => onEditarPonto?.(p.id, { balaoOffset: undefined })}
                      />
                    )}

                    {ramoEquipJsx(p, x, y, trafo, ramo)}

                    {/* Número do poste (renumeração do projeto) — lado mais livre: longe do balão, do ramo e do esforço */}
                    {mostrarNumeros && ehTipoNumerado(p.tipo) && p.numero?.trim() && (() => {
                      const evitar: number[] = [angBalaoG, ...vizinhosAng(p, x, y)];
                      if (trafo || ramo.itensEq.length) evitar.push((Math.atan2(psy, psx) * 180) / Math.PI);
                      if (mostraEsf) evitar.push(trafo ? (Math.atan2(-psy, -psx) * 180) / Math.PI : 68);
                      let melhorA = 135, melhorS = -1;
                      for (let a = -180; a < 180; a += 45) {
                        const sc = Math.min(...evitar.map((v) => Math.abs(((a - v + 540) % 360) - 180)));
                        if (sc > melhorS + 1e-9) { melhorS = sc; melhorA = a; }
                      }
                      const ar = (melhorA * Math.PI) / 180, ca = Math.cos(ar), sa = Math.sin(ar);
                      const offN = arrasto && arrasto.id === p.id && arrasto.key === "num" ? { dx: arrasto.dx, dy: arrasto.dy } : p.numeroOffset;
                      const larg = (p.numero!.trim().length || 1) * 1.6;
                      const cxN = ca * 3.6 + (ca > 0.3 ? larg / 2 : ca < -0.3 ? -larg / 2 : 0), cyN = sa * 3.6;
                      const longe = offN && Math.hypot(offN.dx, offN.dy) > 5;
                      return (
                        <g
                          style={{ cursor: "move" }}
                          onPointerDown={(ev) => iniciarArrasto(ev, p.id, "num", x, y, undefined, offN ?? { dx: cxN, dy: cyN })}
                          onDoubleClick={() => onEditarPonto?.(p.id, { numeroOffset: undefined })}
                        >
                          <title>Arraste para mover o número · duplo clique: posição padrão</title>
                          {longe && <line x1={x + (offN!.dx / Math.hypot(offN!.dx, offN!.dy)) * 2.4} y1={y + (offN!.dy / Math.hypot(offN!.dx, offN!.dy)) * 2.4} x2={x + offN!.dx - (offN!.dx / Math.hypot(offN!.dx, offN!.dy)) * 1.4} y2={y + offN!.dy - (offN!.dy / Math.hypot(offN!.dx, offN!.dy)) * 1.4} stroke="#000" strokeWidth={0.15} />}
                          <text
                            data-camada="MF_NUMERO"
                            x={offN ? x + offN.dx : x + ca * 3.6} y={(offN ? y + offN.dy : y + sa * 3.6) + 0.9}
                            fontSize={2.6} fontWeight="bold" fill="#000" fontFamily="Arial, sans-serif"
                            textAnchor={offN ? "middle" : ca > 0.3 ? "start" : ca < -0.3 ? "end" : "middle"}
                          >
                            {p.numero!.trim()}
                          </text>
                        </g>
                      );
                    })()}

                    {/* Esforço (se habilitado) */}
                    {mostraEsf && e!.azimuteEsforco === undefined && (
                      <text data-camada="MF_ESFORCO" x={trafo ? x - psx * 3.4 : x + 1.6} y={trafo ? y - psy * 3.4 + 0.7 + (psy < -0.3 ? 1.6 : 0) : y + 4} fontSize={2} fill="#333" textAnchor={trafo ? (psx < -0.3 ? "start" : psx > 0.3 ? "end" : "middle") : "start"}>
                        {Math.round(e!.esforcoDaN)} daN
                      </text>
                    )}
                  </g>
                );
              })}

            {/* Seccionamentos/aterramentos da cerca: por cima de tudo, para as alças de arrasto sempre receberem o clique. */}
            {linhasMm.map((l) => (
              <g key={`mc-${l.id}`}>
                  {l.marcas.map((m0, i) => {
                    const vivo = arrastoMarca && arrastoMarca.id === m0.id ? arrastoMarca : null;
                    if (m0.tipo === "seccionamento") {
                      const m = vivo ? { ...m0, x: vivo.x, y: vivo.y, ang: vivo.ang ?? m0.ang } : m0;
                      return (
                        <g key={`sc-${i}`} data-camada="MF_CERCA_SECCIONAMENTO" transform={`translate(${m.x.toFixed(2)} ${m.y.toFixed(2)}) rotate(${m.ang.toFixed(2)}) scale(0.6)`}>
                          {/* Elo isolante: cápsula com uma argola (anel + ponto) em cada ponta — proporção do desenho do projetista. */}
                          <rect x={-2.5} y={-1.0} width={5.0} height={2.0} rx={1.0} fill="#fff" stroke="#000" strokeWidth={0.28} />
                          <circle cx={-1.5} cy={0} r={0.55} fill="none" stroke="#000" strokeWidth={0.28} />
                          <circle cx={1.5} cy={0} r={0.55} fill="none" stroke="#000" strokeWidth={0.28} />
                          <circle cx={-1.5} cy={0} r={0.12} fill="none" stroke="#000" strokeWidth={0.3} />
                          <circle cx={1.5} cy={0} r={0.12} fill="none" stroke="#000" strokeWidth={0.3} />
                          {/* alça de arrasto (fora do PDF/DXF): desliza pela cerca */}
                          <circle data-sem-dxf="1" cx={0} cy={0} r={4.5} fill="rgba(0,0,0,0)" stroke="none" style={{ cursor: "move" }}
                            onPointerDown={(ev) => arrastarMarca(ev, l, m0)}>
                            <title>Arraste para deslizar pela cerca</title>
                          </circle>
                        </g>
                      );
                    }
                    // Aterramento: haste da cerca até o símbolo; a ponta do símbolo é arrastável (como os equipamentos do poste).
                    const E = 1.5, stub = L_TRACO * E, hasteMm = 2.4;
                    const nx = Math.cos(((m0.ang - 90) * Math.PI) / 180), ny = Math.sin(((m0.ang - 90) * Math.PI) / 180);
                    let ex = m0.x + nx * (hasteMm + stub), ey = m0.y + ny * (hasteMm + stub);
                    if (m0.sim) { ex = m0.x + m0.sim.dx; ey = m0.y + m0.sim.dy; }
                    if (vivo) { ex = vivo.x; ey = vivo.y; }
                    let vx = ex - m0.x, vy = ey - m0.y, len = Math.hypot(vx, vy);
                    if (len < stub + 1) { if (len < 1e-6) { vx = nx; vy = ny; len = 1; } const k = (stub + 1) / len; ex = m0.x + vx * k; ey = m0.y + vy * k; vx = ex - m0.x; vy = ey - m0.y; len = Math.hypot(vx, vy); }
                    const ux = vx / len, uy = vy / len;
                    const angS = (Math.atan2(uy, ux) * 180) / Math.PI;
                    return (
                      <g key={`at-${i}`} data-camada="MF_CERCA_ATERRAMENTO">
                        <line x1={m0.x} y1={m0.y} x2={ex - ux * stub} y2={ey - uy * stub} stroke="#000" strokeWidth={0.28} />
                        <SimboloSvg nome="ATERRAMENTO_INSTALAR" x={ex} y={ey} e={E} sw={0.28} rot={angS} />
                        <circle data-sem-dxf="1" cx={ex} cy={ey} r={3.4} fill="rgba(0,0,0,0)" stroke="none" style={{ cursor: "move" }}
                          onPointerDown={(ev) => arrastarMarca(ev, l, m0)}
                          onDoubleClick={() => onEditarMarcaCerca?.(l.id, m0.id, { sim: undefined })}>
                          <title>Arraste para reposicionar · duplo clique: posição padrão</title>
                        </circle>
                      </g>
                    );
                  })}
              </g>
            ))}
          </g>

          {!cabe && !celulas && (
            <text x={desenho.x + 1} y={desenho.y + desenho.h - 1} fontSize={2.6} fill="#b00">
              ⚠ A rede não cabe nesta escala/folha — aumente a folha ou reduza a escala.
            </text>
          )}

          {/* --- Painel direito: Norte, escala, simbologia, materiais --- */}
          <CaixaLogo x={painel.x} y={painel.y} w={painel.w} logo={projeto.meta.dadosPrancha?.logo} />
          {refSit && geoSit && (
            <PlantaSituacao x={painel.x} y={painel.y + LOGO_TOTAL + 22} w={painel.w} projeto={projeto} destinoPt={refSit} geo={geoSit} />
          )}
          <PainelDireito
            alturaPlanta={refSit ? PLANTA_H : 0}
            x={painel.x}
            y={painel.y + LOGO_TOTAL}
            w={painel.w}
            escala={escala}
            passoM={passoM}
            barraMm={barraMm}
            materiais={materiais}
            linhasLegenda={estilosLinhaUsados}
            temSecc={linhasMm.some((l) => l.marcas.some((m) => m.tipo === "seccionamento"))}
          />

          {/* --- Carimbo (provisório) --- */}
          <Carimbo x={carimbo.x} y={carimbo.y} w={carimbo.w} h={carimbo.h} projeto={projeto} escala={escala} folhaTxt={`${(celulaIdx ?? 0) + 1}/${(celulas?.length ?? 1) + (temCalculo ? paginasCalc.length : 0)}`} />
        </svg>
        )}
        </div>{/* prancha-transform */}
      </div>{/* prancha-papel */}
    </div>,
    document.body,
  );
}

// --------------------------------------------------------------------------
// Painel direito
// --------------------------------------------------------------------------

function PainelDireito({
  x,
  y,
  w,
  escala,
  passoM,
  barraMm,
  materiais,
  alturaPlanta,
  linhasLegenda,
  temSecc,
}: {
  x: number;
  y: number;
  w: number;
  escala: number;
  passoM: number;
  barraMm: number;
  materiais: ResumoMateriais | null;
  alturaPlanta: number;
  linhasLegenda: (typeof ESTILOS_LINHA_PRANCHA)[number][];
  temSecc?: boolean;
}) {
  const extra = (linhasLegenda.length + (temSecc ? 1 : 0)) * 5; // linhas extras na legenda empurram a norma e os materiais
  const bx = x + 24; // início da barra de escala (à direita do Norte)
  const nx = x + 11; // eixo do Norte
  // A planta de situação (se houver) fica entre Norte/escala e a simbologia.
  const by = alturaPlanta ? y + 22 + alturaPlanta - 6 : y + 30; // referência da simbologia (título = by + 12)
  return (
    <g data-camada="MF_LEGENDA">
      {/* Norte (esquerda) */}
      <g>
        <line x1={nx} y1={y + 6} x2={nx} y2={y + 15} stroke="#000" strokeWidth={0.5} />
        <polygon points={`${nx},${y + 4} ${nx - 1.6},${y + 8} ${nx + 1.6},${y + 8}`} fill="#000" />
        <text x={nx} y={y + 19.5} fontSize={3} textAnchor="middle" fill="#000">
          N
        </text>
      </g>

      {/* Escala (direita do Norte) */}
      <text x={bx} y={y + 8} fontSize={2.6} fill="#000">
        Escala 1:{escala}
      </text>
      {barraMm > 0 && (
        <g>
          <rect x={bx} y={y + 11} width={barraMm / 2} height={1.6} fill="#000" />
          <rect x={bx + barraMm / 2} y={y + 11} width={barraMm / 2} height={1.6} fill="#fff" stroke="#000" strokeWidth={0.2} />
          <text x={bx} y={y + 16} fontSize={2.2} fill="#000">
            0
          </text>
          <text x={bx + barraMm} y={y + 16} fontSize={2.2} textAnchor="middle" fill="#000">
            {passoM} m
          </text>
        </g>
      )}

      {/* Simbologia (DIS-NOR-012 Anexo VIII) */}
      <text x={x + 3} y={by + 12} fontSize={2.8} fill="#000">
        Simbologia
      </text>
      {/* Legenda: símbolos reais da norma (mesmas primitivas do DXF) */}
      <text x={x + w - 17} y={by + 15.5} fontSize={1.7} textAnchor="middle" fill="#000">A instalar</text>
      <text x={x + w - 6} y={by + 15.5} fontSize={1.7} textAnchor="middle" fill="#000">Existente</text>
      <g transform={`translate(${x + 3}, ${by + 16})`}>
        {([
          ["Poste circular", "POSTE_CIRC_INSTALAR", "POSTE_CIRC_EXIST"],
          ["Poste duplo T", "POSTE_DT_INSTALAR", "POSTE_DT_EXIST"],
          ["Poste madeira", "POSTE_MAD_INSTALAR", "POSTE_MAD_EXIST"],
          ["Transformador", "TRAFO_INSTALAR", "TRAFO_EXIST"],
          ["Chave-fusível", "CHAVE_FUSIVEL_INSTALAR", "CHAVE_FUSIVEL_EXIST"],
          ["Para-raios", "PARARAIOS_INSTALAR", "PARARAIOS_EXIST"],
          ["Aterramento", "ATERRAMENTO_INSTALAR", "ATERRAMENTO_EXIST"],
        ] as [string, NomeSimbolo, NomeSimbolo][]).map(([rot, ins, ex], i) => (
          <g key={rot} transform={`translate(0, ${5 + i * 6})`}>
            <text x={0} y={0.6} fontSize={1.8} fill="#000">{rot}</text>
            <SimboloSvg nome={ins} x={w - 21} y={0} e={/CHAVE|PARARAIOS|ATERR/.test(ins) ? 0.8 : 1.15} sw={0.25} />
            <SimboloSvg nome={ex} x={w - 11} y={0} e={/CHAVE|PARARAIOS|ATERR/.test(ex) ? 0.8 : 1.15} sw={0.25} />
          </g>
        ))}
        <SimbLinha dy={49} label="Condutor a instalar">
          <line x1={-0.5} y1={-0.8} x2={2.5} y2={-0.8} stroke="#000" strokeWidth={0.5} strokeDasharray="3 2" />
        </SimbLinha>
        <SimbLinha dy={54} label="Tr. reduzida (a instalar)">
          <line x1={-0.5} y1={-0.8} x2={2.5} y2={-0.8} stroke="#000" strokeWidth={0.5} strokeDasharray="1.5 1.5" />
        </SimbLinha>
        <SimbLinha dy={59} label="Condutor existente">
          <line x1={-0.5} y1={-0.8} x2={2.5} y2={-0.8} stroke="#000" strokeWidth={0.3} />
        </SimbLinha>
        <SimbLinha dy={64} label="Estai proposto">
          <line x1={-0.5} y1={-0.5} x2={2} y2={-0.5} stroke="#000" strokeWidth={0.35} strokeDasharray="1.5 0.8" />
          <path d={`M 2 ${-0.5-0.8} A 0.8 0.8 0 0 0 2 ${-0.5+0.8}`} fill="none" stroke="#000" strokeWidth={0.35} />
        </SimbLinha>
        <SimbLinha dy={69} label="Estai existente">
          <line x1={-0.5} y1={-0.5} x2={2} y2={-0.5} stroke="#000" strokeWidth={0.35} />
          <path d={`M 2 ${-0.5-0.8} A 0.8 0.8 0 0 0 2 ${-0.5+0.8}`} fill="none" stroke="#000" strokeWidth={0.35} />
        </SimbLinha>
        <SimbLinha dy={74} label="Resultante R (vetor)">
          <line x1={-0.5} y1={-0.8} x2={2.2} y2={-0.8} stroke="#1a4fd6" strokeWidth={0.5} />
          <polygon points="3.4,-0.8 2,-1.7 2,0.1" fill="#1a4fd6" />
        </SimbLinha>
        {linhasLegenda.map((est, i) => (
          <SimbLinha key={est} dy={79 + i * 5} label={infoEstiloLinha(est).nome}>
            <g transform="translate(-0.5, 0) scale(1)">
              <SimboloLinhaLivre estilo={est} d="M0 -0.8 L3 -0.8" marcas={est === "cerca" ? "M0.2 -0.2 L1.4 -1.4 M1.4 -0.2 L0.2 -1.4 M1.6 -0.2 L2.8 -1.4 M2.8 -0.2 L1.6 -1.4" : ""} />
            </g>
          </SimbLinha>
        ))}
      {temSecc && (
        <SimbLinha dy={79 + linhasLegenda.length * 5} label="Seccionamento de cerca">
          <g transform="translate(1.2, -0.8) scale(0.6)">
            <rect x={-2.5} y={-1.0} width={5.0} height={2.0} rx={1.0} fill="#fff" stroke="#000" strokeWidth={0.28} />
            <circle cx={-1.5} cy={0} r={0.55} fill="none" stroke="#000" strokeWidth={0.28} />
            <circle cx={1.5} cy={0} r={0.55} fill="none" stroke="#000" strokeWidth={0.28} />
            <circle cx={-1.5} cy={0} r={0.12} fill="none" stroke="#000" strokeWidth={0.3} />
            <circle cx={1.5} cy={0} r={0.12} fill="none" stroke="#000" strokeWidth={0.3} />
          </g>
        </SimbLinha>
      )}
      </g>
      <text x={x + 3} y={by + 95 + extra} fontSize={1.8} fill="#888">
        DIS-NOR-012 rev.08 · Anexo VIII
      </text>

      {/* Quadro de materiais */}
      <text x={x + 3} y={by + 103 + extra} fontSize={2.8} fill="#000">
        Materiais
      </text>
      <g transform={`translate(${x + 3}, ${by + 107 + extra})`}>
        {materiais ? (
          <QuadroMateriais w={w - 6} materiais={materiais} />
        ) : (
          <text fontSize={2.2} fill="#888">
            —
          </text>
        )}
      </g>
    </g>
  );
}

/** Traço de uma linha livre na prancha (e na legenda): cor/tracejado por tipo; cerca leva marcas. */
function SimboloLinhaLivre({ estilo, d, marcas }: { estilo: string; d: string; marcas: string }) {
  const traco =
    estilo === "cerca" ? { cor: "#111", w: 0.25, dash: undefined }
    : estilo === "pontoTraco" ? { cor: "#1d4ed8", w: 0.3, dash: "4 1 0.8 1" }
    : estilo === "outro" ? { cor: "#555", w: 0.2, dash: "1.5 1.5" }
    : { cor: "#7a5c1e", w: 0.3, dash: "3 1" };
  return (
    <>
      <path d={d} fill="none" stroke={traco.cor} strokeWidth={traco.w} strokeDasharray={traco.dash} />
      {marcas && <path d={marcas} fill="none" stroke={traco.cor} strokeWidth={0.2} />}
    </>
  );
}

function SimbLinha({ dy, label, children }: { dy: number; label: string; children: ReactNode }) {
  return (
    <g transform={`translate(0, ${dy})`}>
      {children}
      <text x={5} y={0} fontSize={2.2} fill="#000">
        {label}
      </text>
    </g>
  );
}

function QuadroMateriais({ w, materiais }: { w: number; materiais: ResumoMateriais }) {
  const linhas: { rot: string; val: string }[] = [];
  for (const p of materiais.postesPorTipo) linhas.push({ rot: `Poste ${p.rotulo}`, val: String(p.n) });
  for (const e of materiais.estruturas) linhas.push({ rot: e.codigo, val: String(e.n) });
  for (const c of materiais.cabos)
    linhas.push({ rot: `Cabo ${c.codigo}${c.provisorio ? "*" : ""}`, val: `${Math.round(c.comprimentoM)} m` });
  linhas.push({ rot: `Espaçadores${materiais.espacadoresEstimado ? "*" : ""}`, val: String(materiais.espacadores) });
  if (materiais.estais) linhas.push({ rot: "Estais", val: String(materiais.estais) });
  if (materiais.pararaios) linhas.push({ rot: "Para-raios", val: String(materiais.pararaios) });
  if (materiais.estribos) linhas.push({ rot: "Estribos (300 m)", val: String(materiais.estribos) });
  const lh = 3.4;
  return (
    <g>
      {linhas.map((l, i) => (
        <g key={l.rot} transform={`translate(0, ${i * lh})`}>
          <text x={0} y={0} fontSize={2.2} fill="#000">
            {l.rot}
          </text>
          <text x={w} y={0} fontSize={2.2} textAnchor="end" fill="#000">
            {l.val}
          </text>
        </g>
      ))}
      <text x={0} y={linhas.length * lh + 2} fontSize={1.7} fill="#888">
        * estimado / tração provisória
      </text>
    </g>
  );
}

// --------------------------------------------------------------------------
// Balão oblongo de identificação do poste (DIS-NOR-013)
// --------------------------------------------------------------------------

/**
 * Balão oblongo de identificação do poste (DIS-NOR-012 / DIS-NOR-013).
 *
 * Zonas (DIS-NOR-012 simbologia):
 *
 *   [observacao — texto acima do balão, texto livre]
 *   [retirada   — texto acima do balão com "X" (dois traços diagonais finos)]
 *   ┌─────────────────────────────┐
 *   │  linhas[] — INSTALAÇÃO      │  ← sempre presente, sem linha divisória
 *   ├─────────────────────────────┤  ← linha divisória, SÓ se reinstalacao definido
 *   │  reinstalacao — REINSTALAÇÃO│  ← abaixo da linha (opcional)
 *   └─────────────────────────────┘
 *
 * Retirada: "X" feito com dois traços diagonais finos cruzando o texto (DIS-NOR-012).
 * Observação/retirada ficam imediatamente acima do oblongo (~1 mm de folga).
 *
 * pos: 0=cima-dir, 1=cima-esq, 2=baixo-dir, 3=baixo-esq
 * dist: 0=normal, 1=médio, 2=longe  (Shift+clique cicla)
 * Clique no balão para ciclar a posição; Shift+clique para ajustar distância.
 */
function BalaoPosto({
  x, y, linhas, reinstalacao, retirada, observacao, pos, dist, onClick, onShiftClick,
  offset, onArrastar, onReset,
}: {
  x: number; y: number;
  linhas: string[];
  reinstalacao?: string;
  retirada?: string;
  observacao?: string;
  pos: number;
  dist: number;
  onClick: () => void;
  onShiftClick: () => void;
  /** Posição livre (centro do balão em relação ao poste, mm de papel). */
  offset?: { dx: number; dy: number };
  /** Início do arrasto; recebe o centro atual do balão relativo ao poste. */
  onArrastar?: (ev: React.PointerEvent, cdx: number, cdy: number) => void;
  onReset?: () => void;
}) {
  const fontSize = 2.2;
  const lh = 2.6;        // espaçamento entre linhas dentro do oblongo (mm)
  const aboveLh = 2.6;   // espaçamento das linhas acima do oblongo
  const paddingV = 1.0;  // margem vertical interna topo/fundo
  const divH = 0.25;     // espessura da linha divisória

  // Linhas de reinstalação (quebradas pelo mesmo limite)
  const linhasReinst = reinstalacao ? quebrarLinhasOblongo(reinstalacao, 26) : [];

  // Linhas de observação
  const obsLinhas: string[] = observacao
    ? observacao.split("\n").map((l) => l.trim()).filter(Boolean)
    : [];

  // Largura do oblongo: linha mais longa entre instalação + reinstalação + acima
  const cadidatas = [...linhas, ...linhasReinst];
  if (retirada) cadidatas.push(retirada);
  obsLinhas.forEach((l) => cadidatas.push(l));
  const bw = Math.max(...cadidatas.map((l) => l.length * 1.35 + 3), 10);

  // Altura do oblongo
  const bhInst = paddingV + lh * linhas.length + paddingV;
  const bhReinst = linhasReinst.length > 0
    ? divH + paddingV + lh * linhasReinst.length + paddingV
    : 0;
  const bh = bhInst + bhReinst;

  const rx = 2.0;
  // Factor de distância: 0=normal, 1=médio(~1.65×), 2=longe(~2.5×)
  const distFactor = [1.0, 1.65, 2.5][dist % 3];
  const offX = 8 * distFactor;
  const offY = 6 * distFactor;

  // Centro do oblongo por posição
  const configs = [
    { bx: x + offX + bw / 2, by: y - offY - bh },
    { bx: x - offX - bw / 2, by: y - offY - bh },
    { bx: x + offX + bw / 2, by: y + offY / 2 },
    { bx: x - offX - bw / 2, by: y + offY / 2 },
  ];
  let { bx, by } = configs[pos % 4];
  if (offset) { bx = x + offset.dx; by = y + offset.dy - bh / 2; }

  // Linha de chamada: canto mais próximo do poste (posição livre: o ponto de contorno mais próximo)
  const leaderCorners = [
    { lx: bx - bw / 2, ly: by + bh },
    { lx: bx + bw / 2, ly: by + bh },
    { lx: bx - bw / 2, ly: by },
    { lx: bx + bw / 2, ly: by },
  ];
  let { lx, ly } = leaderCorners[pos % 4];
  if (offset) {
    const cand = [
      ...leaderCorners,
      { lx: bx, ly: by }, { lx: bx, ly: by + bh }, { lx: bx - bw / 2, ly: by + bh / 2 }, { lx: bx + bw / 2, ly: by + bh / 2 },
    ];
    let dMin = Infinity;
    for (const c of cand) {
      const d = Math.hypot(c.lx - x, c.ly - y);
      if (d < dMin) { dMin = d; lx = c.lx; ly = c.ly; }
    }
  }

  // Y dos textos dentro do oblongo
  const yInst0 = by + paddingV + fontSize;
  const yDivisoria = by + bhInst;
  const yReinst0 = yDivisoria + divH + paddingV + fontSize;

  // Posicionamento compacto dos textos acima do oblongo:
  // o último item acima fica a 1 mm do topo do oblongo (by).
  const gapAcima = 1.0;
  const nAcima = obsLinhas.length + (retirada ? 1 : 0);
  // baseline do ÚLTIMO item acima = by - gapAcima
  // baseline do item i (de cima para baixo) = by - gapAcima - (nAcima - 1 - i) * aboveLh
  const yAcima = (i: number) => by - gapAcima - (nAcima - 1 - i) * aboveLh;

  return (
    <g data-camada="MF_BALAO"
      onClick={(e) => { if (e.shiftKey) { e.stopPropagation(); onShiftClick(); } else { onClick(); } }}
      onPointerDown={(e) => { if (!e.shiftKey) onArrastar?.(e, bx - x, by + bh / 2 - y); }}
      onDoubleClick={() => onReset?.()}
      style={{ cursor: "move" }}
    >
      <title>Arraste para posicionar · clique: trocar de canto · Shift+clique: distância · duplo clique: posição padrão</title>

      {/* ── Textos acima do oblongo ── */}

      {/* Observação (texto livre, sem marcação especial) */}
      {obsLinhas.map((linha, i) => (
        <text
          key={`obs-${i}`}
          x={bx} y={yAcima(i)}
          fontSize={fontSize} textAnchor="middle"
          fill="#000" fontFamily="Arial, sans-serif"
        >
          {linha}
        </text>
      ))}

      {/* Retirada: texto normal + "X" de dois traços diagonais finos (DIS-NOR-012) */}
      {retirada && (() => {
        const yr = yAcima(obsLinhas.length);
        // Caixa aproximada do texto (capitals + descenders)
        const rw = retirada.length * 1.35 + 2;
        const xt = bx - rw / 2;
        const xb = bx + rw / 2;
        const ytop = yr - fontSize * 0.82; // topo dos maiúsculos
        const ybot = yr + fontSize * 0.18; // linha de base
        return (
          <g>
            <text
              x={bx} y={yr}
              fontSize={fontSize} textAnchor="middle"
              fill="#000" fontFamily="Arial, sans-serif"
            >
              {retirada}
            </text>
            {/* X: traço superior-esq → inferior-dir */}
            <line x1={xt} y1={ytop} x2={xb} y2={ybot} stroke="#000" strokeWidth={0.22} />
            {/* X: traço superior-dir → inferior-esq */}
            <line x1={xb} y1={ytop} x2={xt} y2={ybot} stroke="#000" strokeWidth={0.22} />
          </g>
        );
      })()}

      {/* ── Linha de chamada (leader) ── */}
      <line x1={x} y1={y} x2={lx} y2={ly} stroke="#000" strokeWidth={0.25} />

      {/* ── Oblongo ── */}
      <rect
        x={bx - bw / 2} y={by}
        width={bw} height={bh}
        rx={rx} ry={rx}
        fill="#fff" stroke="#000" strokeWidth={0.3}
      />

      {/* INSTALAÇÃO — todas as linhas, mesma fonte */}
      {linhas.map((linha, i) => (
        <text
          key={`inst-${i}`}
          x={bx} y={yInst0 + i * lh}
          fontSize={fontSize} textAnchor="middle"
          fill="#000" fontFamily="Arial, sans-serif" fontWeight="bold"
        >
          {linha}
        </text>
      ))}

      {/* Linha divisória + REINSTALAÇÃO (só quando preenchida) */}
      {linhasReinst.length > 0 && (
        <>
          <line
            x1={bx - bw / 2 + 1} y1={yDivisoria}
            x2={bx + bw / 2 - 1} y2={yDivisoria}
            stroke="#000" strokeWidth={0.22}
          />
          {linhasReinst.map((linha, i) => (
            <text
              key={`reinst-${i}`}
              x={bx} y={yReinst0 + i * lh}
              fontSize={fontSize} textAnchor="middle"
              fill="#000" fontFamily="Arial, sans-serif" fontWeight="bold"
            >
              {linha}
            </text>
          ))}
        </>
      )}
    </g>
  );
}

// --------------------------------------------------------------------------
// Rótulo de trecho: cabo rotacionado + espaçadores + distância (DIS-NOR-012 Anexo VIII)
// --------------------------------------------------------------------------

/**
 * Renderiza sobre um trecho:
 * - Label do cabo acima da linha (rotacionado, formato "3xA35P(14,05) - 15 kV")
 * - Marcas de espaçador perpendiculares à linha
 * - Distância em metros + contagem de espaçadores abaixo da linha
 */
function TrechoVao({
  ax, ay, bx, by, cabo, fases, distM, nEsp, offset, onPointerDown, onReset,
}: {
  ax: number; ay: number; bx: number; by: number;
  cabo: string; fases: 1 | 2 | 3; distM: number; nEsp: number;
  offset?: { dx: number; dy: number };
  onPointerDown?: (ev: React.PointerEvent) => void;
  onReset?: () => void;
}) {
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  // Ângulo da linha em graus; normalizado para texto nunca ficar de cabeça para baixo
  let angle = Math.atan2(by - ay, bx - ax) * 180 / Math.PI;
  if (angle > 90) angle -= 180;
  if (angle < -90) angle += 180;

  // Label do condutor: "3xA35P(7,94) - 15 kV" (coberto) ou "3xS04 - 13,8 kV" (nu)
  const cableLabel = rotuloCondutor(cabo, fases);
  const nu = ehCaboNu(cabo);

  const bw = Math.max(cableLabel.length * 1.1 + 2, 14);
  const bh = 3.2;

  return (
    <g transform={offset ? `translate(${offset.dx}, ${offset.dy})` : undefined}>
    <g
      data-camada="MF_VAOS"
      transform={`rotate(${angle}, ${mx}, ${my})`}
      style={{ cursor: "move" }}
      onPointerDown={onPointerDown}
      onDoubleClick={onReset}
    >
      <title>Arraste para mover o texto do vão · duplo clique: posição padrão</title>
      {/* Label do cabo: acima da linha, próximo (offset 3 mm) */}
      <rect
        x={mx - bw / 2} y={my - 3 - bh}
        width={bw} height={bh}
        rx={1.0} ry={1.0}
        fill="#fff" stroke="#c00" strokeWidth={0.35}
      />
      <text
        x={mx} y={my - 3 - bh / 2 + 0.75}
        fontSize={1.8} textAnchor="middle"
        fill="#c00" fontFamily="Arial, sans-serif"
      >
        {cableLabel}
      </text>

      {/* Distância (e espaçadores, só na rede compacta): abaixo da linha */}
      <text x={mx} y={my + 3.5}
        fontSize={1.7} textAnchor="middle"
        fill="#444" fontFamily="Arial, sans-serif"
      >
        {nu ? `${distM} m` : `${distM} m  (${nEsp} espaçadores)`}
      </text>
    </g>
    </g>
  );
}

/** Rede EXISTENTE: descrição do condutor ao longo do trecho, texto simples (sem pílula) — norma p.79/94. */
function TrechoTextoExistente({
  ax, ay, bx, by, texto, offset, onPointerDown, onReset,
}: {
  ax: number; ay: number; bx: number; by: number; texto: string;
  offset?: { dx: number; dy: number };
  onPointerDown?: (ev: React.PointerEvent) => void;
  onReset?: () => void;
}) {
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  let angle = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
  if (angle > 90) angle -= 180;
  if (angle < -90) angle += 180;
  return (
    <g transform={offset ? `translate(${offset.dx}, ${offset.dy})` : undefined}>
      <g
        data-camada="MF_TEXTO_EXISTENTE"
        transform={`rotate(${angle}, ${mx}, ${my})`}
        style={{ cursor: "move" }}
        onPointerDown={onPointerDown}
        onDoubleClick={onReset}
      >
        <title>Arraste para mover o texto · duplo clique: posição padrão</title>
        <text x={mx} y={my - 1.6} fontSize={2} textAnchor="middle" fill="#000" fontFamily="Arial, sans-serif">
          {texto}
        </text>
      </g>
    </g>
  );
}

// --------------------------------------------------------------------------
// Carimbo (provisório — DIS-NOR-012 Anexo I a validar)
// --------------------------------------------------------------------------


/** Símbolo da norma (DIS-NOR-012 Anexo VIII) em SVG — mesmas primitivas do DXF. `e` = mm por unidade. */
function SimboloSvg({ nome, x, y, e = 2, sw = 0.4, rot = 0 }: { nome: NomeSimbolo; x: number; y: number; e?: number; sw?: number; rot?: number }) {
  return (
    <g data-simbolo={nome} data-cx={x} data-cy={y} data-e={e} transform={rot ? `rotate(${rot.toFixed(2)}, ${x}, ${y})` : undefined}>
      {SIMBOLOS[nome].map((pr, i) => {
        if (pr.k === "c")
          return <circle key={i} cx={x + (pr.cx ?? 0) * e} cy={y - (pr.cy ?? 0) * e} r={pr.r * e} fill="#fff" stroke="#000" strokeWidth={sw} />;
        if (pr.k === "l")
          return <line key={i} x1={x + pr.a[0] * e} y1={y - pr.a[1] * e} x2={x + pr.b[0] * e} y2={y - pr.b[1] * e} stroke="#000" strokeWidth={sw} />;
        const pts = pr.pts.map(([px, py]) => `${x + px * e},${y - py * e}`).join(" ");
        if (pr.k === "f") return <polygon key={i} points={pts} fill="#000" stroke="none" />;
        return pr.fechada
          ? <polygon key={i} points={pts} fill="#fff" stroke="#000" strokeWidth={sw} strokeLinejoin="round" />
          : <polyline key={i} points={pts} fill="none" stroke="#000" strokeWidth={sw} strokeLinejoin="round" />;
      })}
    </g>
  );
}

/**
 * Poste/equipamento EXISTENTE na prancha: símbolo sem preenchimento (r = 2 mm) e,
 * ao lado, a observação descrita em campo (ex.: "11200 N1"). Só informação.
 */
function PosteExistente({
  x, y, tipo, observacao, pos, dist, onClick, onShiftClick, offset, onArrastar, onReset,
}: {
  x: number; y: number; tipo: TipoPonto; observacao?: string;
  pos: number; dist: number; onClick: () => void; onShiftClick: () => void;
  offset?: { dx: number; dy: number };
  onArrastar?: (ev: React.PointerEvent, cdx: number, cdy: number) => void;
  onReset?: () => void;
}) {
  // Transformador existente = poste existente + haste + triângulo (desenhados à parte, como no proposto).
  const nomeSimb = ehTipoTrafo(tipo) ? "POSTE_CIRC_EXIST" : simboloDoTipo(tipo);
  const simbolo = nomeSimb ? (
    <SimboloSvg nome={nomeSimb} x={x} y={y} e={2} />
  ) : (
    <circle cx={x} cy={y} r={2.0} fill="#fff" stroke="#000" strokeWidth={0.4} />
  );
  const linhas = quebrarObservacao(observacao, 18, 4);
  // Texto ao lado do símbolo — posição como a do balão: 0 cima-dir · 1 cima-esq · 2 baixo-dir · 3 baixo-esq.
  const LH = 2.3;
  const d = 3.2 + dist * 2.5;
  const dir = pos === 0 || pos === 2;
  const cima = pos === 0 || pos === 1;
  let tx = dir ? x + d : x - d;
  let yBase = (i: number) =>
    cima ? y - d + 0.8 - (linhas.length - 1 - i) * LH : y + d + 1.6 + i * LH;
  let ancora: "start" | "end" | "middle" = dir ? "start" : "end";
  // Posição livre: bloco de texto centrado em (x+dx, y+dy), com linha de chamada se ficar longe.
  const larg = Math.max(0, ...linhas.map((l) => l.length)) * 1.05;
  const alt = linhas.length * LH;
  let chamada: { x1: number; y1: number; x2: number; y2: number } | null = null;
  if (offset) {
    const cx = x + offset.dx, cy = y + offset.dy;
    tx = cx; ancora = "middle";
    yBase = (i) => cy - alt / 2 + LH * 0.8 + i * LH;
    const px = Math.min(Math.max(x, cx - larg / 2), cx + larg / 2);
    const py = Math.min(Math.max(y, cy - alt / 2), cy + alt / 2);
    const dd = Math.hypot(px - x, py - y);
    if (dd > 3.2) chamada = { x1: x + ((px - x) / dd) * 2, y1: y + ((py - y) / dd) * 2, x2: px, y2: py };
  }
  return (
    <g data-camada="MF_POSTE_EXISTENTE"
      onClick={(e) => { if (e.shiftKey) { e.stopPropagation(); onShiftClick(); } else { onClick(); } }}
      onPointerDown={(e) => {
        if (e.shiftKey || linhas.length === 0) return;
        const cdx = offset ? offset.dx : (tx + (ancora === "start" ? larg / 2 : ancora === "end" ? -larg / 2 : 0)) - x;
        const cdy = offset ? offset.dy : (yBase(0) + yBase(linhas.length - 1)) / 2 - 0.6 - y;
        onArrastar?.(e, cdx, cdy);
      }}
      onDoubleClick={() => onReset?.()}
      style={{ cursor: "pointer" }}
    >
      <title>Arraste o texto para posicionar · clique: trocar de canto · Shift+clique: distância · duplo clique: posição padrão</title>
      {chamada && <line x1={chamada.x1} y1={chamada.y1} x2={chamada.x2} y2={chamada.y2} stroke="#000" strokeWidth={0.2} />}
      {simbolo}
      {linhas.map((l, i) => (
        <text key={i} data-camada="MF_TEXTO_EXISTENTE" x={tx} y={yBase(i)} fontSize={2} fill="#000" textAnchor={ancora}>
          {l}
        </text>
      ))}
    </g>
  );
}
