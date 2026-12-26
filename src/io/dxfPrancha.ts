import type { LatLng, Projeto } from "../domain/model";
import { ehTipoExistente, ehTipoTrafo } from "../domain/model";
import { quebrarObservacao } from "../domain/observacao";
import { trechoEhExistente } from "../domain/trechos";
import type { RedeEsforcos } from "../domain/esforco";
import type { ResumoMateriais } from "../domain/materiais";
import {
  bboxProjeto,
  layoutFolha,
  passoEscalaM,
  projecaoNaFolha,
  trafoProximoDaArea,
  type FolhaId,
  type Orientacao,
} from "../domain/prancha";
import type { AreaBdgd } from "../domain/model";
import { acharPoste } from "../domain/postes-catalogo";
import { SIMBOLOS, codigoPosteNorma, simboloDoTipo, type NomeSimbolo, type Prim } from "../domain/simbologia";

/**
 * DXF da PRANCHA (B6) — a folha formatada, em milímetros de papel.
 *
 * A norma pede a prancha em **DXF e PDF** (o PDF sai pela impressão do
 * navegador). Este DXF é a **folha 1:1 em mm**: moldura, a rede já em escala,
 * postes/rótulos/estai, Norte, escala gráfica, simbologia (DIS-NOR-012 Anexo
 * VIII) e o quadro de materiais, mais o espaço reservado de carimbo/aprovação.
 * Usa o MESMO layout/projeção do SVG (`domain/prancha.ts`), então a folha
 * impressa e o DXF batem. É o complemento do `io/dxf.ts` (aquele é o cadastro
 * georreferenciado em UTM; este é a folha desenhada).
 *
 * DXF R12 (AC1009) escrito à mão, unidades em mm. Eixo Y do DXF cresce pra
 * CIMA; as coordenadas de página vêm com Y pra baixo, então invertemos com
 * `fy(y) = H - y`.
 */

interface ParamsPrancha {
  projeto: Projeto;
  esforcos: RedeEsforcos | null;
  rotulosEstrutura: Map<string, string>;
  materiais: ResumoMateriais | null;
  folha: FolhaId;
  orientacao: Orientacao;
  escala: number;
  /** Área BDGD do projeto (rede existente). */
  areaBdgd?: AreaBdgd;
}

// Camadas do DXF da folha.
const CAM: Record<string, { nome: string; cor: number; ltype?: string }> = {
  moldura: { nome: "MF_MOLDURA", cor: 7 },
  rede: { nome: "MF_REDE", cor: 7, ltype: "MF_TRACEJADA" },        // Rede a instalar — tracejada (DIS-NOR-012 Anexo VIII)
  redeReduzida: { nome: "MF_REDE_REDUZIDA", cor: 7, ltype: "MF_TRACEJADA" }, // idem
  redeExistente: { nome: "MF_REDE_EXISTENTE", cor: 8 }, // Rede existente BDGD — cinza (cor 8)
  redeExistenteProj: { nome: "MF_REDE_EXIST_LEVANT", cor: 7 }, // Rede existente do levantamento (app) — preto/branco
  posteExistente: { nome: "MF_POSTE_EXISTENTE", cor: 7 },
  textoExistente: { nome: "MF_TEXTO_EXISTENTE", cor: 7 },
  trafoExistente: { nome: "MF_TRAFO_EXISTENTE", cor: 8 }, // Trafo existente BDGD — cinza
  poste: { nome: "MF_POSTE", cor: 7 },
  trafo: { nome: "MF_TRAFO", cor: 7 },
  estai: { nome: "MF_ESTAI", cor: 7 },
  numero: { nome: "MF_NUMERO", cor: 7 },
  estrutura: { nome: "MF_ESTRUTURA", cor: 1 },
  balao: { nome: "MF_BALAO", cor: 1 }, // pílula = "a instalar" (norma pág. 76)
  esforco: { nome: "MF_ESFORCO", cor: 8 },
  cota: { nome: "MF_COTAS", cor: 7 },
  carimbo: { nome: "MF_CARIMBO", cor: 7 },
} as const;

function rec(code: number, value: string | number): string {
  return `${code}\n${value}\n`;
}
function nn(v: number): string {
  return v.toFixed(3);
}

export function gerarDxfPrancha(p: ParamsPrancha): string {
  const L = layoutFolha(p.folha, p.orientacao);
  const H = L.H;
  const fy = (y: number) => H - y; // página (y↓) → DXF (y↑)

  const bbox = bboxProjeto(p.projeto);
  const proj = projecaoNaFolha(bbox, p.escala, L.desenho);

  let ent = "";

  const line = (cam: string, x1: number, y1: number, x2: number, y2: number) =>
    (ent +=
      rec(0, "LINE") + rec(8, cam) +
      rec(10, nn(x1)) + rec(20, nn(fy(y1))) + rec(30, "0.0") +
      rec(11, nn(x2)) + rec(21, nn(fy(y2))) + rec(31, "0.0"));

  const circle = (cam: string, cx: number, cy: number, r: number) =>
    (ent += rec(0, "CIRCLE") + rec(8, cam) + rec(10, nn(cx)) + rec(20, nn(fy(cy))) + rec(30, "0.0") + rec(40, nn(r)));

  const rect = (cam: string, x: number, y: number, w: number, h: number) => {
    line(cam, x, y, x + w, y);
    line(cam, x + w, y, x + w, y + h);
    line(cam, x + w, y + h, x, y + h);
    line(cam, x, y + h, x, y);
  };

  // halign: 0=esq 1=centro 2=dir. valign fixo em baseline (0).
  const text = (cam: string, x: number, y: number, h: number, s: string, halign = 0) => {
    ent +=
      rec(0, "TEXT") + rec(8, cam) +
      rec(10, nn(x)) + rec(20, nn(fy(y))) + rec(30, "0.0") +
      rec(40, nn(h)) + rec(1, s) + rec(72, halign) +
      rec(11, nn(x)) + rec(21, nn(fy(y))) + rec(31, "0.0");
  };


  // Símbolo da norma como INSERT de bloco (coordenadas de página; y↓ → DXF y↑).
  const usados = new Set<NomeSimbolo>();
  const inserir = (nome: NomeSimbolo, cam: string, x: number, y: number, esc: number) => {
    usados.add(nome);
    ent +=
      rec(0, "INSERT") + rec(8, cam) + rec(2, nome) +
      rec(10, nn(x)) + rec(20, nn(fy(y))) + rec(30, "0.0") +
      rec(41, nn(esc)) + rec(42, nn(esc)) + rec(43, nn(esc));
  };

  // Pílula ("a instalar", norma pág. 76) centrada em (cx,cy) de página.
  const pilula = (cam: string, cx: number, cy: number, w: number, h: number) => {
    const r = h / 2;
    const x0 = cx - w / 2 + r;
    const x1 = cx + w / 2 - r;
    const yc = fy(cy);
    ent += rec(0, "LINE") + rec(8, cam) + rec(10, nn(x0)) + rec(20, nn(yc + r)) + rec(30, "0.0") + rec(11, nn(x1)) + rec(21, nn(yc + r)) + rec(31, "0.0");
    ent += rec(0, "LINE") + rec(8, cam) + rec(10, nn(x0)) + rec(20, nn(yc - r)) + rec(30, "0.0") + rec(11, nn(x1)) + rec(21, nn(yc - r)) + rec(31, "0.0");
    ent += rec(0, "ARC") + rec(8, cam) + rec(10, nn(x1)) + rec(20, nn(yc)) + rec(30, "0.0") + rec(40, nn(r)) + rec(50, "270.0") + rec(51, "90.0");
    ent += rec(0, "ARC") + rec(8, cam) + rec(10, nn(x0)) + rec(20, nn(yc)) + rec(30, "0.0") + rec(40, nn(r)) + rec(50, "90.0") + rec(51, "270.0");
  };
  const larguraTexto = (s: string, h: number) => s.length * h * 0.62;

  // --- Moldura + divisórias ---
  rect(CAM.moldura.nome, L.moldura.x, L.moldura.y, L.moldura.w, L.moldura.h);
  line(CAM.moldura.nome, L.painel.x, L.moldura.y, L.painel.x, L.carimbo.y);
  line(CAM.moldura.nome, L.moldura.x, L.carimbo.y, L.moldura.x + L.moldura.w, L.carimbo.y);

  // --- Área de desenho ---
  const porId = new Map(p.projeto.pontos.map((pt) => [pt.id, pt]));

  if (bbox) {
    // Rede existente BDGD (camadas MF_REDE_EXISTENTE / MF_TRAFO_EXISTENTE).
    if (p.areaBdgd) {
      for (const seg of p.areaBdgd.segmentosMT) {
        const [x1, y1] = proj.toXY(seg.de);
        const [x2, y2] = proj.toXY(seg.ate);
        line(CAM.redeExistente.nome, x1, y1, x2, y2);
      }
      const fonteP = p.projeto.pontos.find((pt) => pt.ehFonte);
      const trafoProximo = trafoProximoDaArea(p.areaBdgd, fonteP?.wgs84);
      if (trafoProximo) {
        const [tx, ty] = proj.toXY(trafoProximo.wgs84);
        circle(CAM.trafoExistente.nome, tx, ty, 2.0);
        circle(CAM.trafoExistente.nome, tx, ty, 0.8);
        const lbl = trafoProximo.label;
        if (lbl) text(CAM.trafoExistente.nome, tx + 2.5, ty, 2.2, lbl);
      }
    }

    // Trechos propostos (MF_REDE / MF_REDE_REDUZIDA).
    for (const t of p.projeto.trechos) {
      const caminho =
        t.caminho && t.caminho.length >= 2
          ? t.caminho
          : ([porId.get(t.dePontoId ?? "")?.wgs84, porId.get(t.aPontoId ?? "")?.wgs84].filter(
              Boolean,
            ) as LatLng[]);
      if (caminho.length < 2) continue;
      const cam = trechoEhExistente(t, porId)
        ? CAM.redeExistenteProj.nome
        : t.tracaoReduzida ? CAM.redeReduzida.nome : CAM.rede.nome;
      for (let i = 0; i + 1 < caminho.length; i++) {
        const [x1, y1] = proj.toXY(caminho[i]);
        const [x2, y2] = proj.toXY(caminho[i + 1]);
        line(cam, x1, y1, x2, y2);
      }
    }

    // Estais.
    if (p.esforcos) {
      for (const pt of p.projeto.pontos) {
        const e = p.esforcos.postes.get(pt.id);
        if (!e || e.estais.length === 0) continue;
        const [px, py] = proj.toXY(pt.wgs84);
        for (const es of e.estais) {
          const [ax, ay] = proj.toXY(es.ate);
          line(CAM.estai.nome, px, py, ax, ay);
          rect(CAM.estai.nome, ax - 0.7, ay - 0.7, 1.4, 1.4); // âncora
        }
      }
    }

    // Postes + rótulos (símbolos da norma: existente = contorno; a instalar = meia face cheia).
    const ESC_SIMBOLO = 1.5; // mm de papel por unidade do símbolo
    for (const pt of p.projeto.pontos) {
      const [x, y] = proj.toXY(pt.wgs84);
      const simb = simboloDoTipo(pt.tipo);
      if (ehTipoExistente(pt.tipo)) {
        // Rede existente: só o símbolo + texto do campo ao lado (sem número/estrutura/esforço).
        const cam = ehTipoTrafo(pt.tipo) ? CAM.trafoExistente.nome : CAM.posteExistente.nome;
        if (simb) inserir(simb, cam, x, y, ESC_SIMBOLO);
        quebrarObservacao(pt.observacao, 18, 4).forEach((l, i) =>
          text(CAM.textoExistente.nome, x + 2.6, y - 0.4 + i * 2.2, 1.8, l),
        );
        continue;
      }
      if (simb) inserir(simb, ehTipoTrafo(pt.tipo) ? CAM.trafo.nome : CAM.poste.nome, x, y, ESC_SIMBOLO);
      else circle(CAM.poste.nome, x, y, 0.9); // genérico / outro
      if (pt.numero && !ehTipoExistente(pt.tipo)) text(CAM.numero.nome, x + 2.2, y - 1.8, 2.8, pt.numero);
      // Pílula (a instalar): "<código do poste> - <estrutura>" (norma pág. 77/78).
      const tp = acharPoste(pt.posteTipo);
      const codPoste = tp ? codigoPosteNorma(tp.alturaM, tp.cargaDaN, tp.secao === "duploT") : "";
      const cod = p.rotulosEstrutura.get(pt.id);
      const txtPilula = [codPoste, cod].filter(Boolean).join(" - ");
      let yy = y + 4.2;
      if (txtPilula) {
        const hT = 2;
        const w = larguraTexto(txtPilula, hT) + 3;
        pilula(CAM.balao.nome, x + 2.2 + w / 2, yy, w, hT + 1.6);
        text(CAM.estrutura.nome, x + 2.2 + w / 2, yy + hT / 2 - 0.1, hT, txtPilula, 1);
        yy += 4.4;
      }
      const e = p.esforcos?.postes.get(pt.id);
      const mostraEsf = e && e.esforcoDaN >= 1 && (e.precisaEstai || e.estais.length > 0);
      if (mostraEsf) text(CAM.esforco.nome, x + 2.2, yy, 2, `${Math.round(e!.esforcoDaN)} daN`);
    }
  } else {
    text(CAM.cota.nome, L.desenho.x + L.desenho.w / 2, L.desenho.y + L.desenho.h / 2, 4, "Sem pontos", 1);
  }

  // --- Painel direito ---
  const pnl = L.painel;
  const cx = pnl.x + pnl.w / 2;
  // Norte.
  line(CAM.cota.nome, cx, pnl.y + 5, cx, pnl.y + 15);
  line(CAM.cota.nome, cx, pnl.y + 4, cx - 1.6, pnl.y + 8);
  line(CAM.cota.nome, cx, pnl.y + 4, cx + 1.6, pnl.y + 8);
  text(CAM.cota.nome, cx, pnl.y + 20, 3, "N", 1);
  // Escala.
  const by = pnl.y + 30;
  text(CAM.cota.nome, pnl.x + 3, by - 3, 2.6, `Escala 1:${p.escala}`);
  const barraMaxMm = pnl.w - 12;
  const passoM = passoEscalaM(barraMaxMm, p.escala);
  const barraMm = (passoM * 1000) / p.escala;
  const bx = pnl.x + 6;
  if (barraMm > 0) {
    rect(CAM.cota.nome, bx, by, barraMm, 1.6);
    line(CAM.cota.nome, bx + barraMm / 2, by, bx + barraMm / 2, by + 1.6);
    text(CAM.cota.nome, bx, by + 5, 2.2, "0");
    text(CAM.cota.nome, bx + barraMm, by + 5, 2.2, `${passoM} m`, 1);
  }
  // Simbologia (DIS-NOR-012 Anexo VIII): blocos reais da norma.
  text(CAM.carimbo.nome, pnl.x + 3, by + 12, 2.8, "Simbologia");
  text(CAM.carimbo.nome, pnl.x + 25, by + 17, 1.5, "A instalar", 1);
  text(CAM.carimbo.nome, pnl.x + 37, by + 17, 1.5, "Existente", 1);
  const linhasSimb: [string, NomeSimbolo, NomeSimbolo | null][] = [
    ["Poste circular", "POSTE_CIRC_INSTALAR", "POSTE_CIRC_EXIST"],
    ["Poste duplo T", "POSTE_DT_INSTALAR", "POSTE_DT_EXIST"],
    ["Poste madeira", "POSTE_MAD_INSTALAR", "POSTE_MAD_EXIST"],
    ["Transformador", "TRAFO_INSTALAR", "TRAFO_EXIST"],
  ];
  linhasSimb.forEach(([r, i, e], k) => {
    const yy = by + 24 + k * 8;
    inserir(i, CAM.carimbo.nome, pnl.x + 25, yy, 1.4);
    if (e) inserir(e, CAM.carimbo.nome, pnl.x + 37, yy, 1.4);
    text(CAM.carimbo.nome, pnl.x + 3, yy + 0.6, 1.6, r);
  });
  const yRede = by + 24 + linhasSimb.length * 8 + 1;
  line(CAM.rede.nome, pnl.x + 20, yRede, pnl.x + 30, yRede);
  line(CAM.redeExistenteProj.nome, pnl.x + 32, yRede, pnl.x + 42, yRede);
  text(CAM.carimbo.nome, pnl.x + 3, yRede + 0.6, 1.6, "Condutor");
  pilula(CAM.balao.nome, pnl.x + 31, yRede + 7, 14, 3.4);
  text(CAM.carimbo.nome, pnl.x + 3, yRede + 7.6, 1.6, "A instalar");
  text(CAM.carimbo.nome, pnl.x + 3, yRede + 13, 1.4, "DIS-NOR-012 rev.08 Anexo VIII");
  // Materiais.
  const yMat = yRede + 22;
  text(CAM.carimbo.nome, pnl.x + 3, yMat, 2.8, "Materiais");
  const linhas = linhasMateriais(p.materiais);
  linhas.forEach((l, i) => {
    const yy = yMat + 5 + i * 3.4;
    text(CAM.carimbo.nome, pnl.x + 3, yy, 2.2, l.rot);
    text(CAM.carimbo.nome, pnl.x + pnl.w - 3, yy, 2.2, l.val, 2);
  });

  // --- Carimbo / aprovação (só o espaço reservado) ---
  const c = L.carimbo;
  const divX = c.x + c.w * 0.62;
  line(CAM.carimbo.nome, divX, c.y, divX, c.y + c.h);
  text(CAM.carimbo.nome, c.x + 3, c.y + 6, 3.2, "MARKFIELD - Projeto de rede de distribuicao");
  text(CAM.carimbo.nome, c.x + 3, c.y + 11, 2, "Espaco reservado para carimbo (DIS-NOR-012 Anexo I)");
  const data = new Date(p.projeto.meta.atualizadoEm || p.projeto.meta.criadoEm || Date.now()).toLocaleDateString("pt-BR");
  text(CAM.carimbo.nome, c.x + 3, c.y + c.h - 3, 2.2, `${p.projeto.meta.nome || "-"}   Escala 1:${p.escala}   Folha 1/1   ${data}`);
  text(CAM.carimbo.nome, divX + 4, c.y + 6, 2.8, "APROVACAO");
  text(CAM.carimbo.nome, divX + 4, c.y + 11, 2, "Concessionaria");

  const camadas = Object.values(CAM);
  return montarDxf(ent, camadas, usados);
}

function linhasMateriais(m: ResumoMateriais | null): { rot: string; val: string }[] {
  if (!m) return [{ rot: "Materiais", val: "-" }];
  const linhas: { rot: string; val: string }[] = [];
  for (const p of m.postesPorTipo) linhas.push({ rot: `Poste ${p.rotulo}`, val: String(p.n) });
  for (const e of m.estruturas) linhas.push({ rot: e.codigo, val: String(e.n) });
  for (const cb of m.cabos)
    linhas.push({ rot: `Cabo ${cb.codigo}${cb.provisorio ? "*" : ""}`, val: `${Math.round(cb.comprimentoM)} m` });
  linhas.push({ rot: `Espacadores${m.espacadoresEstimado ? "*" : ""}`, val: String(m.espacadores) });
  if (m.estais) linhas.push({ rot: "Estais", val: String(m.estais) });
  if (m.pararaios) linhas.push({ rot: "Para-raios", val: String(m.pararaios) });
  if (m.estribos) linhas.push({ rot: "Estribos (300 m)", val: String(m.estribos) });
  return linhas;
}

function primParaDxf(pr: Prim): string {
  const z = (v: number) => nn(v);
  if (pr.k === "c") return rec(0, "CIRCLE") + rec(8, "0") + rec(10, z(pr.cx ?? 0)) + rec(20, z(pr.cy ?? 0)) + rec(30, "0.0") + rec(40, z(pr.r));
  if (pr.k === "l")
    return rec(0, "LINE") + rec(8, "0") + rec(10, z(pr.a[0])) + rec(20, z(pr.a[1])) + rec(30, "0.0") + rec(11, z(pr.b[0])) + rec(21, z(pr.b[1])) + rec(31, "0.0");
  if (pr.k === "p") {
    let o = rec(0, "POLYLINE") + rec(8, "0") + rec(66, 1) + rec(70, pr.fechada ? 1 : 0);
    for (const [x, y] of pr.pts) o += rec(0, "VERTEX") + rec(8, "0") + rec(10, z(x)) + rec(20, z(y)) + rec(30, "0.0");
    return o + rec(0, "SEQEND") + rec(8, "0");
  }
  // "f": leque de SOLIDs (triângulos) a partir do 1º vértice — polígono convexo.
  let o = "";
  for (let i = 1; i + 1 < pr.pts.length; i++) {
    const [a, b, c] = [pr.pts[0], pr.pts[i], pr.pts[i + 1]];
    o +=
      rec(0, "SOLID") + rec(8, "0") +
      rec(10, z(a[0])) + rec(20, z(a[1])) + rec(30, "0.0") +
      rec(11, z(b[0])) + rec(21, z(b[1])) + rec(31, "0.0") +
      rec(12, z(c[0])) + rec(22, z(c[1])) + rec(32, "0.0") +
      rec(13, z(c[0])) + rec(23, z(c[1])) + rec(33, "0.0");
  }
  return o;
}

function montarDxf(
  entidades: string,
  camadas: { nome: string; cor: number; ltype?: string }[],
  blocosUsados: Set<NomeSimbolo>,
): string {
  const vistas = new Map<string, { nome: string; cor: number; ltype?: string }>();
  vistas.set("0", { nome: "0", cor: 7 });
  for (const c of camadas) if (!vistas.has(c.nome)) vistas.set(c.nome, c);

  // Tipos de linha: contínua + tracejada "a instalar" (traço 3 mm, vão 1,5 mm).
  const ltypes =
    rec(0, "TABLE") + rec(2, "LTYPE") + rec(70, 2) +
    rec(0, "LTYPE") + rec(2, "CONTINUOUS") + rec(70, 0) + rec(3, "Solid line") + rec(72, 65) + rec(73, 0) + rec(40, "0.0") +
    rec(0, "LTYPE") + rec(2, "MF_TRACEJADA") + rec(70, 0) + rec(3, "A instalar __ __ __") + rec(72, 65) + rec(73, 2) + rec(40, "4.5") + rec(49, "3.0") + rec(49, "-1.5") +
    rec(0, "ENDTAB");

  let tab = rec(0, "TABLE") + rec(2, "LAYER") + rec(70, vistas.size);
  for (const c of vistas.values()) {
    tab += rec(0, "LAYER") + rec(2, c.nome) + rec(70, 0) + rec(62, c.cor) + rec(6, c.ltype ?? "CONTINUOUS");
  }
  tab += rec(0, "ENDTAB");

  let blocos = rec(0, "SECTION") + rec(2, "BLOCKS");
  for (const nome of blocosUsados) {
    blocos += rec(0, "BLOCK") + rec(8, "0") + rec(2, nome) + rec(70, 0) + rec(10, "0.0") + rec(20, "0.0") + rec(30, "0.0") + rec(3, nome);
    for (const pr of SIMBOLOS[nome]) blocos += primParaDxf(pr);
    blocos += rec(0, "ENDBLK") + rec(8, "0");
  }
  blocos += rec(0, "ENDSEC");

  return (
    rec(0, "SECTION") + rec(2, "HEADER") +
    rec(9, "$ACADVER") + rec(1, "AC1009") +
    rec(9, "$INSUNITS") + rec(70, 4) + // 4 = milímetros
    rec(9, "$LTSCALE") + rec(40, "1.0") +
    rec(0, "ENDSEC") +
    rec(0, "SECTION") + rec(2, "TABLES") + ltypes + tab + rec(0, "ENDSEC") +
    blocos +
    rec(0, "SECTION") + rec(2, "ENTITIES") + entidades + rec(0, "ENDSEC") +
    rec(0, "EOF")
  );
}
